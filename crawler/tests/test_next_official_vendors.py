"""두 번째 공식 업체 묶음. 실제 공개 페이지의 최소 구조만 남긴 회귀 테스트."""
import json
from datetime import datetime
from unittest.mock import MagicMock, patch

import pytest

from price_accuracy_check import check_completeness
from scrapers.new_vendors import DearMeloScraper, EumSalonScraper, RnDateScraper, DaehakRotationScraper
from tests.test_new_vendors import scraper
from tests.test_vendor_digest import companies
from utils.date_filter import KST


def test_dearmelo_checks_intro_time_and_uses_sale_price():
    obj = scraper(DearMeloScraper)
    info = dict(share_slug='amomeet', accepting=True, starts_at='2026-12-26T06:00:00+00:00',
                name='부산 전포 하이엔드', location='부산 전포 넥타르',
                header_image_url='https://zjgpcbcwlbpclbcaxrwt.supabase.co/storage/v1/object/public/session-images/example.jpg',
                male_seats_left=3, female_seats_left=0, male_age_label='88-95년생', female_age_label='연령 무관')
    args = dict(success=True, data=info), 'https://event.roso.kr/apply?s=example', '부산 전포 하이엔드 일정 12월 26일 (토) 15:00'
    intro = '> 시간 : 오후 4시\n> 남성 : 60,000원 → 50,000원 (오픈가)\n> 여성 : 35,000원'
    info['signup_intro'] = [dict(type='text', value=intro)]
    with pytest.raises(ValueError, match='불일치'):
        obj.parse_detail(*args)
    info['signup_intro'][0]['value'] = intro.replace('4시', '3시')
    ev = obj.parse_detail(*args)
    assert (ev.price_male, ev.price_female, ev.age_male, ev.age_female) == (50000, 35000, '31~38', '제한 없음')
    assert ev.seats_left_female == 0 and not ev.is_closed


def test_eumsalon_only_regular_dates_and_wait_not_closed():
    obj = scraper(EumSalonScraper)
    obj._reset = lambda: None
    obj._get = lambda url: """
      <meta property="og:image" content="https://cdn.litt.ly/images/test">
      <h1>이음살롱</h1><h2>🎄 12월 🎄</h2>
      <a href="https://naver.me/reg">[가산] 12월23일 수 (오후 7시40분) 89~98년생 / 남성 대기가능, 여성 마감임박</a>
      <h2>스페셜 회차</h2><a href="https://naver.me/private">[가산] 12월19일 토 (오후 4시) 90~98년생 / 남성 모집중, 여성 임시대기</a>
      <h2>오픈요청</h2><a href="https://naver.me/open">70~84년생 / 오픈요청</a>"""
    ev, = obj.scrape()
    assert ev.event_date == datetime(2026, 12, 23, 19, 40, tzinfo=KST)
    assert (ev.age_range_min, ev.age_range_max) == (28, 37)
    assert not ev.is_closed and ev.seats_left_male is None and '대기가능' in ev.title
    assert '년생' not in ev.title and ev.price_male is ev.price_female is None
    assert obj.partial_reason is None


def test_rndate_checks_three_times_and_ignores_registration_price():
    obj = scraper(RnDateScraper)
    url = obj.BASE + '/event/354219'
    date = obj._date('2026.12.19 (토) 19:30')
    html = """
      <meta property="og:image" content="https://static.onoffmix.com/poster.jpg">
      <div class="time_place_info">이벤트기간 2026.12.19 (토) 19:30 ~ 21:30
      신청기간 2026.12.2 (수) 14:00 ~ 2026.12.18 (금) 23:59 이벤트장소 신촌역 인근 카페</div>
      연애연구소 알앤디 대학원 재학생·졸업자 일시: 12월 19일(토) 저녁 7시 · 신촌역 인근 카페
      남성은 회차마다 나이대를 나눠 열어요 (이번 회차 94~98년생) 참가비 1.9만원~
      <a href="https://www.rndate.kr/apply/R0047">신청하기</a>1원"""
    assert obj.parse_detail(html, url, date) is None
    assert obj.partial_reason and not obj.collection_complete
    ev = obj.parse_detail(html.replace('7시 ·', '7시 30분 ·'), url, date)
    assert ev.age_male == '28~32' and ev.age_female is None
    assert ev.price_male is ev.price_female is None
    assert not ev.is_closed


@pytest.mark.parametrize('basic_notice', [
    '12월 22일 회차부터 39,000원',
    '동반 신청 시 23,000원 36,000원',
    '29,000원',
])
def test_daehak_uses_live_calendar_and_different_branch_and_month(basic_notice):
    obj = scraper(DaehakRotationScraper)
    obj._reset = lambda: None
    sale = '19,000' if basic_notice == '29,000원' else '26,000'
    body = f"""12월 14일 강남 2001~2007년생이 대상입니다
        여성 BASIC {basic_notice} {sale} 원 여성 PREMIUM 39,000원 29,000 원
        남성 1월 회차부터 52,000원 59,000원 49,000 원"""
    row = dict(d='2026-12-22', time='19:00', branch='강남', type='basic', id='a'*36,
               place='강남역 근처', left=dict(M=0, F=9), cap=dict(M=12, F=12))
    other = dict(row, d='2027-01-02', branch='홍대', place='홍대역 근처', type='premium', id='b'*36)
    obj._get = lambda url: body if url.endswith('/') else json.dumps(dict(
        today='2026-12-14', sessions=[row, other, dict(row, left=dict(M=-1, F=0))]))
    dec, jan = obj.scrape()
    assert obj.partial_reason and not obj.collection_complete
    assert (dec.price_male, dec.price_female, jan.price_male, jan.price_female) == (49000, int(sale.replace(',', '')), 52000, 29000)
    assert not dec.is_closed and dec.seats_left_male == 0
    assert dec.thumbnail_urls != jan.thumbnail_urls and dec.source_url != jan.source_url
    # 일반가가 사라져도 동반 할인가나 취소선 금액을 대신 저장하지 않는다.
    original = body
    body += ' ' + original.replace(f'{sale} 원', '21,000 원')
    with pytest.raises(ValueError, match='가격표 변경'):
        obj.scrape()
    body = original.replace(f'{sale} 원', '')
    with pytest.raises(ValueError, match='가격표 변경'):
        obj.scrape()


def test_coverage_checks_published_gender_and_keeps_missing_male_alert():
    sb = MagicMock()
    sb.table().select().order().execute().data = companies('rndate', 'eumsalon')
    male = dict(age_male='28~32', age_female=None, price_male=None, price_female=None)
    coverage = []
    with patch('price_accuracy_check.select_all', side_effect=[[male]*6, [male]*6]):
        assert [i['company'] for i in check_completeness(sb, coverage=coverage)] == ['eumsalon']
        assert '최저가' in coverage[0][2]
    with patch('price_accuracy_check.select_all', side_effect=[[dict(male, age_male=None)]*6, []]):
        assert [i['company'] for i in check_completeness(sb)] == ['rndate', 'eumsalon']


def test_manual_recheck_only_runs_selected_enabled_sources_and_surfaces_partial():
    import recheck_new_vendors as recheck
    sb = MagicMock()
    sb.table().select().execute().data = companies('dearmelo', 'eumsalon', 'off')
    chosen, other = MagicMock(), MagicMock()
    chosen.return_value.company_slug = 'dearmelo'
    chosen.return_value.run.return_value = dict(status='partial')
    with patch.object(recheck, 'get_supabase', return_value=sb), patch.object(
            recheck, 'NEW_VENDOR_BY_SLUG', {'dearmelo': chosen, 'eumsalon': other, 'off': other}):
        assert recheck.main('dearmelo') == 1
        for invalid in ['off', 'dearmelo,unknown', ', ']:
            with pytest.raises(ValueError):
                recheck.main(invalid)
        chosen.return_value.run.assert_called_once()
        other.assert_not_called()


def test_watchdog_source_disagreement_is_daily_but_actual_errors_stay_urgent():
    from datetime import timedelta, timezone
    import watchdog
    now = datetime.now(timezone.utc)
    sb = MagicMock()
    reasons = ['알앤디 원문 불일치 보류 https://example.org/1', '알앤디 원문 불일치 보류 https://example.org/2']
    log = dict(company_id='a', status='partial', events_found=11, events_new=0, events_updated=11,
               executed_at=now.isoformat(), error_message='; '.join(reasons))
    sb.table().select().gte().order().limit().execute().data = [
        log, dict(log, executed_at=(now-timedelta(hours=3)).isoformat())]
    def check():
        return watchdog._tag(watchdog.check_failing_crawls(sb, {'a': '알앤디'}), watchdog.URGENT_KIND)[0]
    assert check()['kind'] == watchdog.OPS_KIND and '2건 보류' in check()['msg']
    log['error_message'] += '; 상세 조회 실패'
    assert check()['kind'] == watchdog.URGENT_KIND and 0.12 < check()['persisted_days'] < 0.13
    log.update(error_message=reasons[0], events_updated=0)
    assert check()['kind'] == watchdog.URGENT_KIND
    log.update(events_updated=11, status='failed')
    assert check()['kind'] == watchdog.URGENT_KIND


def test_daehak_type_prices_and_inconsistent_mobile_table():
    obj = scraper(DaehakRotationScraper)
    obj._reset = lambda: None
    table = ('여성 BASIC 29,000원 19,000 원 남성 BASIC 59,000원 49,000 원 '
             '여성 PREMIUM 39,000원 29,000 원 남성 PREMIUM 64,000원 54,000 원')
    header = '2001~2007년생이 대상입니다 '
    body = header + table + ' ' + table
    rows = [dict(d=day, time='19:00', branch='강남', type=kind, id=f'{i:036d}',
                 place='강남역', left=dict(M=1, F=1), cap=dict(M=12, F=12))
            for i, (day, kind) in enumerate([('2026-12-22', 'basic'), ('2026-12-23', 'premium'),
                                             ('2027-01-02', 'premium'), ('2027-01-09', 'basic')])]
    obj._get = lambda url: body if url.endswith('/') else json.dumps(dict(today='2026-12-14', sessions=rows))
    assert [(e.price_male, e.price_female) for e in obj.scrape()] == [
        (49000, 19000), (54000, 29000), (54000, 29000), (49000, 19000)]
    for edit in ('', '52,000 원'):
        body = header + table + ' ' + table.replace('54,000 원', edit)
        with pytest.raises(ValueError, match='가격표 변경'):
            obj.scrape()


def test_dearmelo_future_announcement_requires_matching_dates_before_skipping():
    obj = scraper(DearMeloScraper)
    item = dict(share_slug='amomeet', accepting=True, starts_at='2027-01-31T06:00:00+00:00',
                name='울산 1기', location='')
    payload = dict(success=True, data=item)
    assert obj.parse_detail(payload, 'link', '울산 1기 1월 31일 15:00') is None
    with pytest.raises(ValueError, match='불일치'):
        obj.parse_detail(payload, 'link', '울산 1기 1월 31일 16:00')
    item['starts_at'] = '2026-12-26T06:00:00+00:00'
    with pytest.raises(ValueError, match='지점'):
        obj.parse_detail(payload, 'link', '울산 1기 12월 26일 15:00')


def test_rndate_bad_organizer_path_rechecks_only_existing_public_details():
    obj = scraper(RnDateScraper)
    obj._reset = lambda: None
    url = obj.BASE + '/event/354219'
    date = '2026-12-19T10:30:00+00:00'
    obj.get_company_id = lambda: 'rnd'
    obj._select_all = MagicMock(return_value=[
        {'source_url': url, 'event_date': date},
        {'source_url': 'https://example.org/event/354220', 'event_date': date},
    ])
    listing = '<div class="nothing_event">잘못된 경로입니다.</div>'
    raw = f"""<meta property="og:url" content="{url}">
    <title>대학원생 로테이션 소개팅</title>
    <div class="event_host"><p class="name">연애연구소 알앤디</p></div>
    <meta property="og:image" content="https://static.onoffmix.com/poster.jpg">
    <div class="time_place_info">이벤트기간 2026.12.19 (토) 19:30 ~ 21:30
    신청기간 2026.12.2 (수) 14:00 ~ 2026.12.18 (금) 23:59 이벤트장소 신촌역 인근 카페</div>
    대학원 재학생·졸업자 일시: 12월 19일(토) 저녁 7시 30분 · 신촌역 인근 카페
    남성은 회차마다 나이대를 나눠 열어요 (이번 회차 94~98년생)
    <a href="https://www.rndate.kr/apply/R0047">신청하기</a>"""
    obj._get = lambda u: {obj.BASE + obj.ORGANIZER: listing, url: raw}[u]
    event, = obj.scrape()
    assert event.source_url == url and event.age_male == '28~32'
    assert obj._select_all.call_args.kwargs['verified'] is False
    assert obj.partial_reason and obj.cleanup_skip_reason and not obj.collection_complete
    for altered in (raw.replace('19:30','19:00'), raw.replace('알앤디','다른 곳'),
                    raw.replace('354219','354220'), raw.replace('7시 30분','8시')):
        obj._get = lambda u: listing if u == obj.BASE + obj.ORGANIZER else altered
        assert not obj.scrape() and obj.partial_reason and not obj.collection_complete
