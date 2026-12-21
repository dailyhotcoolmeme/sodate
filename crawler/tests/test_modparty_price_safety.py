"""대표 최저가 폴백 금지와 날짜별 티어 분리 회귀 검사."""
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from scrapers.modparty import ModpartyScraper
from tests.test_refresh_scraper_safety import DB, row
from refresh_soldout import _refresh_via_scraper


@pytest.fixture(autouse=True)
def isolated_database(monkeypatch):
    """Parser tests must not require credentials or connect to the production DB."""
    client = MagicMock()
    client.table.side_effect = AssertionError('Unexpected DB access in parser test')
    monkeypatch.setattr('scrapers.base_scraper.get_supabase', lambda: client)


def build(prices):
    scraper = ModpartyScraper()
    date = (datetime.now() + timedelta(days=7)).replace(hour=0, minute=0, second=0, microsecond=0)
    code = date.strftime('%m%d')
    scraper._parse_date_code = lambda _: date
    events = scraper._build_events({'198': {
        'title': '수원 와인파티', 'badge_dates': {(date.month, date.day)},
        'time_text': '18:00~21:00', 'price': 24000,
        'text': '수원 와인파티 24,000원', 'prices_by_date': {code: prices},
    }}, {'198'})
    return scraper, events


@pytest.mark.parametrize('prices', [{}, {'male': (79000, False)}])
def test_incomplete_gender_options_never_use_product_base_price(prices):
    scraper, events = build(prices)
    assert len(events) == 1
    assert events[0].price_male is None
    assert events[0].price_female is None
    assert events[0].price_detail is None
    db = DB([row(1)])
    db.rows[0].update(source_url=events[0].source_url, price_male=79000,
                      price_female=44000, price_detail={'male': {'regular': 79000}})
    _refresh_via_scraper(db, 'company', lambda: SimpleNamespace(scrape=lambda: events))
    assert db.writes == []
    assert scraper.PRESERVE_MISSING_PRICES


def test_full_crawl_omits_unknown_prices_instead_of_clearing_them():
    scraper, events = build({})
    scraper.company_id = 'company'
    scraper.company_name = '모드파티'
    scraper.supabase = MagicMock()
    scraper.supabase.table.return_value.select.return_value.eq.return_value.execute.return_value.data = []
    scraper.save_events(events)
    data = scraper.supabase.table.return_value.upsert.call_args.args[0]
    assert not any(key in data for key in ('price_male', 'price_female', 'price_detail'))


def test_confirmed_soldout_is_kept_even_if_other_gender_option_is_missing():
    _, events = build({'male': (79000, True)})
    assert events[0].seats_left_male == 0
    assert events[0].seats_left_female is None


def test_confirmed_flat_prices_clear_old_tiers_instead_of_preserving_them():
    _, events = build({'male': (30000, False), 'female': (20000, False)})
    assert events[0].price_detail == {}
    db = DB([row(1)])
    db.rows[0].update(source_url=events[0].source_url,
                      price_detail={'male': {'regular': 59000}})
    _refresh_via_scraper(db, 'company', lambda: SimpleNamespace(scrape=lambda: events))
    assert db.rows[0]['price_male'] == 30000
    assert db.rows[0]['price_detail'] == {}


def test_all_date_options_are_read_without_reusing_first_date_tiers(monkeypatch):
    s = ModpartyScraper()
    h1 = "_form_select_wrap_Oabcdef123456 'O111111111111', '10월17일(토)' 'O222222222222', '11월14일(토)'"
    s._load_option_html = lambda page, idx, sels: sels[0][2] if sels else h1
    monkeypatch.setattr('scrapers.modparty.parse_gender_tickets_html', lambda html: {
        'male': (79000, False), 'female': (44000, False),
        'male_tiers': {'regular': 79000, 'earlybird': 49000 if '10월' in html else 59000},
        'female_tiers': {'regular': 44000},
    })
    by_date = s._extract_gender_prices(None, '198')
    assert set(by_date) == {'1017', '1114'}
    assert by_date['1017']['male_tiers']['earlybird'] == 49000
    assert by_date['1114']['male_tiers']['earlybird'] == 59000
    for prices in by_date.values():
        _, events = build(prices)
        assert events[0].price_male == 79000
        assert events[0].price_female == 44000
        assert events[0].price_detail['male'] == prices['male_tiers']


def test_reviewed_age_only_applies_to_exact_poster_and_never_uses_stale_ocr(monkeypatch):
    import hashlib
    scraper = ModpartyScraper()
    url = 'https://example.org/poster.jpg'
    scraper._CHECKED_POSTERS = {url: (hashlib.sha256(b'original').hexdigest(), '87~96년생', '87~96년생')}
    photo = MagicMock(content=b'original')
    monkeypatch.setattr('scrapers.modparty.httpx.get', lambda *a, **kw: photo)
    assert scraper._fetch_age(url) == {'male': '87~96년생', 'female': '87~96년생'}
    photo.content = b'replaced'
    with pytest.raises(ValueError, match='포스터 원본'):
        scraper._fetch_age(url)
    assert not scraper.collection_complete and not scraper.DELETE_STALE and scraper.partial_reason


def test_unconfirmed_badge_cannot_reopen_a_closed_slot_or_clear_its_seats():
    s, events = build({})
    db = DB([row(1)])
    db.rows[0].update(source_url=events[0].source_url, is_closed=True,
                      seats_left_male=0, seats_left_female=0)
    s.scrape = lambda: s._confirmed_sessions(events)
    assert _refresh_via_scraper(db, 'company', lambda: s) == 0
    assert not db.writes and db.rows[0]['is_closed']
    assert not s.DELETE_STALE and not s.collection_complete and s.partial_reason


def test_missing_dates_prevent_stale_cleanup_and_wrong_product_time_fallback():
    s, events = build({'male': (79000, False), 'female': (44000, False)})
    actual = events[0]
    missing = actual.source_url.replace('idx=198', 'idx=330')
    assert missing != actual.source_url
    db = DB([row(1), row(2)])
    db.rows[0].update(source_url=missing, is_closed=True, seats_left_male=0, seats_left_female=0)
    db.rows[1].update(source_url='https://example.org/shop_view/?idx=248#evt=202612261910')
    s.company_id = 'company'
    s._select_all = MagicMock(return_value=db.rows)
    s.scrape = lambda: s._confirmed_sessions(events)
    assert _refresh_via_scraper(db, 'company', lambda: s) == 0
    assert not db.writes and not s.collection_complete and not s.DELETE_STALE
    assert '기존 미래 회차' in s.partial_reason
    assert s._select_all.call_args.kwargs['verified'] is False


def test_modparty_complete_source_preserves_normal_operation_and_query_failure_is_safe():
    s, events = build({'male': (79000, False), 'female': (44000, False)})
    s.company_id = 'company'
    s._select_all = MagicMock(return_value=[{'source_url': events[0].source_url}])
    assert s._confirmed_sessions(events) == events
    assert s.collection_complete and not s.partial_reason
    s._select_all.side_effect = RuntimeError('read failed')
    assert s._confirmed_sessions(events) == events
    assert s.partial_reason and not s.collection_complete and not s.DELETE_STALE


def test_full_price_probe_cannot_pass_partial_or_mismatched_or_write():
    from recheck_modparty import compare, PriceProbe
    from utils.date_filter import KST
    s = PriceProbe()
    _, events = build({'male': (79000, False), 'female': (44000, False)})
    s.scrape = lambda: events
    s.company_id = 'company'
    s.save_events = MagicMock(side_effect=AssertionError('no writes'))
    record = dict(source_url=events[0].source_url, price_male=79000, price_female=44000,
                  price_detail=events[0].price_detail, is_closed=events[0].is_closed,
                  event_date=events[0].event_date.replace(tzinfo=KST).isoformat())
    s._select_all = MagicMock(return_value=[record])
    assert compare(s)
    # 정가와 행사 전체 마감이 그대로여도 할인 티켓만 매진될 수 있다.
    record['price_detail'] = {'female': {'earlybird': 39000, 'earlybird_soldout': False}}
    events[0].price_detail = {'female': {'earlybird': 39000, 'earlybird_soldout': True}}
    assert not compare(s)
    record['price_detail'] = events[0].price_detail
    assert compare(s)
    record['is_closed'] = not events[0].is_closed
    assert not compare(s)
    record['is_closed'] = events[0].is_closed
    record['price_female'] = 35000
    assert not compare(s)
    record['price_female'] = 44000
    s._incomplete('확인 실패')
    assert not compare(s)
    assert s._fetch_age('unused') is None and not s.save_events.called
