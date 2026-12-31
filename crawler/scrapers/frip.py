"""프립 (frip.co.kr) 스크래퍼 — GraphQL API 기반 (상세 데이터 수집)

수집 전략:
1. ListingProductV4 API로 소개팅 카테고리 상품 목록 수집
2. 각 상품에 대해 GetFirstPurchasableSchedule + GetSelectItems 호출 → 남/여 잔여석·가격·정원
3. GetProductDetailPageData 호출 → description(contents) + frip.recommendedAge
4. description HTML 파싱 → participant_stats, age_group_label, age_range_min/max
"""

import re
import html as html_module
from datetime import datetime, timezone, timedelta
from typing import Optional

import httpx
from pydantic import Field

from .base_scraper import BaseScraper
from models.event import EventModel
from utils.security import sanitize_text
from utils.date_filter import is_within_one_month
from utils.region import resolve_region

FRIP_GQL = 'https://gql.frip.co.kr/graphql'
FRIP_BASE = 'https://frip.co.kr'

# 소개팅 관련 카테고리 ID
#   2352=소셜/모임 상위 카테고리(아래 3개를 전부 포함하는 부모), 2841=소셜/게더링(파티성),
#   2834=미팅(12대12 로테이션 소개팅 등 핵심), 2844=파티
# 과거 2841만 봐서 미팅(2834) 카테고리 전체(로테이션 소개팅 다수)를 놓쳤음.
# 술19금(2392)은 순수 음주 클래스 노이즈 우려로 제외. source_url로 중복 제거됨.
#
# ⚠️(2026-08-31) 하위 3개만 보면 절반을 놓친다. 업체가 상품을 상위 카테고리에만 달아두면
#    하위 목록에 아예 안 잡히기 때문이다. 실측: 하위 3개 합계 165개 / 2352 단독 415개이고
#    165개는 전부 2352에도 들어 있다(2352가 완전한 상위집합). 2352에만 있고 제목 키워드를
#    통과하는 소개팅 상품이 159개였다. 발단은 한 업체(로테이션소개팅_라운드키네틱,
#    상품 191671)가 "왜 우리 앱에 안 올라오냐"고 메일을 보낸 것 — 그 상품도 2352에만 있었다.
#    하위 3개를 남겨두는 이유는 2834(미팅) 표시가 제목 키워드 필터 면제 판단에 쓰이기 때문.
CATEGORY_IDS = [2352, 2841, 2834, 2844]

# 미팅 카테고리 — 이 카테고리 상품은 제목 키워드 필터를 면제한다(카테고리 자체가 소개팅).
MEETING_CATEGORY_ID = 2834

# 제목으로 소개팅 여부를 판별하는 키워드(소셜/파티 카테고리에는 북토킹·타로 등 잡음이 섞임)
TITLE_KEYWORDS = ['소개팅', '미팅', '로테이션', '파티', '번개', '썸', '솔로']

PRICE_RE = re.compile(r'[\d.]+')
REGION_KW = ['강남', '서초', '홍대', '신촌', '잠실', '건대', '성수', '이태원', '합정', '여의도',
             '마포', '종로', '용산', '동작', '관악', '수원', '인천', '부산', '대구', '대전']

# 예약옵션 이름에 지점이 박혀있는 업체(어바웃와인 등) — 일정별 지역을 옵션이름에서 추출.
# 통합상품(건대잠실합정)도 일정마다 옵션이름이 "건대…"/"잠실…"이라 지점별로 정확히 나뉨.
VENUE_KW = ['자양', '건대', '잠실', '송리단', '합정', '홍대', '신논현', '강남', '서초', '신촌',
            '성수', '종로', '을지로', '사당', '수원', '문래', '청담', '압구정', '신림', '당산',
            '서울대입구', '용산', '일산', '판교', '분당', '인천', '부산']

# 중복 제거용 지역 정규화 — 같은 물리적 지점의 다른 표기를 하나로 묶어(통합상품↔지점상품
# 겹침 제거). 저장 지역은 그대로 두고, dedup 키에서만 이 정규화를 씀.
_CANON_REGION = {
    '합정': '홍대', '마포': '홍대', '마포·서대문·은평': '홍대', '서대문': '홍대',
    '송리단': '잠실', '송파·강동': '잠실', '송파': '잠실', '강동': '잠실',
    '자양': '건대', '성동·광진': '건대', '성동': '건대', '광진': '건대',
    '서초': '강남', '강남·서초': '강남', '신논현': '강남', '청담': '강남', '압구정': '강남', '역삼': '강남',
}

# 제목에 "[평일-을지로][주말-역삼]"처럼 요일별로 다른 장소가 박힌 상품 — 옵션이름엔
# 장소 정보가 아예 없어(VENUE_KW 분리 대상 아님) 예전엔 상품 전체가 하나의 areaName으로
# 뭉개져, 주말 일정도 평일 장소(또는 그 반대)로 잘못 표시되던 것(2026-07-25 오너 지적:
# "평일-을지로 주말-역삼인데 위치가 종로중구로 나온다. 주말이면 확인 필요").
_WEEKDAY_WEEKEND_VENUE_RE = re.compile(
    r'평일[\-:\s]*([^\[\]/／·,\s]+).{0,20}?주말[\-:\s]*([^\[\]/／·,\s]+)'
)


def _weekday_weekend_venue(title: str, kst_dt: datetime) -> Optional[str]:
    """제목의 '평일-A/주말-B' 패턴 + KST 날짜의 요일로 그날 실제 장소를 고른다."""
    m = _WEEKDAY_WEEKEND_VENUE_RE.search(title or '')
    if not m:
        return None
    weekday_venue, weekend_venue = m.group(1), m.group(2)
    return weekend_venue if kst_dt.weekday() >= 5 else weekday_venue  # 5=토, 6=일


def _dedup_events(events: list) -> list:
    """(지역+정확한 일시+가격)로 중복 제거 — 통합상품(건대잠실합정)과 지점상품이 같은
    지점·날짜·시간·가격 이벤트를 각각 내므로 겹침. 나이 있는 쪽을 우선 보존.
    ⚠️(2026-07-25) 가격 없이 지역+시간만으로 묶었더니, 강남·홍대처럼 넓은 지역+인기
    시간대(토 18시 등)에 서로 다른 업체의 완전히 별개 이벤트가 우연히 겹쳐 하나가
    조용히 사라지던 사고 발견(전수조사: 35건 충돌 중 24건이 가격까지 다른 별개
    이벤트, 진짜 중복은 11건뿐이었음). 가격까지 같아야 진짜 같은 이벤트로 간주."""
    best: dict = {}
    for ev in events:
        key = (_canon_region(ev.location_region), int(ev.event_date.timestamp()),
               ev.price_male, ev.price_female)
        cur = best.get(key)
        if cur is None or (ev.age_range_min and not cur.age_range_min):
            best[key] = ev
    return list(best.values())


def _canon_region(r):
    return _CANON_REGION.get(r, r)

# 나이대 패턴
AGE_RANGE_RE = re.compile(r'(\d{2})[~\-～](\d{2})년생')

# 년생 범위 표기가 호스트마다 다르다. 셋 다 잡는다(2026-07-29 프립 전수조사):
#   '97-02년생'            (뒤에만 '년생')
#   '06년생-97년생'        (양쪽에 '년생')  ← 옵션명에 자주 쓰임
#   '96년생 부터 91년생까지' (부터~까지)     ← 본문에 자주 쓰임
_BIRTH_RANGE_PATTERNS = [
    re.compile(r'(\d{2})\s*년생\s*(?:부터)?\s*[-~～]?\s*(\d{2})\s*년생'),
    re.compile(r'(\d{2})\s*[-~～]\s*(\d{2})\s*년생'),
]


def _highball_announcement_matches(body: str, kst: datetime, ages: dict) -> bool:
    """정원 표기가 없는 소울메이트 공고는 같은 모집 단락의 일시·연령·성별을 대조한다."""
    if re.search(r'(?:남자|여자)\s*\d+\s*명', body):
        return False
    header = re.match(r'~\s*(\d{2})년\s*(\d{1,2})월\s*모임\s*~', body.strip())
    if not header or (2000 + int(header[1]), int(header[2])) != (kst.year, kst.month):
        return False
    # 후기나 다른 날의 모집 문구를 가져오지 않는다.
    blocks = re.split(r'(?<!\d)(?=\d{1,2}\.\d{1,2}\s*\()', body.strip()[header.end():].split('----', 1)[0])
    slots = [b for b in blocks if re.match(rf'0?{kst.month}\.0?{kst.day}\s*\(', b)]
    if len(slots) != 1:
        return False
    m = re.match(r'\d{1,2}\.\d{1,2}\s*\(([월화수목금토일])\)\s*(\d{1,2}):(\d{2})\s*[~～]\s*'
                 r'\d{1,2}:\d{2}\s*(\d{2})-(\d{2})년생[^0-9]{0,8}하이볼 & 칵테일'
                 r'[^0-9]{0,10}남자 절찬 모집중[^0-9]{0,10}여자 절찬 모집중', slots[0])
    if not m or (m[1], int(m[2]), int(m[3])) != ('월화수목금토일'[kst.weekday()], kst.hour, kst.minute):
        return False
    low, high = (kst.year - (2000 + y if y < 50 else 1900 + y) for y in map(int, m.groups()[3:]))
    return set(range(low, high + 1)) == ages['male'] == ages['female']


def _highball_terms(options, year):
    """소울메이트 하이볼파티의 각 티켓에 명시된 정가와 출생연도만 사용한다."""
    ages = {'male': set(), 'female': set()}
    prices = {'male': set(), 'female': set()}
    for option in options:
        name = option.get('name') or ''
        match = re.search(r'\[([남여])자\s*(얼리버드|할인|30% 이벤트)\]\s*2030 하이볼파티\s*\((\d{2})~(\d{2})년생\)', name)
        amounts = re.findall(r'(\d{1,3},\d{3})\s*->\s*(\d{1,3},\d{3})', name)
        if not match:
            return None
        price = (option.get('item') or {}).get('price') or {}
        # 남성 얼리버드가 끝난 티켓은 본문에 금액이 없다. 원본 정가와 판매가가 같을 때만 사용.
        if match[1] == '남' and match[2] == '할인':
            retail = str(price.get('retail'))
            if (not re.fullmatch(r'[1-9]\d{3,5}(?:\.00)?', retail)
                    or str(price.get('sale')) != retail or re.search(r'->|→|\d,\d{3}|\d원', name)):
                return None
            regular = int(retail.split('.')[0])
        elif match[2] == '얼리버드' or (match[1] == '여' and match[2] == '30% 이벤트'):
            if len(amounts) != 1:
                return None
            regular, sale = (int(x.replace(',', '')) for x in amounts[0])
            if not 0 < sale < regular or str(price.get('sale')) not in (str(sale), f'{sale}.00'):
                return None
        else:
            return None
        gender = 'male' if match[1]=='남' else 'female'
        low, high = [year - (2000+y if y<50 else 1900+y) for y in map(int,match.groups()[2:])]
        if not 18 <= low <= high <= 60:
            return None
        ages[gender].update(range(low,high+1))
        prices[gender].add(regular)
    # 이 공고는 여성 단일 구간을 남성 2개 가격 구간이 함께 덮는다. 한 구간 누락 시 보류.
    if not ages['male'] or ages['male'] != ages['female']:
        return None
    if len(ages['male']) != max(ages['male'])-min(ages['male'])+1:
        return None
    tiers = {k: {'regular':min(v), **({'regular_max':max(v)} if len(v)>1 else {})}
             for k,v in prices.items()}
    return ages,tiers


def _birth_range(text: str):
    """텍스트에서 년생 범위 → (연도1, 연도2) 두 자리 그대로. 못 찾으면 None."""
    for pat in _BIRTH_RANGE_PATTERNS:
        m = pat.search(text)
        if m:
            return int(m.group(1)), int(m.group(2))
    return None

# 나이 단독 패턴 (예: "30대", "20~30대")
AGE_DECADE_RE = re.compile(r'(\d{2})대')

GQL_HEADERS = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    'Origin': 'https://frip.co.kr',
    'Referer': 'https://frip.co.kr/',
}

# ─── GraphQL 쿼리 정의 ────────────────────────────────────────────────────────

GQL_LIST_QUERY = '''
query ProductContainer($filter: ListingProductFilterV4, $size: Int, $page: Int) {
  product {
    listingProductsV4(size: $size, page: $page, filter: $filter) {
      pageInfo { hasNextPage }
      totalCount
      edges {
        node {
          id
          title
          areaName
          salePrice
          scheduleFirstDate
          headerContents {
            content {
              thumbnail(width: 500, height: 500, crop: FILL, fetchFormat: AUTO)
            }
          }
        }
      }
    }
  }
}
'''

GQL_SCHEDULE_QUERY = '''
query GetFirstPurchasableSchedule($id: ID!) {
  product {
    product(id: $id) {
      firstPurchasableSchedule {
        id
        status
        counts {
          quota
          remains
          sale
        }
        term {
          startedAt
          endedAt
        }
        saleTerm {
          endedAt
        }
      }
    }
  }
}
'''

GQL_SELECT_ITEMS_QUERY = '''
query GetSelectItems($productId: ID!, $scheduleId: ID, $selections: [String!]!) {
  product {
    selectItems(productId: $productId, scheduleId: $scheduleId, selections: $selections) {
      id
      item {
        id
        name
        price { retail sale }
        status
      }
      name
      quota
      remains
      status
      title
    }
  }
}
'''

GQL_DETAIL_QUERY = '''
query GetProductDetailPageData($id: ID!) {
  product {
    product(id: $id) {
      id
      title
      headerContents {
        content {
          thumbnail(width: 500, height: 500, crop: FILL, fetchFormat: AUTO)
        }
      }
      contents {
        content
      }
      frip {
        recommendedAge
        difficulty
      }
      period {
        startedAt
        endedAt
      }
    }
  }
}
'''

# 상품의 월별 전체 일정(반복 일정 업체=어바웃와인 등 핵심). 상품당 1일정만 보던
# firstPurchasableSchedule 한계를 해결 — 예약창의 "날짜 변경"이 쓰는 쿼리.
GQL_SCHEDULES_QUERY = '''
query GetSchedules($productId: ID!, $yearMonth: String) {
  product {
    schedulesByYearMonth(productId: $productId, statusIn: [OPENED, SOLD_OUT], yearMonth: $yearMonth) {
      schedules {
        id
        status
        counts { quota remains sale }
        term { startedAt endedAt }
        waitingInfo { isWaiting }
      }
    }
  }
}
'''


class _AgeUnconfirmed(EventModel):
    """회차 연령 미공개 시 저장할 필드에서 제외해 기존 표시와 필터를 보존한다."""
    age_male: Optional[str] = Field(None, exclude=True)
    age_female: Optional[str] = Field(None, exclude=True)
    age_group_label: Optional[str] = Field(None, exclude=True)
    age_range_min: Optional[int] = Field(None, exclude=True)
    age_range_max: Optional[int] = Field(None, exclude=True)


def _solooff_age_text(body: str, kst: datetime) -> str:
    """수원 솔로오프는 한 상품에 회차별 연령표와 개별 참석자 명단이 함께 있다."""
    matches = set()
    for m in re.finditer(
        r'(?<!\d)(\d{1,2})월\s*(\d{1,2})일\s*\(\s*([월화수목금토일])\s*\)\s*'
        r'(\d{1,2})시\s*(?:(\d{1,2})분\s*)?(\d{2})\s*[-~]\s*(\d{2})년생\s*참석\s*가능', body
    ):
        if (int(m[1]), int(m[2]), int(m[4]), int(m[5] or 0)) != (kst.month, kst.day, kst.hour, kst.minute):
            continue
        if m[3] != '월화수목금토일'[kst.weekday()]:
            return ''
        matches.add((m[6], m[7]))
    if len(matches) != 1:
        return ''
    start, end = matches.pop()
    return f'{start}-{end}년생'


class FripScraper(BaseScraper):
    # frip API(GetSelectItems)가 성별 잔여석/오픈여부(0=마감) 제공 → DB 기록(마감 신선화)
    WRITES_SEATS = True
    # GraphQL(GetSelectItems)에서 가격도 직접 뽑음 → DB 기록.
    # (2026-07-25 발견: 플래그 없어 base_scraper가 매번 벗겨내 admin '해야할것'행 다수)
    WRITES_PRICE = True
    # 나이의 정본은 예약옵션(GetSelectItems)이다 → None도 기록해 옛 잘못된 값을 지운다.
    # (2026-07-28: 설명 하단 타상품 홍보문구에서 '3045'를 잘못 뽑았던 값이, 파싱을
    #  고친 뒤에도 None이 upsert에서 제외돼 DB에 그대로 남아 있었음. admin 입력값은
    #  verified 행이라 애초에 크롤러가 건드리지 않는다.)
    WRITES_AGE = True
    # 목록(3개 카테고리) + DB에 남은 상품ID까지 매번 전수 재확인하므로 스테일 정리 가능.
    # (2026-07-28: 호스트 제목 변경/카테고리 이탈로 살아있는 상품이 빠져 옛 회차가
    #  212건 쌓여 있었음 → 원인 수정 후 활성화)
    DELETE_STALE = True

    def __init__(self):
        super().__init__('frip')

    def _mark_incomplete(self):
        # save_events의 삭제와 refresh_soldout의 미확인 회차 마감을 모두 막는다.
        self.collection_complete = False
        self.partial_reason = self.cleanup_skip_reason = '프립 상품·일정·옵션 일부 미확인'

    def scrape(self) -> list[EventModel]:
        events = []
        try:
            nodes = self._fetch_all_products()
            listed_ids = {str(n.get('id')) for n in nodes}
            # 목록에서 빠졌지만 DB에 앞으로 일정이 남아있는 상품도 다시 확인
            extra = [pid for pid in self._known_product_ids() if pid not in listed_ids]
            for pid in extra:
                nodes.append({'id': pid, 'title': '', 'areaName': '',
                              'headerContents': [], '_category': MEETING_CATEGORY_ID})
            self.logger.info(f'프립 상품 {len(nodes)}개 수집(목록 {len(listed_ids)} + 기존 {len(extra)})')

            with httpx.Client(timeout=20) as client:
                for node in nodes:
                    events.extend(self._product_to_events(node, client))
        except Exception as e:
            self._mark_incomplete()
            self.logger.error(f'프립 크롤링 실패: {e}')

        unique = _dedup_events(events)
        filtered = []
        for ev in unique:
            if is_within_one_month(ev.event_date):
                filtered.append(ev)
            else:
                self.logger.debug(f"날짜 범위 초과 스킵 ({ev.event_date}): {ev.source_url}")
        self.logger.info(f'프립 총 {len(filtered)}개 이벤트 (필터 전: {len(unique)}개)')
        return filtered

    # ─── 목록 수집 ─────────────────────────────────────────────────────────────

    def _fetch_all_products(self) -> list[dict]:
        """카테고리별로 따로 조회해 노드에 _category를 달아준다.
        미팅(2834)은 카테고리 자체가 소개팅이라 제목 키워드 필터를 면제한다
        (호스트가 마케팅용으로 제목을 자주 바꿔 '소개팅/로테이션'이 사라지면
         멀쩡히 살아있는 상품이 크롤에서 통째로 빠지던 문제 — 2026-07-28)."""
        by_id: dict[str, dict] = {}
        with httpx.Client(timeout=20) as client:
            for cat in CATEGORY_IDS:
                page = 1
                while True:
                    variables = {
                        'filter': {'categoryIds': [cat], 'orderType': 'LATEST'},
                        'size': 24,
                        'page': page,
                    }
                    resp = client.post(
                        FRIP_GQL,
                        json={'operationName': 'ProductContainer', 'query': GQL_LIST_QUERY, 'variables': variables},
                        headers=GQL_HEADERS,
                    )
                    resp.raise_for_status()
                    lp = resp.json()['data']['product']['listingProductsV4']
                    for e in lp['edges']:
                        node = e['node']
                        pid = str(node.get('id'))
                        node.setdefault('_category', cat)
                        by_id.setdefault(pid, node)
                        # 미팅 카테고리에도 속하면 그 사실을 남긴다(필터 면제 판단용)
                        if cat == MEETING_CATEGORY_ID:
                            by_id[pid]['_category'] = cat
                    if not lp['pageInfo']['hasNextPage']:
                        break
                    page += 1
        return list(by_id.values())

    def _known_product_ids(self) -> list[str]:
        """DB에 이미 있는(앞으로 일정) 프립 상품 ID. 목록 API에서 빠져도(카테고리 이동·
        노출중단) 상품 자체는 살아있는 경우가 있어 항상 다시 확인한다. 진짜 종료된
        상품은 일정이 안 나오므로 스테일 정리로 자연히 사라진다."""
        try:
            company_id = self.get_company_id()
            now = datetime.now(timezone.utc).isoformat()
            # ⚠️ 한 번에 1000행 제한이 있어 _select_all 로 끝까지 이어 읽는다(2026-09-10).
            rows = self._select_all('source_url', gte=('event_date', now), company_id=company_id)
            ids = set()
            for r in rows:
                m = re.search(r'/products/(\d+)', r.get('source_url') or '')
                if m:
                    ids.add(m.group(1))
            return sorted(ids)
        except Exception as e:
            self._mark_incomplete()
            self.logger.warning(f'기존 상품ID 조회 실패(목록 API만 사용): {e}')
            return []

    # ─── 스케줄 + selectItems 조회 ──────────────────────────────────────────────

    def _fetch_schedule(self, product_id: str, client: httpx.Client) -> Optional[dict]:
        """firstPurchasableSchedule 조회"""
        try:
            resp = client.post(
                FRIP_GQL,
                json={
                    'operationName': 'GetFirstPurchasableSchedule',
                    'query': GQL_SCHEDULE_QUERY,
                    'variables': {'id': product_id},
                },
                headers=GQL_HEADERS,
            )
            resp.raise_for_status()
            d = resp.json()
            data = d.get('data') or {}
            fps = (data.get('product') or {}).get('product') or {}
            return fps.get('firstPurchasableSchedule')
        except Exception as e:
            self.logger.debug(f'스케줄 조회 실패 {product_id}: {e}')
            return None

    def _fetch_select_items(
        self, product_id: str, schedule_id: Optional[str], client: httpx.Client
    ) -> list[dict]:
        """selectItems 조회 (scheduleId 포함/미포함 모두 시도)"""
        try:
            resp = client.post(
                FRIP_GQL,
                json={
                    'operationName': 'GetSelectItems',
                    'query': GQL_SELECT_ITEMS_QUERY,
                    'variables': {
                        'productId': product_id,
                        'scheduleId': schedule_id,
                        'selections': [],
                    },
                },
                headers=GQL_HEADERS,
            )
            resp.raise_for_status()
            d = resp.json()
            data = d.get('data')
            items = ((data or {}).get('product') or {}).get('selectItems')
            if not d.get('errors') and isinstance(items, list) and items:
                return items
            self._mark_incomplete()
            self.logger.warning(f'프립 상품 {product_id} 회차 {schedule_id} 옵션 미확인')
        except Exception as e:
            self._mark_incomplete()
            self.logger.warning(f'프립 상품 {product_id} 회차 {schedule_id} 옵션 조회 실패: {type(e).__name__}')
        return []

    def _fetch_detail(self, product_id: str, client: httpx.Client) -> Optional[dict]:
        """상품 상세 데이터 조회 (contents + frip.recommendedAge)"""
        try:
            resp = client.post(
                FRIP_GQL,
                json={
                    'operationName': 'GetProductDetailPageData',
                    'query': GQL_DETAIL_QUERY,
                    'variables': {'id': product_id},
                },
                headers=GQL_HEADERS,
            )
            resp.raise_for_status()
            d = resp.json()
            data = d.get('data') or {}
            return (data.get('product') or {}).get('product')
        except Exception as e:
            self.logger.debug(f'상품 상세 조회 실패 {product_id}: {e}')
            return None

    # ─── 파싱 유틸리티 ──────────────────────────────────────────────────────────

    @staticmethod
    def _html_to_text(html_str: str) -> str:
        """HTML 태그 제거 후 plain text 반환"""
        # HTML 엔티티 디코딩
        text = html_module.unescape(html_str)
        # 태그 제거
        text = re.sub(r'<[^>]+>', ' ', text)
        # 연속 공백/줄바꿈 정리
        text = re.sub(r'[ \t]+', ' ', text)
        text = re.sub(r'\n{3,}', '\n\n', text)
        return text.strip()

    def _fetch_schedules_multi(self, product_id: str, client: httpx.Client) -> list[dict]:
        """상품의 이번달~다음2달 전체 일정 조회(schedulesByYearMonth). 미래 일정만 반환.
        반환: [{'id','startedAt'(ms), 'remains','quota','isWaiting'}] 시간순."""
        out = []
        now_kst = datetime.now(timezone(timedelta(hours=9)))
        yms = set()
        for i in range(3):  # 이번달 + 2달
            m = now_kst.month + i
            y = now_kst.year + (m - 1) // 12
            m = (m - 1) % 12 + 1
            yms.add(f'{y}-{m:02d}')
        for ym in sorted(yms):
            try:
                resp = client.post(FRIP_GQL, json={
                    'operationName': 'GetSchedules', 'query': GQL_SCHEDULES_QUERY,
                    'variables': {'productId': product_id, 'yearMonth': ym}}, headers=GQL_HEADERS)
                resp.raise_for_status()
                payload = resp.json()
                days = ((payload.get('data') or {}).get('product') or {}).get('schedulesByYearMonth')
                if payload.get('errors') or not isinstance(days, list):
                    self._mark_incomplete()
                    self.logger.warning(f'프립 상품 {product_id} {ym} 일정 목록 미확인')
                    continue
                for day in days:
                    for s in (day.get('schedules') or []):
                        term = s.get('term') or {}
                        st = term.get('startedAt')
                        if not st or not s.get('id'):
                            self._mark_incomplete()
                            self.logger.warning(f'프립 상품 {product_id} {ym} 회차 시각 또는 ID 누락')
                            continue
                        counts = s.get('counts') or {}
                        out.append({
                            'id': s.get('id'), 'startedAt': int(st),
                            'remains': counts.get('remains'), 'quota': counts.get('quota'),
                            'isWaiting': (s.get('waitingInfo') or {}).get('isWaiting'),
                        })
            except Exception as e:
                self._mark_incomplete()
                self.logger.warning(f'월별 일정 조회 실패 {product_id} {ym}: {type(e).__name__}')
        # 중복 제거(같은 id) + 시간순
        uniq = {s['id']: s for s in out if s['id']}
        return sorted(uniq.values(), key=lambda s: s['startedAt'])

    def _parse_age_from_items(self, select_items: list[dict]) -> tuple:
        """selectItems 이름들에서 나이 → (min, max, label). '(28-37세)'/'[87-02년생]'는
        숫자범위(label None), '3040'/'2030'/'N0대'는 밴드(label='3040' 등, 그대로 표시).
        명시 범위(세/년생)가 밴드보다 우선. 여러 티어면 합집합."""
        yr = datetime.now().year
        los, his = [], []
        band = None  # (lo, hi, label)
        for item in select_items:
            name = item.get('name', '') or ''
            m = re.search(r'(\d{2})\s*[-~]\s*(\d{2})\s*세', name)
            if m:
                a, b = int(m.group(1)), int(m.group(2))
                los.append(min(a, b)); his.append(max(a, b)); continue
            br = _birth_range(name)
            if br:
                y1, y2 = br
                b1 = (1900 + y1) if y1 >= 50 else (2000 + y1)
                b2 = (1900 + y2) if y2 >= 50 else (2000 + y2)
                los.append(yr - max(b1, b2)); his.append(yr - min(b1, b2)); continue
            if band is None:  # 밴드 토큰(옵션에 '3040' 등) — 명시 범위 없을 때만 사용
                if re.search(r'(?<!\d)3045(?!\d)', name):
                    band = (30, 45, '3045')
                elif re.search(r'20\s*30(?!\d)', name):
                    band = (20, 39, '2030')
                elif re.search(r'30\s*40(?!\d)', name):
                    band = (30, 49, '3040')
                elif re.search(r'20\s*40(?!\d)', name):
                    band = (20, 49, '2040')
                else:
                    d = re.search(r'(?<!\d)(\d0)대', name)  # 30대 ('2030 대화' 오매칭 방지)
                    if d:
                        base = int(d.group(1))
                        band = (max(18, base), min(60, base + 9), f'{base}대')
        if los:
            return (max(18, min(los)), min(60, max(his)), None)
        if band:
            return band
        return (None, None, None)

    def _parse_location_from_items(self, select_items: list[dict]) -> Optional[str]:
        """예약옵션 이름에서 지점 추출(어바웃와인 등). 통합상품(건대잠실합정)도 일정마다
        옵션이름이 '건대…'/'잠실…'이라 지점별로 정확히 나뉨. 없으면 None."""
        for it in select_items:
            name = it.get('name') or ''
            for kw in VENUE_KW:
                if kw in name:
                    return kw
        return None

    def _age_from_text(self, text: str, recommended_age: Optional[int],
                       allow_decade: bool) -> tuple:
        """텍스트 하나에서 나이 → (min,max,label). 년생 → N세이하/이상 → 2030/3040 밴드
        → (allow_decade면) N0대. label은 밴드('3040')/N0대('30대')일 때만, 년생·세는 None."""
        text = text or ''
        yr = datetime.now().year
        br = _birth_range(text)
        if br:
            y1, y2 = br
            b1 = (1900 + y1) if y1 >= 50 else (2000 + y1)
            b2 = (1900 + y2) if y2 >= 50 else (2000 + y2)
            lo, hi = yr - max(b1, b2), yr - min(b1, b2)
            if lo <= hi:
                return (max(18, lo), min(60, hi), None)
        floor = recommended_age if (recommended_age and recommended_age >= 18) else 20
        m = re.search(r'만?\s*(\d{2})\s*세\s*이하', text)
        if m:
            return (min(floor, int(m.group(1))), min(60, int(m.group(1))), None)
        m = re.search(r'만?\s*(\d{2})\s*세\s*이상', text)
        if m:
            return (max(18, int(m.group(1))), 49, None)
        # ⚠️ '3045'는 본문/제목에서 뽑지 않는다. 같은 호스트가 설명 하단에 "3045 모두의
        #    와인도 오픈" 식으로 타 상품을 홍보해, 나이 제한이 없는 시그니쳐커피 상품까지
        #    3045로 오염됐다(2026-07-28 오너 지적). 예약옵션 이름에서만 인정한다.
        if re.search(r'20\s*30(?!\d)', text):
            return (20, 39, '2030')
        if re.search(r'30\s*40(?!\d)', text):
            return (30, 49, '3040')
        if re.search(r'20\s*40(?!\d)', text):
            return (20, 49, '2040')
        if allow_decade:  # N0대는 제목만('10대 사절' 등 본문 노이즈 방지)
            m = re.search(r'(?<!\d)(\d0)대', text)
            if m:
                base = int(m.group(1))
                return (max(18, base), min(60, base + 9), f'{base}대')
        return (None, None, None)

    def _gender_age_from_text(self, text: str) -> Optional[tuple]:
        """본문의 '남성: XX~YY년생 … 여성: XX~YY년생' → ((m_min,m_max),(f_min,f_max)).
        모드파티류가 성별로 참가연령이 다름. 없으면 None."""
        text = text or ''
        yr = datetime.now().year

        def y2a(y1, y2):
            b1 = (1900 + y1) if y1 >= 50 else (2000 + y1)
            b2 = (1900 + y2) if y2 >= 50 else (2000 + y2)
            return (max(18, yr - max(b1, b2)), min(60, yr - min(b1, b2)))

        m = re.search(r'남[성자]?\s*[:：]\s*(\d{2})\s*[~-]\s*(\d{2})\s*년생'
                      r'.{0,25}?여[성자]?\s*[:：]\s*(\d{2})\s*[~-]\s*(\d{2})\s*년생', text)
        if m:
            ma = y2a(int(m.group(1)), int(m.group(2)))
            fa = y2a(int(m.group(3)), int(m.group(4)))
            if ma[0] <= ma[1] and fa[0] <= fa[1]:
                return (ma, fa)
        return None

    def _parse_age_smart(self, select_items: list[dict], title: str,
                         description: str, recommended_age: Optional[int] = None) -> tuple:
        """일정 나이 → (min, max, label). 오너 확정 우선순위:
        1순위) 신청하기 옵션(selectItems) — 28-37세/년생/3040밴드
        2순위) 본문(설명) — 년생/N세이하·이상/2030밴드 (N0대 제외: '10대 사절' 노이즈)
        3순위) 제목 — 년생/N세/2030밴드/N0대
        label 있으면 '그대로 표시'(예 '2030'), 없으면 'min~max세'. 필터는 항상 숫자 min/max."""
        a = self._parse_age_from_items(select_items)   # 1순위: 옵션
        if a[0]:
            return a
        r = self._age_from_text(description, recommended_age, allow_decade=False)  # 2순위: 본문
        if r[0]:
            return r
        return self._age_from_text(title, recommended_age, allow_decade=True)      # 3순위: 제목

    def _parse_age_by_gender(self, select_items: list[dict]) -> tuple:
        """옵션 이름에 성별이 박힌 경우 성별별 나이 범위를 따로 뽑는다.

        ⚠️ 왜 필요한가(2026-07-29 오너 지적으로 발견): 어떤 상품은 남성 옵션에만 연령대가
           나뉘어 있고 여성 옵션엔 나이 표기가 없다. 예:
             [수원]시그니쳐와인 06년생-97년생 남_후기⭕️
             [수원]시그니쳐와인 96년생-92년생 남_후기⭕️
             [수원]시그니쳐와인 여_후기⭕️            ← 나이 없음
           예전엔 전체 옵션을 뭉쳐 한 범위(20~39)를 만들고 남·여에 똑같이 넣어서,
           사이트에 근거가 없는 여성 나이를 만들어냈다. 성별별로 나눠 뽑고,
           표기가 없는 성별은 비워 둔다(업체가 안 밝힌 건 앱에도 안 띄운다).

        반환: ((남min, 남max, 남label), (여min, 여max, 여label)). 성별 구분이 없으면 (None, None).
        """
        male_items = [i for i in select_items if '남' in (i.get('name') or '')]
        female_items = [i for i in select_items if '여' in (i.get('name') or '').replace('참여', '')]
        # 성별 표기가 아예 없거나 한쪽만 있으면 성별 분리 판단을 하지 않는다.
        if not male_items or not female_items:
            return (None, None)
        m = self._parse_age_from_items(male_items)
        f = self._parse_age_from_items(female_items)
        # 둘 다 못 뽑았으면 분리할 의미가 없다(기존 통합 로직에 맡김)
        if m[0] is None and f[0] is None:
            return (None, None)
        return (m, f)

    def _parse_gender_items(self, select_items: list[dict]) -> tuple:
        """
        selectItems에서 남/여 가격·잔여석·정원 분리 파싱
        반환: (price_male, price_female, seats_left_male, seats_left_female, capacity_male, capacity_female)
        """
        price_male: Optional[int] = None
        price_female: Optional[int] = None
        seats_left_male: Optional[int] = None
        seats_left_female: Optional[int] = None
        capacity_male: Optional[int] = None
        capacity_female: Optional[int] = None

        # ⚠️ 한 일정에 옵션이 여러 개 걸린다(정가 / 리뷰특가 / 얼리버드 / 와인 …).
        #    예전엔 "프립이 응답한 순서상 첫 옵션"을 그 일정 가격으로 썼는데, 순서가
        #    일정마다 달라 같은 상품인데 회차마다 가격이 제각각으로 보였다(2026-08-31
        #    오너 지적: 191671 이 59,900 / 9,900 / 24,900 으로 뒤죽박죽).
        #    이제 성별별 **최고가(= 조건 없이 누구나 내는 정가)** 를 대표 가격으로 쓴다.
        #    얼리버드·후기작성 같은 조건부 할인을 대표값으로 쓰면, 앱에서 본 가격보다
        #    실제가 비싼 상황이 생겨 사용자가 낚인다(오너 결정: 정가 기준).
        # 안내/공지용 아이템 키워드
        female_closed = False
        skip_kws = ['공지용', '선택 X', '안내용', '정보 확인', '선택X']

        for item in select_items:
            name: str = item.get('name', '') or ''
            remains = item.get('remains')
            quota = item.get('quota')

            item_data = item.get('item') or {}
            price_obj = item_data.get('price') or {}
            sale = price_obj.get('sale')
            sale_price: Optional[int] = None
            if sale:
                try:
                    sale_price = int(float(str(sale)))
                except (ValueError, TypeError):
                    pass

            # 공지/안내 아이템 제외
            if any(k in name for k in skip_kws) or re.match(r'^\s*\[[^\]]*공지\]', name):
                continue
            if re.fullmatch(r'\s*💕?훈남\s*훈녀\s*특집💕?\s*사진\s*검수\s*', name):
                continue
            # 특집명 안의 '남녀'는 성별이 아니다. 명시적인 마감 표시는 티켓 가격에서 제외한다.
            name = re.sub(r'^\s*\[[^\]]*특집\]\s*(?=[👩🧑💙❤남여])', '', name)
            if re.fullmatch(r'여👩🏻?[^남]*여성마감[!‼️\s]*', name):
                female_closed = True
                continue

            # ‘남성 매너 참여자’의 ‘여자’와 ‘참여권’의 ‘여권’은 성별 표기가 아니다.
            name = name.replace('참여', '')
            is_male = bool(
                re.search(r'남성|남자', name)
                or re.search(r'남\s*(참|권|티|｜|\||\()', name)
                or name.strip() in ('남', '남성', '남자')
            )
            is_female = bool(
                re.search(r'여성|여자', name)
                or re.search(r'여\s*(참|권|티|｜|\||\()', name)
                or name.strip() in ('여', '여성', '여자')
            )

            # 한 이름에 남·여가 둘 다 들어간 경우 — 뒤에 나온 쪽이 그 옵션의 성별이다.
            # 업체가 접두사를 잘못 붙이는 실제 사례(2026-08-31, 라운드키네틱 191671):
            #   "[영등포]남성_남성_리뷰X …" = 남성 59,900
            #   "[영등포]남성_여성_리뷰X …" = 여성 49,900   ← 앞의 '남성_'은 오타
            # 앞에서부터 찾으면 여성 옵션이 남성으로 잡혀 여성 가격이 통째로 틀어진다.
            if is_male and is_female:
                last_m = max(name.rfind('남성'), name.rfind('남자'), name.rfind('남'))
                last_f = max(name.rfind('여성'), name.rfind('여자'), name.rfind('여'))
                is_male, is_female = last_m > last_f, last_f > last_m

            # 이모지가 붙은 경우 처리 (예: "🙆‍♂️남성 참여권", "🙋‍♀️여성 참여권")
            if not is_male and not is_female:
                if re.search(r'남', name):
                    is_male = True
                elif re.search(r'여', name):
                    is_female = True

            if is_male:
                if sale_price is not None:
                    price_male = sale_price if price_male is None else max(price_male, sale_price)
                if remains is not None and seats_left_male is None:
                    seats_left_male = remains
                if quota is not None and capacity_male is None:
                    capacity_male = quota
            elif is_female:
                if sale_price is not None:
                    price_female = sale_price if price_female is None else max(price_female, sale_price)
                if remains is not None and seats_left_female is None:
                    seats_left_female = remains
                if quota is not None and capacity_female is None:
                    capacity_female = quota

        if female_closed and price_female is None:
            seats_left_female = 0
        return price_male, price_female, seats_left_male, seats_left_female, capacity_male, capacity_female

    def _parse_age_info(
        self,
        select_items: list[dict],
        description_text: str,
        recommended_age: Optional[int],
    ) -> tuple:
        """
        나이 범위 정보 파싱
        반환: (age_range_min, age_range_max, age_group_label)
        """
        # 1) selectItems 이름에서 "XX~YY년생" 패턴
        names_combined = ' '.join(item.get('name', '') for item in select_items)
        m = AGE_RANGE_RE.search(names_combined)
        if not m:
            m = AGE_RANGE_RE.search(description_text)

        if m:
            y1_short, y2_short = int(m.group(1)), int(m.group(2))
            current_year = datetime.now().year
            y1 = (1900 + y1_short) if y1_short >= 50 else (2000 + y1_short)
            y2 = (1900 + y2_short) if y2_short >= 50 else (2000 + y2_short)
            age_min = current_year - max(y1, y2)
            age_max = current_year - min(y1, y2)
            # DB constraint: age_range_min >= 18, age_range_max <= 60
            age_min = max(18, age_min) if age_min is not None else None
            age_max = min(60, age_max) if age_max is not None else None
            if age_min is not None and age_max is not None and age_min > age_max:
                return None, None, None
            age_group = f"{m.group(1)}~{m.group(2)}년생"
            return age_min, age_max, age_group

        # 2) description 또는 이름에서 "X0대" 패턴
        decade_matches = AGE_DECADE_RE.findall(names_combined + ' ' + description_text)
        if decade_matches:
            decades = sorted(set(int(d) for d in decade_matches))
            age_min = decades[0]
            age_max = decades[-1] + 9
            # DB constraint: age_range_min >= 18, age_range_max <= 60
            age_min = max(18, age_min)
            age_max = min(60, age_max)
            if age_min > age_max:
                return None, None, None
            return age_min, age_max, None

        # 3) frip.recommendedAge 사용
        if recommended_age and recommended_age > 0:
            # DB constraint 검증
            if recommended_age < 18 or recommended_age > 60:
                return None, None, None
            return recommended_age, None, None

        return None, None, None

    def _parse_participant_stats(self, description_text: str) -> Optional[dict]:
        """
        description 텍스트에서 참가자 현황 파싱

        지원 패턴:
        - "남자 N번: Xcm / 직업"
        - "여자 N번: Xcm / 직업"
        - "남: 직업1, 직업2, ..."
        - "여: 직업1, 직업2, ..."
        """
        result: dict = {"male": [], "female": []}
        skip_words = ['정보 확인', '접수 대기', '확인 중', '대기 중', '모집 중', '미정', '선정 중', '비공개']

        # 패턴 1: "남자 N번: Xcm / 직업" 또는 "남자 N번: 직업"
        male_re = re.compile(
            r'남자\s*\d+번\s*[:：]\s*(?:(\d+)cm)?\s*(?:/\s*)?([^\n]+?)(?:\s*[-\n]|$)',
            re.MULTILINE,
        )
        female_re = re.compile(
            r'여자\s*\d+번\s*[:：]\s*(?:(\d+)cm)?\s*(?:/\s*)?([^\n]+?)(?:\s*[-\n]|$)',
            re.MULTILINE,
        )

        for regex, key in [(male_re, 'male'), (female_re, 'female')]:
            for match in regex.finditer(description_text):
                height_str = match.group(1)
                job_str = (match.group(2) or '').strip()
                # 불필요한 접미어 제거
                job_str = re.sub(r'\s*[-\–\—].*$', '', job_str).strip()
                if any(w in job_str for w in skip_words):
                    continue
                if not job_str and not height_str:
                    continue
                entry: dict = {}
                if height_str:
                    try:
                        entry['height'] = int(height_str)
                    except (ValueError, TypeError):
                        pass
                if job_str:
                    entry['job'] = job_str
                if entry:
                    result[key].append(entry)

        if result['male'] or result['female']:
            return result

        # 패턴 2: "남: 직업1, 직업2, ..." / "여: 직업1, 직업2, ..."
        male_jobs_m = re.search(r'남\s*[:：]\s*([^\n]+)', description_text)
        female_jobs_m = re.search(r'여\s*[:：]\s*([^\n]+)', description_text)

        if male_jobs_m:
            raw = male_jobs_m.group(1)
            jobs = [j.strip() for j in re.split(r'[,，、]', raw) if j.strip()]
            result['male'] = [
                {'job': j} for j in jobs
                if j and '등' not in j and len(j) < 20
            ]
        if female_jobs_m:
            raw = female_jobs_m.group(1)
            jobs = [j.strip() for j in re.split(r'[,，、]', raw) if j.strip()]
            result['female'] = [
                {'job': j} for j in jobs
                if j and '등' not in j and len(j) < 20
            ]

        if result['male'] or result['female']:
            return result
        return None

    def _parse_age_group_label_from_items(self, select_items: list[dict]) -> Optional[str]:
        """selectItems 이름에서 나이대 라벨 추출 (구형 호환)"""
        for item in select_items:
            name = item.get('name', '')
            m = AGE_RANGE_RE.search(name)
            if m:
                return f"{m.group(1)}~{m.group(2)}년생"
        return None

    # ─── 메인 변환 (상품 → 일정별 이벤트 목록) ─────────────────────────────────

    def _regular_options(self, slots):
        """동일 상품·시각의 별도 1인추가 옵션이 기본 회차를 덮지 않게 한다."""
        extra = [(sc, items) for sc, items in slots
                 if items and all('1인추가' in (it.get('name') or '').split('_') for it in items)]
        if not extra:
            return slots
        base = [(sc, items) for sc, items in slots if (sc, items) not in extra]
        # 정규 양쪽 가격이 있고 같은 지점의 추가 모집이 끝났을 때만 기본 회차 사용.
        def venues(items):
            return {v for v in VENUE_KW if any(v in (it.get('name') or '') for it in items)}

        if (len(base) == 1 and all(self._parse_gender_items(base[0][1])[:2])
                and all(sc.get('quota') == 1 and sc.get('remains') == 0
                        and all(it.get('remains') == 0 for it in items)
                        and venues(items) == venues(base[0][1]) for sc, items in extra)):
            return base
        self._mark_incomplete()
        self.logger.warning(f"프립 회차 추가 옵션 구분 불가: {[sc.get('id') for sc, _ in slots]}")
        return []

    def sample_prices(self, source_urls: list[str]) -> list[EventModel]:
        """가격 검증 전용: 지정한 상품·회차만 조회하며 저장 경로에는 넘기지 않는다."""
        self.collection_complete = False
        self.DELETE_STALE = False
        targets = set(source_urls)
        product_ids = list(dict.fromkeys(
            m.group(1) for url in source_urls
            if (m := re.fullmatch(re.escape(FRIP_BASE) + r'/products/(\d+)#evt=\d{12}(?:-.+)?', url))
        ))
        events = []
        with httpx.Client(timeout=20) as client:
            for pid in product_ids:
                events.extend(self._product_to_events(
                    {'id': pid, '_category': MEETING_CATEGORY_ID}, client, targets))
        return [e for e in events if e.source_url in targets]

    def _product_to_events(self, node: dict, client: httpx.Client,
                           target_urls: Optional[set[str]] = None) -> list[EventModel]:
        """상품 하나의 모든 일정을 이벤트로. 상품정보(제목·설명·지역·썸네일)는 1회,
        일정별 selectItems로 나이/성별가격/잔여석을 뽑아 각각 이벤트 생성."""
        try:
            title = node.get('title') or ''
            product_id = str(node.get('id'))
            # 미팅(2834) 카테고리는 카테고리 자체가 소개팅 → 제목 키워드 필터 면제.
            # 소셜/파티 카테고리에는 북토킹·타로 등 비소개팅이 섞여 제목으로 걸러야 한다.
            exempt = node.get('_category') == MEETING_CATEGORY_ID
            # 시즌 홍보 제목에는 인원 비율만 남기도 한다. 운동·강의 등은 비율만으로 허용하지 않는다.
            needs_evidence = not exempt and not any(kw in title for kw in TITLE_KEYWORDS)
            singlerun = '싱글런' in title
            highball = product_id == '171806'
            if needs_evidence and not highball and not singlerun and not re.search(r'(?<!\d)([2-9]|[1-9]\d)\s*[:대]\s*\1(?!\d)', title):
                return []
            area = node.get('areaName') or ''

            # ── 상품 상세(설명·recommendedAge) 1회 ──
            detail = self._fetch_detail(product_id, client)
            description_text = ''
            recommended_age: Optional[int] = None
            if detail:
                if not title:
                    title = detail.get('title') or ''
                contents = detail.get('contents') or []
                html_parts = [c.get('content', '') for c in contents if c.get('content')]
                full_html = ' '.join(html_parts)
                if full_html:
                    description_text = self._html_to_text(full_html)
                rec_age = (detail.get('frip') or {}).get('recommendedAge')
                if rec_age and int(rec_age) > 0:
                    recommended_age = int(rec_age)

            if highball:
                # 할인 제목만으로 일반 행사를 포함하지 않는다. 기존 ID 재조회에도 같은 기준 적용.
                if (not detail or str(detail.get('id')) != product_id or
                        not all(token in description_text for token in ('소울메이트','커플 탄생','호스트밀착케어'))):
                    self._mark_incomplete()
                    return []
                has_equal_counts = bool(re.search(r'남자 (\d+)명[^0-9]{0,16}여자 \1명', description_text))
            elif needs_evidence:
                if not detail or str(detail.get('id')) != product_id or not description_text:
                    self._mark_incomplete()
                    self.logger.warning(f'프립 상품 {product_id} 소개팅 상세 설명 미확인')
                    return []
                # 소셜 카테고리의 싱글런은 일반 운동과 구분할 수 있는 본문 근거가 필요하다.
                if singlerun:
                    if not ('러닝 소개팅' in description_text and '호감 매칭' in description_text):
                        return []
                elif not ('와인 소개팅' in description_text or (
                        '매칭' in title and '와인' in title
                        and '성비' in description_text and '커플 탄생' in description_text)):
                    return []
                if not singlerun and '와인' not in title and '와인 소개팅' in description_text:
                    title = '와인 소개팅 · ' + title
            region = resolve_region(region_phrase=area or None, title=title,
                                    body=description_text or None)
            thumbnails: list[str] = []
            # 목록에서 빠져 기존 상품 ID로 다시 조회한 경우도 같은 상품의 대표 이미지를 쓴다.
            headers = node.get('headerContents') or []
            if detail and str(detail.get('id')) == product_id:
                headers = headers + (detail.get('headerContents') or [])
            for hc in headers:
                thumb = ((hc or {}).get('content') or {}).get('thumbnail')
                if thumb:
                    thumbnails.append(thumb)
                    break
            theme = ['일반']
            if '와인' in title:
                theme = ['와인']
            elif '쿠킹' in title or '요리' in title:
                theme = ['쿠킹']
            desc_clean = sanitize_text(description_text, 6000) if description_text else None
            title_clean = sanitize_text(f'[프립] {title}', 80)

            # ── 전체 일정 조회 → 일정별 이벤트 ──
            KST = timezone(timedelta(hours=9))
            now_utc = datetime.now(timezone.utc)
            horizon = now_utc + timedelta(days=62)
            schedules = self._fetch_schedules_multi(product_id, client)
            events: list[EventModel] = []
            slots = {}
            for sc in schedules:
                event_date = datetime.fromtimestamp(sc['startedAt'] / 1000, tz=timezone.utc)
                if event_date < now_utc or event_date > horizon:
                    continue
                sid = sc['id']
                kst = event_date.astimezone(KST)
                anchor = kst.strftime("%Y%m%d%H%M")
                if highball:
                    # 같은 날짜의 본문 행사 시간과 예약 데이터가 다르면 분 단위로 별개 행이 생긴다.
                    starts = {(int(h), int(m)) for month, day, h, m in re.findall(
                        r'(?<!\d)(\d{1,2})\.(\d{1,2})\s*\([월화수목금토일]\)\s*'
                        r'(\d{1,2}):(\d{2})\s*[~～]\s*\d{1,2}:\d{2}', description_text)
                              if (int(month), int(day)) == (kst.month, kst.day)}
                    if starts and starts != {(kst.hour, kst.minute)}:
                        self._mark_incomplete()
                        self.logger.warning(f'프립 상품 {product_id} 예약 {kst:%m/%d %H:%M} 본문 시간 {sorted(starts)} 불일치 보류')
                        continue
                if target_urls is not None and not any(
                    u == f'{FRIP_BASE}/products/{product_id}#evt={anchor}'
                    or u.startswith(f'{FRIP_BASE}/products/{product_id}#evt={anchor}-')
                    for u in target_urls
                ):
                    continue
                slots.setdefault(event_date, []).append((sc, self._fetch_select_items(product_id, sid, client)))

            for sc, select_items in (pair for group in slots.values() for pair in self._regular_options(group)):
                event_date = datetime.fromtimestamp(sc['startedAt'] / 1000, tz=timezone.utc)
                kst = event_date.astimezone(KST)
                anchor = kst.strftime("%Y%m%d%H%M")

                # 한 일정에 지점이 여러 개면(예: 사당+수원 각각 가격) 지점별로 분리 → 각각 이벤트.
                # 지점 1개(또는 0개)면 분리 안 함(전체 옵션 사용) — 가격옵션에 지점 키워드가
                # 없어도 누락 안 되게. 2개 이상일 때만 지점 키워드로 옵션을 나눈다.
                venues = list(dict.fromkeys(
                    kw for kw in VENUE_KW if any(kw in (it.get('name') or '') for it in select_items)))
                multi = len(venues) >= 2
                if multi:
                    groups = [(v, [it for it in select_items if v in (it.get('name') or '')]) for v in venues]
                else:
                    groups = [(venues[0] if venues else None, select_items)]

                for v, v_items in groups:
                    pm, pf, sm, sf, cm, cf = self._parse_gender_items(v_items)
                    if pm is None and pf is None:
                        continue  # 이 지점에 판매 옵션 없음
                    scoped = product_id == '190954'
                    age_text = _solooff_age_text(description_text, kst) if scoped else description_text
                    amin, amax, disp = self._parse_age_smart(
                        v_items, '' if scoped else title, age_text, recommended_age)
                    # 기본 표시(남/여 동일): disp('2030' 등) 또는 'min~max'
                    male_disp = female_disp = disp or (f'{amin}~{amax}' if (amin and amax) else None)
                    # ⚠️ 옵션 자체가 성별로 나뉘고 한쪽에만 나이가 있으면 그대로 반영한다.
                    #    예전엔 전체 옵션을 뭉쳐 한 범위를 만들고 남·여에 똑같이 넣어,
                    #    사이트에 근거가 없는 성별 나이를 만들어냈다(2026-07-29 오너 지적).
                    gm, gf = self._parse_age_by_gender(v_items)
                    if gm is not None or gf is not None:
                        mmin, mmax, mlab = gm or (None, None, None)
                        fmin, fmax, flab = gf or (None, None, None)
                        male_disp = mlab or (f'{mmin}~{mmax}' if (mmin and mmax) else None)
                        female_disp = flab or (f'{fmin}~{fmax}' if (fmin and fmax) else None)
                        # 필터용 숫자 범위는 있는 쪽들의 합집합
                        lows = [x for x in (mmin, fmin) if x]
                        highs = [x for x in (mmax, fmax) if x]
                        if lows and highs:
                            amin, amax = min(lows), max(highs)
                    # 옵션에 나이 없고 본문에 성별 구분(남:/여:)이 있으면 남/여 각각 + 필터는 union
                    elif amin and not self._parse_age_from_items(v_items)[0]:
                        g = self._gender_age_from_text(age_text)
                        if g:
                            (mmin, mmax), (fmin, fmax) = g
                            male_disp, female_disp = f'{mmin}~{mmax}', f'{fmin}~{fmax}'
                            amin, amax = min(mmin, fmin), max(mmax, fmax)
                    if product_id == '193596':
                        # 싱글런의 '3040' 홍보 문구보다 명시적 참가 연령을 우선한다.
                        amin = amax = male_disp = female_disp = None
                        limits = set(re.findall(r'(?:참가 연령\s*[:：]\s*|본 프로그램은\s*)(\d{2})\s*~\s*(\d{2})세', description_text))
                        if detail and str(detail.get('id')) == product_id and len(limits) == 1:
                            low, high = map(int, limits.pop())
                            if 18 <= low <= high <= 99:
                                amin, amax = low, high
                                male_disp = female_disp = f'{low}~{high}'
                    elif needs_evidence:
                        # 여러 연령별 요금 중 일부만 읽은 범위나 홍보 본문 '2030'은 지원 조건이 아니다.
                        amin = amax = male_disp = female_disp = None
                        def tier_age(gender, other):
                            tiers = [it for it in v_items if gender in (it.get('name') or '')
                                     and '공지' not in it['name'] and '사진 검수' not in it['name']]
                            if not tiers or not all(_birth_range(it['name']) and other not in it['name']
                                                    for it in tiers):
                                return None
                            lo, hi, _ = self._parse_age_from_items(tiers)
                            return f'{lo}~{hi}' if lo and hi else None
                        male_disp = tier_age('남', '여')
                        female_disp = tier_age('여', '남')
                    price_detail = None
                    session_title = title_clean
                    if highball:
                        terms = _highball_terms(v_items, kst.year)
                        if not terms:
                            self._mark_incomplete()
                            self.logger.warning(f'프립 상품 {product_id} {kst:%Y-%m-%d %H:%M} 성별 티켓 가격·연령 불일치')
                            continue
                        ages,price_detail = terms
                        if not has_equal_counts and not _highball_announcement_matches(description_text, kst, ages):
                            self._mark_incomplete()
                            self.logger.warning(f'프립 상품 {product_id} {kst:%m/%d} 본문 모집 조건 미확인')
                            continue
                        pm,pf = (price_detail[g]['regular'] for g in ('male','female'))
                        male_disp,female_disp = (f'{min(a)}~{max(a)}' for a in ages.values())
                        combined = ages['male'] | ages['female']
                        amin,amax = min(combined),max(combined)
                        session_title = '[프립] 소울메이트 2030 하이볼파티'
                    if not v and v_items and all('가양점' in (it.get('name') or '') for it in v_items):
                        v = '가양'
                    if v:
                        sched_region = resolve_region(region_phrase=v, title=title, body=None)
                    else:
                        ww_venue = _weekday_weekend_venue(title, kst)
                        sched_region = (
                            resolve_region(region_phrase=ww_venue, title=title, body=None)
                            if ww_venue else region
                        )
                    if sc.get('remains') == 0:
                        if sm is None:
                            sm = 0
                        if sf is None:
                            sf = 0
                    su = f'{FRIP_BASE}/products/{product_id}#evt={anchor}'
                    if multi and v:
                        su += f'-{v}'  # 같은 일정 다지점 → source_url 유니크
                    model = _AgeUnconfirmed if (scoped or product_id == '193596') and not (male_disp or female_disp) else EventModel
                    events.append(model(
                        title=session_title, description=desc_clean, price_detail=price_detail,
                        event_date=event_date, location_region=sched_region,
                        location_detail='가양점' if v == '가양' else (area or None),
                        price_male=pm, price_female=pf, gender_ratio=None,
                        source_url=su, thumbnail_urls=thumbnails, theme=theme,
                        seats_left_male=sm, seats_left_female=sf,
                        capacity_male=cm, capacity_female=cf,
                        age_range_min=amin, age_range_max=amax,
                        age_male=male_disp, age_female=female_disp,
                    ))
            return events
        except Exception as e:
            self._mark_incomplete()
            self.logger.warning(f'프립 상품 파싱 실패 {node.get("id")}: {e}')
            return []

    def _node_to_event_OLD(self, node: dict, client: httpx.Client) -> Optional[EventModel]:
        try:
            ts = node.get('scheduleFirstDate')
            if not ts:
                return None

            event_date = datetime.fromtimestamp(int(ts) / 1000, tz=timezone.utc)
            if event_date < datetime.now(timezone.utc):
                return None

            title = node.get('title') or ''
            if not any(kw in title for kw in ['소개팅', '미팅', '로테이션', '파티', '번개', '썸', '솔로']):
                return None

            area = node.get('areaName') or ''

            product_id = str(node.get('id'))

            # ── 1) 스케줄 조회 ──
            schedule = self._fetch_schedule(product_id, client)
            schedule_id = schedule.get('id') if schedule else None

            # ── 2) selectItems 조회 ──
            select_items = self._fetch_select_items(product_id, schedule_id, client)

            # ── 3) 성별 가격·잔여석·정원 파싱 ──
            price_male, price_female, seats_left_male, seats_left_female, capacity_male, capacity_female = \
                self._parse_gender_items(select_items)

            # fallback: salePrice 사용
            if price_male is None and price_female is None:
                sale_price = node.get('salePrice')
                if sale_price:
                    try:
                        price_val = int(float(str(sale_price)))
                        price_male = price_val
                        price_female = price_val
                    except (ValueError, TypeError):
                        pass

            # ── 4) 상품 상세 조회 (description + recommendedAge) ──
            detail = self._fetch_detail(product_id, client)
            description_text = ''
            recommended_age: Optional[int] = None
            if detail:
                # contents HTML → plain text
                contents = detail.get('contents') or []
                html_parts = [c.get('content', '') for c in contents if c.get('content')]
                full_html = ' '.join(html_parts)
                if full_html:
                    description_text = self._html_to_text(full_html)

                frip_info = detail.get('frip') or {}
                rec_age = frip_info.get('recommendedAge')
                if rec_age and int(rec_age) > 0:
                    recommended_age = int(rec_age)

            # ── 지역 결정 (areaName 우선, 조합지역 "동대문·성북" 등 유지) ──
            region = resolve_region(
                region_phrase=area or None,
                title=title,
                body=description_text or None,
            )

            # ── 5) 나이대 파싱 ──
            age_range_min, age_range_max, age_group_label = self._parse_age_info(
                select_items, description_text, recommended_age
            )

            # ── 6) participant_stats 파싱 ──
            participant_stats: Optional[dict] = None
            if description_text:
                participant_stats = self._parse_participant_stats(description_text)
                # selectItems 기반 seats 정보 병합
                if participant_stats is not None:
                    if seats_left_male is not None:
                        participant_stats['seats_left_male'] = seats_left_male
                    if seats_left_female is not None:
                        participant_stats['seats_left_female'] = seats_left_female

            # ── 7) 썸네일 ──
            thumbnails: list[str] = []
            for hc in node.get('headerContents') or []:
                thumb = (hc.get('content') or {}).get('thumbnail')
                if thumb:
                    thumbnails.append(thumb)
                    break

            # ── 8) 테마 ──
            theme = ['일반']
            if '와인' in title:
                theme = ['와인']
            elif '쿠킹' in title or '요리' in title:
                theme = ['쿠킹']

            source_url = f'{FRIP_BASE}/products/{product_id}'

            return EventModel(
                title=sanitize_text(f'[프립] {title}', 80),
                description=sanitize_text(description_text, 6000) if description_text else None,
                event_date=event_date,
                location_region=region,
                location_detail=area or None,
                price_male=price_male,
                price_female=price_female,
                gender_ratio=None,
                source_url=source_url,
                thumbnail_urls=thumbnails,
                theme=theme,
                seats_left_male=seats_left_male,
                seats_left_female=seats_left_female,
                capacity_male=capacity_male,
                capacity_female=capacity_female,
                age_range_min=age_range_min,
                age_range_max=age_range_max,
                age_group_label=age_group_label,
                participant_stats=participant_stats,
            )
        except Exception as e:
            self.logger.warning(f'프립 노드 파싱 실패: {e}')
            return None
