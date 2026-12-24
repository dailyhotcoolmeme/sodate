"""연숲(yeon_soop_) — 인스타 캡션 + 무료 로컬 포스터 OCR 스크래퍼.

## 왜 다른 업체와 방식이 다른가

연숲은 웹사이트가 없다. 최근 일정 공지는 캡션 없이 이미지에만 올라온다.
인스타의 로그인 없는 조회 API(web_profile_info)는 2026-09-01 기준 막혀 있어
(`400 Asset asset://laser.provider/... has been deleted`) 우리가 직접 못 받는다.
그래서 **기존 Apify 정기 수집으로 게시물/이미지 주소를 받고**, 캡션에 일정이
없으면 Tesseract 한국어 OCR 두 방식으로 같은 이미지의 명시된 날짜·시간·역을
대조한다. OCR은 로컬 실행이므로 AI 토큰/외부 OCR API 비용이 없다.
복구 검증은 --reuse-last-run으로 18시간 이내 기존 결과만 읽어 추가 액터 실행을 막는다.
실측 비용은 게시물 50건 요청 1회에 $0.027 — 하루 2회 정기 크롤 기준 월 $1.6 수준이다.

## 이 업체의 캡션 생김새

    📌 [파티 일정 및 장소 안내]
    • 일시: 8월 21일(금) 19:30 ~ 24:00
    • 대상: 90년생 ~ 01년생 솔로남녀 50명 내외,
    • 장소: 사당역 5분 거리(신청 확정자 대상 상세 위치 안내)
    • 참가비: 72,000원 (와인/위스키 포함)
    • 신청기한 : 8.18(화) 24시까지

    ✓ 일시: 9/5(토) 오후 3시
    ✓ 장소: 선릉역 도보 5분 거리 프라이빗 공간
    ✓ 참가비: 얼리버드 특가 48,000원 (8/31까지, 이후 정가 53,000원)

'캡션 파서'는 '일시'와 '참가비'가 둘 다 있어야 모집 공고로 본다. 후기·마감안내·
참가자현황 같은 글은 이 조건에서 자연히 걸러진다(실측 10건 중 공고는 3건).

## source_url 을 인스타 게시물 주소로 쓰는 이유

같은 회차를 여러 번 올린다(8/21 파티는 8/10·8/16 두 번). 신청 링크는 회차마다
있기도 없기도 해서(9/5 회차는 "프로필 링크 클릭"이 전부) 중복 방지 키로 못 쓴다.
일정표는 원본 URL에 회차별 fragment를 붙이고, **같은 회차를 알린 게시물 중
가장 먼저 올라온 것**을 대표로 골라 그 주소를 쓴다. 나중에 재공지가 올라와도
대표가 안 바뀌어 중복 행이 안 생긴다.
"""
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from bs4 import BeautifulSoup

from .base_scraper import BaseScraper, KST
from models.event import EventModel
from utils.security import tidy_socialing_desc
from utils.date_filter import is_within_one_month
from utils.poster_ocr import PosterOCR

APIFY_ACTOR = 'shu8hvrXbJbY3Eb9W'  # apify/instagram-scraper
HANDLE = 'yeon_soop_'

# 업체 프로필 사진(R2 재호스팅, 1080px WebP 20KB). 연숲은 회차별 포스터 대신
# 안내 이미지를 올려서 회차마다 다른 썸네일을 뽑을 수가 없다. 그래서 피드 썸네일과
# 상세 히어로를 모두 이 한 장으로 고정한다(2026-09-01 오너 지시).
# 일정 전부가 같은 주소를 보므로 통신은 1회, 나머지는 캐시다.
PROFILE_IMAGE = 'https://sodate-admin.pages.dev/media/insta/yeon_soop_/profile-1080.webp'

# 항목 줄 = "불릿 + 라벨 + 콜론 + 값". 불릿은 업체가 매번 다르게 쓴다(• / ✓ / V / 📌).
#
# ⚠️ 라벨을 줄 안 아무 데서나 찾으면 안 된다. 이 업체 캡션에는
#    "• 풍성한 주류 & 장소: 와인/하이볼 세팅…" 이라는 **소개 문구**가 진짜
#    "• 장소: 사당역 5분 거리" 보다 위에 있어서, 그냥 search 하면 장소가
#    '와인/하이볼'로 잡힌다(2026-09-01 첫 파싱에서 실제로 그렇게 나왔다).
#    그래서 줄 첫머리 4글자 안에 라벨이 와야만 인정한다 — 불릿("• ", "✓ ", "V ")은
#    통과하고, 앞에 설명이 붙은 줄은 걸러진다.
def _label(pattern: str) -> re.Pattern:
    return re.compile(rf'^.{{0,4}}?{pattern}\s*[:：]\s*(.+)$', re.MULTILINE)


_LINE_DATE = _label(r'일\s*시')
_LINE_PLACE = _label(r'장\s*소')
_LINE_PRICE = _label(r'참\s*가\s*비')
_LINE_TARGET = _label(r'대\s*상')
_LINE_APPLY = _label(r'신\s*청')
_LINE_DEADLINE = _label(r'신\s*청\s*기\s*한')

_MD_KOR = re.compile(r'(\d{1,2})\s*월\s*(\d{1,2})\s*일')
_MD_SLASH = re.compile(r'(?<!\d)(\d{1,2})\s*[/.]\s*(\d{1,2})(?!\d)')
_HHMM = re.compile(r'(\d{1,2})\s*:\s*(\d{2})')
_EN_AMPM = re.compile(r'(?<!\d)(\d{1,2})\s*:\s*(\d{2})\s*(am|pm)\b', re.I)
_AMPM = re.compile(r'(오전|오후)\s*(\d{1,2})(?:\s*:\s*(\d{2})|\s*시(?:\s*(\d{1,2})\s*분)?)?')
_WON = re.compile(r'([\d][\d,]*)\s*원')
_BIRTH_RANGE = re.compile(r'(\d{2})\s*년생\s*[~\-–]\s*(\d{2})\s*년생')
_STATION = re.compile(r'([가-힣A-Za-z0-9]{1,10}?)역')
_HASHTAG_LINE = re.compile(r'^\s*(?:#\S+\s*)+$', re.MULTILINE)

# 정가/할인 표기. "얼리버드 특가 48,000원 (8/31까지, 이후 정가 53,000원)"
_LIST_PRICE = re.compile(r'정\s*가\s*([\d][\d,]*)\s*원')
_EARLY_UNTIL = re.compile(r'(\d{1,2})\s*[/.]\s*(\d{1,2})\s*까지')

# 본문(해시태그 제외)에 이게 있으면 소셜링, 없고 소개팅 표현만 있으면 소개팅.
_SOCIALING = re.compile(r'소셜링|소셜\s*파티|소셜파티')
_DATING = re.compile(r'로테이션\s*소개팅|소개팅')


def _won(text: str) -> Optional[int]:
    m = _WON.search(text)
    return int(m.group(1).replace(',', '')) if m else None


def _strip_hashtags(caption: str) -> str:
    """해시태그만 있는 줄을 걷어낸다 — 업종 판정에서 본문 표현이 이겨야 한다.

    8/21 소셜링 파티 글은 본문이 '소셜 파티 오픈'인데 해시태그에
    #로테이션소개팅 이 붙어 있다. 해시태그까지 같이 보면 소개팅으로 잘못 분류된다.
    """
    return _HASHTAG_LINE.sub('', caption)


class YeonsoopScraper(BaseScraper):
    # 업체가 자기 공지에 직접 적은 금액이라 정본으로 본다.
    WRITES_PRICE = True
    PRESERVE_MISSING_PRICES = True
    # 대상 년생("90년생 ~ 01년생")도 업체 공지가 정본 → None 도 기록해 옛 값을 지운다.
    WRITES_AGE = False
    # 정원을 남녀로 나눠 적지 않는다("50명 내외") → 좌석·정원은 건드리지 않는다.
    WRITES_SEATS = False
    # 인스타 최근 게시물만 보는 구조라 "전체 일정을 다 봤다"고 말할 수 없다.
    DELETE_STALE = False
    # 최근 공고의 일부만 판독해도, 미확인 기존 행/이미지는 과거 날짜까지 보존한다.
    cleanup_skip_reason = '인스타 최근 게시물 부분 수집 — 기존 일정·이미지 보존'

    RESULTS_LIMIT = 50

    def __init__(self):
        super().__init__('yeonsoop')

    # ------------------------------------------------------------------ 수집

    def _fetch_posts(self) -> list[dict]:
        """Apify 액터를 동기 실행해 게시물 목록을 받는다."""
        token = os.environ.get('APIFY_TOKEN')
        if not token:
            raise RuntimeError('APIFY_TOKEN 미설정 — 인스타 캡션을 받을 수 없다')
        if os.environ.get('YEONSOOP_REUSE_LAST_RUN') == '1':
            # 복구 검증용: 이미 완료된 결과만 GET. 유료 액터를 새로 실행하지 않는다.
            headers = {'Authorization': f'Bearer {token}'}
            meta = httpx.get(f'https://api.apify.com/v2/actors/{APIFY_ACTOR}/runs/last',
                             params={'status': 'SUCCEEDED'}, headers=headers, timeout=30)
            if meta.status_code != 200:
                raise RuntimeError(f'기존 인스타 실행 조회 실패 HTTP {meta.status_code}')
            run = meta.json()['data']
            finished = datetime.fromisoformat(run['finishedAt'].replace('Z', '+00:00'))
            age = datetime.now(timezone.utc) - finished
            if age < timedelta(0) or age > timedelta(hours=18):
                raise RuntimeError('기존 인스타 수집 결과가 18시간보다 오래됨 — 재사용 중단')
            res = httpx.get(f"https://api.apify.com/v2/datasets/{run['defaultDatasetId']}/items",
                            params={'clean': 'true'}, headers=headers, timeout=30)
            if res.status_code != 200 or not isinstance(res.json(), list):
                raise RuntimeError(f'기존 인스타 자료 조회 실패 HTTP {res.status_code}')
            return res.json()
        r = httpx.post(
            f'https://api.apify.com/v2/acts/{APIFY_ACTOR}/run-sync-get-dataset-items',
            # 토큰을 URL 쿼리에 넣으면 httpx 예외 문자열과 crawl_logs.error_message에
            # 그대로 남는다. Apify가 권장하는 Bearer 헤더를 써서 로그 유출을 막는다.
            headers={'Authorization': f'Bearer {token}'},
            json={
                'directUrls': [f'https://www.instagram.com/{HANDLE}/'],
                'resultsType': 'posts',
                'resultsLimit': self.RESULTS_LIMIT,
                'searchType': 'hashtag',
                'addParentData': False,
            },
            timeout=300,
        )
        try:
            r.raise_for_status()
        except httpx.HTTPStatusError as e:
            status = e.response.status_code
            if status == 402:
                raise RuntimeError(
                    'Apify HTTP 402 Payment Required — 사용량/결제 한도 확인 필요'
                ) from None
            raise RuntimeError(f'Apify HTTP {status} — 게시물 조회 실패') from None
        items = r.json()
        if not isinstance(items, list):
            raise RuntimeError(f'Apify 응답 형식이 예상과 다름: {str(items)[:200]}')
        return items

    # ------------------------------------------------------------------ 파싱

    @staticmethod
    def _parse_datetime(line: str, posted: datetime) -> Optional[datetime]:
        """'일시' 줄에서 KST 날짜·시각을 뽑는다. 연도는 게시일 기준으로 정한다."""
        m = _MD_KOR.search(line) or _MD_SLASH.search(line)
        if not m:
            return None
        month, day = int(m.group(1)), int(m.group(2))
        if not (1 <= month <= 12 and 1 <= day <= 31):
            return None

        hour, minute = None, None
        # "오후 2:30시"를 일반 HH:MM으로 먼저 읽으면 02:30이 된다.
        # 오전/오후 표기가 있으면 그쪽을 우선해 24시간제로 바꾼다.
        if (t := _AMPM.search(line)):
            hour, minute = int(t.group(2)), int(t.group(3) or t.group(4) or 0)
            if not 1 <= hour <= 12:
                return None
            if t.group(1) == '오후' and hour < 12:
                hour += 12
            elif t.group(1) == '오전' and hour == 12:
                hour = 0
        elif (t := _EN_AMPM.search(line)):
            hour, minute = int(t.group(1)), int(t.group(2))
            if not 1 <= hour <= 12:
                return None
            hour = hour % 12 + (12 if t.group(3).lower() == 'pm' else 0)
        elif (t := _HHMM.search(line)):
            hour, minute = int(t.group(1)), int(t.group(2))
        if hour is None or not (0 <= hour <= 23 and 0 <= minute <= 59):
            return None

        # 연도 추론: 게시일과 같은 해를 먼저 보고, 그게 게시일보다 30일 넘게
        # 과거면 다음 해 일정으로 본다(12월에 올린 1월 일정 대비).
        for year in (posted.year, posted.year + 1):
            try:
                dt = datetime(year, month, day, hour, minute)
            except ValueError:
                return None
            if dt >= posted - timedelta(days=30):
                return dt
        return None

    @staticmethod
    def _parse_price(line: str, now: datetime) -> Optional[int]:
        """'참가비' 줄에서 **지금 시점에 실제로 내는 금액**을 뽑는다.

        얼리버드가 적혀 있으면 그 기한이 안 지났을 때만 할인가를, 지났으면 정가를
        쓴다. 기한을 못 읽으면 정가 쪽으로 간다(싸게 표시했다가 비싸게 받는 것보다,
        비싸게 표시했다가 싸게 받는 쪽이 사용자에게 덜 나쁘다).
        """
        listed = _LIST_PRICE.search(line)
        first = _won(line)
        if not listed:
            return first
        list_price = int(listed.group(1).replace(',', ''))
        until = _EARLY_UNTIL.search(line)
        if not until:
            return list_price
        month, day = int(until.group(1)), int(until.group(2))
        for year in (now.year, now.year + 1):
            try:
                deadline = datetime(year, month, day, 23, 59)
            except ValueError:
                return list_price
            if deadline >= now - timedelta(days=30):
                return first if now <= deadline else list_price
        return list_price

    @staticmethod
    def _parse_region(line: str) -> tuple[str, str]:
        """'장소' 줄 → (지역, 상세). '사당역 5분 거리(...)' → ('사당', '사당역 5분 거리')."""
        detail = line.split('(')[0].strip().rstrip(',').strip()
        m = _STATION.search(detail)
        region = m.group(1) if m else (detail.split()[0] if detail.split() else '기타')
        return region, (detail or region)

    @staticmethod
    def _parse_ages(line: str, event_year: int) -> tuple[Optional[int], Optional[int]]:
        """'대상' 줄의 '90년생 ~ 01년생' → (최소나이, 최대나이). 연 나이 기준."""
        m = _BIRTH_RANGE.search(line)
        if not m:
            return None, None
        years = []
        for two in (m.group(1), m.group(2)):
            n = int(two)
            years.append(1900 + n if n >= 50 else 2000 + n)
        old, young = min(years), max(years)
        return event_year - young, event_year - old

    @staticmethod
    def _caption_birth_ages(line: str, event_year: int) -> dict:
        """같은 공식 공고의 완전한 성별 출생연도 범위만 읽는다. 가이드라인도 표시한다."""
        if '년생' not in line:
            return {}
        pair = r'(\d{2})(?:\s*년생)?\s*[~\-–～]\s*(\d{2})(?:\s*년생)?'
        match = re.fullmatch(rf'\s*남성\s*{pair}\s*[,/·]\s*여성\s*{pair}\s*(\([^()]*\))?\s*', line)
        if not match:
            return {}
        values = [event_year - (1900 + int(y) if int(y) >= 50 else 2000 + int(y))
                  for y in match.groups()[:4]]
        if any(age < 18 or age > 60 for age in values):
            return {}
        male, female = sorted(values[:2]), sorted(values[2:])
        note = ' (가이드라인)' if '가이드라인' in (match.group(5) or '') else ''
        return {'age_male': f'{male[0]}~{male[1]}세{note}',
                'age_female': f'{female[0]}~{female[1]}세{note}',
                'age_range_min': min(values), 'age_range_max': max(values)}

    def _parse_post(self, post: dict, now: datetime) -> Optional[dict]:
        """게시물 하나 → 일정 정보. 모집 공고가 아니면 None."""
        caption = (post.get('caption') or '').strip()
        if not caption:
            return None
        body = _strip_hashtags(caption)

        date_line = _LINE_DATE.search(body)
        price_line = _LINE_PRICE.search(body)
        if not date_line:
            return None
        if not price_line:
            # 공식 계정의 가격 미공개 공고는 장소와 신청 안내까지 갖춰야 한다.
            places = _LINE_PLACE.findall(body)
            times = _LINE_DATE.findall(body)
            if (post.get('ownerUsername') != HANDLE or len(times) != 1 or len(places) != 1
                    or not _LINE_APPLY.search(body) or not re.search(r'(?<!\S)#로테이션소개팅(?!\S)', caption)
                    or not (_AMPM.search(times[0]) or _EN_AMPM.search(times[0]))
                    or len(_STATION.findall(places[0])) != 1):
                return None
            candidate = self._parse_poster_text(f'로테이션 소개팅\n{times[0]}\n{places[0]}', post)
            targets = _LINE_TARGET.findall(body)
            if candidate and len(targets) == 1:
                ages = self._caption_birth_ages(targets[0], candidate['event_date'].year)
                candidate.update(ages)
                candidate['_caption_age_fields'] = tuple(ages)
            return candidate

        posted = datetime.fromisoformat(post['timestamp'].replace('Z', '+00:00'))
        posted_kst = posted.astimezone(KST).replace(tzinfo=None)

        event_date = self._parse_datetime(date_line.group(1), posted_kst)
        if not event_date:
            self.logger.warning(f"일시를 못 읽음: {date_line.group(1)[:60]!r} ({post.get('url')})")
            return None

        price = self._parse_price(price_line.group(1), now)

        place_line = _LINE_PLACE.search(body)
        region, detail = self._parse_region(place_line.group(1)) if place_line else ('기타', '')

        target_line = _LINE_TARGET.search(body)
        age_min, age_max = (
            self._parse_ages(target_line.group(1), event_date.year) if target_line else (None, None)
        )

        # 신청기한이 지났으면 마감. 연도는 일정 연도를 따른다(신청기한 < 일정).
        is_closed = False
        if (dl := _LINE_DEADLINE.search(body)) and (m := _MD_SLASH.search(dl.group(1)) or _MD_KOR.search(dl.group(1))):
            try:
                closed_at = datetime(event_date.year, int(m.group(1)), int(m.group(2)), 23, 59)
                is_closed = now > closed_at
            except ValueError:
                pass

        event_type = 'socialing' if _SOCIALING.search(body) else ('dating' if _DATING.search(body) else None)
        if event_type is None:
            self.logger.warning(f"소개팅/소셜링 판정 불가 — 건너뜀: {post.get('url')}")
            return None

        kind = '로테이션 소개팅' if event_type == 'dating' else '소셜링 파티'
        return {
            'external_id': post.get('shortCode'),
            'title': f'{region} {kind}',
            'description': tidy_socialing_desc(caption),
            'event_date': event_date,
            'location_region': region,
            'location_detail': detail or None,
            'price_male': price,
            'price_female': price,
            'age_range_min': age_min,
            'age_range_max': age_max,
            'event_type': event_type,
            'is_closed': is_closed,
            'source_url': post.get('url') or f"https://www.instagram.com/p/{post.get('shortCode')}/",
            'posted_at': posted_kst,
        }

    # ------------------------------------------------------------------ 실행

    def _parse_poster_text(self, text: str, post: dict) -> Optional[dict]:
        """한 이미지 안의 명시된 일시·역·모임 종류만 결합한다. 다른 이미지 값은 섞지 않는다."""
        posted = datetime.fromisoformat(post['timestamp'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None)
        dates = set()
        for line in text.splitlines():
            if not (_MD_KOR.search(line) or _MD_SLASH.search(line)):
                continue
            # 1:30만 있으면 오전/오후 추측 금지. 13~23시 표기는 명백한 24시간제다.
            clock = _HHMM.search(line)
            if not (_AMPM.search(line) or _EN_AMPM.search(line)) and not (
                clock and 13 <= int(clock.group(1)) <= 23
            ):
                continue
            if (date := self._parse_datetime(line, posted)):
                dates.add(date)
        stations = set(_STATION.findall(text))
        compact = re.sub(r'\s+', '', text)
        if len(dates) != 1 or len(stations) != 1 or not _DATING.search(compact):
            return None
        date = next(iter(dates))
        if not is_within_one_month(date):
            return None
        station = next(iter(stations)) + '역'
        prices = []
        for line in text.splitlines():
            if re.match(r'^\s*참가비\s*[:：]?', line):
                amounts = set(_WON.findall(line))
                if len(amounts) == 1:
                    prices.append(int(next(iter(amounts)).replace(',', '')))
        price = prices[0] if len(set(prices)) == 1 and 10000 <= prices[0] <= 300000 else None
        return dict(
            external_id=post.get('shortCode'), title=f'{station} 로테이션 소개팅',
            event_date=date, location_region=station, location_detail=station,
            price_male=price, price_female=price, event_type='dating',
            source_url=post.get('url') or f"https://www.instagram.com/p/{post['shortCode']}/",
            posted_at=posted,
            _poster=True,
        )

    def _reconfirm_existing_poster(self, post: dict, texts: tuple[str, str]) -> Optional[dict]:
        """같은 원본 주소의 기존 회차만 재확인한다. 모임 종류 없는 명단으로 신규 생성 금지."""
        url = post.get('url') or f"https://www.instagram.com/p/{post['shortCode']}/"
        posted = datetime.fromisoformat(post['timestamp'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None)
        matches = []
        for row in getattr(self, '_poster_existing_rows', ()):
            if row['source_url'] != url or row.get('verified') or not row.get('is_active', True):
                continue
            date = datetime.fromisoformat(row['event_date'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None)
            region = (row.get('location_region') or '').removesuffix('역')
            if not region or not is_within_one_month(date):
                continue
            place = re.compile(rf'(?<![가-힣]){re.escape(region)}(?:역)?(?![가-힣])')
            readings = []
            for text in texts:
                dates = set()
                for line in text.splitlines():
                    clock = _HHMM.search(line)
                    explicit = _AMPM.search(line) or _EN_AMPM.search(line) or (
                        clock and 13 <= int(clock.group(1)) <= 23)
                    if place.search(line) and explicit and (_MD_KOR.search(line) or _MD_SLASH.search(line)):
                        if parsed := self._parse_datetime(line, posted):
                            dates.add(parsed)
                readings.append(dates)
            if readings == [{date}, {date}]:
                matches.append(dict(
                    external_id=row.get('external_id'), title=row['title'], event_date=date,
                    location_region=row['location_region'], location_detail=row.get('location_detail'),
                    price_male=row.get('price_male'), price_female=row.get('price_female'),
                    event_type=row.get('event_type', 'dating'), source_url=row['source_url'],
                    posted_at=posted, _poster=True,
                ))
        return matches[0] if len(matches) == 1 else None

    @staticmethod
    def _profile_clock(lines, clock, region):
        """한 날짜의 명시적인 시각과 지역만 연결한다. 이 정보로 모집 상태를 판단하지 않는다."""
        if any(re.search(r'마감|취소|변경|연기', line) for line in lines):
            return None
        pattern = re.compile(
            rf'\d{{1,2}}/\d{{1,2}}\s+{re.escape(clock)}\s*(AM|PM)\s+([가-힣]{{2,8}})(?:💚\s*(20대))?', re.I)
        matches = [m for line in lines if (m := pattern.fullmatch(line))]
        if len(matches) != 1 or matches[0][2].removesuffix('역') != region:
            return None
        return matches[0]

    @staticmethod
    def _profile_day_lines(bio, date):
        return [line.strip(' 💚🖤') for line in bio.splitlines()
                if (md := _MD_SLASH.search(line))
                and tuple(map(int, md.groups())) == (date.month, date.day)]

    def profile_time_matches(self, rows):
        return self._profile_matches(rows, closed=False)

    def profile_closed_matches(self, rows):
        """날짜·시각·지역 전체가 명시된 마감 공지만 별도 대조. 자동 저장하지 않는다."""
        return self._profile_matches(rows, closed=True)

    @staticmethod
    def _without_remaining(line):
        # 읽기 전용 시간 대조에만 사용한다. 남성 숫자 생략을 매진으로 간주하지 않는다.
        return re.sub(r'💚\s*\(🙋‍♀️잔여[0-9]+(?:🙋‍♂️[0-9]*)?\)$', '', line)

    def profile_only_slots(self, rows):
        '''공식 프로필에만 있는 일시를 점검용으로 출력. 회차를 추정하거나 저장하지 않는다.'''
        bio = self._get_profile_bio()
        if '소개팅' not in bio:
            return []
        known = {(datetime.fromisoformat(r['event_date'].replace('Z', '+00:00')).astimezone(KST),
                  r['location_region'].removesuffix('역')) for r in rows
                 if r['is_active'] and r['event_type'] == 'dating' and r.get('location_region')}
        now = datetime.now(KST)
        missing = set()
        for line in bio.splitlines():
            m = re.fullmatch(r'(\d{1,2})/(\d{1,2})\s+([1-9]|1[012]):([0-5]\d)(AM|PM)\s+([가-힣]{2,8})(?:💚\s*20대)?',
                             self._without_remaining(line.strip(' 💚')))
            if not m:
                continue
            for year in (now.year, now.year + 1):
                try:
                    dt = datetime(year, int(m[1]), int(m[2]), int(m[3]) % 12 + (12 if m[5] == 'PM' else 0),
                                  int(m[4]), tzinfo=KST)
                except ValueError:
                    continue
                slot = (dt, m[6].removesuffix('역'))
                if is_within_one_month(dt) and slot not in known:
                    missing.add(slot)
        return sorted(missing)

    def _profile_matches(self, rows, *, closed):
        """기존 모집 회차의 일시·지역만 대조한다. 저장 후보나 마감 신호를 생성하지 않는다."""
        bio = self._get_profile_bio()
        if '소개팅' not in bio:
            return set()
        by_slot = {}
        for row in rows:
            if not row.get('is_active') or row.get('event_type') != 'dating':
                continue
            date = datetime.fromisoformat(row['event_date'].replace('Z', '+00:00')).astimezone(KST)
            if not is_within_one_month(date) or date.second or date.microsecond:
                continue
            region = (row.get('location_region') or '').removesuffix('역')
            by_slot.setdefault((date, region), []).append(row)
        matches = set()
        for (date, region), group in by_slot.items():
            if len(group) != 1 or group[0].get('verified') is not False or group[0].get('is_closed') is not False:
                continue
            url = group[0].get('source_url') or ''
            if not re.fullmatch(r'https://www\.instagram\.com/p/[\w-]+/(?:#evt=\d{12}-[가-힣]+)?', url):
                continue
            lines = self._profile_day_lines(bio, date)
            clock = f'{date.hour % 12 or 12}:{date.minute:02d}'
            if closed:
                if len(lines) != 1:
                    continue
                notice = re.fullmatch(
                    r'\d{1,2}/\d{1,2}\s+((?:(?:[1-9]|1[012]):[0-5]\d(?:AM|PM)\s+)+)'
                    r'([가-힣]{2,8})🖤\s*\(마감\)', re.sub(r'(?<=[AP]M),\s*(?=\d)', ' ', lines[0]))
                if not notice or notice[2].removesuffix('역') != region:
                    continue
                times = notice[1].split()
                if len(set(times)) == len(times) and clock + ('AM' if date.hour < 12 else 'PM') in times:
                    matches.add(url)
                continue
            # 잔여 인원 표기는 시간 대조에만 무시한다. 좌석·모집 상태로 전환하지 않는다.
            # 대기 접수도 기존 일시만 확인한다. 마감 판정 및 신규 등록에는 쓰지 않는다.
            lines = [self._without_remaining(line).removesuffix('🖤(대기만가능)') for line in lines]
            match = self._profile_clock(lines, clock, region)
            if match and match[1].upper() == ('PM' if date.hour >= 12 else 'AM'):
                matches.add(url)
        return matches

    def _schedule_events(self, post, rows):
        """공식 표의 같은 행과 프로필이 일치해야 한다. 표의 4:30만으로 오후를 추측하지 않는다."""
        bio = self._get_profile_bio()
        posted = datetime.fromisoformat(post['timestamp'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None)
        code = post['shortCode']
        out = []
        for day, clock, place, stamp, ages in rows:
            if sum(r[:3] == (day, clock, place) for r in rows) != 1:
                continue
            if not (re.fullmatch(r'\d{1,2}\.\d{1,2}', day or '') and
                    re.fullmatch(r'(?:[1-9]|1[012]):[0-5]\d', clock or '') and
                    re.fullmatch(r'[가-힣]{2,8}', place or '')):
                continue
            raw = self._parse_datetime(f'{day} {clock}', posted)
            if not raw or raw.date() < posted.date():
                continue
            region = place.removesuffix('역')
            lines = self._profile_day_lines(bio, raw)
            if stamp == '마감':
                # 일자 전체 마감 공지와 표의 마감 도장이 일치한 단일 기존 회차만.
                if sum(r[0] == day for r in rows) != 1:
                    continue
                if len(lines) != 1 or not re.fullmatch(r'\d{1,2}/\d{1,2}\s*\(마감\)', lines[0]):
                    continue
                old = [(r, datetime.fromisoformat(r['event_date'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None))
                       for r in self._poster_existing_rows if r.get('is_active') and r['event_type'] == 'dating']
                same_day = [(r, d) for r, d in old if d.date() == raw.date()]
                if len(same_day) != 1:
                    continue
                row, date = same_day[0]
                if (row.get('verified') or row['location_region'].removesuffix('역') != region
                        or date.hour % 12 != raw.hour % 12 or date.minute != raw.minute
                        or not is_within_one_month(date)):
                    continue
                out.append(dict(title=row['title'], source_url=row['source_url'], location_region=row['location_region'],
                                event_date=date, event_type='dating', posted_at=posted, _poster=True,
                                is_closed=True, _confirmed_close=True))
                continue
            match = self._profile_clock(lines, clock, region)
            if stamp != '' or not match or (match[3] and ages != '20대회차'):
                continue
            date = self._parse_datetime(match[0], posted)
            if not date or not is_within_one_month(date):
                continue
            age = {}
            if ages == '20대회차':
                age = dict(age_male='20대', age_female='20대', age_range_min=20, age_range_max=29)
            elif pair := re.fullmatch(r'여(\d\d~\d\d년생)남(\d\d~\d\d년생)', ages or ''):
                age = self._caption_birth_ages(f'남성 {pair[2]}, 여성 {pair[1]}', date.year)
            # 같은 게시물의 복수 회차를 구분한다. 기존 회차는 아래에서 원래 URL로 연결한다.
            slot = f'{date:%Y%m%d%H%M}-{region}'
            out.append(dict(title=f'{place} 로테이션 소개팅', location_region=place, location_detail=place,
                            source_url=f'https://www.instagram.com/p/{code}/#evt={slot}',
                            external_id=f'{code}-{slot}', event_date=date, event_type='dating',
                            posted_at=posted, _poster=True, _schedule=True, **age))
        if len(out) < len(rows):
            self._schedule_incomplete = True
        return out

    def _parse_posters(self, post: dict, reader: PosterOCR) -> list[dict]:
        out = []
        urls = post.get('images') or ([post['displayUrl']] if post.get('displayUrl') else [])
        for url in dict.fromkeys(urls[:8]):
            try:
                texts = reader.read(url)
                if (post.get('ownerUsername') == HANDLE and len(texts) == 2
                        and all('로테이션소개팅일정' in ''.join(t.split()) for t in texts)):
                    try:
                        rows = reader.read(url, layout='schedule')
                    except Exception:
                        self._schedule_incomplete = True
                        raise
                    if rows:
                        out.extend(self._schedule_events(post, rows))
                    else:
                        self._schedule_incomplete = True
                    continue
                original_texts = texts
                if existing := self._reconfirm_existing_poster(post, texts):
                    self.logger.info('같은 원본 기존 회차 재확인: %s %s %s',
                                     post.get('shortCode'), existing['event_date'], existing['location_region'])
                    out.append(existing)
                    continue
                a, b = (self._parse_poster_text(t, post) for t in texts)
                if not (a and b):
                    self._log_poster_signals(post, 'original', texts)
                # 서버 OCR은 날짜·역을 읽어도 작은 PM 글씨를 통째로 놓칠 수 있다.
                # 날짜가 있는 소개팅 공고도 재판독하되, 저장에는 여전히 두 결과의
                # 명시적 일시/역 일치가 필요하다. 일반 후기/날짜만으로는 확장하지 않는다.
                retry_signal = any(
                    _EN_AMPM.search(t) or (
                        _DATING.search(re.sub(r'\s+', '', t))
                        and (_MD_KOR.search(t) or _MD_SLASH.search(t))
                    ) for t in texts
                )
                normalized = not (a and b) and retry_signal
                if normalized:
                    prior = [p for p in (a, b) if p]
                    texts = reader.read(url, normalize_size=True)
                    a, b = (self._parse_poster_text(t, post) for t in texts)
                    if not (a and b):
                        self._log_poster_signals(post, 'normalized', texts)
                        # 같은 이미지의 같은 판독 방식끼리만 보완한다. 원본에서 읽은
                        # 역이 확대본에서 빠져도 psm6/psm4가 각자 명시된 일시·역을
                        # 재구성하고 서로 일치해야 한다. 다른 이미지 값은 결합하지 않는다.
                        paired = tuple(o + '\n' + n for o, n in zip(original_texts, texts))
                        a, b = (self._parse_poster_text(t, post) for t in paired)
                    if not (a and b):
                        # 사진 배경 포스터는 열/문단 인식이 일시·역을 누락한다.
                        # 원본의 자동 레이아웃/흩어진 텍스트 방식으로 각각 다시 읽는다.
                        prior.extend(p for p in (a, b) if p)
                        texts = reader.read(url, layout='poster')
                        a, b = (self._parse_poster_text(t, post) for t in texts)
                        if not (a and b):
                            self._log_poster_signals(post, 'poster', texts, modes=('3', '11'))
                    if a and any((p['event_date'], p['location_region']) != (
                        a['event_date'], a['location_region']) for p in prior):
                        continue
                # 서로 다른 레이아웃 인식 두 번의 날짜·장소가 일치해야 저장 후보다.
                if not a or not b or (a['event_date'], a['location_region']) != (b['event_date'], b['location_region']):
                    if normalized and (confirmed := self._corroborate_poster(post, original_texts)):
                        out.append(confirmed)
                    continue
                if normalized or a['price_male'] != b['price_male']:
                    a['price_male'] = a['price_female'] = None
                out.append(a)
            except Exception as exc:
                # 서명 URL/토큰/참석자 내용은 오류 로그에 출력하지 않는다.
                self.logger.warning(f"포스터 인식 스킵 {post.get('shortCode')}: {type(exc).__name__}")
        return out

    def _get_profile_bio(self) -> str:
        if hasattr(self, '_cached_profile_bio'):
            return self._cached_profile_bio
        self._cached_profile_bio = ''
        try:
            response = httpx.get(f'https://www.instagram.com/{HANDLE}/', timeout=25,
                                 follow_redirects=False)
            response.raise_for_status()
            meta = BeautifulSoup(response.text, 'html.parser').find('meta', attrs={'name': 'description'})
            text = meta.get('content', '') if meta else ''
            marker = f'(@{HANDLE}) on Instagram: "'
            if marker in text:
                self._cached_profile_bio = text.split(marker, 1)[1].rsplit('"', 1)[0]
        except Exception as exc:
            self.logger.warning('공식 프로필 대조 실패: %s HTTP=%s', type(exc).__name__,
                                getattr(getattr(exc, 'response', None), 'status_code', None))
        return self._cached_profile_bio

    def _corroborate_poster(self, post: dict, texts: tuple[str, str]) -> Optional[dict]:
        """같은 이미지의 명시된 일시/역을 공식 프로필의 완전한 공고와 교차 검증한다."""
        bio = self._get_profile_bio()
        kind = _DATING.search(re.sub(r'\s+', '', bio))
        if not kind:
            return None
        posted = datetime.fromisoformat(post['timestamp'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None)
        dates, stations = set(), set()
        for text in texts:
            stations.update(_STATION.findall(text))
            for line in text.splitlines():
                if (_MD_SLASH.search(line) or _MD_KOR.search(line)) and (
                    _EN_AMPM.search(line) or _AMPM.search(line)
                ):
                    if date := self._parse_datetime(line, posted):
                        dates.add(date)
        if len(dates) != 1 or len(stations) != 1 or not any(
            _DATING.search(re.sub(r'\s+', '', t)) for t in texts
        ):
            return None
        matches = []
        for line in bio.splitlines():
            candidate = self._parse_poster_text(kind.group() + '\n' + line, post)
            if candidate and dates == {candidate['event_date']} and stations == {
                candidate['location_region'].removesuffix('역')
            }:
                matches.append(candidate)
        if len(matches) != 1:
            return None
        candidate = matches[0]
        candidate['price_male'] = candidate['price_female'] = None
        self.logger.info('공식 프로필과 같은 이미지의 일시·역 교차 확인: %s %s %s',
                         post.get('shortCode'), candidate['event_date'], candidate['location_region'])
        return candidate

    def _log_poster_signals(self, post: dict, stage: str, texts: tuple[str, str], modes=('6', '4')):
        # 날짜/시각/역의 파싱 신호만 기록한다. 서명 URL이나 포스터 본문은 남기지 않는다.
        for mode, text in zip(modes, texts):
            self.logger.info('포스터 판독 %s %s psm=%s dates=%s clocks=%s stations=%s dating=%s',
                             post.get('shortCode'), stage, mode,
                             _MD_SLASH.findall(text)[:4], _EN_AMPM.findall(text)[:4],
                             _STATION.findall(text)[:4], bool(_DATING.search(re.sub(r'\s+', '', text))))

    def _reconfirm_owner_events(self) -> list[EventModel]:
        """공개 프로필과 기존 오너 확인 일시를 대조만 한다. 새 일정/시각을 추정하지 않는다."""
        try:
            rows = self._select_all('*', company_id=self.get_company_id(),
                                    verified=True, is_active=True)
            now = datetime.now(KST)
            rows = [r for r in rows if datetime.fromisoformat(
                r['event_date'].replace('Z', '+00:00')) >= now]
            if not rows:
                return []
            response = httpx.get(f'https://www.instagram.com/{HANDLE}/', timeout=25,
                                 follow_redirects=False)
            response.raise_for_status()
            meta = BeautifulSoup(response.text, 'html.parser').find('meta', attrs={'name': 'description'})
            text = meta.get('content', '') if meta else ''
            marker = f'(@{HANDLE}) on Instagram: "'
            if marker not in text:
                return []
            bio = text.split(marker, 1)[1].rsplit('"', 1)[0]
            events = []
            for row in rows:
                date = datetime.fromisoformat(row['event_date'].replace('Z', '+00:00')).astimezone(KST)
                if not is_within_one_month(date.replace(tzinfo=None)):
                    continue
                matching = []
                for line in bio.splitlines():
                    dates = list(_MD_SLASH.finditer(line))
                    clocks = list(_HHMM.finditer(line))
                    stations = _STATION.findall(line)
                    if len(dates) != 1 or len(clocks) != 1 or len(stations) != 1:
                        continue
                    md, clock = dates[0], clocks[0]
                    if (int(md[1]), int(md[2])) != (date.month, date.day):
                        continue
                    if stations[0] != row['location_region'].removesuffix('역'):
                        continue
                    hour, minute = int(clock[1]), int(clock[2])
                    # 명시된 오전/오후 또는 24시간제는 그대로 비교한다.
                    # 모호한 1:30의 오후 여부는 이미 verified인 해당 행에서만 가져온다.
                    if _AMPM.search(line):
                        parsed = self._parse_datetime(line, date.replace(tzinfo=None))
                        same_clock = parsed is not None and (parsed.hour, parsed.minute) == (date.hour, date.minute)
                    elif re.search(r'(?<![A-Za-z])(?:am|pm)\b', line, re.I):
                        suffix = re.search(r'(?<![A-Za-z])(am|pm)\b', line, re.I)[1].lower()
                        same_clock = 1 <= hour <= 12 and (hour % 12 + (12 if suffix == 'pm' else 0), minute) == (date.hour, date.minute)
                    else:
                        same_clock = minute == date.minute and (hour == date.hour or (1 <= hour <= 12 and hour == (date.hour % 12 or 12)))
                    if same_clock:
                        matching.append(line)
                if len(matching) == 1:
                    # 동일 회차가 여러 행이면 임의로 고르지 않는다.
                    peers = [r for r in rows if r['event_date'] == row['event_date']
                             and r.get('location_region') == row.get('location_region')]
                    if len(peers) == 1:
                        events.append(EventModel(**{**row, 'event_date': date.replace(tzinfo=None)}))
            self.logger.info(f'공식 프로필에서 오너 확인 일정 {len(events)}건 재확인 (검증 행 수정 없음)')
            return events
        except Exception as exc:
            self.logger.warning(f'공식 프로필 대조 실패: {type(exc).__name__}')
            return []

    def scrape(self) -> list[EventModel]:
        self._schedule_incomplete = False
        self.partial_reason = None
        self.__dict__.pop('_cached_profile_bio', None)
        posts = self._fetch_posts()
        self.logger.info(f'인스타 게시물 {len(posts)}건 수신')
        # 얼리버드·신청기한 판정 기준시각. 캡션의 날짜가 전부 KST 표기라 KST 로 맞춘다
        # (GitHub Actions 러너는 UTC 라 datetime.now() 를 그냥 쓰면 9시간 어긋난다).
        now = datetime.now(timezone.utc).astimezone(KST).replace(tzinfo=None)
        image_rows = self._select_all('*', company_id=self.get_company_id())
        self._poster_existing_rows = image_rows

        parsed = []
        reader = PosterOCR()
        invalid_posts = 0
        for post in posts:
            # Apify는 HTTP 200에도 error=no_items 같은 상태 항목을 반환한다.
            # 이를 게시물로 읽어 timestamp KeyError로 중단하지 않는다.
            try:
                datetime.fromisoformat(post['timestamp'].replace('Z', '+00:00'))
            except (KeyError, TypeError, ValueError, AttributeError):
                invalid_posts += 1
                continue
            if post.get('ownerUsername') not in (None, HANDLE):
                continue
            caption = self._parse_post(post, now)
            if caption and is_within_one_month(caption['event_date']):
                parsed.append(caption)
                continue
            # 최근 공지만 이미지 판독한다. 과거 후기까지 불필요하게 OCR하지 않는다.
            posted = datetime.fromisoformat(post['timestamp'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None)
            if now - timedelta(days=45) <= posted <= now:
                parsed.extend(self._parse_posters(post, reader))

        # 같은 회차를 여러 번 올린다 → (종류, 일시, 지역)이 같으면 한 회차로 본다.
        # 대표는 **가장 먼저 올린 게시물** — 재공지가 붙어도 source_url 이 안 바뀐다.
        by_key: dict[tuple, dict] = {}
        for p in parsed:
            key = (p['event_type'], p['event_date'], p['location_region'].removesuffix('역'))
            if key in by_key and by_key[key].get('_confirmed_close'):
                continue
            if (p.get('_confirmed_close') or key not in by_key or p['posted_at'] < by_key[key]['posted_at']
                or (p['source_url'] == by_key[key]['source_url']
                    and by_key[key].get('price_male') is None and p.get('price_male') is not None)):
                by_key[key] = p
        if len(parsed) != len(by_key):
            self.logger.info(f'중복 공지 {len(parsed) - len(by_key)}건 합침 → 회차 {len(by_key)}건')

        # 포스터에 없는 마감·나이·설명은 기존 값을 보존한다. 같은 회차의 재공지
        # URL이 달라도 기존 대표 주소를 유지해 중복 일정이 생기지 않도록 한다.
        events = []
        for p in by_key.values():
            p.pop('posted_at')
            caption_age_fields = p.pop('_caption_age_fields', ())
            schedule = p.pop('_schedule', False)
            confirmed_close = p.pop('_confirmed_close', False)
            if p.pop('_poster', False):
                matches = [row for row in image_rows
                           if row['source_url'] == p['source_url'] or (
                               datetime.fromisoformat(row['event_date'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None) == p['event_date']
                               and row.get('event_type', 'dating') == p['event_type']
                               and (row.get('location_region') or '').removesuffix('역') == p['location_region'].removesuffix('역'))]
                if len(matches) > 1:
                    self.logger.warning('동일 회차의 기존 행이 여러 개 — 임의 매칭하지 않고 보존')
                    continue
                if matches:
                    old = matches[0]
                    if (schedule or confirmed_close) and (old.get('verified') or not old.get('is_active')
                            or old['event_type'] != p['event_type']
                            or (old.get('location_region') or '').removesuffix('역') != p['location_region'].removesuffix('역')
                            or datetime.fromisoformat(old['event_date'].replace('Z', '+00:00')).astimezone(KST).replace(tzinfo=None) != p['event_date']):
                        continue
                    p['source_url'] = old['source_url']
                    fill_age = schedule and not any(old.get(k) for k in ('age_male', 'age_female', 'age_range_min', 'age_range_max'))
                    for field in ('external_id', 'title', 'description', 'location_detail', 'age_range_min',
                                  'age_range_max', 'age_male', 'age_female', 'is_closed'):
                        if confirmed_close and field == 'is_closed':
                            continue
                        if fill_age and field.startswith('age_') and p.get(field):
                            continue
                        if field in old and field not in caption_age_fields:
                            p[field] = old[field]
            events.append(EventModel(thumbnail_urls=[PROFILE_IMAGE], **p))

        if not events:
            events = self._reconfirm_owner_events()
        if invalid_posts:
            self.logger.warning(f'게시물이 아닌 인스타 응답 {invalid_posts}건 제외')
            if not events:
                raise RuntimeError('인스타 수집 서비스가 정상 게시물을 반환하지 않음 — 공식 프로필 대조도 불가')
        confirmed_urls = {event.source_url for event in events}
        unconfirmed = [row for row in image_rows
                       if row.get('is_active', True) and not row.get('is_closed')
                       and row['source_url'] not in confirmed_urls
                       and datetime.fromisoformat(row['event_date'].replace('Z', '+00:00'))
                           .astimezone(KST).replace(tzinfo=None) >= now]
        if self._schedule_incomplete:
            self.partial_reason = '연숲 일정표 중 공식 프로필과 교차 확인되지 않은 행 보류'
        if unconfirmed:
            self.partial_reason = (f'일부 일정만 확인됨 — {len(events)}건 처리, '
                                   f'모집 중인 기존 {len(unconfirmed)}건 미확인; 기존 일정·이미지 보존')
            matches = self.profile_time_matches(image_rows)
            count = sum(row['source_url'] in matches for row in unconfirmed)
            if count:
                self.partial_reason += f' (이 중 프로필 일시·지역 일치 {count}건, 마감·가격 미확인)'
            self.logger.info(self.partial_reason)
        self.logger.info(f'모집 공고 {len(events)}건 파싱')
        return events


def replay_existing_collection() -> dict:
    """기존 수집 결과만 재사용하며 verified·미확인 행과 모든 기존 ID를 보존한다."""
    os.environ['YEONSOOP_REUSE_LAST_RUN'] = '1'
    scraper = YeonsoopScraper()
    scraper.cleanup_skip_reason = '연숲 기존 자료 재검증: 기존 행과 이미지 정리 금지'
    save = scraper.save_events

    def guarded_save(events):
        cid = scraper.get_company_id()
        before = scraper._select_all('*', company_id=cid)
        confirmed = {e.source_url for e in events}
        result = save(events)
        after = {row['id']: row for row in scraper._select_all('*', company_id=cid)}
        for row in before:
            assert row['id'] in after, '기존 행 삭제'
            if row.get('verified') or row['source_url'] not in confirmed:
                assert after[row['id']] == row, 'verified/미확인 행 변경'
        assert result['deleted'] == 0
        print('YEONSOOP_PRESERVATION', len(before), 'existing IDs preserved; deleted=0')
        return result

    scraper.save_events = guarded_save
    return scraper.run()


def preview_existing_collection() -> list[EventModel]:
    """서버 OCR 재현용: 기존 자료를 GET으로 읽고 저장/실행 로그 없이 후보만 반환한다."""
    os.environ['YEONSOOP_REUSE_LAST_RUN'] = '1'
    return YeonsoopScraper().scrape()


def check_profile():
    """공식 공개 프로필과 DB를 직접 읽는다. 게시물 수집·OCR·저장·실행 로그 기록 없음."""
    scraper = YeonsoopScraper()
    rows = scraper._select_all(
        'event_date,location_region,source_url,is_active,is_closed,verified,event_type',
        company_id=scraper.get_company_id(), is_active=True,
        gte=('event_date', datetime.now(timezone.utc).isoformat()))
    matches = scraper.profile_time_matches(rows)
    closed = scraper.profile_closed_matches(rows)
    missing = scraper.profile_only_slots(rows)
    for date, region in missing:
        print(date.strftime('%F %R KST'), region, '프로필만 확인, 추가 공고 대조 필요')
    targets = [r for r in rows if r['event_type'] == 'dating' and not r['is_closed'] and not r['verified']]
    for row in sorted(targets, key=lambda r: r['event_date']):
        date = datetime.fromisoformat(row['event_date'].replace('Z', '+00:00')).astimezone(KST)
        print(date.strftime('%F %R KST'), row['location_region'],
              '마감 명시' if row['source_url'] in closed else
              '일시·지역 일치' if row['source_url'] in matches else '미확인')
    print(f'프로필 일시·지역 {len(matches)}/{len(targets)}건 일치, 마감 명시 {len(closed)}건, DB 저장 없음')
    return not missing and bool(targets) and len(matches | closed) == len(targets)


if __name__ == '__main__':
    import sys, json
    # 수동 검증은 기존 자료 재사용만 허용한다. 잘못된 인자가 유료 실행으로
    # 떨어지는 것을 막고, 정기 main.py 경로의 하루 2회 호출은 그대로 유지한다.
    if sys.argv[1:] == ['--check-profile']:
        raise SystemExit(0 if check_profile() else 1)
    if sys.argv[1:] == ['--preview-last-run']:
        events = preview_existing_collection()
        print('YEONSOOP_PREVIEW', json.dumps([
            {k: e.model_dump(mode='json')[k] for k in (
                'source_url', 'event_date', 'location_region', 'price_male', 'price_female')}
            for e in events
        ], ensure_ascii=False))
        raise SystemExit(0 if events else 1)
    if sys.argv[1:] != ['--reuse-last-run']:
        raise SystemExit('사용법: python -m scrapers.yeonsoop --reuse-last-run 또는 --preview-last-run 또는 --check-profile')
    result = replay_existing_collection()
    raise SystemExit(0 if result['status'] == 'success' else 1)
