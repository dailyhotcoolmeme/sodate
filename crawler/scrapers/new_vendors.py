"""공식 공개 모집 페이지 전용. 로그인/신청/유료 수집을 호출하지 않는다.

목록에서 빠진 회차를 삭제하거나 마감으로 추정하지 않는다. 일부 상세를 못 읽으면
확인한 회차만 공통 저장 경로로 보내고 partial로 기록한다.
"""
import csv
import io
import json
import re
import hashlib
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from urllib.parse import urljoin
import xml.etree.ElementTree as ET

import httpx
from bs4 import BeautifulSoup

from .base_scraper import BaseScraper
from models.event import EventModel
from utils.date_filter import KST


def _text(node):
    return node.get_text(' ', strip=True) if node else ''


def _soup(html):
    return BeautifulSoup(html, 'html.parser')


def _amount(value):
    value = int(str(value).replace(',', ''))
    if not 0 <= value <= 1_000_000:
        raise ValueError('가격 범위 오류')
    return value


def _birth_year(value, year):
    value = str(value)
    number = int(value)
    return number if len(value) == 4 else (2000 + number if number <= year % 100 else 1900 + number)


def _birth_ages(value, year):
    if re.search(r'남\s*\d|여\s*\d', value):
        raise ValueError('성별 출생연도 범위 별도 확인 필요')
    match = re.search(r'(\d{2,4})\s*(?:년생)?\s*[-~]\s*(\d{2,4})\s*년생', value)
    if not match:
        raise ValueError('출생연도 범위 미확인')
    years = sorted(_birth_year(v, year) for v in match.groups())
    return year - years[1], year - years[0], years


class PublicSchedulesScraper(BaseScraper):
    WRITES_PRICE = True
    PRESERVE_MISSING_PRICES = True
    WRITES_SEATS = True
    DELETE_STALE = False

    SLUG: str
    PUBLIC_PRICE = True
    PUBLIC_AGE = True

    def __init__(self):
        super().__init__(self.SLUG)

    def _reset(self):
        # 공개 목록의 누락은 취소 증거가 아니다. refresh_soldout의 누락 자동 마감도 막는다.
        self.collection_complete = False
        self.partial_reason = None
        self.cleanup_skip_reason = '공개 목록 누락만으로 기존 일정 삭제하지 않음'
        self.now = datetime.now(KST)

    def _partial(self, reason):
        self.collection_complete = False
        self.partial_reason = '; '.join(filter(None, [self.partial_reason, reason]))[:1800]
        self.logger.warning(reason)

    def _get(self, url):
        for attempt in range(2):
            try:
                response = httpx.get(url, timeout=30, follow_redirects=True)
                response.raise_for_status()
                return response.text
            except (httpx.HTTPError, OSError):
                if attempt:
                    raise

    def _details(self, urls):
        def fetch(url):
            try:
                return url, self._get(url), None
            except Exception as error:
                return url, None, type(error).__name__
        with ThreadPoolExecutor(max_workers=3) as pool:
            for url, html, error in pool.map(fetch, urls):
                if error:
                    self._partial(f'상세 조회 실패: {url} ({error})')
                else:
                    yield url, html

    def _upcoming(self, date):
        return self.now <= date <= self.now + timedelta(days=31)

    @staticmethod
    def _image(soup, base):
        meta = soup.select_one('meta[property="og:image"]')
        return [urljoin(base, meta['content'])] if meta and meta.get('content') else []


class WoollimScraper(PublicSchedulesScraper):
    BASE = 'https://www.thewoollim.com/'

    SLUG = 'thewoollim'

    def scrape(self):
        self._reset()
        soup = _soup(self._get(self.BASE))
        # 목록에 명시된 실제 연월일로 지난 상품을 제외한다(내년으로 넘기지 않는다).
        urls = set()
        for link in soup.select('a[href]'):
            if not re.fullmatch(r'/party/\d+/', link['href']):
                continue
            date = re.search(r'(\d{4})년\s*(\d+)월\s*(\d+)일.*?(\d{2}):(\d{2})', _text(link))
            if not date:
                self._partial('어울림 목록의 일시 형식 미확인')
                continue
            if self._upcoming(datetime(*map(int, date.groups()), tzinfo=KST)):
                urls.add(urljoin(self.BASE, link['href']))
        if not soup.select('a[href*="/party/"]'):
            raise ValueError('어울림 공식 목록 없음')
        events = []
        for url, html in self._details(sorted(urls)):
            try:
                event = self.parse_detail(html, url)
                if self._upcoming(event.event_date):
                    events.append(event)
            except (ValueError, KeyError, TypeError) as error:
                self._partial(f'어울림 상세 파싱 실패: {url} ({error})')
        return events

    def parse_detail(self, html, url):
        soup = _soup(html)
        records = [json.loads(x.string or _text(x)) for x in soup.select('script[type="application/ld+json"]')]
        data = next((x for x in records if x.get('@type') == 'Event'), None)
        if not data:
            raise ValueError('어울림 행사 구조화 데이터 없음')
        date = datetime.fromisoformat(data['startDate'])
        if date.tzinfo is None:
            raise ValueError('명시적 시간대 없음')
        content = _text(soup)
        age = re.search(r'대상\s*만\s*(\d+)세\s*[~～]\s*만\s*(\d+)세', content)
        if not age:
            raise ValueError('참가 연령 없음')
        amin, amax = map(int, age.groups())
        offers = {('male' if '남성' in x['name'] else 'female'): x for x in data['offers']
                  if '남성' in x.get('name', '') or '여성' in x.get('name', '')}
        if set(offers) != {'male', 'female'}:
            raise ValueError('성별 가격 없음')
        prices = {g: _amount(x['price']) for g, x in offers.items()}
        detail = {g: {'regular': prices[g], 'regular_soldout': x.get('availability', '').endswith('SoldOut')}
                  for g, x in offers.items()}
        seats = {}
        for gender, label in [('male', '남성'), ('female', '여성')]:
            count = re.search(label + r'\s*(\d+)\s*/\s*(\d+)', content)
            if count:
                taken, capacity = map(int, count.groups())
                seats['capacity_' + gender] = capacity
                seats['seats_left_' + gender] = max(0, capacity - taken)
        address = data['location']['address']
        if not isinstance(address, str) or '성남' not in address:
            raise ValueError('어울림 지역 변경 확인 필요')
        size = re.search(r'(\d+):(\d+)\s*맞춤', content)
        size_label = f'{size[1]}:{size[2]} ' if size else ''
        return EventModel(
            external_id='woollim-' + re.search(r'/party/(\d+)', url)[1],
            title=f"[어울림] {size_label}{data['name']}", event_date=date,
            location_region='분당' if '분당' in address else '성남', location_detail=address,
            age_male=f'{amin}~{amax}', age_female=f'{amin}~{amax}',
            age_range_min=amin, age_range_max=amax,
            price_male=prices['male'], price_female=prices['female'], price_detail=detail,
            thumbnail_urls=self._image(soup, url), source_url=url,
            is_closed=all(x['regular_soldout'] for x in detail.values()) or '모집종료' in content,
            format='1:1 로테이션', **seats)


class MoraScraper(PublicSchedulesScraper):
    BASE = 'https://www.morameeting.com/'
    CATALOG = BASE + 'branch.php?service=rotation'

    SLUG = 'mora'
    PUBLIC_AGE = False  # 로그인 전 연령 조건 비공개

    def scrape(self):
        self._reset()
        soup = _soup(self._get(self.CATALOG))
        urls = {urljoin(self.BASE, a['href']) for a in soup.select('a[href*="item.php?it_id="]')
                if '로테이션' in _text(a) and '테스트' not in _text(a)}
        if not urls:
            raise ValueError('모라 로테이션 상품 목록 없음')
        events = []
        for url, html in self._details(sorted(urls)):
            try:
                events.extend(self.parse_detail(html, url))
            except (ValueError, KeyError, TypeError) as error:
                self._partial(f'모라 상세 파싱 실패: {url} ({error})')
        return events

    def parse_detail(self, html, url):
        soup = _soup(html)
        title = _text(soup.select_one('h1.title'))
        if not title or '로테이션' not in title or '테스트' in title:
            raise ValueError('실제 로테이션 상품 아님')
        region = re.sub(r'\s*로테이션\s*소개팅.*$', '', title).strip()
        if region not in {'잠실', '종로', '수원', '인천', '천안', '대전', '청주', '전주', '부산', '대구', '울산', '창원'}:
            raise ValueError('미확인 모라 지점')
        base = re.search(r'\bvar\s+BASE_PRICE\s*=\s*(\d+)\s*;', html)
        if not base:
            raise ValueError('모라 기본가 없음')
        regular = {}
        for option in soup.select('#selOption option[value]'):
            if option['value'] in ('남성', '남자', '여성', '여자') and option.get('data-add') is not None:
                g = 'male' if option['value'] in ('남성', '남자') else 'female'
                regular[g] = _amount(int(base[1]) + int(option['data-add']))
        if set(regular) != {'male', 'female'}:
            raise ValueError('모라 성별 정가 미확인')
        image = soup.select_one('.item-gallery img, .item-image img, .gallery img')
        if not image:
            image = soup.select_one('img[src*="cloudfront.net"]')
        thumbnail = [urljoin(url, image['src'])] if image and image.get('src') else self._image(soup, url)
        options = soup.select('#selSchedule option[value]')
        if not options:
            raise ValueError('모라 회차 선택 목록 없음')
        events = []
        for option in options:
            if not option.get('value'):
                continue
            label = _text(option)
            match = re.search(r'(\d{4})-(\d{2})-(\d{2})\([월화수목금토일]\)\s*/\s*(\d{2}):(\d{2})', label)
            if not match:
                self._partial(f'모라 미확인 일정: {label[:90]}')
                continue
            date = datetime(*map(int, match.groups()), tzinfo=KST)
            if not self._upcoming(date):
                continue
            detail = {g: {'regular': price} for g, price in regular.items()}
            # 할인 선택지는 공식 종료시각·성별 옵션 둘 다 확인할 때만 표시한다.
            end = int(option.get('data-eb-end', '0'))
            if self.now.timestamp() < end:
                for early in soup.select('#selOption option[data-eb="1"]'):
                    gender = {'M': 'male', 'F': 'female'}.get(early.get('data-eb-gender'))
                    if gender and early.get('data-add') is not None:
                        detail[gender]['earlybird'] = _amount(int(base[1]) + int(early['data-add']))
            sid = option['value']
            closed = option.has_attr('disabled') or bool(re.search(r'전체\s*마감|모집\s*마감', label))
            if '마감' in label and not re.search(r'남|여', label):
                closed = True
            events.append(EventModel(external_id=f'mora-{sid}', title=f'[모라] {title}',
                event_date=date, location_region=region, source_url=f'{url}#schedule={sid}',
                price_male=regular['male'], price_female=regular['female'], price_detail=detail,
                thumbnail_urls=thumbnail, format='1:1 로테이션',
                is_closed=closed))
        return events


class RotationMeetingScraper(PublicSchedulesScraper):
    BASE = 'https://rotationmeeting.com/'

    SLUG = 'rotationmeeting'
    PUBLIC_PRICE = False  # 공개 상세에 참가비 없음

    @staticmethod
    def brand_thumbnail_key(url):
        return 'thumbs/rotationmeeting-brand-square-v1-' + hashlib.sha1(url.encode()).hexdigest()[:24] + '.webp'

    @staticmethod
    def _square_brand(raw):
        # 앱 목록의 contentFit=cover에서도 승인된 가로 로고 글자가 잘리지 않게 한다.
        from PIL import Image, ImageOps
        image = Image.open(io.BytesIO(raw)).convert('RGB')
        image = ImageOps.pad(image, (900, 900), color='white')
        output = io.BytesIO()
        image.save(output, format='WEBP', quality=88)
        return output.getvalue()

    def save_events(self, events):
        # scrape()는 계속 읽기 전용이다. 공통 저장 직전에 브랜드 썸네일 한 장만 준비한다.
        if os.environ.get('R2_ENDPOINT'):
            from utils.r2_client import object_exists, upload_bytes, PUBLIC_MEDIA_BASE
            prepared = {}
            copies = []
            for event in events:
                for url in event.thumbnail_urls:
                    if url.startswith(self.BASE + 'storage/brand/og.png') and url not in prepared:
                        key = self.brand_thumbnail_key(url)
                        if object_exists(key):
                            prepared[url] = f'{PUBLIC_MEDIA_BASE}/media/{key}'
                        else:
                            response = httpx.get(url, timeout=25)
                            response.raise_for_status()
                            prepared[url] = upload_bytes(key, self._square_brand(response.content), 'image/webp')
                copies.append(event.model_copy(update={'thumbnail_urls': [prepared.get(u, u) for u in event.thumbnail_urls]}))
            events = copies
        return super().save_events(events)

    def scrape(self):
        self._reset()
        # 첫 화면은 추천 10건뿐이다. 공식 sitemap에 공개한 전체 일정으로 상세를 읽는다.
        root = ET.fromstring(self._get(self.BASE + 'sitemap.xml'))
        urls = sorted({x.text for x in root.iter() if x.tag.endswith('}loc') and x.text
                       and re.fullmatch(re.escape(self.BASE) + r'schedule/\d+', x.text)})
        if not urls:
            raise ValueError('너만길 공식 사이트맵 일정 없음')
        # 사이트맵 삭제는 행사 취소의 증거가 아니므로 누락 회차는 보존한다.
        self.collection_complete = False
        events = []
        for url, html in self._details(urls):
            try:
                event = self.parse_detail(html, url)
                if self._upcoming(event.event_date):
                    events.append(event)
            except (ValueError, KeyError, TypeError) as error:
                self._partial(f'너만길 상세 파싱 실패: {url} ({error})')
        return events

    def parse_detail(self, html, url, card_html=None):
        soup = _soup(html)
        hero = soup.select_one('.sd-hero')
        if not hero:
            raise ValueError('너만길 상세 없음')
        clock = re.search(r'(\d+)\.(\d+)\([월화수목금토일]\)\s*(\d{1,2}):(\d{2})', _text(hero.select_one('.sd-hero__meta')))
        full_date = re.search(r'\d{4}-\d{2}-\d{2}', _text(soup.select_one('.lineup-panel__date')))
        if not clock or not full_date:
            raise ValueError('너만길 명시적 연월일/시각 없음')
        date = datetime.fromisoformat(full_date[0]).replace(hour=int(clock[3]), minute=int(clock[4]), tzinfo=KST)
        if (date.month, date.day) != (int(clock[1]), int(clock[2])):
            raise ValueError('너만길 목록/상세 일시 불일치')
        title = _text(hero.select_one('h1'))
        region = _text(hero.select('.sd-hero__meta span')[-1])
        amin, amax, _ = _birth_ages(_text(hero.select_one('.sd-hero__tags')), self.now.year)
        marital = '[돌싱] ' if '[돌싱]' in _text(hero.select_one('.sd-hero__tags')) else ''
        # 가격은 비로그인 화면에서 '결제 단계에서 확인'으로 안내한다. 추정하지 않는다.
        return EventModel(external_id='rotationmeeting-' + url.rstrip('/').split('/')[-1],
            title=f'[너를 만나러 가는 길] {marital}{title}', event_date=date,
            location_region=region, location_detail=_text(hero.select_one('.sd-hero__sub')),
            age_male=f'{amin}~{amax}', age_female=f'{amin}~{amax}',
            age_range_min=amin, age_range_max=amax, thumbnail_urls=self._image(soup, url),
            source_url=url, format='1:1 로테이션',
            is_closed=bool(re.search(r'마감|취소', _text(soup.select_one('.sd-join__state')))))


class SeolremOneScraper(PublicSchedulesScraper):
    BASE = 'https://seolrem1.com/'
    BRANCHES = {'광주': 'gwangju', '대전': 'daejeon', '대구': 'daegu'}

    SLUG = 'seolrem-one'

    def scrape(self):
        self._reset()
        soup = _soup(self._get(self.BASE + 'join'))
        script = soup.select_one('script[type="module"][src]')
        if not script:
            raise ValueError('설렘한편 공식 앱 스크립트 없음')
        js = self._get(urljoin(self.BASE, script['src']))
        published = re.search(r'https://docs\.google\.com/spreadsheets/d/e/[A-Za-z0-9_-]+/pub\?output=csv', js)
        if not published:
            raise ValueError('설렘한편 공식 공개 일정표 없음')
        return self.parse_sheet(self._get(published[0]), js)

    def parse_sheet(self, content, js):
        # 공개 화면의 출생연도별 신규 가격표와 계산 기준을 읽는다. 옛 HTML 정적 안내는 쓰지 않는다.
        rule = re.search(r'return!r\|\|r<1900\|\|r>2020\?null:r>=(\d+|\de\d)\?0:r>=(\d+)\?1:2', js)
        if not rule:
            raise ValueError('설렘한편 출생연도 가격 기준 변경')
        thresholds = [int(float(v)) for v in rule.groups()]
        prices = {}
        for region, key in self.BRANCHES.items():
            pattern = (re.escape(key) + r':\{name:"[^"]+",short:"[^"]+",price:\{male:\{fresh:\[([^]]+)\],revisit:\[[^]]+\]\},female:\{fresh:\[([^]]+)\]')
            match = re.search(pattern, js)
            if not match:
                raise ValueError(f'설렘한편 {region} 가격표 변경')
            prices[region] = [[_amount(int(float(v))) for v in values.split(',')] for values in match.groups()]
            if any(len(values) != 3 for values in prices[region]):
                raise ValueError('설렘한편 가격 구간 변경')
        reader = csv.DictReader(io.StringIO(content.lstrip('\ufeff')))
        required = {'지점', '날짜', '요일', '시간', '년생', '기수명', '남자상태', '여자상태'}
        if not required.issubset(reader.fieldnames or []):
            raise ValueError('설렘한편 일정표 형식 변경')
        events, seen = [], set()
        for row in reader:
            region = row.get('지점', '').strip()
            if region not in self.BRANCHES or '상시' in row.get('날짜', ''):
                continue
            if '취소' in row.get('날짜', ''):
                continue
            try:
                event = self.parse_row(row, prices[region], thresholds)
                if event and event.source_url not in seen:
                    seen.add(event.source_url)
                    events.append(event)
            except (ValueError, KeyError, TypeError) as error:
                self._partial(f'설렘한편 회차 파싱 실패: {region} {row.get("날짜", "")} ({error})')
        return events

    def parse_row(self, row, prices, thresholds):
        match = re.fullmatch(r'(\d{1,2})/(\d{1,2})', row['날짜'].strip())
        if not match:
            raise ValueError('명시적 날짜 없음')
        month, day = map(int, match.groups())
        # 공식 앱과 동일한 월 기준 연도. 과거 날짜를 임의로 다음 해로 보내지 않는다.
        year = self.now.year + (1 if self.now.month - month > 6 else -1 if month - self.now.month > 6 else 0)
        date = datetime(year, month, day, tzinfo=KST)
        if date.date() < self.now.date() or date > self.now + timedelta(days=31):
            return None
        clock = re.match(r'^(\d{2}):(\d{2})(?:\s*~\s*\d{2}:\d{2})?$', row['시간'].strip())
        if not clock or row['요일'].strip() != '월화수목금토일'[date.weekday()]:
            raise ValueError('시각/요일 미확인')
        date = date.replace(hour=int(clock[1]), minute=int(clock[2]))
        if not self._upcoming(date):
            return None
        amin, amax, births = _birth_ages(row['년생'], self.now.year)
        # 공식 참가 조건: 여성은 해당 기수 최고 나이 이하, 남성만 양쪽 범위 제한.
        detail = {}
        for index, gender in enumerate(('male', 'female')):
            years = range(births[0], births[1] + 1) if gender == 'male' else range(births[0], self.now.year - 18 + 1)
            tiers = {0 if b >= thresholds[0] else 1 if b >= thresholds[1] else 2 for b in years}
            amounts = [prices[index][tier] for tier in tiers]
            detail[gender] = {'regular': min(amounts), 'regular_max': max(amounts)}
        # 원본 공개 화면이 쓰는 정원/잔여석 계산. 참가자 명단 자체는 저장하지 않는다.
        counts = [len([x for x in row.get(k, '').split(',') if x.strip()]) for k in ('남자신청자', '여자신청자')]
        declared = int(row.get('인원수', '') or 0)
        capacity = max(declared, *counts) if declared else (10 if max(counts) > 8 else 8)
        seats = [max(0, capacity - count) if '마감' not in row.get(k, '') else 0
                 for count, k in zip(counts, ('남자상태', '여자상태'))]
        for g, left in zip(('male', 'female'), seats):
            detail[g]['regular_soldout'] = left == 0
        region = row['지점'].strip()
        key = self.BRANCHES[region]
        name = row['기수명'].strip()
        if not name:
            raise ValueError('기수명 없음')
        if row.get('비흡연(Y/빈칸)', '').strip().upper() == 'Y' and '비흡연' not in name:
            name += ' 비흡연자특집'
        # 실제 지점 query(b) + 모집현황 route. 제목 수식어·CSV 행번호가 바뀌어도 ID 유지.
        cohort = re.search(r'(테마)?\s*(\d+)기', name)
        cohort_key = ('theme' if cohort[1] else '') + cohort[2] if cohort else 'special'
        source = f'{self.BASE}recruit?b={key}#event={key}-{cohort_key}-{date:%Y%m%d%H%M}'
        return EventModel(external_id=f'seolrem-{key}-{cohort_key}-{date:%Y%m%d%H%M}',
            title=f'[설렘한편] {region} {name} 로테이션 소개팅', event_date=date,
            location_region=region, location_detail=row.get('장소', '').strip() or None,
            age_male=f'{amin}~{amax}', age_female=f'{amax}세 이하',
            age_range_min=None, age_range_max=amax, format='1:1 로테이션',
            price_male=detail['male']['regular'], price_female=detail['female']['regular'], price_detail=detail,
            capacity_male=capacity, capacity_female=capacity,
            seats_left_male=seats[0], seats_left_female=seats[1], is_closed=seats == [0, 0],
            thumbnail_urls=[urljoin(self.BASE, {'광주':'/img/venue-3.jpg', '대전':'/img/venue-dj-1.jpg', '대구':'/img/venue-dg-1.jpg'}[region])],
            source_url=source)


NEW_VENDOR_SCRAPERS = [MoraScraper, WoollimScraper, SeolremOneScraper, RotationMeetingScraper]
NEW_VENDOR_BY_SLUG = {cls.SLUG: cls for cls in NEW_VENDOR_SCRAPERS}
