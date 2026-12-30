"""이연시 (2yeonsi.com) 스크래퍼 — 광주 7:7 소개팅, Playwright"""
import re
import time
import httpx
from datetime import datetime, timedelta
from typing import Optional
from urllib.parse import urljoin, urlparse

from playwright.sync_api import sync_playwright
from bs4 import BeautifulSoup

from .base_scraper import BaseScraper
from models.event import EventModel
from utils.security import sanitize_text
from utils.date_filter import is_within_one_month

# 3/28(토) 15:00 2F（ 낮 134기 95-02년생 ）*여2자리남음
DATE_RE = re.compile(r'(\d{1,2})/(\d{1,2})[（(][월화수목금토일][）)]\s*(\d{1,2}):(\d{2})')
CLOSED_RE = re.compile(r'모집종료|양쪽마감|남자마감.*여자마감|여자마감.*남자마감')

# 가격 파싱: "남 : 7만원" / "남 : 70,000원"
PRICE_MALE_RE = re.compile(r'남\s*[:\-]\s*(\d+)\s*만원|남\s*[:\-]\s*([\d,]+)\s*원')
PRICE_FEMALE_RE = re.compile(r'여\s*[:\-]\s*(\d+)\s*만원|여\s*[:\-]\s*([\d,]+)\s*원')

# 나이대: "95-02년생", "1995~2002년생"
AGE_LABEL_RE = re.compile(r'(\d{2,4}[-~]\d{2,4}년생)')

# 잔여석: "ㅡ ㅡ N 자리 남았습니다"
SEATS_RE = re.compile(r'[ㅡ\-\s]+(\d+)\s*자리\s*남았')

# 참가자 현황: 슬래시 구분 생년 목록 (예: 97/95/95/95)
BIRTH_LIST_RE = re.compile(r'(\d{2}(?:/\d{2}){2,})')
# 직업 목록 (예: 공무원/프리랜서/대기업)
JOB_LIST_RE = re.compile(r'([가-힣]{2,6}(?:/[가-힣]{2,6}){2,})')


class TwoYeonsiScraper(BaseScraper):
    LIST_URL = 'https://2yeonsi.com/?idx=c66d7a938c66fb'
    BASE_URL = 'https://2yeonsi.com'

    # 본문에 "남 : 7만원 , 여 : 4만원"으로 정가가 명시돼 있어 그대로 기록한다.
    # 재도전가·여성 28세이하 특가는 적지 않는다 — 표준가만 보여주고 나머지는
    # 신청자가 사이트에서 확인한다(오너 확정). 플래그가 없어 저장 단계에서
    # 가격이 통째로 벗겨지고 있었다(2026-07-28 오너 지적).
    WRITES_PRICE = True
    PRESERVE_MISSING_PRICES = True
    # 나이의 정본도 이 페이지(기수별 년생)다 → None도 기록해 옛 값을 지운다.
    WRITES_AGE = True
    # 성별 모집 상태를 회차 블록에서 직접 밝힌다("✔️남 (모집마감)") → 좌석도 기록.
    WRITES_SEATS = True
    # 매 크롤마다 전체 기수를 전수 확인하므로 사라진 회차 정리 가능.
    DELETE_STALE = True

    def __init__(self):
        super().__init__('twoyeonsi')

    @classmethod
    def _official_thumbnail(cls, soup) -> list[str]:
        """공식 사이트가 대표 이미지로 지정한 로고만 사용한다."""
        image = soup.select_one('meta[property="og:image"]')
        if not image or not image.get('content', '').strip():
            return []
        url = urljoin(cls.BASE_URL, image['content'].strip())
        parsed = urlparse(url)
        if (parsed.scheme != 'https' or parsed.netloc not in ('2yeonsi.com', 'www.2yeonsi.com')
                or not parsed.path.startswith('/_files/')):
            return []
        return [url]

    @staticmethod
    def _excluded_session(label, block):
        if re.search(r'퇴근\s*후.*(?:COFFEE|DINING)', label, re.I):
            return True
        # 제목 바로 다음 안내만 본다. 마지막 회차 뒤의 다른 사전모집 안내를 섞지 않는다.
        return any('모집이 완료되면' in text and '날짜가 정해집니다' in text for text in block[:4])

    @staticmethod
    def _fee_sheet_prices(soup, label, event_date, now):
        """공식 참가비 시트의 일반/특집 금액만 읽고 재참여·나이 할인은 적용하지 않는다."""
        sheet = soup.select_one('[data-ys-fee="sheet"]')
        if not sheet:
            return None, None

        def money(text):
            m = re.fullmatch(r'(?:(\d+)만)?(?:(\d+)천)?원', text)
            if not m or not any(m.groups()):
                return None
            return int(m.group(1) or 0)*10000 + int(m.group(2) or 0)*1000

        def amount(selector):
            node = sheet.select_one(selector)
            return money(node.get_text('', strip=True)) if node else None

        male = amount('.fee-price-item.male strong')
        female = amount('.fee-price-item.female strong')
        regular_female = amount('.fee-price-item.female .ys-fee-was')
        promo = sheet.select_one('.ys-fee-promo')
        if not promo:
            return male, female
        fix = sheet.select_one('.ys-fee-fix')
        if re.fullmatch(r'(?:💗\s*)?신년 특별가', promo.get_text(' ', strip=True)):
            # 기간 미상의 "특별가"를 일반화하지 않는다. 1월 1일 시행과 정가 예외가
            # 모두 명시된 표에서 1월 회차만 읽고 직전 12월·이후 2월은 보존한다.
            rule = re.fullmatch(
                r'미니 육각형·돌싱 특집·80~90년생 사전모집은 정가\s*'
                r'\(남\s*([\d만천]+원)\s*·\s*여\s*([\d만천]+원)\)\s*1월 1일 소개팅부터 적용',
                fix.get_text(' ', strip=True) if fix else '')
            if (not rule or event_date.month != 1 or now.month not in (12, 1)
                    or not now <= event_date <= now + timedelta(days=31)
                    or not male or not female or not regular_female or female >= regular_female
                    or (male, regular_female) != (money(rule[1]), money(rule[2]))):
                return None, None
            special = re.search(r'미니\s*육각형|돌싱|80\s*[-~]\s*90년생', label)
            return male, regular_female if special else female
        if fix and re.search(r'미니\s*육각형|돌싱|80\s*[-~]\s*90년생', label):
            # 예외 문구와 현재 카드의 정가가 실제로 일치할 때만 적용한다.
            text = fix.get_text(' ', strip=True)
            pair = re.search(r'정가\s*[(（]\s*남\s*([\d만천]+원)\s*·\s*여\s*([\d만천]+원)', text)
            if pair and male is not None and regular_female is not None and (male, regular_female) == (money(pair.group(1)), money(pair.group(2))):
                return male, regular_female
            return None, None
        m = re.search(r'(\d{1,2})월\s*(\d{1,2})일까지\s*여성\s*특별가', promo.get_text(' ', strip=True))
        if not m:
            return None, None
        if now.month != int(m.group(1)):
            # 연도가 없는 월말 프로모션을 해가 바뀌었다고 다음 해 말까지 연장하지 않는다.
            return None, None
        try:
            end = datetime(now.year, int(m.group(1)), int(m.group(2)), 23, 59, 59)
        except ValueError:
            return None, None
        # 기간 밖의 가격을 원래대로 돌아간다고 추정하지 않는다.
        return (male, female) if now <= event_date <= end else (None, None)

    # 성별 섹션 헤더: "✔️남 (모집마감) *️⃣~181" / "✔️여 (모집중)"
    # ⚠️ '✔️'는 ✔ + U+FE0F(이모지 변형 문자)라 체크마크에 \s*를 붙여 매칭하면 실패한다.
    #    체크마크는 조건에서 빼고 '남/여 (모집…)' 형태만 본다.
    GENDER_HEADER_RE = re.compile(r'([남여])\s*[（(]\s*모집\s*(마감|중)\s*[）)]')
    # 잔여석: "99/00/ ㅡ ㅡ 5 자리 남았습니다."
    SEATS_LEFT_RE = re.compile(r'(\d+)\s*자리\s*남았')

    def _parse_gender_seats(self, block_lines: list[str]) -> tuple[Optional[int], Optional[int]]:
        """회차 블록에서 남/여 잔여석을 뽑는다.

        사이트가 성별마다 상태를 직접 밝히므로 추측하지 않는다.
          '(모집마감)' → 0석
          '(모집중)'   → 같은 섹션의 'N 자리 남았습니다'의 N (없으면 None=모름)
        날짜 줄의 '*여5남음'은 요약 표기라 블록에 상태가 없을 때만 쓴다.
        """
        seats: dict[str, Optional[int]] = {'남': None, '여': None}
        found: set[str] = set()
        section: Optional[str] = None

        for line in block_lines:
            m = self.GENDER_HEADER_RE.search(line)
            if m:
                section = m.group(1)
                found.add(section)
                if m.group(2) == '마감':
                    seats[section] = 0
                    section = None          # 마감이면 뒤의 잔여석 문구를 볼 필요 없음
                continue
            if section and seats[section] is None:
                s = self.SEATS_LEFT_RE.search(line)
                if s:
                    seats[section] = int(s.group(1))
                    section = None

        # 블록에 성별 상태가 아예 없으면 날짜 줄 요약('*남1여1남음')으로 보완
        if not found and block_lines:
            head = block_lines[0]
            for g in ('남', '여'):
                m = re.search(rf'{g}(\d+)\s*(?:여\d+\s*)?남음', head)
                if m:
                    seats[g] = int(m.group(1))

        return seats['남'], seats['여']

    def scrape(self) -> list[EventModel]:
        events: list[EventModel] = []
        self.partial_reason = None
        self.cleanup_skip_reason = None
        self.excluded_source_urls = set()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                context = browser.new_context(
                    ignore_https_errors=True,
                    user_agent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
                )
                page = context.new_page()
                page.goto(self.LIST_URL, timeout=20000)
                page.wait_for_load_state('domcontentloaded', timeout=10000)
                time.sleep(3)

                # 스크롤해서 전체 로드
                page.evaluate('window.scrollTo(0, document.body.scrollHeight)')
                time.sleep(2)

                # ⚠️ BeautifulSoup get_text(separator='\n')는 "7/30(목)"과 "20:00 2F（…）"를
                #    별도 엘리먼트라 다른 줄로 쪼개버려 날짜+시각 정규식이 한 줄도 못 맞춘다
                #    (2026-07-28: 이 때문에 이연시가 21일 넘게 0건이었음).
                #    inner_text는 브라우저 렌더링 기준이라 한 줄로 붙어 나온다.
                text = page.inner_text('body')
                lines = [l.strip() for l in text.split('\n') if l.strip()]
                if not any(DATE_RE.search(l) for l in lines):   # 렌더 실패 시 예전 방식으로 폴백
                    soup = BeautifulSoup(page.content(), 'html.parser')
                    lines = [l.strip() for l in soup.get_text(separator='\n', strip=True).split('\n') if l.strip()]

                now = datetime.now()
                current_year = now.year
                seen: set[str] = set()

                # 전체 텍스트에서 가격 파싱 (페이지 공통)
                full_text = '\n'.join(lines)
                price_male = self._parse_price(PRICE_MALE_RE, full_text)
                price_female = self._parse_price(PRICE_FEMALE_RE, full_text)
                fee_soup = BeautifulSoup(page.content(), 'html.parser')
                if not fee_soup.select_one('[data-ys-fee="sheet"]'):
                    # 일정 화면에는 숨겨진 참가비 시트가 없어 공식 홈의 정본을 함께 읽는다.
                    fee_response = httpx.get(self.BASE_URL, timeout=20, follow_redirects=True)
                    fee_response.raise_for_status()
                    fee_soup = BeautifulSoup(fee_response.text, 'html.parser')
                thumbnails = self._official_thumbnail(fee_soup)

                for i, line in enumerate(lines):
                    date_m = DATE_RE.search(line)
                    if not date_m:
                        continue
                    block_end = next((j for j in range(i+1, len(lines)) if DATE_RE.search(lines[j])), len(lines))
                    event_block_lines = lines[i:block_end]

                    mo, d = int(date_m.group(1)), int(date_m.group(2))
                    hour, minute = int(date_m.group(3)), int(date_m.group(4))

                    if not (1 <= mo <= 12 and 1 <= d <= 31):
                        continue

                    # ⚠️ 마감된 회차도 버리지 않는다. 아직 안 지난 일정이면 참가자가
                    #    계속 바뀌어 자리가 다시 나므로 앱에 보여주고 마감 표시만 한다
                    #    (2026-07-29 오너 지적 — 예전엔 여기서 continue로 통째로 버려
                    #     22개 회차 중 8개가 앱에서 사라졌다).
                    is_closed = bool(CLOSED_RE.search(line))

                    try:
                        event_date = datetime(current_year, mo, d, hour, minute)
                        if event_date < now:
                            event_date = datetime(current_year + 1, mo, d, hour, minute)
                        if (event_date - now).days > 365:
                            continue
                    except ValueError:
                        continue

                    if self._excluded_session(line, event_block_lines):
                        self.cleanup_skip_reason = '원본에서 확인한 친목/날짜 미확정 공고 제외'
                        self.excluded_source_urls.add(f'{self.LIST_URL}#evt={event_date:%Y%m%d%H%M}')
                        continue

                    date_key = event_date.strftime('%Y%m%d%H%M')
                    if date_key in seen:
                        continue
                    seen.add(date_key)
                    event_male, event_female = price_male, price_female
                    if event_male is None or event_female is None:
                        event_male, event_female = self._fee_sheet_prices(fee_soup, line, event_date, now)

                    # 회차/연령대 추출: 두 번째 괄호（ 낮 134기 95-02년생 ）
                    brackets = re.findall(r'[（(]([^）)]+)[）)]', line)
                    # 첫 번째는 요일(토/일 등), 두 번째가 회차 정보
                    subtitle = brackets[1].strip() if len(brackets) > 1 else (brackets[0].strip() if brackets else '')
                    if '|' in line:
                        subtitle = line.split('|', 2)[-1].strip()

                    # 나이대 라벨: 괄호 내용 또는 라인에서 직접
                    age_group_label = None
                    age_range_min = None
                    age_range_max = None
                    # 제목(line)에서 나이대 추출
                    age_label_m = AGE_LABEL_RE.search(line)
                    if age_label_m:
                        age_group_label = age_label_m.group(1)
                    elif subtitle:
                        al_m = AGE_LABEL_RE.search(subtitle)
                        if al_m:
                            age_group_label = al_m.group(1)

                    # age_group_label → age_range_min/max 변환
                    # 예: "95-02년생", "95~02년생", "1995~2002년생"
                    if age_group_label:
                        m_range = re.search(
                            r'(\d{2,4})\s*[-~]\s*(\d{2,4})',
                            age_group_label,
                        )
                        if m_range:
                            y1 = int(m_range.group(1))
                            y2 = int(m_range.group(2))
                            if y1 < 100:
                                y1 = (2000 + y1) if y1 <= 25 else (1900 + y1)
                            if y2 < 100:
                                y2 = (2000 + y2) if y2 <= 25 else (1900 + y2)
                            # 더 어린 년도(큰 숫자)가 더 낮은 나이(min).
                            # ⚠️ +1(한국나이) 금지 — 앱의 '내 나이' 필터는 만나이 기준이라
                            #    +1이면 97년생 가능한 행사가 만29세에게 안 걸린다(2026-07-28).
                            age_range_min = current_year - max(y1, y2)
                            age_range_max = current_year - min(y1, y2)

                    # 이벤트별 참가자 현황 파싱 (해당 기수 컨텍스트 블록에서)
                    # 이연시 구조: 날짜 줄 다음에 남/여 각 7명의 생년+직업이 나열됨
                    # 다음 날짜 줄까지를 하나의 블록으로 간주
                    participant_stats = self._parse_participant_stats(event_block_lines)

                    # 성별 잔여석 — 회차 블록의 성별 섹션 헤더가 정본이다.
                    #   ✔️남 (모집마감)                → 남 0석
                    #   ✔️여 (모집중) … 5 자리 남았습니다 → 여 5석
                    seats_left_male, seats_left_female = self._parse_gender_seats(event_block_lines)

                    # 앱에는 년생을 절대 표시하지 않는다(오너 규칙) → 만나이 범위로 환산해 표기
                    age_display = (
                        f'{age_range_min}~{age_range_max}'
                        if age_range_min is not None and age_range_max is not None
                        else None
                    )

                    title = sanitize_text(f'[이연시] 광주 7:7 소개팅 {subtitle}', 80)
                    source_url = f'{self.BASE_URL}/?idx=c66d7a938c66fb#evt={date_key}'

                    try:
                        events.append(EventModel(
                            title=title,
                            event_date=event_date,
                            location_region='광주',
                            location_detail='광주',
                            price_male=event_male,
                            price_female=event_female,
                            gender_ratio='7:7',
                            source_url=source_url,
                            thumbnail_urls=thumbnails,
                            theme=['일반'],
                            seats_left_male=seats_left_male,
                            seats_left_female=seats_left_female,
                            is_closed=is_closed,
                            age_group_label=age_group_label,
                            age_range_min=age_range_min,
                            age_range_max=age_range_max,
                            # 사이트는 년생으로만 쓰고(예 '91-98년생') 만나이/한국나이를
                            # 밝히지 않는다. 표준 환산(올해 − 년생)을 남녀 동일하게 적는다.
                            # 여성 '기준보다 어려도 신청 가능' 예외는 표기하지 않는다 —
                            # 표준만 적고 나머지는 신청자가 사이트에서 확인한다(오너 확정).
                            age_male=age_display,
                            age_female=age_display,
                            participant_stats=participant_stats,
                        ))
                    except Exception:
                        continue

                browser.close()
        except Exception as e:
            self.partial_reason = '이연시 원본 조회 또는 파싱 실패'
            self.logger.error(f'이연시 크롤링 실패: {e}')

        filtered = []
        for ev in events:
            if is_within_one_month(ev.event_date):
                filtered.append(ev)
            else:
                self.logger.debug(f"날짜 범위 초과 스킵 ({ev.event_date}): {ev.source_url}")
        self.logger.info(f'이연시 총 {len(filtered)}개 이벤트 (필터 전: {len(events)}개)')
        return filtered

    def _parse_price(self, pattern: re.Pattern, text: str) -> Optional[int]:
        """가격 정규식으로 파싱. 만원 단위 지원."""
        m = pattern.search(text)
        if not m:
            return None
        # 만원 단위
        if m.group(1):
            return int(m.group(1)) * 10000
        # 원 단위 (콤마 포함)
        if m.group(2):
            return int(m.group(2).replace(',', ''))
        return None

    def _parse_participant_stats(self, lines: list[str]) -> Optional[dict]:
        """
        이연시 모집현황 블록에서 기수별 참가자 현황 파싱.

        이연시 실제 형식:
          ✔️남 (모집마감) *️⃣~183     ← 남성 섹션 헤더 (키 제한 포함)
          89/90/89/93/89/89/90        ← 생년 슬래시 구분 목록
          공무원/공공기관/회사원/...   ← 직업 목록
          ✔️여 (모집중)               ← 여성 섹션 헤더
          00/97/96/96/ ㅡ ㅡ 3 자리    ← 생년 (미모집 포함)
          직장인/교사/회사원/공무원/   ← 직업

        반환: {"male": [{"generation": "89", "job": "공무원"}], "female": [...]}
        """
        male_births: list[str] = []
        male_jobs: list[str] = []
        female_births: list[str] = []
        female_jobs: list[str] = []

        # 섹션 추적: None | 'male' | 'female'
        current_section: Optional[str] = None

        for i, line in enumerate(lines):
            # 여성 섹션 헤더 (남성보다 먼저 검사하여 우선 처리)
            if '여' in line and re.search(r'✔|☑|여\s*\(모집|^여\s*(생년|년생|직업|참가|현황)', line):
                current_section = 'female'
                continue

            # 남성 섹션 헤더: "✔️남 (모집마감)", "✔️남 (모집중)", "남 생년" 등
            if '남' in line and re.search(r'✔|☑|남\s*\(모집|^남\s*(생년|년생|직업|참가|현황)', line):
                current_section = 'male'
                continue

            if current_section == 'male':
                # 생년 슬래시 목록 (2자리 숫자 연속): "89/90/89/93"
                birth_m = BIRTH_LIST_RE.search(line)
                if birth_m and not male_births:
                    raw = birth_m.group(1)
                    # 슬래시 뒤 공백/비숫자 제거 후 유효한 숫자만
                    parts = [p.strip() for p in raw.split('/') if re.match(r'^\d{2}$', p.strip())]
                    if parts:
                        male_births = parts
                    continue
                # 직업 슬래시 목록
                job_m = JOB_LIST_RE.search(line)
                if job_m and not male_jobs and male_births:
                    male_jobs = [p.strip() for p in job_m.group(1).split('/') if p.strip()]
                    continue

            elif current_section == 'female':
                birth_m = BIRTH_LIST_RE.search(line)
                if birth_m and not female_births:
                    raw = birth_m.group(1)
                    parts = [p.strip() for p in raw.split('/') if re.match(r'^\d{2}$', p.strip())]
                    if parts:
                        female_births = parts
                    continue
                job_m = JOB_LIST_RE.search(line)
                if job_m and not female_jobs and female_births:
                    female_jobs = [p.strip() for p in job_m.group(1).split('/') if p.strip()]
                    continue

        # fallback: 섹션 헤더 없이 '남'/'여' 포함 라인에서 직접 탐색
        if not male_births and not female_births:
            for line in lines:
                if '남' in line:
                    birth_m = BIRTH_LIST_RE.search(line)
                    if birth_m and not male_births:
                        parts = [p.strip() for p in birth_m.group(1).split('/') if re.match(r'^\d{2}$', p.strip())]
                        male_births = parts
                    job_m = JOB_LIST_RE.search(line)
                    if job_m and not male_jobs:
                        male_jobs = [p.strip() for p in job_m.group(1).split('/') if p.strip()]
                elif '여' in line:
                    birth_m = BIRTH_LIST_RE.search(line)
                    if birth_m and not female_births:
                        parts = [p.strip() for p in birth_m.group(1).split('/') if re.match(r'^\d{2}$', p.strip())]
                        female_births = parts
                    job_m = JOB_LIST_RE.search(line)
                    if job_m and not female_jobs:
                        female_jobs = [p.strip() for p in job_m.group(1).split('/') if p.strip()]

        if not male_births and not female_births:
            return None

        male_list = []
        for idx_b, birth in enumerate(male_births):
            entry: dict = {'generation': birth}
            if idx_b < len(male_jobs):
                entry['job'] = male_jobs[idx_b]
            male_list.append(entry)

        female_list = []
        for idx_b, birth in enumerate(female_births):
            entry = {'generation': birth}
            if idx_b < len(female_jobs):
                entry['job'] = female_jobs[idx_b]
            female_list.append(entry)

        return {
            'male': male_list,
            'female': female_list,
        }
