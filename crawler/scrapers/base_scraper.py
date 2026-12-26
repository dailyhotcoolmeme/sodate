import re
import time
from abc import ABC, abstractmethod
from datetime import datetime, timezone, timedelta
from typing import Optional

KST = timezone(timedelta(hours=9))

from models.event import EventModel
from utils.supabase_client import get_supabase
from utils.logger import get_logger
from utils.date_filter import is_within_one_month
from utils.hashtags import derive_hashtags, derive_socialing_hashtags
from utils.thumbnail import optimize_thumbnails
from utils.diff import changed_fields


# 오류 페이지의 <title>이 모임명으로 저장되는 것을 막는다.
# 2026-07-30: 모드파티 상세가 일시적으로 403을 내던 순간에 크롤이 돌아
# 앱에 "[모드파티] Error 403 (Forbidden)" 이라는 모임 2건이 노출됐다.
# 업체마다 다른 CDN/서버 오류 페이지를 다 알 수 없으니 공통 지점에서 걸러낸다.
# 정상 제목의 '403호' 같은 표기를 잡지 않도록, 숫자 단독은 오류 문구와 함께 있을 때만 본다.
# 2026-09-04: 영어·숫자 오류만 잡고 **한국어 오류 문구를 안 잡아** 또 뚫렸다.
# 아임웹이 상세를 못 열 때 og:title 이 "접속할 수 없어요" 인데, 그게 그대로 모임명이 되어
# "[로꼬] 접속할 수 없어요" 8건이 앱에 노출됐다(오너 제보). 같은 자리에서 세 번째 사고다.
_ERROR_TITLE_RE = re.compile(
    r'(error\s*\d{3}'
    r'|\b(?:40[0-9]|41[0-9]|429|50[0-9])\b\s*(?:error|forbidden|not\s*found)'
    r'|forbidden|not\s+found|bad\s*gateway|service\s*unavailable'
    r'|gateway\s*time\s*-?\s*out|access\s*denied|access\s*restricted'
    r'|접근\s*거부|잘못된\s*요청'
    # 한국어 오류 페이지 문구
    r'|접속할\s*수\s*없'
    r'|페이지를?\s*찾을\s*수\s*없'
    r'|찾을\s*수\s*없는\s*페이지'
    r'|존재하지\s*않는\s*(?:페이지|상품|게시)'
    r'|삭제된\s*(?:페이지|상품|게시)'
    r'|일시적으로\s*(?:이용|접속)'
    r'|서비스\s*점검'
    r'|권한이\s*없'
    r'|오류가\s*발생'
    r'|잠시\s*후\s*다시)',
    re.IGNORECASE,
)


# 업체 접두사("[로꼬] " 등)를 떼고 남은 게 HTTP 상태코드 숫자 하나뿐이면 오류 페이지다.
# 2026-08-14: 로꼬 상세가 403을 내던 순간 그 페이지 <title>이 그냥 "403"이었다.
# 위 정규식은 숫자 뒤에 error/forbidden 같은 단어가 붙은 것만 잡게 되어 있어 이걸
# 통째로 빠져나갔고, "[로꼬] 403"이라는 모임 2건이 15일간 앱에 노출됐다.
_BARE_STATUS_TITLE_RE = re.compile(r'^\s*(?:\[[^\]]{1,20}\]\s*)?[1-5]\d{2}\s*$')


def looks_like_error_title(title: Optional[str]) -> bool:
    """모임명이 서버 오류 페이지에서 긁혀온 것처럼 보이면 True."""
    if not title:
        return False
    return bool(_ERROR_TITLE_RE.search(title)) or bool(_BARE_STATUS_TITLE_RE.match(title))


class BaseScraper(ABC):
    # 기본은 가격/좌석을 크롤러가 안 쓴다(관리자 전용). 단, 업체 공식 소스에서
    # 정확히 뽑는 스크래퍼는 WRITES_PRICE=True 로 가격을 채운다(예: 모드파티).
    WRITES_PRICE = False
    # 성별 옵션 조회 실패 시 None은 가격 삭제가 아니다(모드파티).
    PRESERVE_MISSING_PRICES = False

    # True면 이번 크롤에 없는 미검증 이벤트를 삭제한다(매진·삭제된 옛 회차 자동 정리).
    # 업체 공식 소스에서 전체 일정을 안정적으로 뽑는 스크래퍼만 켠다(예: 모드파티).
    DELETE_STALE = False

    # True면 좌석/정원도 크롤러가 채운다(품절·잔여석 표시용). 업체 공식소스에서 정확히 뽑는 경우만.
    WRITES_SEATS = False

    # True면 성별 나이(age_male/female)의 정본이다 → None도 그대로 기록해 옛 값을 지운다.
    # (기본 False: 나이 미설정 스크래퍼가 기존값 지우지 않도록 None은 upsert에서 제외)
    WRITES_AGE = False

    def __init__(self, company_slug: str):
        self.company_slug = company_slug
        self.supabase = get_supabase()
        self.logger = get_logger(company_slug)
        self.company_id: Optional[str] = None
        self.company_name: Optional[str] = None

    def is_gone(self, source_url: str) -> Optional[bool]:
        """이 일정이 업체 사이트에서 «정말로» 사라졌는지 확인한다.

        True  = 확실히 사라짐(지워도 된다)
        False = 아직 살아있음(지우면 안 된다)
        None  = 확인 불가(보수적으로 보존한다)

        기본 구현은 확인하지 않는다(=None). 상세 주소 하나로 생사를 확인할 수 있는
        스크래퍼만 재정의한다. 재정의하면 삭제 전에 «한 건씩» 확인한다.
        """
        return None

    def _select_all(self, columns: str, gte: Optional[tuple] = None, **filters) -> list[dict]:
        """events 를 «전부» 읽는다.

        ⚠️ 2026-09-10 사고. Supabase(PostgREST)는 한 번에 최대 1000행만 돌려준다.
        그동안 이 제한 없이 select 하던 곳이 두 군데 있었는데, 문토처럼 1000건이
        넘는 업체에서 나머지가 통째로 빠졌다. 그 결과
          · 사라진 모임이 삭제 검사에서 제외돼 앱에 계속 남았고(실측 6.7%)
          · 기존 값을 못 읽어 «안 바뀐 행»까지 매번 다시 써서 전송량을 낭비했다
        그래서 1000행씩 끝까지 이어 읽는다.
        """
        PAGE = 1000
        rows: list[dict] = []
        start = 0
        while True:
            q = self.supabase.table('events').select(columns)
            for col, val in filters.items():
                q = q.eq(col, val)
            if gte:
                q = q.gte(gte[0], gte[1])
            chunk = q.range(start, start + PAGE - 1).execute().data or []
            rows.extend(chunk)
            if len(chunk) < PAGE:
                return rows
            start += PAGE

    def get_company_id(self) -> str:
        if self.company_id:
            return self.company_id
        # name도 같이 가져와 캐싱(2026-08-14) — events.company_name(검색용) 채우는 데 씀.
        # 쿼리 자체는 그대로(컬럼만 하나 늘림), 추가 왕복 없음.
        result = (
            self.supabase.table('companies')
            .select('id,name')
            .eq('slug', self.company_slug)
            .single()
            .execute()
        )
        self.company_id = result.data['id']
        self.company_name = result.data['name']
        return self.company_id

    @abstractmethod
    def scrape(self) -> list[EventModel]:
        """업체 사이트에서 이벤트 목록을 스크래핑하여 반환"""
        pass

    def _load_type_hashtags(self, company_id: str) -> list[dict]:
        """이 업체의 상세 이미지 유형 중 해시태그가 등록된 것들.
        매칭 규칙은 admin(matchImageType.ts)·앱(resolveDescImages)과 동일해야 한다:
        제목에 검색어가 들어가면 그 유형, 여러 개면 걸린 검색어가 가장 긴 쪽이 이긴다."""
        try:
            rows = (
                self.supabase.table('company_image_types')
                .select('match_keywords,hashtags')
                .eq('company_id', company_id)
                .execute()
            ).data or []
            return [r for r in rows if r.get('hashtags')]
        except Exception:
            return []

    @staticmethod
    def _type_hashtags_for(title: str, typed: list[dict]) -> Optional[list]:
        hay = (title or '').lower()
        best = None  # (len, hashtags)
        for t in typed:
            for k in (t.get('match_keywords') or []):
                k = str(k).strip()
                if k and k.lower() in hay:
                    if best is None or len(k) > best[0]:
                        best = (len(k), t['hashtags'])
        return best[1] if best else None

    def save_events(self, events: list[EventModel]) -> dict:
        """이벤트를 Supabase에 upsert 저장"""
        company_id = self.get_company_id()
        # 오너가 상세 이미지 유형에 등록한 해시태그(2026-07-29). 매칭되는 모임은
        # 자동 생성 태그 대신 이걸 단다. 없으면 기존대로.
        typed_hashtags = self._load_type_hashtags(company_id)
        new_count = 0
        updated_count = 0
        failed_count = 0
        current_urls = {e.source_url for e in events}

        # 관리자 검증완료(verified) 이벤트는 크롤러가 절대 건드리지 않는다 → 입력한 가격·연령 영구 보존.
        verified_urls: set = set()
        try:
            vrows = self._select_all('source_url', company_id=company_id, verified=True)
            for row in vrows:
                if row.get('source_url'):
                    verified_urls.add(row['source_url'])
        except Exception as e:
            self.logger.warning(f"verified 목록 조회 실패(계속 진행): {e}")

        # 바뀐 필드만 쓰려고 이 업체의 현재 행을 한 번에 읽어 둔다(source_url 기준).
        # base_scraper는 하루 2회(정기 크롤)만 도므로 이 읽기 부담은 무시할 수준이고,
        # 대신 값이 그대로인 이벤트는 write 자체를 건너뛴다. docs/disk-io-fix-design.md
        cur_by_url: dict = {}
        try:
            crows = self._select_all('*', company_id=company_id, is_active=True)
            for row in crows:
                if row.get('source_url'):
                    cur_by_url[row['source_url']] = row
        except Exception as e:
            # 못 읽으면 예전처럼 무조건 쓰기로 안전하게 폴백(비어 있으면 전부 변경으로 판정).
            self.logger.warning(f"현재 행 조회 실패, 무조건 쓰기로 진행: {e}")

        for event in events:
            # 검증완료 이벤트는 스킵(관리자 입력값 보존)
            if event.source_url in verified_urls:
                updated_count += 1
                continue

            data = event.model_dump()

            # 오류 페이지 제목은 저장하지 않는다. 이번 응답을 못 믿는 상황이므로
            # 기존 행도 건드리지 않고 넘긴다(정상 응답 때 갱신된다).
            if looks_like_error_title(data.get('title')):
                self.logger.warning(f"오류 페이지 제목으로 보여 건너뜀: {data.get('title')!r} ({event.source_url})")
                current_urls.discard(event.source_url)
                continue

            data['company_id'] = company_id
            # 검색용 동기화 컬럼(2026-08-14) — DB 트리거로 하다가 크롤러 대량 upsert와
            # 겹쳐 리소스 고갈로 서비스 전체가 멈춘 사고가 있어(20260814b 마이그레이션
            # 참고), 트리거 대신 이미 아는 값을 그냥 같이 써넣는 방식으로 바꿨다 —
            # 추가 쿼리 없음.
            if self.company_name:
                data['company_name'] = self.company_name
            data['crawled_at'] = datetime.now(timezone.utc).isoformat()

            # 정원/잔여석/가격은 기본적으로 크롤러가 쓰지 않는다(관리자 전용). upsert 데이터에서 제거 →
            # 신규 행은 NULL, 기존 행은 관리자 입력값이 덮이지 않는다.
            # 단, WRITES_PRICE 스크래퍼는 업체 공식소스에서 뽑은 가격을 유지한다.
            # 남·여 모두 매진이면 이벤트 전체 마감(is_closed=True) → 앱 마감 오버레이 표시.
            # WRITES_SEATS(좌석 신뢰) 업체만. 스크래퍼가 이미 True로 준 값은 유지.
            if self.WRITES_SEATS:
                _sm = data.get('seats_left_male')
                _sf = data.get('seats_left_female')
                # 원본 사이트 오버부킹 등으로 음수가 나올 수 있음 — DB check constraint(>=0)
                # 위반으로 이 행만 조용히 저장 실패하던 것 방지(2026-07-25, 프립에서 발견).
                if _sm is not None and _sm < 0:
                    _sm = data['seats_left_male'] = 0
                if _sf is not None and _sf < 0:
                    _sf = data['seats_left_female'] = 0
                _both_sold = (_sm is not None and _sf is not None and _sm <= 0 and _sf <= 0)
                data['is_closed'] = bool(data.get('is_closed')) or _both_sold

                # 정원 0 은 "정원 정보 없음"으로 본다. DB 제약이 capacity_* > 0 이라
                # 0 을 그대로 쓰면 그 이벤트만 조용히 저장 실패한다(2026-08-31, 프립
                # 상품 191066 에서 5건 유실 — 프립이 성별 옵션 quota 를 0 으로 내려줬다).
                # 음수 좌석과 같은 성격의 방어라 여기 함께 둔다.
                for _k in ('capacity_male', 'capacity_female'):
                    if data.get(_k) is not None and data[_k] <= 0:
                        data[_k] = None

            _strip = []
            if not self.WRITES_SEATS:
                _strip += ['capacity_male', 'capacity_female', 'seats_left_male', 'seats_left_female']
            if not self.WRITES_PRICE:
                _strip += ['price_male', 'price_female']
            for _k in _strip:
                data.pop(_k, None)
            if self.PRESERVE_MISSING_PRICES:
                for _k in ('price_male', 'price_female', 'price_detail'):
                    if data.get(_k) is None:
                        data.pop(_k, None)

            # ⚠️ 크롤러가 값을 안 준(None) 성별 나이표시는 upsert에서 제외 → 기존값(스크래퍼/관리자 입력) 보존.
            #    (age_male/female를 세팅 안 하는 스크래퍼가 기존 나이를 None으로 덮어써 지우던 버그 방지)
            #    단 WRITES_AGE(나이 정본) 업체는 None도 기록해 옛 잘못된 값을 지운다.
            if not self.WRITES_AGE:
                for _k in ('age_male', 'age_female'):
                    if data.get(_k) is None:
                        data.pop(_k, None)

            # 썸네일이 비었으면 upsert에서 제외 → 기존 썸네일을 빈 배열로 지우지 않는다.
            # (목록 API에서 빠진 상품을 ID로만 재조회할 때 썸네일이 안 딸려오는 경우 대비)
            if not data.get('thumbnail_urls'):
                data.pop('thumbnail_urls', None)
            else:
                # 업체 CDN 원본을 그대로 쓰면 피드가 무거워진다(imweb 평균 907KB·최대 1.4MB).
                # 900px WebP 로 다시 구워 R2 에 재호스팅한다 — 자세한 근거와 실측은
                # utils/thumbnail.py 주석 참고. 실패하면 원본 URL 이 그대로 남아 크롤은 안 깨진다.
                data['thumbnail_urls'] = optimize_thumbnails(data['thumbnail_urls'])

            # 참석자 명단 이미지도 같은 이유로 None이면 upsert에서 제외(기존 값 보존).
            # R2 재업로드가 일시적으로 실패해도 이미 있던 이미지를 지우지 않는다 —
            # 실제 삭제는 아래 '지난 일정 정리'에서 R2 원본과 함께 명시적으로만 한다.
            if data.get('attendee_image_url') is None:
                data.pop('attendee_image_url', None)

            # 테마 — 소개팅은 전부 '소개팅'으로 일괄 고정(스크래퍼가 뭘 넣든 덮음).
            # 소셜링(2026-08-21)은 여기서 제외한다: 앱 필터가 socialing_category 로 나뉘므로,
            # 테마는 그 카테고리명을 넣어 준다(있으면). 없으면 스크래퍼가 넣은 값을 그대로 둔다.
            if data.get('event_type') == 'socialing':
                cat = data.get('socialing_category')
                data['theme'] = [cat] if cat else (data.get('theme') or [])
            else:
                data['theme'] = ['소개팅']

            # 해시태그 자동 생성 (admin 검수·수정 대상). theme는 그대로 두고 hashtags만 채운다.
            # 매칭이 없어 빈 배열이면 upsert에서 제외 → 기존(admin 편집) 값을 빈 배열로 덮지 않는다.
            if data.get('event_type') == 'socialing':
                # 소셜링(2026-08-21)은 소재·카테고리 기반 전용 사전을 쓴다(소개팅 키워드는 안 맞음).
                # admin 유형 태그(소개팅 큐레이션)는 소셜링에 없다.
                derived_hashtags = derive_socialing_hashtags(
                    title=data.get('title'),
                    category=data.get('socialing_category'),
                )
                type_tags: list[str] = []
            else:
                derived_hashtags = derive_hashtags(
                    title=data.get('title'),
                    description=data.get('description'),
                    region=data.get('location_region'),
                    age_min=data.get('age_range_min'),
                    age_max=data.get('age_range_max'),
                    extra=data.get('format'),
                )
                # 유형 해시태그가 매칭되면 그것이 우선(오너 큐레이션). 자동 태그는 그다음.
                type_tags = self._type_hashtags_for(data.get('title') or '', typed_hashtags)
            if type_tags:
                data['hashtags'] = type_tags
            elif derived_hashtags:
                data['hashtags'] = derived_hashtags
            else:
                data.pop('hashtags', None)

            # hashtags를 이번에 실제로 쓸 때만 검색용 합친 문자열도 같이 채운다 —
            # hashtags를 안 건드리는 경우(기존/admin 편집값 보존) hashtags_search도
            # 건드리지 않아야 서로 안 어긋난다.
            if 'hashtags' in data:
                data['hashtags_search'] = ' '.join(data['hashtags'])

            if isinstance(data['event_date'], datetime):
                dt = data['event_date']
                if dt.tzinfo is None:
                    # timezone 없는 datetime은 KST로 간주 후 UTC 변환
                    dt = dt.replace(tzinfo=KST).astimezone(timezone.utc)
                data['event_date'] = dt.isoformat()

                # 날짜 필터: 오늘 ~ 오늘+31일 범위만 저장
                if not is_within_one_month(dt):
                    self.logger.debug(
                        f"날짜 범위 초과 이벤트 건너뜀 ({dt.astimezone(KST).strftime('%Y-%m-%d')} KST): {event.source_url}"
                    )
                    continue

                # KST 기준 시간 검증 — 소개팅 모임은 오전 10시~밤 10시 사이에만 열린다
                # (오너 확인 2026-08-17). 요일은 구분하지 않는다: 실측상 평일에도 13~15시
                # 낮 모임(카페 자만추 등)이 상당수라 요일로 나누면 멀쩡한 게 잘려나간다.
                #
                # ⚠️ 상한이 23시였을 땐 23:50이 그대로 통과했다. 이 범위를 벗어난 값은 대개
                #    '모임 시각'이 아니다 — 문토 편지소개팅(id=670534)은 우편으로 진행해
                #    모일 자리가 아예 없는데 startDate에 '모집 마감'인 23:50이 들어와
                #    앱 목록 첫 줄에 떴다(오너 제보). 틀린 시간을 보여주느니 안 올린다.
                # 소셜링(2026-08-21)은 이 시간대 필터를 적용하지 않는다 — 아침 러닝(6~9시)·
                # 평일 밤·심야 모임이 정상이라 소개팅 기준(10~21시)으로 자르면 멀쩡한 게 날아간다.
                dt_kst = dt.astimezone(KST)
                if data.get('event_type') != 'socialing' and not (10 <= dt_kst.hour <= 21):
                    self.logger.warning(
                        f"모임 시간대(10~22시) 밖이라 건너뜀 ({dt_kst.strftime('%m/%d %H:%M')} KST): "
                        f"{(data.get('title') or '')[:40]} | {event.source_url}"
                    )
                    continue

            # age_range DB constraint 사전 검증 (age_range_min >= 18, age_range_max <= 60)
            if data.get('age_range_min') is not None and data['age_range_min'] < 18:
                self.logger.debug(
                    f"age_range_min 범위 초과({data['age_range_min']}) → None으로 초기화: {event.source_url}"
                )
                data['age_range_min'] = None
            if data.get('age_range_max') is not None and data['age_range_max'] > 60:
                self.logger.debug(
                    f"age_range_max 범위 초과({data['age_range_max']}) → None으로 초기화: {event.source_url}"
                )
                data['age_range_max'] = None

            try:
                cur = cur_by_url.get(event.source_url)
                if getattr(self, 'INSERT_ONLY', False) is True:
                    # 공개 상세 보완은 기존(비활성·검증·동시 등록 포함) 행을 덮어쓰지 않는다.
                    if cur is None:
                        res = self.supabase.table('events').insert(data).execute()
                        if not res.data:
                            raise RuntimeError('신규 일정 저장 응답 없음')
                        new_count += 1
                elif cur is None:
                    # 새 이벤트 — 그대로 insert. upsert 로 두면 on_conflict 로 안전하게 처리된다.
                    res = self.supabase.table('events').upsert(data, on_conflict='source_url').execute()
                    # ⚠️ 응답에 저장된 행이 없으면 "썼다고 했지만 안 들어간 것"이다.
                    #    2026-08-31 실제 사고: 프립 크롤이 "신규 246건"을 로그에 남겼는데
                    #    DB 에는 한 건도 안 들어가 있었다(그 시각 Supabase 엣지가 오류를
                    #    뱉던 중). 건수만 세고 결과를 안 보면 이런 날이 통째로 조용히 넘어간다.
                    if not getattr(res, 'data', None):
                        raise RuntimeError('저장 응답이 비어 있음 — 반영 안 됨')
                    new_count += 1
                else:
                    # 기존 이벤트 — 실제로 바뀐 필드만 update. 바뀐 게 없으면 write 를 건너뛴다
                    # (Disk IO 절감의 핵심). source_url·company_id 는 값이 같아 자동 제외된다.
                    #
                    # ⚠️ crawled_at 은 매번 현재시각이라 비교에 넣으면 항상 "변경"으로 잡혀
                    #    절감이 통째로 무의미해진다 — 비교에서 뺀다. 대신 실제로 바뀐 필드가
                    #    있을 때만 crawled_at 도 같이 갱신한다(= '마지막으로 값이 변한 시각').
                    #    워치독은 events.crawled_at 이 아니라 crawl_logs 를 보므로 영향 없다.
                    incoming_crawled = data.pop('crawled_at', None)
                    changed = changed_fields(cur, data)
                    if changed:
                        if incoming_crawled is not None:
                            changed['crawled_at'] = incoming_crawled
                        res = (
                            self.supabase.table('events')
                            .update(changed)
                            .eq('source_url', event.source_url)
                            .eq('verified', False)
                            .execute()
                        )
                        # 방금 읽어서 존재를 아는 행이라, 갱신 결과가 비면 반영 실패다.
                        if not getattr(res, 'data', None):
                            raise RuntimeError('갱신 응답이 비어 있음 — 반영 안 됨')
                    updated_count += 1
            except Exception as e:
                failed_count += 1
                self.logger.error(
                    f"이벤트 저장 실패: {event.source_url} - {e} "
                    f"(저장 시도한 데이터: age_range_min={data.get('age_range_min')}, "
                    f"age_range_max={data.get('age_range_max')})"
                )
                # 해당 이벤트만 스킵하고 계속 진행

        if getattr(self, 'partial_reason', None) or getattr(self, 'cleanup_skip_reason', None):
            # 확인된 회차는 위의 공통 저장·verified 보호·변경 필드 비교를 거쳤다.
            # 나머지는 과거/미래 여부와 무관하게 삭제·R2 정리하지 않는다.
            reason = getattr(self, 'partial_reason', None) or self.cleanup_skip_reason
            self.logger.warning(f'[{self.company_slug}] 기존 일정 정리 전부 생략: {reason}')
            return {'new': new_count, 'updated': updated_count, 'deleted': 0, 'failed': failed_count}

        # 지난 일정 정리 — 앱에 안 보이는데 DB에만 쌓여 스테일 판정(아래)의 분모를 왜곡한다.
        # 하루 여유를 둬서 당일 밤 일정이 시간대 오차로 지워지는 걸 막는다. verified는 보존.
        try:
            cutoff = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
            # 행을 지우기 전에 attendee_image_url을 먼저 확보해야 한다 — 지운 뒤엔 값을
            # 조회할 방법이 없어 R2에 원본 이미지만 영원히 남는다(2026-08-11).
            stale_rows = (
                self.supabase.table('events')
                .select('id,attendee_image_url')
                .eq('company_id', company_id)
                .eq('verified', False)
                .lt('event_date', cutoff)
                .execute()
            ).data or []
            for row in stale_rows:
                if row.get('attendee_image_url'):
                    from utils.r2_client import delete_by_public_url
                    delete_by_public_url(row['attendee_image_url'])
            past = (
                self.supabase.table('events')
                .delete()
                .eq('company_id', company_id)
                .eq('verified', False)
                .lt('event_date', cutoff)
                .execute()
            )
            if past.data:
                self.logger.info(f"[{self.company_slug}] 지난 일정 {len(past.data)}개 정리")
        except Exception as e:
            self.logger.warning(f"[{self.company_slug}] 지난 일정 정리 실패(계속): {e}")

        # 이번 크롤에 없는 미검증 이벤트 정리(매진·삭제·시간변경된 옛 회차). verified는 절대 안 건드림.
        deleted = 0
        if self.DELETE_STALE and current_urls:
            try:
                rows = self._select_all('id,source_url', company_id=company_id, verified=False)
                stale = [r for r in rows if r['source_url'] not in current_urls]

                # ⚠️ 2026-09-10 실측. «목록에 없다 = 없어졌다» 가 아니다. 문토 목록 API 는
                #    살아있는 모임도 일부만 돌려준다 — 삭제 후보 40건을 하나씩 열어보니
                #    10건(25%)이 멀쩡히 열렸다. 그대로 지우면 산 일정을 지운다.
                #    그래서 is_gone() 을 구현한 스크래퍼는 «진짜 사라졌다»고 확인된 것만 지운다.
                if type(self).is_gone is not BaseScraper.is_gone:
                    confirmed, kept = [], 0
                    for r in stale:
                        verdict = self.is_gone(r['source_url'])
                        if verdict is True:
                            confirmed.append(r)
                        else:
                            kept += 1          # False(살아있음) 또는 None(확인 불가) → 보존
                    if kept:
                        self.logger.info(
                            f"[{self.company_slug}] 삭제 후보 {len(stale)}건 중 {kept}건은 "
                            f"확인 결과 살아있거나 확인 불가 → 보존"
                        )
                    stale = confirmed

                stale_ids = [r['id'] for r in stale]

                # ⚠️ 부분 실패 방어. 사이트가 잠깐 죽거나 상품 목록을 절반만 긁어온 크롤에서
                #    그대로 지우면 멀쩡한 일정이 통째로 날아간다. 이번 크롤이 기존 대비
                #    너무 적게 가져왔으면 삭제를 건너뛴다(다음 정상 크롤에서 정리됨).
                #    '빈 배열이면 스킵'만으로는 9개 중 3개만 긁힌 경우를 못 막는다.
                keep = len(rows) - len(stale_ids)          # 이번에도 확인된 기존 이벤트
                # 정확히 절반만 남은 경우도 부분 수집으로 본다. 로꼬처럼 두 상품이
                # 같은 횟수의 일정을 가질 때 한 상품을 놓치면 6/12가 되어, '< 50%'
                # 조건으로는 살아 있는 다른 상품 일정을 지워 버린다.
                if rows and keep <= len(rows) * 0.5:
                    self.logger.warning(
                        f"[{self.company_slug}] 스테일 정리 건너뜀 — 기존 {len(rows)}건 중 "
                        f"{keep}건만 재확인됨(부분 실패 의심). 삭제 후보 {len(stale_ids)}건 보존"
                    )
                    stale_ids = []

                for i in range(0, len(stale_ids), 50):
                    self.supabase.table('events').delete().in_('id', stale_ids[i:i + 50]).execute()
                deleted = len(stale_ids)
                if deleted:
                    self.logger.info(f"[{self.company_slug}] 스테일 이벤트 {deleted}개 삭제(이번 크롤에 없음)")
            except Exception as e:
                self.logger.warning(f"[{self.company_slug}] 스테일 정리 실패(계속): {e}")

        if failed_count:
            self.logger.error(
                f"[{self.company_slug}] 저장 실패 {failed_count}건 "
                f"(성공 신규 {new_count} / 갱신 {updated_count})"
            )
        return {'new': new_count, 'updated': updated_count, 'deleted': deleted,
                'failed': failed_count}

    def log_result(
        self,
        status: str,
        events_found: int,
        new: int,
        updated: int,
        error: Optional[str] = None,
        duration_ms: int = 0,
    ):
        """크롤링 결과를 crawl_logs에 기록"""
        try:
            self.supabase.table('crawl_logs').insert({
                'company_id': self.get_company_id(),
                'status': status,
                'events_found': events_found,
                'events_new': new,
                'events_updated': updated,
                'error_message': error,
                'duration_ms': duration_ms,
            }).execute()
        except Exception as e:
            self.logger.error(f"crawl_logs 기록 실패: {e}")

    def _has_upcoming_events(self) -> bool:
        """이 업체에 앞으로 일정이 DB에 남아 있는지. 0건 크롤이 진짜 이상인지 판단용."""
        try:
            res = (
                self.supabase.table('events')
                .select('id', count='exact')
                .eq('company_id', self.get_company_id())
                .gte('event_date', datetime.now(timezone.utc).isoformat())
                .limit(1)
                .execute()
            )
            return (res.count or 0) > 0
        except Exception:
            return False   # 판단 못 하면 기존대로 success (오탐으로 알림 남발 방지)

    def run(self) -> dict:
        """전체 크롤링 실행 (스크래핑 → 저장 → 로그)"""
        start = time.time()
        try:
            self.logger.info(f"[{self.company_slug}] 크롤링 시작")
            events = self.scrape()
            self.logger.info(f"[{self.company_slug}] {len(events)}개 이벤트 발견")

            result = self.save_events(events)
            duration = int((time.time() - start) * 1000)

            # ⚠️ 0건인데 'success'로 남기면 아무도 모르는 채 그 업체 데이터가 낡아간다.
            #    사이트가 느려 상품 파싱이 무더기로 실패해도 예외가 아니라 조용히 0건이
            #    된다(2026-07-29 에모셔널오렌지: 252건 → 0건이 success로 기록됨).
            #    앞으로 일정이 남아 있는데 0건을 들고 왔으면 실패로 기록해 워치독이 잡게 한다.
            status = 'success'
            error_msg = None
            if not events and self._has_upcoming_events():
                status = 'failed'
                reason = getattr(self, 'partial_reason', '') or ''
                if reason.startswith(('Loco 원본 조회 중단: TimeoutError', '모드파티 로그인 페이지 시간 초과')):
                    error_msg = '수집 0건 — 원본 페이지 시간 초과, 기존 일정 보존'
                else:
                    error_msg = '수집 0건 — 기존 일정이 있는데 아무것도 못 가져옴(사이트 지연·파싱 깨짐 의심)'
                self.logger.error(f"[{self.company_slug}] {error_msg}")
            elif not events and getattr(self, 'empty_source_confirmed', False):
                # 원본 조회 성공 + 알려진 비일정 버튼만 존재 + DB 미래 일정 없음.
                # 성공의 근거를 로그에 남겨 파싱 실패 0건과 구분한다.
                error_msg = 'NO_PUBLISHED_EVENTS: 원본 목록 정상 조회, 게시된 신청 회차 없음'
            elif (events and not result['new'] and not result['updated']
                  and not result.get('failed') and self._has_upcoming_events()):
                # 과거/저장 범위 밖의 공고만 파싱되면 발견 수는 양수여도 기존
                # 미래 일정은 전혀 재확인하지 못했다. 이를 성공으로 숨기지 않는다.
                status = 'failed'
                error_msg = f'발견 {len(events)}건이나 반영 0건 — 기존 미래 일정 재확인 실패(날짜·시간 필터/원본 수집 확인 필요)'
                self.logger.error(f"[{self.company_slug}] {error_msg}")

            # ⚠️ 저장 실패는 크롤 실패로 기록한다 — 안 그러면 "성공"으로 남아 워치독이
            #    못 잡는다(2026-08-31: 프립 246건이 저장 안 됐는데 로그는 성공이었다).
            #    한두 건은 개별 상품 문제라 경고만, 10% 넘게 실패하면 크롤 자체가 실패다.
            failed = result.get('failed', 0)
            if failed:
                attempted = result['new'] + result['updated'] + failed
                msg = f'저장 실패 {failed}건 / 시도 {attempted}건'
                if failed > max(5, attempted * 0.1):
                    status = 'failed'
                    error_msg = f'{msg} — DB 반영이 대량으로 안 됨'
                    self.logger.error(f"[{self.company_slug}] {error_msg}")
                else:
                    error_msg = msg
                    self.logger.warning(f"[{self.company_slug}] {msg}")

            if status == 'success' and getattr(self, 'partial_reason', None):
                status = 'partial'
                error_msg = self.partial_reason

            self.log_result(
                status=status,
                events_found=len(events),
                new=result['new'],
                updated=result['updated'],
                error=error_msg,
                duration_ms=duration,
            )
            self.logger.info(
                f"[{self.company_slug}] 완료 - 신규: {result['new']}, 업데이트: {result['updated']}"
                + (f", 저장실패: {failed}" if failed else '')
            )
            return {'status': status, **result}

        except Exception as e:
            duration = int((time.time() - start) * 1000)
            self.logger.error(f"[{self.company_slug}] 크롤링 실패: {e}")
            self.log_result(
                status='failed',
                events_found=0,
                new=0,
                updated=0,
                error=str(e),
                duration_ms=duration,
            )
            return {'status': 'failed', 'error': str(e)}
