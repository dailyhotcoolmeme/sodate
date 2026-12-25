"""가격/완성도 정확도 점검 — 매일 2회(main.py 크롤 직후) 자동 실행.

2026-07-24~25 사고 재발 방지용. 오너 지적: "내가 얘기하기 전에 자동으로
잡혔어야지, 매번 내가 발견하고 요청해야 하면 출시를 못 한다." → 이 스크립트가
바로 그 자동 감시장치. 오너가 admin을 열어보기 전에 문제를 먼저 잡아낸다.

세 가지를 검사한다.

1. **완성도(신규, 이번 사고 핵심)** — 업체별로 미래 이벤트 중 가격+나이가 둘 다
   채워진 비율이 비정상적으로 낮은지(예: WRITES_PRICE 플래그 누락, age_male 필드
   미생성, 정규식이 사이트 표기와 안 맞음 등 — 이번에 발견된 6개 버그가 전부
   이 증상으로 나타남). 이벤트가 0건인 것도 잡는다(yeongyul이 이 증상이었음).
2. 필드 정합성(네트워크 없이 즉시) — price_detail이 price_male/price_female과
   실제로 일치하는지. 어긋나면 price_detail이 다시 유령필드가 됐다는 신호.
3. 라이브 재검증 샘플(업체별 소수) — DB가 실제 사이트와 맞는지 직접 대조.
   imweb 계열(EO/연인어때/로꼬)은 위젯 재조회, 비imweb은 각 스크래퍼 scrape() 재사용.

ERROR가 있으면 exit(1) → GitHub Actions에서 이 step이 실패로 표시됨
(crawl.yml에서 continue-on-error: true라 전체 워크플로우는 안 끊김, 가시성만 확보).
"""
import re
import sys
import httpx
from datetime import datetime, timezone, timedelta
from typing import Optional

from playwright.sync_api import sync_playwright

from utils.supabase_client import get_supabase
from scrapers.new_vendors import NEW_VENDOR_BY_SLUG
from scrapers.finance_lounge import FinanceLoungeScraper
from utils.imweb_options import gender_soldout_by_label, gender_soldout_yeonin, gender_soldout_loco
from refresh_soldout import _eo_norm, _yeonin_norm, VENDORS, _nonimweb_scrapers, _IDX_RE, _EVT_RE

SAMPLE_PER_VENDOR = 6  # 업체별 라이브 재검증 표본 수(런타임 제한)
MIN_COMPLETION_RATE = 0.6  # 이 미만이면 ERROR(표본 3건 이상일 때만 — 소수 노이즈 방지)
MIN_SAMPLE_FOR_RATE_CHECK = 3


def coverage_source(slug):
    # 수집 등록 목록과 별개로, 기존 업체에도 공개 항목 기준을 적용한다.
    return FinanceLoungeScraper if slug == 'finance-lounge' else NEW_VENDOR_BY_SLUG.get(slug)


def has_session_prices(slug):
    source = coverage_source(slug)
    return source is None or source.PUBLIC_PRICE


def select_all(query_builder_factory) -> list[dict]:
    """events 를 «전부» 읽는다.

    ⚠️ 2026-09-10. Supabase(PostgREST)는 한 번에 최대 1000행만 돌려준다.
    이 파일의 점검들이 제한 없이 select 하고 있어서, 1000건이 넘는 업체(문토)는
    «114/1000건» 처럼 분모가 1000 에서 잘린 채 메일로 나갔다. 실제로는 1700건이 넘는다.
    factory 는 매번 «새 쿼리»를 만들어야 한다(빌더는 재사용하면 조건이 누적된다).
    """
    PAGE = 1000
    rows: list[dict] = []
    start = 0
    while True:
        chunk = query_builder_factory().range(start, start + PAGE - 1).execute().data or []
        rows.extend(chunk)
        if len(chunk) < PAGE:
            return rows
        start += PAGE


def check_completeness(sb, *, coverage=None) -> list[dict]:
    """업체별 공개 가격·나이 완성도와 일간 메일용 활성 일정 수를 같은 조회로 집계한다.
    이번 사고(WRITES_PRICE 누락·age_male 미생성·정규식 불일치 6건)가 전부 이
    증상으로 나타났음 — 오너가 admin에서 직접 발견하기 전에 여기서 먼저 잡는다."""
    issues = []
    now = datetime.now(timezone.utc)

    def blank(v):
        return v is None or (isinstance(v, str) and v.strip() == '')

    companies = sb.table('companies').select('id,name,slug,crawl_enabled').order('slug').execute().data
    for c in companies:
        if not c.get('crawl_enabled', True):
            continue
        slug = c['slug']
        columns = 'price_male,price_female,age_male,age_female,event_type'
        if slug == 'donghaeng':
            columns += ',title'
        ev = select_all(lambda: sb.table('events')
                        .select(columns)
                        .eq('company_id', c['id']).eq('is_active', True)
                        .gte('event_date', now.isoformat()))
        total = len(ev)
        source = coverage_source(slug)
        public_price = has_session_prices(slug)
        public_age = not source or source.PUBLIC_AGE
        if coverage is not None:
            note = '나이 비공개' if not public_age else '가격 비공개' if not public_price else ''
            coverage.append((c['name'], total, getattr(source, 'COVERAGE_NOTE', note)))
        if total == 0:
            issues.append({'level': 'ERROR', 'company': slug,
                            'msg': '미래 이벤트 0건 — 크롤이 죽었거나 전부 필터링됨(사이트 자체 확인 필요)'})
            continue
        # 신규 공식 업체는 공개한 항목의 남녀 양쪽을 점검한다. 종전 업체는 단일 성별 모임도 있다.
        age_genders = getattr(source, 'PUBLIC_AGE_GENDERS', ('male', 'female'))
        required = all if source else any
        def check(rows, price, age):
            n = len(rows)
            if n < MIN_SAMPLE_FOR_RATE_CHECK:
                return
            done = sum(
                1 for e in rows
                if (not price or required(not blank(e[f'price_{g}']) for g in ('male', 'female')))
                and (not age or required(not blank(e[f'age_{g}']) for g in age_genders))
            )
            if done / n < MIN_COMPLETION_RATE:
                fields = '+'.join(label for label, visible in [('가격', price), ('나이', age)] if visible)
                issues.append({'level': 'ERROR', 'company': slug,
                               'msg': f'완성도({fields}) {done}/{n}건({done/n:.0%}) — '
                                      f'{MIN_COMPLETION_RATE:.0%} 미만. 원본과 수집 결과 대조 필요'})

        if slug in ('munto', 'trevari', 'donghaeng'):
            # 소셜링도 가격은 전수 검사한다. 나이 조건이 있는 회차를 별도 분모로
            # 검사해야 문토 소개팅의 누락이 더 많은 취미 모임에 묻히지 않는다.
            check(ev, True, False)
            age_rows = [e for e in ev if e.get('event_type') != 'socialing'
                        or (slug == 'donghaeng' and re.search(
                            r'\d{2}\s*[-~]\s*\d{2}\s*세', e.get('title') or ''))]
            check(age_rows, False, True)
        else:
            check(ev, public_price, public_age)
    return issues


def check_field_consistency(sb) -> list[dict]:
    """price_detail이 price_male/price_female과 어긋나는지(네트워크 없이 즉시).
    이번 사고를 정확히 잡아내는 체크 — price_detail이 조용히 죽는 걸 막는다."""
    issues = []
    now = datetime.now(timezone.utc)
    ev = select_all(lambda: sb.table('events')
                    .select('id,source_url,price_male,price_female,price_detail,companies(slug)')
                    .eq('is_active', True).gte('event_date', now.isoformat())
                    .not_.is_('price_detail', 'null'))
    for e in ev:
        d = e['price_detail'] or {}
        slug = (e.get('companies') or {}).get('slug', '?')
        for gender, col in (('male', 'price_male'), ('female', 'price_female')):
            expected = _expected_price(d.get(gender) or {})
            actual = e[col]
            if expected is not None and actual is not None and expected != actual:
                issues.append({'level': 'ERROR', 'company': slug, 'action': 'owner',
                               'msg': f"price_detail.{gender}({expected}) != {col}({actual}) | {e['source_url'][:70]}"})
    return issues


def _expected_price(tier: dict) -> Optional[int]:
    """price_detail 한 성별에서 'price_male/female 에 들어가야 하는 값'을 계산한다.

    ⚠️ 예전엔 regular 만 비교해서, 일반가가 품절이고 얼리버드만 살아 있는 정상 상태를
    가격 오류로 신고했다(2026-07-30: 에모셔널오렌지 가산 티키타카 — 일반가 55000 품절,
    얼리버드 45000 판매중, price_male=45000 이 맞는데 허위 경보).
    utils.imweb_options._aggregate_base 의 규칙과 같아야 한다:
    판매중인 게 있으면 그중 일반가 우선, 전부 품절이면 일반가.
    """
    reg, early = tier.get('regular'), tier.get('earlybird')
    if reg is not None and not tier.get('regular_soldout'):
        return reg
    if early is not None and not tier.get('earlybird_soldout'):
        return early
    return reg if reg is not None else early


def check_imweb_live(sb, pg) -> list[dict]:
    """EO/연인어때/로꼬: 위젯 재조회해 업체별 표본만큼 실사이트와 대조."""
    issues = []
    now = datetime.now(timezone.utc)
    for slug, cfg in VENDORS.items():
        cid_row = sb.table('companies').select('id').eq('slug', slug).execute().data
        if not cid_row:
            continue
        cid = cid_row[0]['id']
        ev = sb.table('events').select('id,source_url,event_date,price_male,price_female').eq('company_id', cid)\
            .eq('is_active', True).gte('event_date', (now + timedelta(minutes=20)).isoformat())\
            .order('event_date').limit(40).execute().data
        by_idx: dict[str, list] = {}
        for e in ev:
            m = _IDX_RE.search(e['source_url'] or '')
            if m:
                by_idx.setdefault(m.group(1), []).append(e)
        checked = 0
        for idx, rows in by_idx.items():
            if checked >= SAMPLE_PER_VENDOR:
                break
            try:
                pg.goto(cfg['url'].format(idx=idx), timeout=15000, wait_until='domcontentloaded')
                import time; time.sleep(0.8)
                norm = cfg['extract'](pg, idx)
            except Exception:
                continue
            if not norm:
                continue
            r = rows[0]
            d = datetime.fromisoformat(r['event_date'].replace('Z', '+00:00'))
            dk = d + timedelta(hours=9)
            gd = norm.get((dk.month, dk.day, dk.hour)) or norm.get((dk.month, dk.day))
            checked += 1
            if not gd:
                continue
            male, female = gd.get('male'), gd.get('female')
            if male and male[0] != r['price_male']:
                issues.append({'level': 'ERROR', 'company': slug,
                                'msg': f"라이브 남{male[0]} != DB {r['price_male']} | {r['source_url'][:70]}"})
            if female and female[0] != r['price_female']:
                issues.append({'level': 'ERROR', 'company': slug,
                                'msg': f"라이브 여{female[0]} != DB {r['price_female']} | {r['source_url'][:70]}"})
    return issues


def _munto_sample_prices(rows: list[dict]) -> list[dict]:
    """문토 가격은 상세 API 단일 price. 전체 목록·멤버를 다시 수집하지 않는다."""
    from scrapers.munto import MUNTO_API_BASE, _get
    result = []
    with httpx.Client(timeout=15) as client:
        for row in rows:
            url = row['source_url']
            match = re.fullmatch(r'https://www\.munto\.kr/ko/socialing\?id=(\d+)', url)
            if not match:
                continue
            data = _get(client, f'{MUNTO_API_BASE}/socialing/{match.group(1)}')
            if data and data.get('price') is not None:
                price = int(data['price'])
                result.append(dict(source_url=url, price_male=price, price_female=price))
    return result


def check_nonimweb_live(sb) -> list[dict]:
    """비imweb(프립·문토 등): 각 스크래퍼 scrape() 재사용해 업체별 표본만큼 대조."""
    issues = []
    now = datetime.now(timezone.utc)
    for slug, ScraperClass in _nonimweb_scrapers().items():
        if not has_session_prices(slug):
            print(f'  [{slug}] 회차별 성별 가격 미확인 — 가격 비교 제외')
            continue
        cid_row = sb.table('companies').select('id,crawl_enabled').eq('slug', slug).execute().data
        if not cid_row or cid_row[0].get('crawl_enabled') is False:
            continue
        cid = cid_row[0]['id']
        dbevs = select_all(lambda: sb.table('events')
                           .select('id,source_url,price_male,price_female')
                           .eq('company_id', cid).eq('is_active', True)
                           .gte('event_date', (now + timedelta(minutes=20)).isoformat()))
        by_url = {e['source_url']: e for e in dbevs}
        if not by_url:
            continue
        try:
            sample = sorted(dbevs, key=lambda e: e['source_url'])[:SAMPLE_PER_VENDOR]
            if slug in ('frip', 'modparty'):
                evs = ScraperClass().sample_prices([e['source_url'] for e in sample])
            elif slug == 'munto':
                evs = _munto_sample_prices(sample)
            else:
                evs = ScraperClass().scrape()
        except Exception as e:
            issues.append({'level': 'WARN', 'company': slug, 'msg': f'스크래퍼 실행 실패: {str(e)[:60]}'})
            continue
        checked = 0
        for ev in evs:
            if checked >= SAMPLE_PER_VENDOR:
                break
            d = ev if isinstance(ev, dict) else (ev.model_dump() if hasattr(ev, 'model_dump') else ev.__dict__)
            row = by_url.get(d.get('source_url'))
            if not row:
                continue
            if d.get('price_male') is None and d.get('price_female') is None:
                continue
            checked += 1
            lm, lf = d.get('price_male'), d.get('price_female')
            if lm is not None and lm != row['price_male']:
                issues.append({'level': 'ERROR', 'company': slug,
                                'msg': f"라이브 남{lm} != DB {row['price_male']} | {row['source_url'][:70]}"})
            if lf is not None and lf != row['price_female']:
                issues.append({'level': 'ERROR', 'company': slug,
                                'msg': f"라이브 여{lf} != DB {row['price_female']} | {row['source_url'][:70]}"})
        print(f'  [{slug}] 라이브 가격 대조 {checked}건', flush=True)
        if checked == 0:
            issues.append({'level': 'WARN', 'company': slug, 'msg': '라이브 가격 대조 0건 — 검증 미완료'})
        elif slug in ('frip', 'munto', 'modparty') and checked < len(sample):
            issues.append({'level': 'WARN', 'company': slug,
                           'msg': f'라이브 가격 대조 {checked}/{len(sample)}건 — 일부 검증 미완료'})
    return issues


def run() -> int:
    sb = get_supabase()
    issues: list[dict] = []

    print('[1/4] 완성도(가격+나이) 점검 — admin 완료조건 기준...')
    issues += check_completeness(sb)

    print('[2/4] price_detail ↔ price_male/female 정합성 검사...')
    issues += check_field_consistency(sb)

    print('[3/4] imweb 계열(에모셔널오렌지·연인어때·로꼬) 라이브 재검증...')
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(user_agent='Mozilla/5.0 AppleWebKit/537.36 Chrome/121.0.0.0 Safari/537.36')
        pg = ctx.new_page()
        issues += check_imweb_live(sb, pg)
        browser.close()

    print('[4/4] 비imweb 업체 라이브 재검증...')
    issues += check_nonimweb_live(sb)

    errors = [i for i in issues if i['level'] == 'ERROR']
    warns = [i for i in issues if i['level'] == 'WARN']

    print(f'\n{"=" * 60}')
    print(f'가격/완성도 점검 결과: ERROR {len(errors)}건 / WARN {len(warns)}건')
    print('=' * 60)
    if errors:
        print('\n[ERROR]')
        for i in errors:
            print(f'  ✗ [{i["company"]}] {i["msg"]}')
    if warns:
        print('\n[WARN]')
        for i in warns:
            print(f'  △ [{i["company"]}] {i["msg"]}')
    if not issues:
        print('\n가격 전부 일치 ✓')

    return len(errors)


if __name__ == '__main__':
    error_count = run()
    sys.exit(1 if error_count > 0 else 0)
