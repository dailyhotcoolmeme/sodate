"""오프더레코드(otr.lounge_) 스크래퍼 — 자체 사이트 없이 링크 모음(linkfly)에 일정이
버튼 목록으로 걸려 있다. 신청은 별도 네이버폼으로 안내되지만, 아웃링크는 인스타
본계정(@otr.lounge_)으로 보낸다(오너 지시 2026-08-11 — 신청페이지로 바로 보내지 말 것).

⚠️ 일정 출처를 인스타 바이오 → linkfly로 옮겼다(2026-08-14). 인스타가 비로그인 프로필
   접근을 막아 8/11 이후 수집이 계속 0건이었고(Actions에서 ERR_HTTP_RESPONSE_CODE_FAILURE),
   그동안 마감된 회차가 '신청 가능'으로 남고 신규 회차는 아예 안 들어왔다.
   linkfly는 페이지 자체는 JS 렌더링이지만 내용이 통째로 JSON 한 벌로 내려와서
   브라우저 없이 httpx만으로 읽힌다(fly.linkcdn.cc). 바이오보다 오히려 더 완전하다 —
   바이오는 인스타가 '...'로 잘라 보내서 뒷 회차가 안 보였다.

지역은 linkfly 일정 버튼의 명시된 지명을 우선한다. 지명 없는 예전 형식에만
오너 확인(2026-08-14)의 종로/을지로 기본값을 쓴다.
"""
import json
import re
from datetime import datetime
from urllib.parse import urlparse

import httpx

from .base_scraper import BaseScraper
from models.event import EventModel
from utils.security import sanitize_text
from utils.date_filter import KST

PROFILE_URL = 'https://www.instagram.com/otr.lounge_/'   # 아웃링크 전용(수집엔 안 씀)
LINK_HUB_URL = 'https://linkfly.to/offtherecord'
APPLICATION_URL = 'https://apply.otrlounge.com'
# linkfly 본문이 담긴 JSON. 페이지 HTML의 "bio":{"id":"..."} 에서 이 id를 뽑아 조립한다.
LINK_JSON_URL = 'https://fly.linkcdn.cc/upload/lnkcmpts/{linkid}.json'
_LINKID_RE = re.compile(r'"bio"\s*:\s*\{\s*"id"\s*:\s*"([A-Za-z0-9]+)"')

# 바이오 텍스트만 파싱해 회차별 실제 사진이 없어 피드 썸네일·상세 상단 이미지가
# 비어 있었다. 업체 로고를 기본 썸네일로 고정한다(오너 지시 2026-08-13).
DEFAULT_THUMBNAIL = 'https://sodate-admin.pages.dev/media/thumbnails/otr-lounge/logo-thumb.webp'

# 종로·을지로만 운영하며 둘을 한 지명으로 취급해도 된다(오너 확인 2026-08-14).
# 앱 지역 칩은 events.location_region 값을 그대로 모아 만들기 때문에 이 값이 곧 칩이 된다.
REGION = '종로/을지로'

# "💌 [신청] 8.17(월) 13:00" / "💌 [신청] 8.17(월) 16:30(마감)"
_SCHEDULE_RE = re.compile(
    r'(?P<month>\d{1,2})\.(?P<day>\d{1,2})\s*\([월화수목금토일]\)\s*'
    r'(?:(?P<before>[^\d():]+?)\s+)?(?P<hour>\d{1,2}):(?P<minute>\d{2})'
    r'\s*(?P<after>[^()]*?)\s*(?:\((?P<note>[^)]*)\))?$'
)


class OtrLoungeScraper(BaseScraper):
    # 새 공식 모집 API의 명시적 정가만 쓴다. 옛 버튼/미공개 값은 기존 가격을 보존한다.
    WRITES_PRICE = True
    PRESERVE_MISSING_PRICES = True
    # linkfly 버튼 목록이 곧 전체 일정 정본이라(업체가 회차를 내리면 버튼도 사라진다)
    # 이번 크롤에 없는 회차는 지워도 안전하다. 유니브리지소셜과 같은 이유이며, 지역
    # 표기 변경으로 옛 source_url 행이 남아 앱에 중복 노출되는 것도 이걸로 정리된다.
    # base_scraper의 50% 부분실패 안전장치는 그대로 걸린다.
    DELETE_STALE = True

    def __init__(self):
        super().__init__('otr-lounge')

    def scrape(self) -> list[EventModel]:
        self.empty_source_confirmed = False
        self.collection_complete = True
        self.DELETE_STALE = True
        self.partial_reason = None
        self.application_url = None
        buttons = self._fetch_buttons()
        if not buttons:
            return []
        if self.application_url:
            try:
                return self._fetch_application_events()
            except Exception as error:
                self.partial_reason = '오프더레코드 공식 신청사이트 조회/파싱 실패'
                self.collection_complete = False
                self.DELETE_STALE = False
                self.logger.error('%s: %s', self.partial_reason, error)
                return []
        # 실제 원본이 정상 조회됐고, 알려진 비일정 버튼만 남은 경우에 한정한다.
        # 새 형식/알 수 없는 버튼/조회 실패는 이 표식을 붙이지 않아 계속 경보 대상이다.
        self.empty_source_confirmed = len(buttons) == 3 and set(buttons) == {
            '참가자 현황✨', '📸 [인스타그램] @otr.lounge_', '💬 [카카오톡] 공식 카카오톡 채널',
        }

        events: list[EventModel] = []
        now = datetime.now()
        seen: set[str] = set()

        for label in buttons:
            m = _SCHEDULE_RE.search(label)
            if not m:
                if re.search(r'\d{1,2}\.\d{1,2}\s*\([월화수목금토일]\)', label):
                    self.collection_complete = False
                    self.DELETE_STALE = False
                    self.logger.warning(f'오프더레코드 미확인 일정 형식 — 기존 일정 보존: {label}')
                continue   # 인스타·카카오 등 일정이 아닌 버튼

            month, day, hour, minute = (int(m.group(key)) for key in ('month', 'day', 'hour', 'minute'))
            note = (m.group('note') or '').strip()
            # 새 버튼: "11.14(토) 14:00 연남동 (얼리버드 할인)".
            # 시간 뒤, 괄호 앞의 지명을 읽는다. 모르는 문구를 기본 지역으로 덮지 않는다.
            before = (m.group('before') or '').strip()
            after = (m.group('after') or '').strip()
            location_text = before or after
            if before and after and before != after:
                location_text = f'{before} / {after}'  # 서로 다른 지명은 아래 보호 경로로 보낸다.
            region = {'종로': '종로', '을지로': '을지로',
                      '연남동': '연남', '연남': '연남'}.get(location_text)
            if location_text and region is None:
                self.collection_complete = False
                self.DELETE_STALE = False
                self.logger.error(f'오프더레코드 미확인 지역 — 기존 일정 보존: {location_text}')
                continue
            region = region or REGION
            if not (1 <= month <= 12 and 1 <= day <= 31 and 0 <= hour <= 23):
                continue

            try:
                event_date = datetime(now.year, month, day, hour, minute)
            except ValueError:
                continue
            if event_date < now.replace(hour=0, minute=0, second=0, microsecond=0):
                event_date = datetime(now.year + 1, month, day, hour, minute)

            # 회차 식별은 날짜·시각만으로 한다. 예전엔 지역까지 넣었는데, 지역 표기가
            # 바뀌는 순간(이번에 '종로'→'종로/을지로') source_url이 달라져 같은 회차가
            # 새 행으로 들어오고 옛 행이 그대로 남아 앱에 두 번 보인다.
            frag = f'e={month:02d}{day:02d}_{hour:02d}{minute:02d}'
            if frag in seen:
                continue
            seen.add(frag)

            events.append(EventModel(
                title=sanitize_text(f'[오프더레코드] {region} 로테이션 소개팅', 80),
                description=sanitize_text(note, 1000) if note else None,
                event_date=event_date,
                location_region=region,
                source_url=f'{PROFILE_URL}#{frag}',
                is_closed='마감' in note,
                thumbnail_urls=[DEFAULT_THUMBNAIL],
            ))

        self.logger.info(f'오프더레코드 {len(events)}개 이벤트 파싱')
        return events

    def _application_get(self, url, **kwargs):
        """신청 페이지·모집 목록의 읽기 시간 초과만 한 번 재시도한다."""
        try:
            return httpx.get(url, **kwargs)
        except httpx.ReadTimeout:
            self.logger.warning('공식 신청사이트 읽기 시간 초과 — 같은 요청 1회 재시도')
            return httpx.get(url, **kwargs)

    def _fetch_application_events(self) -> list[EventModel]:
        """공식 링크 버튼이 가리킨 사이트의 공개 모집회차만 조회한다(신청 POST 없음)."""
        page = self._application_get(self.application_url, timeout=20, follow_redirects=True)
        page.raise_for_status()
        match = re.search(r"\bSCRIPT_URL\s*:\s*['\"](https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec)['\"]", page.text)
        if not match:
            raise ValueError('실제 모집회차 API 설정 없음 — 예시 DEMO는 사용하지 않음')
        # 공식 모집 목록은 25초를 두 번 연속 초과했다. 연결 제한은 유지하고 본문만 더 기다린다.
        response = self._application_get(match.group(1), params={'action': 'cohorts'},
                                         timeout=httpx.Timeout(25, read=55), follow_redirects=True)
        response.raise_for_status()
        data = response.json()
        if data.get('ok') is not True or not isinstance(data.get('cohorts'), list):
            raise ValueError('공식 모집회차 API 정상 응답 아님')
        rows = data['cohorts']
        if not rows:
            raise ValueError('신청사이트 모집회차 0건 — 기존 일정 확인 필요')
        return self._parse_application_cohorts(rows)

    def _parse_application_cohorts(self, rows: list[dict]) -> list[EventModel]:
        events = []
        now = datetime.now(KST).replace(tzinfo=None)
        for row in rows:
            try:
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(row.get('date', ''))):
                    raise ValueError('명시적 연월일 없음')
                date = datetime.strptime(row['date'], '%Y-%m-%d')
                clock = re.fullmatch(r'(오전|오후)\s*(\d{1,2})시(?:\s*(\d{1,2})분)?',
                                     str(row.get('time', '')).strip())
                if not clock:
                    raise ValueError('명시적 오전/오후·시각 없음')
                period, h, m = clock.groups()
                hour, minute = int(h), int(m or 0)
                if not 1 <= hour <= 12 or not 0 <= minute <= 59:
                    raise ValueError('잘못된 시각')
                hour = hour % 12 + (12 if period == '오후' else 0)
                date = date.replace(hour=hour, minute=minute)
                branch = str(row.get('branch', '')).strip()
                region = {'종로':'종로', '을지로':'을지로', '연남동':'연남', '연남':'연남'}.get(branch)
                if branch == '신사' and re.match(r'신사(?:역|동)?(?:\s|$)', str(row.get('place') or '').strip()):
                    region = '신사'
                if not region:
                    raise ValueError('미확인 지점')
                if date < now:
                    continue  # 지난 원본 날짜를 임의로 내년으로 바꾸지 않는다.
                # 기존 두 회차의 URL과 ID가 유지되도록 종전 날짜·시각 키를 사용한다.
                url = f'{PROFILE_URL}#e={date:%m%d_%H%M}'
                price = row.get('price') or {}
                regular = price.get('regular') if isinstance(price, dict) else None
                regular = regular if type(regular) is int and 1000 <= regular <= 1000000 else None
                age = row.get('age') or {}
                ages = {}
                if isinstance(age, dict):
                    for gender, values in age.items():
                        if (gender in ('남','여') and isinstance(values,list) and len(values)==2
                                and all(type(y) is int and 18 <= now.year-y <= 100 for y in values)):
                            ages[gender] = sorted(now.year-y for y in values)
                lo = min(a[0] for a in ages.values()) if len(ages)==2 else None
                hi = max(a[1] for a in ages.values()) if len(ages)==2 else None
                events.append(EventModel(
                    title=sanitize_text(f'[오프더레코드] {region} 로테이션 소개팅', 80),
                    description=sanitize_text(str(row.get('notice') or ''), 1000) or None,
                    event_date=date, location_region=region, source_url=url,
                    thumbnail_urls=[DEFAULT_THUMBNAIL],
                    price_male=regular, price_female=regular,
                    age_male='~'.join(map(str,ages['남'])) if '남' in ages else None,
                    age_female='~'.join(map(str,ages['여'])) if '여' in ages else None,
                    age_range_min=lo, age_range_max=hi,
                    age_group_label=f'{lo}~{hi}세' if lo is not None else None,
                ))
            except (ValueError, TypeError, AttributeError) as error:
                self.partial_reason = '오프더레코드 공식 신청사이트 일부 회차 미확인'
                self.collection_complete = False
                self.DELETE_STALE = False
                self.logger.warning('%s: %s', self.partial_reason, error)
        # 같은 식별자로 서로 다른 회차를 덮어쓰지 않는다.
        from collections import Counter
        counts = Counter(e.source_url for e in events)
        if any(n > 1 for n in counts.values()):
            self.partial_reason = '오프더레코드 신청 회차 식별자 충돌'
            self.collection_complete = False
            self.DELETE_STALE = False
            events = [e for e in events if counts[e.source_url] == 1]
        self.logger.info('오프더레코드 공식 신청사이트 %s개 회차 파싱', len(events))
        return events

    def _fetch_buttons(self) -> list[str]:
        """linkfly 본문 JSON에서 버튼 라벨을 전부 걷어온다."""
        try:
            r = httpx.get(LINK_HUB_URL, timeout=20, follow_redirects=True)
            r.raise_for_status()
        except Exception as e:
            self.logger.error(f'오프더레코드 링크 모음 로드 실패({LINK_HUB_URL}): {e}')
            return []

        lm = _LINKID_RE.search(r.text)
        if not lm:
            self.logger.error(
                f'오프더레코드 링크 모음에서 콘텐츠 id를 못 찾음 — linkfly가 구조를 바꿨는지 확인 필요({LINK_HUB_URL})'
            )
            return []

        try:
            jr = httpx.get(LINK_JSON_URL.format(linkid=lm.group(1)), timeout=20, follow_redirects=True)
            jr.raise_for_status()
            data = jr.json()
            contents = data.get('contents')
            comps = json.loads(contents) if isinstance(contents, str) else (contents or [])
        except Exception as e:
            self.logger.error(f'오프더레코드 링크 모음 본문 파싱 실패: {e}')
            return []

        buttons = [b for comp in comps for b in (comp.get('buttons') or [])]
        for button in buttons:
            url = str(button.get('link') or button.get('link1') or '')
            parsed = urlparse(url)
            if (button.get('title') or '').strip() == '신청 가능 일정✨' and (
                    parsed.scheme == 'https' and parsed.hostname == 'apply.otrlounge.com'
                    and parsed.path in ('', '/') and not parsed.query):
                self.application_url = APPLICATION_URL
        labels = [
            (b.get('title') or '').strip()
            for b in buttons
            if (b.get('title') or '').strip()
        ]
        if not labels:
            # 조용히 0건으로 끝나면 이번처럼 며칠씩 모른다 → 워치독 긴급 알림에 걸리게 ERROR.
            self.logger.error(f'오프더레코드 링크 모음에 버튼이 하나도 없음({LINK_HUB_URL})')
        return labels
