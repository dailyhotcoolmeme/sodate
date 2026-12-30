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
                response = httpx.get(url, timeout=30, follow_redirects=True, headers=getattr(self, 'HEADERS', None))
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
        self.empty_source_confirmed = False
        soup = _soup(self._get(self.BASE))
        # 목록에 명시된 실제 연월일로 지난 상품을 제외한다(내년으로 넘기지 않는다).
        urls = set()
        short_dates = {}
        links = soup.select('a[href*="/party/"]')
        listed = []
        for link in links:
            if not re.fullmatch(r'/party/\d+/', link['href']):
                self._partial('어울림 신청 링크 형식 미확인')
                continue
            url = urljoin(self.BASE, link['href'])
            # 개편 목록은 연도를 생략한다. 같은 상세의 Event.startDate로만 연도를 확인한다.
            short = re.match(r'(\d{1,2})월\s*(\d{1,2})일\s*\(([월화수목금토일])\)\s*'
                             r'(\d{2}):(\d{2})\s*·.*?만\s*(\d+)~(\d+)세\s*싱글', _text(link))
            if short:
                short_dates[url] = short.groups()
                urls.add(url)
                continue
            date = re.search(r'(\d{4})년\s*(\d+)월\s*(\d+)일.*?(\d{2}):(\d{2})', _text(link))
            if not date:
                self._partial('어울림 목록의 일시 형식 미확인')
                continue
            start = datetime(*map(int, date.groups()), tzinfo=KST)
            listed.append(start)
            if self._upcoming(start):
                urls.add(url)
        if not links:
            raise ValueError('어울림 공식 목록 없음')
        # 실제 신청 목록 전체가 과거 회차일 때만 모집 공백으로 구분한다.
        # 미래 일정이 DB에 남아 있으면 BaseScraper가 여전히 실패로 처리한다.
        heading = soup.select_one('#apply h2')
        self.empty_source_confirmed = bool(
            heading and _text(heading) == '파티 신청' and not self.partial_reason
            and len(listed) == len(links) == len(soup.select('#apply a[href]'))
            and not soup.select_one('a[rel="next"]') and max(listed) < self.now
        )
        events = []
        for url, html in self._details(sorted(urls)):
            try:
                event = self.parse_detail(html, url)
                if url in short_dates:
                    month, day, weekday, hour, minute, low, high = short_dates[url]
                    expected = _local_date(event.event_date.year, month, day, weekday, hour, minute)
                    if event.event_date != expected or (int(low), int(high)) != (
                            event.age_range_min, event.age_range_max):
                        raise ValueError('목록과 상세 일시·연령 불일치')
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
            age = re.search(r'만\s*(\d+)~(\d+)세\s*싱글', content)
            original = re.search(r'대상\s*만\s*(\d+)세\s*[~～]\s*만\s*(\d+)세', data.get('description') or '')
            if not age or not original or age.groups() != original.groups():
                raise ValueError('참가 연령 누락 또는 불일치')
            if data.get('url') not in (url, url.replace('https://www.', 'https://')):
                raise ValueError('상세 주소 불일치')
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
        detail = re.compile(re.escape(self.BASE) + r'schedule/\d+')
        try:
            root = ET.fromstring(self._get(self.BASE + 'sitemap.xml'))
            urls = sorted({x.text for x in root.iter() if x.tag.rsplit('}', 1)[-1] == 'loc'
                           and x.text and detail.fullmatch(x.text)})
        except (httpx.HTTPError, OSError, ET.ParseError) as exc:
            self.logger.warning('너만길 사이트맵 조회 실패: %s', exc)
            urls = []
        if not urls:
            # 공식 목록의 첫 화면은 전체 일정이 아니다. 목록 배지 대신 연결된 상세의
            # 실제 참여 상태만 사용하며, 양쪽 모두 실패하면 정상 수집으로 기록하지 않는다.
            self._partial('너만길 사이트맵 미확인 — 공식 일정 목록의 공개 링크만 재확인')
            listing = _soup(self._get(self.BASE + 'schedule'))
            urls = sorted({url for a in listing.select('a[href]')
                           if detail.fullmatch(url := urljoin(self.BASE, a['href']))})
            if not urls:
                raise ValueError('너만길 사이트맵과 공개 일정 목록에서 상세 링크 확인 불가')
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
        state = ''.join(_text(soup.select_one('.sd-join__state')).split())
        if state not in {'모집중', '마감임박', '출발확정', '마감', '취소'}:
            raise ValueError('너만길 참여 상태 확인 필요')
        # 가격은 비로그인 화면에서 '결제 단계에서 확인'으로 안내한다. 추정하지 않는다.
        return EventModel(external_id='rotationmeeting-' + url.rstrip('/').split('/')[-1],
            title=f'[너를 만나러 가는 길] {marital}{title}', event_date=date,
            location_region=region, location_detail=_text(hero.select_one('.sd-hero__sub')),
            age_male=f'{amin}~{amax}', age_female=f'{amin}~{amax}',
            age_range_min=amin, age_range_max=amax, thumbnail_urls=self._image(soup, url),
            source_url=url, format='1:1 로테이션',
            is_closed=state in {'마감', '취소'})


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


def _local_date(year, month, day, weekday, hour, minute):
    date = datetime(int(year), int(month), int(day), int(hour), int(minute), tzinfo=KST)
    if '월화수목금토일'[date.weekday()] != weekday:
        raise ValueError('날짜와 요일 불일치')
    return date


def _numeric_ages(label, year):
    match = re.fullmatch(r'(\d{2,4})\s*[-~]\s*(\d{2,4})(?:년생)?', label)
    if not match:
        raise ValueError('출생연도 범위 확인 필요')
    low, high, _ = _birth_ages(f'{match[1]}~{match[2]}년생', year)
    if not 18 <= low <= high <= 65:
        raise ValueError('공개 연령 범위 확인 필요')
    return f'{low}~{high}'


def _left(value):
    if type(value) is not int or value < 0:
        raise ValueError('잔여석 확인 필요')
    return value


class DearMeloScraper(PublicSchedulesScraper):
    SLUG = 'dearmelo'
    BASE = 'https://event.roso.kr'
    INFO = 'https://backend.roso.kr/api/public/sessions/'

    def scrape(self):
        self._reset()
        # 실제로 공개된 신청 버튼만 사용. 내부 status와 무관하게 신청서의 accepting을 확인한다.
        listing = _soup(self._get(self.BASE + '/amomeet'))
        urls = {}
        for a in listing.select('a[href^="/apply?s="]'):
            match = re.fullmatch(r'/apply\?s=([a-f0-9]{48})', a['href'])
            if not match:
                self._partial('공식 신청 주소 형식 변경')
                continue
            urls[self.INFO + match[1] + '/apply-info'] = (self.BASE + a['href'], _text(a))
        if not urls:
            raise ValueError('디어멜로 공개 신청 링크 없음')
        events = []
        for url, raw in self._details(urls):
            try:
                event = self.parse_detail(json.loads(raw), *urls[url])
                if event is not None:
                    events.append(event)
            except (KeyError, TypeError, ValueError, AttributeError) as error:
                self._partial(f'디어멜로 공개 정보 확인 필요 ({error})')
        return events

    def parse_detail(self, payload, link, listing):
        item = payload['data']
        if not payload['success'] or item['share_slug'] != 'amomeet' or type(item['accepting']) is not bool:
            raise ValueError('업체 또는 신청 상태 불일치')
        stamp = datetime.fromisoformat(item['starts_at'])
        if stamp.tzinfo is None:
            raise ValueError('시간대 미표기')
        date = stamp.astimezone(KST)
        name = item['name'].strip()
        if name not in listing or date.strftime('%H:%M') not in listing or f'{date.month}월 {date.day}일' not in listing:
            raise ValueError('목록과 신청서 일시 또는 제목 불일치')
        # 범위 밖 사전 공고도 목록과 신청서 일시는 대조하되 미공개 상세는 요구하지 않는다.
        if not self._upcoming(date):
            return None
        city = re.match(r'(부산|창원|진주)', name)
        if not city or not item['location'].strip():
            raise ValueError('지점 확인 필요')
        intro = '\n'.join(x['value'] for x in item['signup_intro'] if x['type'] == 'text')
        times = re.findall(r'(?m)^[> \t-]*시간 *: *(오전|오후) *(\d+)시 *(?:(\d+)분)? *$', intro)
        if len(times) != 1:
            raise ValueError('안내문 시작 시각 확인 필요')
        period, hh, mm = times[0]
        if not 1 <= int(hh) <= 12 or (int(hh) % 12 + (12 if period == '오후' else 0), int(mm or 0)) != (date.hour, date.minute):
            raise ValueError(f'{name} {date:%m/%d %H:%M}와 안내문 {period} {hh}시 {mm or 0}분 불일치')
        prices = {}
        for key, label in [('male', '남성'), ('female', '여성')]:
            matches = re.findall(r'(?m)^[> \t]*' + label + r' *: *(?:[\d,]+원 *→ *)?([\d,]+)원 *(?:\(오픈가\))? *$', intro)
            if len(matches) != 1:
                raise ValueError('성별 정가/판매가 재확인 필요')
            prices[key] = _amount(matches[0])
        photo = item['header_image_url']
        if not photo.startswith('https://zjgpcbcwlbpclbcaxrwt.supabase.co/storage/v1/object/public/session-images/'):
            raise ValueError('신청서 대표 사진 확인 필요')
        female = item['female_age_label']
        return EventModel(title=f'[디어멜로] {name} 로테이션 소개팅', event_date=date,
            location_region=city[1], location_detail=item['location'], source_url=link, thumbnail_urls=[photo],
            age_male=_numeric_ages(item['male_age_label'], self.now.year),
            age_female='제한 없음' if female == '연령 무관' else _numeric_ages(female, self.now.year),
            price_male=prices['male'], price_female=prices['female'],
            seats_left_male=_left(item['male_seats_left']), seats_left_female=_left(item['female_seats_left']),
            is_closed=not item['accepting'])


class EumSalonScraper(PublicSchedulesScraper):
    SLUG = 'eumsalon'
    BASE = 'https://litt.ly/eumsalon'
    COVERAGE_NOTE = '참가비는 신청서 확인 필요'
    PUBLIC_PRICE = False

    def scrape(self):
        self._reset()
        doc = _soup(self._get(self.BASE))
        images = self._image(doc, self.BASE)
        if not images or not images[0].startswith('https://cdn.litt.ly/') or '이음살롱' not in _text(doc):
            raise ValueError('이음살롱 공식 프로필 확인 필요')
        events = {}
        for a in doc.select('a[href^="https://naver.me/"]'):
            # 재참여·다득표자 초대·오픈요청은 일반 회차가 아니다.
            if not re.fullmatch(r'[\W_]*\d{1,2}월[\W_]*', _text(a.find_previous('h2'))):
                continue
            line = ' '.join(_text(a).split())
            try:
                event = self.parse_line(line, a['href'], images)
                if event and self._upcoming(event.event_date):
                    events[event.source_url] = event
            except ValueError as error:
                self._partial(f'이음살롱 {line[:28]} ({error})')
        return list(events.values())

    def parse_line(self, line, link, images):
        match = re.search(r'\[가산\] *(\d+)월 *(\d+)일 *([월화수목금토일]) *'
                          r'\((오전|오후) *(\d+)시 *(?:(\d+)분)?\) *(\d{2}~\d{2}년생)', line)
        if not match or not 1 <= int(match[5]) <= 12:
            raise ValueError('일시 또는 참가 조건 변경')
        month, day, weekday, ampm, hh, mm, age = match.groups()
        year = self.now.year + (self.now.month == 12 and int(month) == 1)
        if self.now.month == 1 and int(month) == 12:
            return None
        date = _local_date(year, month, day, weekday, int(hh) % 12 + (12 if ampm == '오후' else 0), mm or 0)
        ages = _numeric_ages(age, self.now.year)
        low, high = map(int, ages.split('~'))
        # 대기/마감임박은 마감으로 세지 않으며 남은 인원은 추정하지 않는다.
        statuses = re.search(r'남성\s*([^,]+),\s*여성\s*(.+)$', line)
        if not statuses:
            raise ValueError('신청 상태 확인 필요')
        labels = tuple(x.strip() for x in statuses.groups())
        seats = []
        for label in labels:
            remaining = re.fullmatch(r'(\d+)\s*자리', label)
            if remaining:
                seats.append(int(remaining[1]))
            elif label in ('대기가능', '임시대기', '모집중', '마감임박', '마감'):
                seats.append(0 if label == '마감' else None)
            else:
                raise ValueError('신청 상태 확인 필요')
        waits = [f'{gender} {label}' for gender, label in zip(('남성', '여성'), labels) if '대기' in label]
        suffix = ' · ' + ', '.join(waits) if waits else ''
        return EventModel(title=f'[이음살롱] 가산 크리스천 로테이션 소개팅 · {ages}세{suffix}',
            age_range_min=low, age_range_max=high,
            event_date=date, source_url=link, location_region='가산', thumbnail_urls=images,
            age_male=ages, age_female=ages, seats_left_male=seats[0],
            seats_left_female=seats[1],
            is_closed=seats == [0, 0])


class DaehakRotationScraper(PublicSchedulesScraper):
    SLUG = 'daehakrotation'
    BASE = 'https://daehakrotation.kr'
    # 지점, 프로그램별 자체 제작 안내 카드. 업체 공간 사진은 재사용하지 않는다.
    CARDS = {
        ('강남', 'basic'): 'https://sodate-admin.pages.dev/media/detail/daehakrotation/34239680-5740-4707-a81a-d2646cf68ae6/8cf9fc20-e58f-4ee4-a09f-618f153f4c89.webp',
        ('강남', 'premium'): 'https://sodate-admin.pages.dev/media/detail/daehakrotation/3e3b95c5-5bb7-4557-ba7a-1add35a4ef99/ccc95abf-764e-4934-946f-18d3866c78c3.webp',
        ('홍대', 'basic'): 'https://sodate-admin.pages.dev/media/detail/daehakrotation/cec72a0d-ec79-4698-8981-caa0e684fce8/f9a969f5-24e2-4f06-8586-bbb784061ca6.webp',
        ('홍대', 'premium'): 'https://sodate-admin.pages.dev/media/detail/daehakrotation/4dc621e1-bbe2-4734-aec3-9fe00e45689e/33de2e4d-ce7f-4293-aa3b-c29f5626d21b.webp',
    }

    def scrape(self):
        self._reset()
        # 랜딩 페이지의 최초 HTML에는 오래된 회차가 남는다. 달력과 신청서가 불러오는 원본 사용.
        doc = _soup(self._get(self.BASE + '/'))
        body = ' '.join(_text(doc).split())
        age = re.search(r'(\d{4}~\d{4}년생)이 대상입니다', body)
        if not age:
            raise ValueError('대학로 연령·가격표 변경')
        ages = _numeric_ages(age[1], self.now.year)
        low, high = map(int, ages.split('~'))
        # 12/22부터 남성도 회차 종류별로 표시. 모바일·PC 표가 모두 일치해야 사용한다.
        by_type = re.findall(r'여성 BASIC [\d,]+원 ([\d,]+) 원 남성 BASIC [\d,]+원 ([\d,]+) 원 '
                             r'여성 PREMIUM [\d,]+원 ([\d,]+) 원 남성 PREMIUM [\d,]+원 ([\d,]+) 원', body)
        # 구형 가격표의 동반 할인가와 취소선 정가는 제외한다.
        by_month = re.findall(r'여성 BASIC (?:(?:12월 22일 회차부터|동반 신청 시 [\d,]+원) )?[\d,]+원 ([\d,]+) 원 '
                              r'여성 PREMIUM [\d,]+원 ([\d,]+) 원 남성 1월 회차부터 ([\d,]+)원 '
                              r'[\d,]+원 ([\d,]+) 원', body)
        tables = by_type + by_month
        if (by_type and by_month) or len(set(tables)) != 1 or len(tables) != body.count('여성 BASIC'):
            raise ValueError('대학로 연령·가격표 변경')
        if by_type:
            basic, male_basic, premium, male_premium = map(_amount, by_type[0])
        else:
            basic, premium, jan, dec = map(_amount, by_month[0])
        sessions = json.loads(self._get(self.BASE + '/api/public/sessions'))
        if sessions['today'] != self.now.date().isoformat():
            raise ValueError('대학로 응답 기준일 확인 필요')
        events = []
        for s in sessions['sessions']:
            try:
                dt = datetime.strptime(s['d'] + ' ' + s['time'], '%Y-%m-%d %H:%M').replace(tzinfo=KST)
                if not self._upcoming(dt):
                    continue
                branch, kind = s['branch'], s['type']
                if not re.fullmatch(r'[a-f0-9-]{36}', s['id']) or branch not in s['place']:
                    raise ValueError('회차 식별자 또는 장소 불일치')
                if dt.date().isoformat() < '2026-12-22':
                    raise ValueError('변경 전 참가비 확인 필요')
                female = {'basic': basic, 'premium': premium}[kind]
                label = {'basic': '베이직', 'premium': '프리미엄'}[kind]
                if by_type:
                    male = {'basic': male_basic, 'premium': male_premium}[kind]
                else:
                    male = jan if dt.year >= 2027 else dec
                sm, sf = _left(s['left']['M']), _left(s['left']['F'])
                cm, cf = _left(s['cap']['M']), _left(s['cap']['F'])
                if not cm or not cf or sm > cm or sf > cf:
                    raise ValueError('정원과 잔여석 불일치')
                # 업체의 공용 신청 화면. 서버로 전송되지 않는 fragment로 회차를 구분한다.
                events.append(EventModel(title=f'[대학로] {branch} 대학생 로테이션 소개팅 · {label}',
                    source_url=self.BASE + '/apply#session=' + s['id'], event_date=dt,
                    location_region=branch, location_detail=s['place'], age_male=ages, age_female=ages,
                    age_range_min=low, age_range_max=high,
                    thumbnail_urls=[self.CARDS[branch, kind]],
                    seats_left_male=sm, seats_left_female=sf, capacity_male=cm, capacity_female=cf,
                    price_male=male, price_female=female, is_closed=sm == sf == 0))
            except (ValueError, KeyError, TypeError) as error:
                self._partial(f'대학로 일정 확인 필요 ({error})')
        return events


class RnDateScraper(PublicSchedulesScraper):
    SLUG = 'rndate'
    BASE = 'https://m.onoffmix.com'
    ORGANIZER = '/event/otherEvent/355040'
    PUBLIC_PRICE = False  # 공고의 최저가와 접수용 1원은 실제 성별 요금이 아니다.
    PUBLIC_AGE_GENDERS = ('male',)
    COVERAGE_NOTE = '공고는 최저가·남성 연령만 표시'

    HEADERS = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
               'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36'}

    def scrape(self):
        self._reset()
        doc = _soup(self._get(self.BASE + self.ORGANIZER))
        if (not doc.select_one('.event_lists .event_title a')
                and '잘못된 경로입니다.' in _text(doc.select_one('.nothing_event'))):
            return self._recheck_known_announcements()
        pages = max([int(x['data-page']) for x in doc.select('[data-page]') if x['data-page'].isdigit()] or [1])
        links = {}
        seen = set()
        for page in range(1, pages + 1):
            if page > 1:
                url = (self.BASE + f'/event/main/asd?page={page}&order=popularity'
                       '&search_val=355040&search_type=event_founder_no')
                doc = _soup(json.loads(self._get(url))['code'])
            articles = doc.select('article')
            if not articles:
                raise ValueError('알앤디 공고 목록 확인 필요')
            for article in articles:
                a = article.select_one('.event_title a[href]')
                if not a or '로테이션 소개팅' not in _text(a) or not re.fullmatch('/event/[0-9]+', a['href']):
                    continue
                seen.add(a['href'])
                try:
                    dt = self._date(_text(article.select_one('.date')))
                except ValueError as error:
                    self._partial(f"알앤디 {a['href']} ({error})")
                    continue
                if self._upcoming(dt):
                    links[self.BASE + a['href']] = dt
        if not seen:
            raise ValueError('알앤디 공식 소개팅 공고 없음')
        events = []
        for url, raw in self._details(links):
            try:
                event = self.parse_detail(raw, url, links[url])
                if event:
                    events.append(event)
            except (KeyError, ValueError, TypeError, AttributeError) as error:
                self._partial(f'알앤디 {url} ({error})')
        return events

    def _recheck_known_announcements(self):
        """목록 경로 오류 때 기존 공고만 대조한다. 신규 탐색 성공으로 치지 않는다."""
        self._partial('알앤디 주최자 목록 경로 오류 — 기존 공개 상세만 대조')
        rows = self._select_all('source_url,event_date', company_id=self.get_company_id(),
                                is_active=True, verified=False, gte=('event_date', self.now.isoformat()))
        known = {}
        for row in rows:
            url = row['source_url']
            date = datetime.fromisoformat(row['event_date']).astimezone(KST)
            if self._upcoming(date) and re.fullmatch(re.escape(self.BASE) + r'/event/[0-9]+', url):
                known[url] = date
        events = []
        for url, raw in self._details(known):
            try:
                doc = _soup(raw)
                if (_text(doc.select_one('.event_host .name')) != '연애연구소 알앤디'
                        or '로테이션 소개팅' not in _text(doc.title)
                        or not doc.select_one(f'meta[property="og:url"][content="{url}"]')):
                    raise ValueError('기존 공고 식별 불가')
                # 기존 일시와 상세 상단(연도 포함)·본문의 일시, 장소가 전부 일치해야 한다.
                event = self.parse_detail(raw, url, known[url])
                if event:
                    events.append(event)
            except (KeyError, ValueError, TypeError, AttributeError) as error:
                self._partial(f'알앤디 {url} ({error})')
        return events

    @staticmethod
    def _date(text):
        match = re.search(r'(\d{4})\.(\d{1,2})\.(\d{1,2}) \(([월화수목금토일])\) (\d\d):(\d\d)', text)
        if not match:
            raise ValueError('행사 날짜 누락')
        return _local_date(*match.groups())

    def parse_detail(self, raw, url, date):
        doc = _soup(raw)
        info = ' '.join(_text(doc.select_one('.time_place_info')).split())
        body = ' '.join(_text(doc).split())
        if '연애연구소 알앤디' not in body or '대학원 재학생·졸업자' not in body:
            raise ValueError('주최자 또는 대상 변경')
        details = re.search(r'일시: (\d+)월 (\d+)일\(([월화수목금토일])\) (?:저녁|오후) '
                            r'(\d+)시(?: (\d+)분)? · ([가-힣]+)역 인근 카페', body)
        if not details or not 1 <= int(details[4]) <= 12:
            raise ValueError('상세 본문 일시·장소 미확인')
        m, d, wd, h, minute, region = details.groups()
        actual = _local_date(date.year, m, d, wd, int(h) % 12 + 12, minute or 0)
        if self._date(info) != date or date != actual or region + '역 인근 카페' not in info:
            # 동일 공고의 서로 모순되는 시각은 어느 쪽도 택하지 않는다.
            self._partial(f'알앤디 원문 불일치 보류 {url}: {date} / {actual}')
            return None
        link = doc.select_one('a[href^="https://www.rndate.kr/apply/"]')
        cutoff = info.split('신청기간')[-1].split('이벤트장소')[0].split('~')
        if len(cutoff) != 2:
            raise ValueError('신청 기간 확인 필요')
        if self.now < self._date(cutoff[0]):
            return None
        closed = self.now >= self._date(cutoff[1]) or '이번 회차는 모집이 마감' in body
        if not closed and not link:
            raise ValueError('공식 신청 링크 확인 필요')
        age = re.search(r'남성은 회차마다 나이대를 나눠 열어요 \(이번 회차 (\d\d~\d\d년생)\)', body)
        photo = self._image(doc, self.BASE)
        if not age or not photo or not photo[0].startswith('https://static.onoffmix.com/'):
            raise ValueError('참가연령 또는 공식 포스터 확인 필요')
        return EventModel(title=f'[연애연구소 알앤디] {region} 대학원생·석박사 로테이션 소개팅',
            source_url=url, location_region=region, location_detail=region + '역 인근 카페',
            event_date=date, thumbnail_urls=photo, age_male=_numeric_ages(age[1], self.now.year),
            seats_left_male=0 if '남성 마감' in body else None,
            seats_left_female=0 if '여성 마감' in body else None,
            is_closed=closed)


NEW_VENDOR_SCRAPERS = [
    MoraScraper, WoollimScraper, SeolremOneScraper, RotationMeetingScraper,
    DearMeloScraper, EumSalonScraper, RnDateScraper, DaehakRotationScraper,
]
NEW_VENDOR_BY_SLUG = {cls.SLUG: cls for cls in NEW_VENDOR_SCRAPERS}
