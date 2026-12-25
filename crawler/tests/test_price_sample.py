from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

import price_accuracy_check as qa
from scrapers.frip import FripScraper, FRIP_BASE


def test_munto_price_only_uses_requested_detail_and_preserves_free_price():
    rows = [dict(source_url='https://www.munto.kr/ko/socialing?id=123'),
            dict(source_url='https://unexpected.example/123')]
    with patch('scrapers.munto._get', return_value={'price': 0}) as get:
        assert qa._munto_sample_prices(rows) == [dict(source_url=rows[0]['source_url'], price_male=0, price_female=0)]
        assert get.call_count == 1
        assert get.call_args.args[1].endswith('/socialing/123')


def test_modparty_sample_selects_exact_product_ids_and_never_saves():
    from scrapers.modparty import ModpartyScraper
    s = ModpartyScraper.__new__(ModpartyScraper)
    url = 'https://modparty.co.kr/shop_view/?idx=123#evt=202611141400'
    s.scrape = MagicMock(return_value=[SimpleNamespace(source_url=url), SimpleNamespace(source_url='other')])
    assert len(s.sample_prices([url])) == 1
    s.scrape.assert_called_once_with(product_ids={'123'})


def test_empty_modparty_sample_is_partial_without_browser_or_db_access():
    from scrapers.modparty import ModpartyScraper
    s = ModpartyScraper.__new__(ModpartyScraper)
    assert s.scrape(product_ids=set()) == []
    assert s.collection_complete is False and s.DELETE_STALE is False


@pytest.mark.parametrize('time_text, expected_count', [('⏰ 19:30~21:30', 1), ('시각 미정', 0)])
@pytest.mark.parametrize('browser_status,redirect', [(200, False), (200, True), (403, False), (429, False)])
@pytest.mark.parametrize('login_timeout', [False, True])
def test_modparty_sample_reads_requested_detail_even_when_list_has_no_products(time_text, expected_count, browser_status, redirect, login_timeout):
    from scrapers.modparty import ModpartyScraper
    s = ModpartyScraper.__new__(ModpartyScraper)
    s._uid, s._pw, s._booking_counts = 'test-user', 'test-password', {}
    s.logger = MagicMock()
    date = datetime.now() + timedelta(days=7)
    code = date.strftime('%m%d')
    url = f'{s.BASE_URL}/shop_view/?idx=123#evt={date:%Y%m%d}1930'
    html = (f'<meta property="og:title" content="강남 와인 소개팅">'
            f'<p>{date.month}/{date.day}({s._WD[date.weekday()]})</p><p>{time_text}</p>')
    page = MagicMock()
    page.url = s.BASE_URL
    page.content.side_effect = AssertionError('렌더 중인 DOM 사용 금지')
    original = MagicMock(return_value=html)
    target = s.LOGIN_URL if redirect else url.split('#')[0]
    from playwright.sync_api import TimeoutError as PlaywrightTimeout
    page.goto.side_effect = [PlaywrightTimeout('login') if login_timeout else SimpleNamespace(status=200),
                             SimpleNamespace(status=browser_status, url=target, text=original)]
    playwright = MagicMock()
    browser = playwright.__enter__.return_value.chromium.launch.return_value
    browser.new_context.return_value.new_page.return_value = page
    with patch('scrapers.modparty.sync_playwright', return_value=playwright), \
         patch('scrapers.modparty.httpx.get', side_effect=AssertionError('이중 요청')) as get, \
         patch('scrapers.modparty.time.sleep') as delay, \
         patch.object(s, '_fetch_booking_counts'), \
         patch.object(s, '_extract_gender_prices', return_value={code: {'male': (44000, False), 'female': (33000, False)}}), \
         patch.object(s, 'save_events', side_effect=AssertionError('표본은 DB 저장 금지')):
        events = s.sample_prices([url])
    accepted = browser_status == 200 and not redirect
    assert len(events) == (expected_count if accepted else 0)
    assert original.call_count == int(accepted)
    if browser_status in (403, 429):
        delay.assert_called_once_with(15)
    if events:
        assert (events[0].price_male, events[0].price_female) == (44000, 33000)
        assert events[0].event_date.hour == 19 and events[0].event_date.minute == 30
    get.assert_not_called()
    assert page.goto.call_args_list[0].kwargs['wait_until'] == 'domcontentloaded'
    if login_timeout:
        page.fill.assert_not_called()
        page.close.assert_called_once()
        assert '시간 초과' in s.partial_reason
    assert [c.args[0] for c in page.goto.call_args_list] == [s.LOGIN_URL, url.split('#')[0]]
    assert s.collection_complete is False and s.DELETE_STALE is False


def test_frip_target_price_skips_other_schedule_options():
    s = FripScraper.__new__(FripScraper)
    s.logger = MagicMock()
    tomorrow = datetime.now(timezone.utc) + timedelta(days=2)
    other = tomorrow + timedelta(days=1)
    anchor = tomorrow.astimezone(timezone(timedelta(hours=9))).strftime('%Y%m%d%H%M')
    url = f'{FRIP_BASE}/products/123#evt={anchor}'
    s._fetch_detail = MagicMock(return_value={'title': '로테이션 소개팅'})
    s._fetch_schedules_multi = MagicMock(return_value=[
        dict(id='target', startedAt=tomorrow.timestamp()*1000),
        dict(id='other', startedAt=other.timestamp()*1000)])
    s._fetch_select_items = MagicMock(return_value=[])
    s.sample_prices([url])
    assert s._fetch_select_items.call_count == 1
    assert s._fetch_select_items.call_args.args[1] == 'target'
    assert s.collection_complete is False and s.DELETE_STALE is False
    # 정기 수집 경로는 표본 제한 없이 모든 회차의 옵션을 계속 확인한다.
    s._fetch_select_items.reset_mock()
    from scrapers.frip import MEETING_CATEGORY_ID
    s._product_to_events({'id': '123', '_category': MEETING_CATEGORY_ID}, MagicMock())
    assert s._fetch_select_items.call_count == 2


def test_frip_recheck_uses_only_matching_product_thumbnail():
    from scrapers.frip import MEETING_CATEGORY_ID
    s = FripScraper.__new__(FripScraper)
    s.logger = MagicMock()
    tomorrow = datetime.now(timezone.utc) + timedelta(days=2)
    s._fetch_schedules_multi = MagicMock(return_value=[
        dict(id='target', startedAt=tomorrow.timestamp()*1000)])
    s._fetch_select_items = MagicMock(return_value=[])
    s._parse_gender_items = MagicMock(return_value=(49000, 39000, None, None, None, None))
    detail = {'id': 123, 'title': '로테이션 소개팅', 'headerContents': [
        None, {'content': {'thumbnail': 'https://example.com/detail.jpg'}}]}
    s._fetch_detail = MagicMock(return_value=detail)
    node = {'id': '123', '_category': MEETING_CATEGORY_ID, 'headerContents': []}

    def images():
        event, = s._product_to_events(node, MagicMock())
        return event.thumbnail_urls

    assert images() == ['https://example.com/detail.jpg']
    node['headerContents'] = [{'content': {'thumbnail': 'https://example.com/list.jpg'}}]
    assert images() == ['https://example.com/list.jpg']
    node['headerContents'] = []
    detail['id'] = '999'
    assert not images()
    s._fetch_detail.return_value = None
    assert not images()


def test_audit_caps_heavy_vendor_requests_before_scraping_and_reports_missing_samples():
    rows = [dict(id=str(n), source_url=f'{FRIP_BASE}/products/{n}#evt=202611141400',
                 price_male=100, price_female=50) for n in range(400)]
    sb = MagicMock()
    sb.table.return_value.select.return_value.eq.return_value.execute.return_value = SimpleNamespace(data=[{'id':'c'}])
    cls = MagicMock()
    cls.return_value.sample_prices.return_value = []
    with patch.object(qa, '_nonimweb_scrapers', return_value={'frip':cls}), \
         patch.object(qa, 'select_all', return_value=rows):
        issues = qa.check_nonimweb_live(sb)
    assert len(cls.return_value.sample_prices.call_args.args[0]) == 6
    cls.return_value.scrape.assert_not_called()
    assert any('0건' in x['msg'] for x in issues)


@pytest.mark.parametrize('suffix', ['_1인추가_할인', '_리뷰약속(5주년할인)_1인추가'])
def test_frip_participant_gender_and_extra_slot_safety(suffix):
    s = FripScraper.__new__(FripScraper)
    s.logger = MagicMock()
    def option(name, price, left):
        return dict(name=name, item={'price': {'sale': str(price)}}, remains=left, quota=9)

    male = option('남성 매너 참여자😄', 23000, 2)
    female = option('여성 매너 참여자😄', 20000, 0)
    extra = option('여성 매너 참여자😄특집' + suffix, 22000, 0)
    assert s._parse_gender_items([male, female]) == (23000, 20000, 2, 0, 9, 9)
    assert s._parse_gender_items([option('남성_여성_참여권', 33000, 3)])[:2] == (None, 33000)
    assert s._parse_gender_items([option('참여자', 33000, 3)])[:2] == (None, None)
    tomorrow = datetime.now(timezone.utc) + timedelta(days=2)
    url = FRIP_BASE + '/products/140680#evt=' + tomorrow.astimezone(timezone(timedelta(hours=9))).strftime('%Y%m%d%H%M')
    base = dict(id='base', startedAt=tomorrow.timestamp()*1000, remains=2, quota=18)
    addon = dict(base, id='extra', remains=0, quota=1)
    s._fetch_detail = MagicMock(return_value={'title': '사당 소개팅'})
    s._fetch_select_items = lambda pid, sid, client: [male, female] if sid == 'base' else [extra]
    for schedules in ([base, addon], [addon, base]):
        s._fetch_schedules_multi = MagicMock(return_value=schedules)
        event, = s.sample_prices([url])
        assert (event.price_male, event.price_female, event.seats_left_male) == (23000, 20000, 2)
    for schedules in ([addon], [base, dict(addon, remains=1)]):
        s._fetch_schedules_multi = MagicMock(return_value=schedules)
        assert not s.sample_prices([url])
        assert s.cleanup_skip_reason and s.collection_complete is False
    s.company_slug = 'frip'
    s.get_company_id = MagicMock(return_value='frip')
    s._select_all = MagicMock(return_value=[])
    s._load_type_hashtags = MagicMock(return_value=[])
    s.supabase = MagicMock()
    assert s.save_events([])['deleted'] == 0
    s.supabase.table.assert_not_called()


def test_frip_refresh_does_not_close_missing_or_ambiguous_slots():
    from refresh_soldout import _refresh_frip_soon
    sb = MagicMock()
    now = datetime.now(timezone.utc) + timedelta(hours=2)
    anchor = now.astimezone(timezone(timedelta(hours=9))).strftime('%Y%m%d%H%M')
    row = dict(id='one', source_url=FRIP_BASE + '/products/140680#evt=' + anchor, is_closed=False)
    query = sb.table.return_value
    query.select.return_value.eq.return_value.eq.return_value.eq.return_value.gte.return_value.lte.return_value.execute.return_value.data = [row]
    slot = dict(id='main', startedAt=now.timestamp()*1000, remains=0)
    with patch.object(FripScraper, '__init__', return_value=None), \
            patch.object(FripScraper, '_fetch_schedules_multi', return_value=[slot, dict(slot, id='more')]) as fetch, \
            patch.object(FripScraper, '_fetch_select_items', return_value=[]) as items:
        assert not _refresh_frip_soon(sb, 'frip', 2)
        items.assert_not_called()
        fetch.return_value = [slot]
        assert not _refresh_frip_soon(sb, 'frip', 2)
        items.assert_called_once()
    query.update.assert_not_called()


def test_modparty_absolute_booking_banner_and_relative_card_share_one_official_detail():
    from bs4 import BeautifulSoup
    from scrapers.modparty import ModpartyScraper
    s = ModpartyScraper.__new__(ModpartyScraper)
    s.logger = MagicMock()
    html = """
    <a href="https://www.modparty.co.kr/shop_view/?idx=421">탑승권 예매하기</a>
    <a href="/shop_view/?idx=421">크리스마스 스폐셜 컨셉 파티 12/25(금) 성탄절</a>
    <a href="https://other.example/shop_view/?idx=422">다른 업체</a>
    <a href="/shop_view/?idx=423&amp;idx=424">모호한 링크</a>
    """
    data = s._collect_product_data(BeautifulSoup(html, 'html.parser'))
    assert list(data) == ['421']
    assert data['421']['url'] == 'https://www.modparty.co.kr/shop_view/?idx=421'
    assert '12/25' in data['421']['text']


@pytest.mark.parametrize('title,body,allowed', [
    ('🩷45:45🩷금)크리스마스', '강남 와인 소개팅 모임', True),
    ('48명💛3대3❤️매칭+2차무료❤️잠실와인', '성비는 최대한 1:1로, 64커플 탄생', True),
    ('48명💛3대3❤️매칭+2차무료❤️잠실와인', '와인 클래스', False),
    ('1:1 맞춤 기초 운동 클래스', '소개팅 모임', False),
    ('45:45 축구', '풋살 경기', False),
    ('[잠실] 러닝으로 만나는 싱글런!', '러닝 소개팅 ✓ 비공개 호감 매칭', True),
    ('싱글런', '소개팅 대신 혼자 달리는 모임', False),
    ('싱글런', '러닝 소개팅', False),
    ('싱글런', '호감 매칭', False),
    ('일반 운동', '러닝 소개팅 호감 매칭', False),
])
def test_frip_promotion_needs_dating_evidence(title, body, allowed):
    s = FripScraper.__new__(FripScraper)
    s.logger = MagicMock()
    s._fetch_detail = MagicMock(return_value={'id':'1','contents':[{'content':body}]})
    s._fetch_schedules_multi = MagicMock(return_value=[])
    s._product_to_events({'id':'1','title':title,'_category':2352}, MagicMock())
    assert s._fetch_schedules_multi.called == allowed


def test_frip_announcement_and_audition_are_not_ticket_prices():
    s = FripScraper.__new__(FripScraper)
    def option(name, value):
        return dict(name=name, item=dict(price=dict(sale=value)), remains=2)
    opts = [option('[공지] 인기남녀특집', 99999), option('💕훈남 훈녀 특집💕 사진 검수', 99999),
            option('[인기남녀특집]👩🏻여_후기⭕️', 69000), option('[인기남녀특집]🧑🏻남_후기⭕️', 79000)]
    assert s._parse_gender_items(opts)[:2] == (79000,69000)
    assert s._parse_gender_items([option('여👩🏻크리스마스 여성마감‼️',49999)])[:4] == (None,None,None,0)


def test_frip_venue_and_tier_bounds_are_not_inferred_from_marketing():
    s = FripScraper.__new__(FripScraper)
    s.logger = MagicMock()
    t = datetime.now(timezone.utc) + timedelta(days=2)
    s._fetch_schedules_multi = MagicMock(return_value=[dict(id='slot', startedAt=t.timestamp()*1000)])
    s._fetch_detail = MagicMock(return_value={'id':'1','contents':[{'content':'2030 와인 소개팅'}]})
    def item(name):
        return dict(name=name, item=dict(price=dict(sale='49000')))
    s._fetch_select_items = MagicMock(return_value=[item('남 05~97년'),item('남 96~92년생'),item('여 선착순')])
    node = dict(id='1', title='45:45 크리스마스', areaName='강남', _category=2352)
    event, = s._product_to_events(node, MagicMock())
    assert event.age_male is event.age_female is event.age_range_min is event.age_range_max is None
    assert '와인 소개팅' in event.title
    s._fetch_select_items.return_value = [item('가양점 남성'),item('가양점 여성')]
    node.update(title='가양.수원.용산 소개팅', areaName='용산구')
    event, = s._product_to_events(node, MagicMock())
    assert event.location_region == '가양'
    assert not event.source_url.endswith('-가양')


@pytest.mark.parametrize('terms,expected', [
    ('참가 연령: 30~45세 본 프로그램은 30~45세 싱글을 대상으로 합니다', '30~45'),
    ('참가 연령: 30~45세 본 프로그램은 30~40세 싱글을 대상으로 합니다', None),
    ('', None),
])
def test_frip_singlerun_age_uses_explicit_terms(terms, expected):
    s = FripScraper.__new__(FripScraper)
    s.logger = MagicMock()
    t = datetime.now(timezone.utc) + timedelta(days=2)
    s._fetch_schedules_multi = MagicMock(return_value=[dict(id='slot', startedAt=t.timestamp()*1000)])
    body = '러닝 소개팅 3040 소셜 데이팅 비공개 호감 매칭 ' + terms
    s._fetch_detail = MagicMock(return_value={'id':'193596','contents':[{'content':body}]})
    s._fetch_select_items = MagicMock(return_value=[
        dict(name=name, item=dict(price=dict(sale='0.00'))) for name in ('남성 1인', '여자 1인')])
    node = dict(id='193596', title='러닝으로 만나는 싱글런!', areaName='잠실', _category=2352)
    event, = s._product_to_events(node, MagicMock())
    assert event.price_male == event.price_female == 0
    assert event.age_male == event.age_female == expected
    if expected:
        assert (event.age_range_min, event.age_range_max) == (30, 45)
    else:
        assert 'age_male' not in event.model_dump()
