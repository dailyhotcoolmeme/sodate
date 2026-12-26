"""러브커뮤니티/Loco (lovecommunity.imweb.me) 스크래퍼 — imweb 기반, Playwright

상품 상세 페이지(/party/?idx=N)의 본문 텍스트에서 직접 파티 현황을 파싱합니다.
수원점의 누락 시각은 같은 지점의 공식 예약 달력에서 해당 날짜를 선택해 확인합니다.

참가자 현황 형식 예시:
  🍷 01월 30일(금) 19:30~22:00 수원 ❤️
  남성🙆‍♂️ | 여성🙆‍♀️
  01호 해외영업(176) | 회사원(166)
  02호 회사원(180) | 마케팅(165)
  05호 모집중 | 모집중
  08호 모집중 | 모집중
"""
import re
import time
import json as _json
from datetime import datetime
from typing import Optional

from playwright.sync_api import sync_playwright
from bs4 import BeautifulSoup

from .base_scraper import BaseScraper
from utils.list_navigation import open_listing
from models.event import EventModel
from utils.security import sanitize_text
from utils.date_filter import KST, is_within_one_month
from utils.region import resolve_region
from utils.imweb_options import gender_soldout_loco
from utils.loco_booking import suwon_times
from utils.loco_poster import read_roster_schedules


class LovecommunityLoco(BaseScraper):
    # 상품 본문에서 가격을 직접 뽑음 → DB 기록.
    # (2026-07-25 발견: 플래그 없어 base_scraper가 매번 벗겨내 admin '해야할것'행)
    WRITES_PRICE = True
    # 예약위젯(gender_soldout_loco)이 성별 전 티켓 품절 여부를 정확히 준다 → 좌석도 기록.
    # (플래그가 없어 성별 마감 정보를 받아놓고도 저장 단계에서 벗겨지고 있었다 — 2026-07-29)
    WRITES_SEATS = True

    # 사이트에서 내려간 회차를 자동 정리한다. 전체 일정을 예약위젯 옵션에서
    # 안정적으로 뽑으므로 켜도 안전하다(부분 실패는 base_scraper 가 50% 룰로 막는다).
    # 껐을 땐 지난 회차·시각이 바뀐 중복이 계속 쌓여 같은 모임이 두 번 보였다
    # (2026-07-28: 연인어때 15건·로꼬 25건을 손으로 지움).
    DELETE_STALE = True

    BASE_URL = 'https://lovecommunity.imweb.me'
    SHOP_LIST_URL = 'https://lovecommunity.imweb.me/party'

    REGION_MAP = {
        '사당': '사당', '강남': '강남', '역삼': '강남', '압구정': '강남',
        '홍대': '홍대', '마포': '홍대', '신촌': '신촌',
        '수원': '수원', '수원시청': '수원',
        '인천': '인천', '성수': '성수', '건대': '건대',
    }

    # 날짜 패턴: "01/30(금)" 또는 "1월 30일" 형태
    DATE_SLASH_RE = re.compile(r'(\d{1,2})/(\d{1,2})\s*[\(\（]?[월화수목금토일][\)\）]?')
    DATE_KO_RE = re.compile(r'(\d{1,2})월\s*(\d{1,2})일')
    # 시간 패턴: "19:30~22:00"
    TIME_RE = re.compile(r'(\d{1,2}):(\d{2})')
    PRICE_RE = re.compile(r'([\d,]+)원')

    # 참가자 현황 파싱 패턴
    # "01호 해외영업(176) | 회사원(166)"
    # "01호 해외영업(176) | 모집중❤️"
    # "01호 모집중 | 모집중"
    PARTICIPANT_LINE_RE = re.compile(
        r'^(\d{2})호\s+'
        r'(.+?)(?:\((\d{2,3})\))?\s*\|\s*'
        r'(.+?)(?:\((\d{2,3})\))?[❤️\s]*$'
    )

    def __init__(self):
        super().__init__('lovecommunity-loco')

    def scrape(self) -> list[EventModel]:
        events: list[EventModel] = []
        self.partial_reason = None
        now = datetime.now(KST).replace(tzinfo=None)
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context(
                    ignore_https_errors=True,
                    user_agent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
                               'AppleWebKit/537.36 (KHTML, like Gecko) '
                               'Chrome/121.0.0.0 Safari/537.36',
                )
                page = context.new_page()

                # 1. /party 페이지에서 상품 idx 목록 수집
                # ⚠️(2026-09-05) 여기서 networkidle 을 못 기다리면 예외가 바깥 try 로 튀어
                #    크롤이 통째로 죽고 0건이 된다(에모셔널오렌지에서 실제로 그랬다).
                #    networkidle 은 «네트워크가 조용해졌나»일 뿐 화면이 비었다는 뜻이 아니다.
                open_listing(page, self.SHOP_LIST_URL, timeout=20000, logger=self.logger)
                try:
                    page.wait_for_load_state('networkidle', timeout=10000)
                except Exception:
                    self.logger.info('Loco 목록 페이지 로딩이 느려 기다리지 않고 진행')
                time.sleep(2)

                idxs = self._collect_product_idxs(page)
                self.logger.info(f'Loco 상품 {len(idxs)}개 발견')
                if not idxs:
                    self.partial_reason = 'Loco 상품 목록 확인 실패'

                # 2. 각 상품 페이지 파싱 (/party/?idx=N 형식 사용)
                # ⚠️(2026-09-05) 상품 하나가 실패하면 조용히 빠져서 건수가 17건 → 7건으로
                #    널뛰었다(워치독이 이걸 '급락'으로 잡아 오탐 메일을 보냈다). 한 번은 다시
                #    해보고, 그래도 안 되면 몇 개를 놓쳤는지 로그에 남긴다.
                skipped: list[str] = []
                missing_schedule_details: list[tuple[str, list[tuple[int, int]]]] = []
                for idx in idxs:
                    product_url = f'{self.BASE_URL}/party/?idx={idx}'
                    try:
                        last_err = None
                        for attempt in (1, 2):
                            try:
                                page.goto(product_url, timeout=20000)
                                last_err = None
                                break
                            except Exception as e:
                                last_err = e
                                if attempt == 1:
                                    self.logger.warning(f'Loco idx={idx} 열기 실패 — 다시 시도: {e}')
                                    time.sleep(2)
                        if last_err is not None:
                            raise last_err
                        # ⚠️ networkidle 타임아웃으로 상품을 통째로 버리지 않는다. 광고·채팅
                        #    위젯이 계속 물려 있어 idx=4는 로컬에서도 매번 10초를 넘기는데,
                        #    예외가 그대로 올라가 그 상품 파싱 자체가 스킵되고 있었다.
                        try:
                            page.wait_for_load_state('networkidle', timeout=10000)
                        except Exception:
                            self.logger.debug(f'Loco idx={idx} networkidle 대기 초과(계속 진행)')
                        time.sleep(2)

                        # 현재 URL이 외부 사이트로 리디렉션됐는지 확인
                        current_url = page.url
                        if 'lovecommunity.imweb.me' not in current_url:
                            self.logger.warning(
                                f'Loco idx={idx} 외부 사이트로 리디렉션됨: {current_url}'
                            )
                            # 다시 직접 이동
                            page.goto(product_url, timeout=20000)
                            page.wait_for_load_state('domcontentloaded', timeout=10000)
                            time.sleep(1.5)

                        widget, new_events = self._read_product_with_empty_retry(
                            page, idx, product_url
                        )

                        # 예약 위젯에는 앞으로 열릴 날짜가 있는데, 상세 본문에는 날짜·시간
                        # 명단이 없으면 정확한 시작 시각을 알 수 없다. 이 경우 19:00처럼
                        # 추정해 저장하면 앱에 틀린 일정이 나가므로, 부분 결과를 성공으로
                        # 저장하지 않고 기존 일정 보존 + 워치독 실패 알림으로 넘긴다.
                        future_widget_dates: list[tuple[int, int]] = []
                        for month, day in (widget or {}):
                            try:
                                candidate = datetime(now.year, month, day)
                                if candidate.date() < now.date():
                                    candidate = datetime(now.year + 1, month, day)
                                if 0 <= (candidate.date() - now.date()).days <= 31:
                                    future_widget_dates.append((month, day))
                            except ValueError:
                                continue
                        parsed_dates = {
                            (event.event_date.month, event.event_date.day)
                            for event in new_events
                        }
                        missing_dates = [
                            date for date in future_widget_dates if date not in parsed_dates
                        ]
                        if not widget and str(idx) in ('1', '3'):
                            skipped.append(str(idx))
                        if missing_dates:
                            missing_schedule_details.append((str(idx), missing_dates))

                        events.extend(new_events)
                        self.logger.info(f'Loco idx={idx}: {len(new_events)}개 이벤트 파싱')
                    except Exception as e:
                        skipped.append(str(idx))
                        self.logger.warning(f'Loco 상품 idx={idx} 파싱 실패: {e}')

                if skipped:
                    self.partial_reason = f'Loco 상품 일부 조회 실패: idx={",".join(skipped)}'
                    self.logger.warning(
                        f'Loco 상품 {len(idxs)}개 중 {len(skipped)}개 못 가져옴 '
                        f'(idx={",".join(skipped)}) — 이만큼 일정이 빠집니다'
                    )

                if missing_schedule_details:
                    details = ', '.join(
                        f'idx={idx}({"/".join(f"{month:02d}-{day:02d}" for month, day in dates)})'
                        for idx, dates in missing_schedule_details
                    )
                    self.logger.error(
                        'Loco 예약 위젯에는 미래 일정이 있지만 상세 본문에 정확한 날짜·시간 '
                        f'정보가 없음: {details} — 확인된 회차만 저장하고 기존 일정 전부 보존'
                    )
                    self.partial_reason = f'Loco 원본 시각 미확인: {details}'

                browser.close()
        except Exception as e:
            self.partial_reason = f'Loco 원본 조회 중단: {type(e).__name__}'
            self.logger.error(f'Loco 크롤링 실패: {e}')

        # 중복 제거
        seen: set[str] = set()
        unique = [
            ev for ev in events
            if ev.source_url not in seen and not seen.add(ev.source_url)  # type: ignore
        ]
        filtered = []
        for ev in unique:
            if is_within_one_month(ev.event_date):
                filtered.append(ev)
            else:
                self.logger.debug(f"날짜 범위 초과 스킵 ({ev.event_date}): {ev.source_url}")
        self.logger.info(f'Loco 총 {len(filtered)}개 이벤트 (필터 전: {len(unique)}개)')
        return filtered

    def _read_loaded_product(self, page, idx: str) -> tuple[dict, list[EventModel]]:
        """이미 열린 상품의 예약위젯과 동적 본문을 읽는다.

        빈 DOM도 예외 없이 정상 응답처럼 보이는 imweb 특성 때문에 호출부가 0건일 때
        페이지 전체를 한 번 다시 열 수 있도록, 읽기 단계를 작게 분리했다.
        """
        # 예약위젯(load_option.cm)에서 실제 가격 조회.
        # 정적페이지 텍스트엔 진짜 가격이 없어(JS위젯 전용) 이 값이 필요하다.
        try:
            widget = gender_soldout_loco(page, idx)
        except Exception as e:
            self.logger.warning(f'Loco idx={idx} 위젯 가격 조회 실패: {e}')
            widget = {}

        # 참가자 현황은 상세 본문이 다 그려진 뒤에야 DOM에 들어온다.
        try:
            page.wait_for_function(
                r"() => /🍷\s*\d{1,2}월\s*\d{1,2}일/.test(document.body.innerText)",
                timeout=15000,
            )
        except Exception:
            # 오픈 예정 상품처럼 원래 현황이 없는 경우도 있어 호출부에서 재시도 후 판단한다.
            self.logger.warning(f'Loco idx={idx} 참가자 현황이 안 떴다 — 그대로 파싱 시도')

        soup = BeautifulSoup(page.content(), 'html.parser')
        # 실제 이미지에 적힌 일시를 기존 본문 파서에 전달한다. 다른 지점/상품과 혼합 금지.
        title = soup.find('meta', property='og:title')
        venue = re.search(r'^\[?(수원|사당)(?:\]|\s)', title.get('content', '') if title else '')
        region = venue.group(1) if venue else None
        self.logger.info('로꼬 상품 지점 대조: idx=%s region=%s', idx, region)
        if region:
            now = datetime.now(KST).replace(tzinfo=None)
            observed = set()
            schedules = read_roster_schedules(
                soup, now, self.logger, expected_dates=widget, observed=observed
            )
            for venue, dt in sorted(schedules):
                if venue != region or (dt.month, dt.day) not in widget:
                    continue
                line = soup.new_tag('p')
                line.string = f'{dt.month}월 {dt.day}일 {dt:%H:%M}'
                soup.append(line)
                self.logger.info('로꼬 명단 시각 대조 일치: %s %s', venue, dt.isoformat())
        events = self._parse_product_page(soup, idx, widget)
        if region == '수원' and str(idx) == '1' and widget and title['content'].strip() == '수원 와인 파티':
            # 명단·달력에서 시각이 충돌해 제외된 날짜도 다른 경로로 덮지 않는다.
            skip = {(dt.month, dt.day) for place, dt in observed if place == region}
            skip.update((e.event_date.month, e.event_date.day) for e in events)
            slots = suwon_times(page.context, now, widget, skip, self.logger)
            if slots:
                confirmed = {dt for place, dt in slots if place == region
                             and (dt.month, dt.day) in widget and (dt.month, dt.day) not in skip}
                for event in self._parse_product_page(soup, idx, widget, only_times=confirmed):
                    if event.event_date not in confirmed or event.location_region != region:
                        continue
                    opts = widget[event.event_date.month, event.event_date.day]
                    if not all(opts.get(k) and opts[k][0] for k in ('male', 'female')):
                        continue
                    event.seats_left_male = 0 if opts['male'][1] else None
                    event.seats_left_female = 0 if opts['female'][1] else None
                    event.is_closed = bool(opts['male'][1] and opts['female'][1])
                    events.append(event)
                    self.logger.info('로꼬 수원 예약 달력 대조 일치: %s', event.event_date)
        return widget, events

    def _read_product_with_empty_retry(
        self, page, idx: str, product_url: str
    ) -> tuple[dict, list[EventModel]]:
        """예외 없는 빈 동적 본문이면 같은 상품을 한 번만 새로 열어 재시도한다."""
        widget, events = self._read_loaded_product(page, idx)
        if events:
            return widget, events

        # 2026-09-27: Actions에서 idx=1 본문 위젯이 예외 없이 빈 채로 끝나
        # 3회 연속 5건을 통째로 놓쳤다. URL 열기 자체는 성공했으므로 기존의
        # goto 예외 재시도가 작동하지 않았다. 그래도 0건이면 추정하거나
        # 만들어내지 않고 기존의 50% 부분수집 안전판에 맡겨 DB 일정을 보존한다.
        self.logger.warning(
            f'Loco idx={idx} 0건 — 동적 본문 빈 응답 가능성, 페이지를 새로 열어 재시도'
        )
        page.goto(product_url, timeout=20000)
        try:
            page.wait_for_load_state('networkidle', timeout=10000)
        except Exception:
            self.logger.debug(f'Loco idx={idx} 재시도 networkidle 대기 초과(계속 진행)')
        time.sleep(2)
        return self._read_loaded_product(page, idx)

    def _collect_product_idxs(self, page) -> list[str]:
        """상품 목록 페이지에서 idx 수집 (party/?idx= 형식)"""
        idxs: list[str] = []
        try:
            links_data = page.eval_on_selector_all(
                'a[href*="party/?idx"], a[href*="party?idx"]',
                'els => els.map(e => e.href)',
            )
            for href in links_data:
                m = re.search(r'idx=(\d+)', href)
                if m and m.group(1) not in idxs:
                    idxs.append(m.group(1))
        except Exception as e:
            self.logger.warning(f'상품 목록 수집 실패: {e}')

        # fallback: shop_view 형식도 확인
        if not idxs:
            try:
                links_data = page.eval_on_selector_all(
                    'a[href*="shop_view"]',
                    'els => els.map(e => e.href)',
                )
                for href in links_data:
                    m = re.search(r'idx=(\d+)', href)
                    if m and m.group(1) not in idxs:
                        idxs.append(m.group(1))
            except Exception:
                pass

        return idxs

    def _parse_product_page(self, soup: BeautifulSoup, idx: str, widget: Optional[dict] = None, *, only_times=None) -> list[EventModel]:
        """
        상세 페이지 파싱.
        본문 텍스트에서 날짜별 파티 현황(참가자 목록)을 추출합니다.

        참가자 현황 블록 형식:
          🍷 01월 30일(금) 19:30~22:00 수원 ❤️    ← 날짜 헤더
          남성🙆‍♂️ | 여성🙆‍♀️                         ← 성별 헤더 (건너뜀)
          01호 해외영업(176) | 회사원(166)           ← 참가자 행
          02호 회사원(180) | 마케팅(165)
          ...
          05호 모집중 | 모집중❤️                     ← 모집중 = 잔여석
        """
        events: list[EventModel] = []
        text = soup.get_text(separator='\n', strip=True)
        now = datetime.now(KST).replace(tzinfo=None)
        current_year = now.year

        # 제목
        title_line = ''
        og_title = soup.find('meta', property='og:title')
        if og_title and og_title.get('content'):
            title_line = og_title['content'].strip()
        if not title_line:
            h1 = soup.find('h1')
            if h1:
                title_line = h1.get_text(strip=True)

        # 썸네일
        thumbnail_url = None
        og_img = soup.find('meta', property='og:image')
        if og_img and og_img.get('content'):
            thumbnail_url = og_img['content']

        # 가격 — 상품 설명 텍스트에서
        prices = []
        for m in self.PRICE_RE.finditer(text[:3000]):
            val = int(m.group(1).replace(',', ''))
            if 10000 <= val <= 200000:
                prices.append(val)
        prices = sorted(set(prices))
        price_male = prices[0] if prices else None
        price_female = prices[0] if prices else None

        # 지역 추출 (공용 해석기)
        region = resolve_region(title=title_line, body=text[:2000])

        # 나이대 파싱 — JSON-LD description 우선
        age_min, age_max, age_group_label = None, None, None

        for script in soup.find_all('script', type='application/ld+json'):
            try:
                data = _json.loads(script.string or '')
                if data.get('@type') == 'Product':
                    desc = data.get('description', '')
                    m = re.search(
                        r'모집연령\s*:\s*(\d{2,4})년생\s*[~\-～]\s*(\d{2,4})년생',
                        desc,
                    )
                    if m:
                        y1, y2 = int(m.group(1)), int(m.group(2))
                        b1 = (2000 + y1) if y1 <= 25 else (1900 + y1)
                        b2 = (2000 + y2) if y2 <= 25 else (1900 + y2)
                        age_min = current_year - max(b1, b2)
                        age_max = current_year - min(b1, b2)
                        age_group_label = f'{m.group(1)}~{m.group(2)}년생'
                        break
            except Exception:
                pass

        # fallback: 텍스트에서 "🍷모집연령: 90년생 ~ 02년생" 패턴
        if age_min is None:
            age_m = re.search(
                r'모집연령\s*:\s*(\d{2,4})년생\s*[~\-～]\s*(\d{2,4})년생',
                text,
            )
            if age_m:
                y1 = int(age_m.group(1))
                y2 = int(age_m.group(2))
                b1 = (2000 + y1) if y1 <= 25 else (1900 + y1)
                b2 = (2000 + y2) if y2 <= 25 else (1900 + y2)
                age_min = current_year - max(b1, b2)
                age_max = current_year - min(b1, b2)
                age_group_label = f'{age_m.group(1)}~{age_m.group(2)}년생'

        # fallback2: "90년생~02년생" 텍스트
        if age_min is None:
            age_m = re.search(
                r'(\d{2,4})년생\s*[~\-～]\s*(\d{2,4})년생',
                text,
            )
            if age_m:
                y1, y2 = int(age_m.group(1)), int(age_m.group(2))
                b1 = (2000 + y1) if y1 <= 25 else (1900 + y1)
                b2 = (2000 + y2) if y2 <= 25 else (1900 + y2)
                age_min = current_year - max(b1, b2)
                age_max = current_year - min(b1, b2)
                age_group_label = f'{age_m.group(1)}~{age_m.group(2)}년생'

        # fallback3: "N세~N세" 직접 나이 표시
        if age_min is None:
            age_se_m = re.search(r'(\d{2})\s*세?\s*[~\-]\s*(\d{2})\s*세', text[:2000])
            if age_se_m:
                a1, a2 = int(age_se_m.group(1)), int(age_se_m.group(2))
                if 20 <= a1 <= 60 and 20 <= a2 <= 60:
                    age_min, age_max = min(a1, a2), max(a1, a2)

        # ──────────────────────────────────────────────────────────────
        # 날짜별 참가자 현황 블록 파싱
        # 형식:
        #   🍷 01월 30일(금) 19:30~22:00 수원 ❤️
        #   남성🙆‍♂️ | 여성🙆‍♀️
        #   01호 해외영업(176) | 회사원(166)
        #   ...
        #   05호 모집중 | 모집중❤️
        # ──────────────────────────────────────────────────────────────
        # 날짜 헤더 패턴: 🍷 + 날짜 + 시간
        DATE_HEADER_RE = re.compile(
            r'🍷\s*(\d{1,2})월\s*(\d{1,2})일.*?(\d{1,2}):(\d{2})'
        )
        # 참가자 행 패턴: "NN호 직업명(키) | 직업명(키)"
        # 모집중, 확인중❤️ 등도 허용
        SLOT_LINE_RE = re.compile(
            r'^(\d{2})호\s+'
            r'([\w가-힣\s\(\)]+?)(?:\((\d{2,3})\))?\s*\|\s*'
            r'([\w가-힣\s\(\)]+?)(?:\((\d{2,3})\))?'
            r'[❤️🙆‍♂️🙆‍♀️\s]*$'
        )

        if only_times is not None:
            text = '\n'.join(f'{dt.month}월 {dt.day}일 {dt:%H:%M}' for dt in sorted(only_times))
        lines = text.split('\n')
        seen_dates: set[str] = set()

        i = 0
        while i < len(lines):
            line = lines[i].strip()

            # 날짜 헤더 검출
            dh_m = DATE_HEADER_RE.search(line)
            if dh_m:
                mo = int(dh_m.group(1))
                d = int(dh_m.group(2))
                hour = int(dh_m.group(3))
                minute = int(dh_m.group(4))

                if hour < 10:
                    i += 1
                    continue  # 오전/오후가 불명확한 시각을 19시로 바꾸지 않는다

                try:
                    event_date = datetime(current_year, mo, d, hour, minute)
                    if event_date < now:
                        event_date = datetime(current_year + 1, mo, d, hour, minute)
                    if (event_date - now).days > 365:
                        i += 1
                        continue
                except ValueError:
                    i += 1
                    continue

                # 이 날짜 헤더 다음 라인에서 참가자 현황 수집
                male_participants = []
                female_participants = []
                i += 1  # 날짜 헤더 다음으로 이동

                while i < len(lines):
                    slot_line = lines[i].strip()

                    # 빈 줄이 2회 연속이거나 다음 날짜 헤더가 나오면 블록 종료
                    if DATE_HEADER_RE.search(slot_line):
                        break
                    if not slot_line:
                        i += 1
                        continue

                    # 성별 헤더 줄 건너뜀: "남성🙆‍♂️ | 여성🙆‍♀️"
                    if '남성' in slot_line and '여성' in slot_line:
                        i += 1
                        continue

                    # "XX호 ..." 형태 파싱
                    slot_m = re.match(
                        r'^(\d{2})호\s+(.+?)\s*\|\s*(.+)$',
                        slot_line
                    )
                    if slot_m:
                        slot_num = int(slot_m.group(1))
                        male_raw = slot_m.group(2).strip()
                        female_raw = slot_m.group(3).strip()

                        male_entry = self._parse_participant(male_raw)
                        female_entry = self._parse_participant(female_raw)

                        if male_entry is not None:
                            male_participants.append(male_entry)
                        if female_entry is not None:
                            female_participants.append(female_entry)

                        i += 1
                        continue

                    # 참가자 블록과 무관한 줄이 나오면 블록 종료
                    # (Loco History, separator 등)
                    if any(kw in slot_line for kw in [
                        'LOCO History', '커플 매칭', '모집인원', '모집연령',
                        '장소', '성비', '사당점', '로꼬 인스타', '실제 커플',
                    ]):
                        break

                    i += 1

                # 잔여석 계산: 모집중 항목 수
                seats_left_male = sum(
                    1 for p in male_participants if p.get('job') == '모집중'
                )
                seats_left_female = sum(
                    1 for p in female_participants if p.get('job') == '모집중'
                )

                # participant_stats 구성 (모집중 제외한 실제 참가자만)
                confirmed_male = [p for p in male_participants if p.get('job') != '모집중']
                confirmed_female = [p for p in female_participants if p.get('job') != '모집중']

                participant_stats: Optional[dict] = None
                if confirmed_male or confirmed_female or seats_left_male > 0 or seats_left_female > 0:
                    participant_stats = {
                        'male': confirmed_male,
                        'female': confirmed_female,
                        'seats_left_male': seats_left_male,
                        'seats_left_female': seats_left_female,
                    }

                date_key = f'{idx}_{event_date.strftime("%Y%m%d%H%M")}'
                if date_key in seen_dates:
                    continue
                seen_dates.add(date_key)

                # 테마
                theme = ['와인']
                if '커피' in title_line:
                    theme = ['커피']

                source_url = (
                    f'{self.BASE_URL}/party/?idx={idx}'
                    f'#evt={event_date.strftime("%Y%m%d%H%M")}'
                )
                title = sanitize_text(f'[로꼬] {title_line}', 80) or '[로꼬] 와인파티'

                # 예약위젯 가격이 있으면 정본으로 override(정적텍스트엔 진짜가격 없음)
                ev_price_male, ev_price_female = price_male, price_female
                wgd = (widget or {}).get((mo, d))
                w_male = w_female = None
                if wgd:
                    w_male, w_female = wgd.get('male'), wgd.get('female')
                    if w_male:
                        ev_price_male = w_male[0]
                    if w_female:
                        ev_price_female = w_female[0]

                # 성별 마감은 예약위젯이 정본(성별 전 티켓 품절 = 마감).
                # ⚠️ 위젯이 없을 때만 참가자 목록의 '모집중' 개수로 대체한다. 그 개수가
                #    0이라고 마감으로 단정하지 않는다(목록에 모집중 행이 안 뜰 수도 있음).
                #    예전엔 '0이면 None'이라 위젯이 마감이라고 알려줘도 앱엔 표시가 없었다.
                ev_seats_male = 0 if (w_male and w_male[1]) else (seats_left_male or None)
                ev_seats_female = 0 if (w_female and w_female[1]) else (seats_left_female or None)
                ev_closed = bool(w_male and w_male[1] and w_female and w_female[1])

                try:
                    events.append(EventModel(
                        title=title,
                        event_date=event_date,
                        location_region=region,
                        location_detail=None,
                        price_male=ev_price_male,
                        price_female=ev_price_female,
                        gender_ratio=None,
                        source_url=source_url,
                        thumbnail_urls=[thumbnail_url] if thumbnail_url else [],
                        theme=theme,
                        age_range_min=age_min,
                        age_range_max=age_max,
                        age_group_label=age_group_label,
                        age_male=(f'{age_min}~{age_max}' if age_min is not None and age_max is not None else None),
                        age_female=(f'{age_min}~{age_max}' if age_min is not None and age_max is not None else None),
                        seats_left_male=ev_seats_male,
                        seats_left_female=ev_seats_female,
                        is_closed=ev_closed,
                        participant_stats=participant_stats,
                    ))
                except Exception as e:
                    self.logger.warning(f'EventModel 생성 실패: {e}')
                    continue
            else:
                i += 1

        # 날짜 블록이 없는 경우 (사당 등) — 기존 방식 fallback
        if not events:
            events = self._parse_product_page_fallback(
                soup, idx, title_line, thumbnail_url, region,
                age_min, age_max, age_group_label, price_male, price_female,
                text, current_year, now, widget,
            )

        # 예약 옵션의 날짜에는 시작 시각이 없다. 요일별 고정 시각으로
        # 회차를 만들지 않는다. 누락 회차는 scrape의 대조가 감지해 기존 자료를 보존한다.
        return events

    def _parse_participant(self, raw: str) -> Optional[dict]:
        """
        참가자 원시 문자열 파싱.
        "해외영업(176)" → {"job": "해외영업", "height": 176}
        "모집중❤️"     → {"job": "모집중"}
        "확인중❤️"     → None (확인중은 특수 상태)
        """
        # 이모지 및 앞뒤 공백 제거
        raw = re.sub(r'[❤️🙆‍♂️🙆‍♀️💕\s]+', ' ', raw).strip()
        raw = re.sub(r'\s+', ' ', raw).strip()

        if not raw or raw in ('', '-'):
            return None

        # 모집중
        if '모집중' in raw:
            return {'job': '모집중'}

        # 확인중 → None (아직 미정)
        if '확인중' in raw:
            return None

        # 직업명(키) 형태
        height_m = re.search(r'\((\d{2,3})\)', raw)
        if height_m:
            height = int(height_m.group(1))
            job = raw[:height_m.start()].strip()
            if job:
                return {'job': job, 'height': height}

        # 키 없이 직업명만
        if raw:
            return {'job': raw}

        return None

    def _parse_product_page_fallback(
        self,
        soup: BeautifulSoup,
        idx: str,
        title_line: str,
        thumbnail_url: Optional[str],
        region: str,
        age_min: Optional[int],
        age_max: Optional[int],
        age_group_label: Optional[str],
        price_male: Optional[int],
        price_female: Optional[int],
        text: str,
        current_year: int,
        now: datetime,
        widget: Optional[dict] = None,
    ) -> list[EventModel]:
        """
        날짜별 참가자 현황 블록이 없는 경우의 fallback 파싱.
        날짜 패턴만 찾아 기본 이벤트를 생성합니다.
        """
        widget = widget or {}
        events: list[EventModel] = []
        seen_dates: set[str] = set()

        for line in text.split('\n'):
            line = line.strip()
            if not line:
                continue
            if line.startswith('[옵션]'):
                continue

            mo, d = None, None

            slash_m = self.DATE_SLASH_RE.search(line)
            if slash_m:
                mo = int(slash_m.group(1))
                d = int(slash_m.group(2))

            if mo is None:
                ko_m = self.DATE_KO_RE.search(line)
                if ko_m:
                    mo = int(ko_m.group(1))
                    d = int(ko_m.group(2))

            if mo is None or not (1 <= mo <= 12 and 1 <= d <= 31):
                continue

            time_m = self.TIME_RE.search(line)
            if not time_m:
                continue  # 날짜만으로는 시작 시각을 확정할 수 없다
            hour = int(time_m.group(1))
            minute = int(time_m.group(2))
            if hour < 10:
                continue  # 오전/오후를 추정하지 않는다

            try:
                event_date = datetime(current_year, mo, d, hour, minute)
                if event_date < now:
                    event_date = datetime(current_year + 1, mo, d, hour, minute)
                if (event_date - now).days > 365:
                    continue
            except ValueError:
                continue

            date_key = f'{idx}_{event_date.strftime("%Y%m%d%H%M")}'
            if date_key in seen_dates:
                continue
            seen_dates.add(date_key)

            theme = ['와인']
            if '커피' in title_line or '커피' in line:
                theme = ['커피']

            source_url = (
                f'{self.BASE_URL}/party/?idx={idx}'
                f'#evt={event_date.strftime("%Y%m%d%H%M")}'
            )
            title = sanitize_text(f'[로꼬] {title_line}', 80) or '[로꼬] 와인파티'

            # 예약위젯 가격이 있으면 정본으로 override(정적텍스트엔 진짜가격 없음)
            ev_price_male, ev_price_female = price_male, price_female
            wgd = (widget or {}).get((mo, d))
            if wgd:
                if wgd.get('male'):
                    ev_price_male = wgd['male'][0]
                if wgd.get('female'):
                    ev_price_female = wgd['female'][0]

            try:
                events.append(EventModel(
                    title=title,
                    event_date=event_date,
                    location_region=region,
                    location_detail=None,
                    price_male=ev_price_male,
                    price_female=ev_price_female,
                    gender_ratio=None,
                    source_url=source_url,
                    thumbnail_urls=[thumbnail_url] if thumbnail_url else [],
                    theme=theme,
                    age_range_min=age_min,
                    age_range_max=age_max,
                    age_group_label=age_group_label,
                    age_male=(f'{age_min}~{age_max}' if age_min is not None and age_max is not None else None),
                    age_female=(f'{age_min}~{age_max}' if age_min is not None and age_max is not None else None),
                    seats_left_male=None,
                    seats_left_female=None,
                    participant_stats=None,
                ))
            except Exception:
                continue

        return events
