from datetime import datetime, timedelta

import pytest
from unittest.mock import MagicMock

from scrapers.modparty import ModpartyScraper
from refresh_soldout import _refresh_via_scraper
from tests.test_refresh_scraper_safety import DB, row


@pytest.fixture(autouse=True)
def isolated_database(monkeypatch):
    """Time parsing must be testable without any live database credentials."""
    client = MagicMock()
    client.table.side_effect = AssertionError('Unexpected DB access in parser test')
    monkeypatch.setattr('scrapers.base_scraper.get_supabase', lambda: client)


@pytest.mark.parametrize('time_text', [None, '미정 (10월 17일)'])
def test_missing_time_is_not_invented_and_disables_stale_deletion(time_text):
    s = ModpartyScraper()
    date = (datetime.now() + timedelta(days=7)).replace(hour=0, minute=0, second=0, microsecond=0)
    s._parse_date_code = lambda code: date
    events = s._build_events({'1': {
        'title': '강남 와인 로테이션 소개팅', 'badge_dates': {(date.month, date.day)},
        'time_text': time_text,
    }}, {'1'})
    assert events == []
    assert s.collection_complete is False
    assert s.DELETE_STALE is False


def test_explicit_time_still_produces_schedule():
    s = ModpartyScraper()
    date = (datetime.now() + timedelta(days=7)).replace(hour=0, minute=0, second=0, microsecond=0)
    s._parse_date_code = lambda code: date
    events = s._build_events({'1': {
        'title': '강남 와인 로테이션 소개팅', 'badge_dates': {(date.month, date.day)},
        'time_text': '19:30~21:30',
    }}, {'1'})
    assert len(events) == 1
    assert (events[0].event_date.hour, events[0].event_date.minute) == (19, 30)
    assert s.collection_complete is True
    assert s.DELETE_STALE is True


def test_partial_scrape_cannot_close_unmatched_even_above_half():
    db = DB([row(i) for i in range(3)])

    class Partial:
        collection_complete = False

        def scrape(self):
            from types import SimpleNamespace
            return [SimpleNamespace(source_url=f'https://example.com/{i}') for i in range(2)]

    _refresh_via_scraper(db, 'company', Partial)
    assert db.writes == []
    assert all(not r['is_closed'] for r in db.rows)


@pytest.mark.parametrize('status', [403, TimeoutError()])
def test_modparty_inaccessible_detail_is_partial_even_with_other_events(monkeypatch, status):
    import scrapers.modparty as mod
    s = ModpartyScraper()
    s._uid = s._pw = 'fixture'
    s._fetch_booking_counts = MagicMock()
    s._collect_product_data = lambda soup, data: data.update({
        i: {'url': 'https://example.com/?idx=' + i} for i in ('193', '194')})
    s._enrich_from_detail = MagicMock()
    s._extract_gender_prices = MagicMock(return_value={})
    s._build_events = MagicMock(return_value=[MagicMock()])
    driver = MagicMock()
    page = driver.return_value.__enter__.return_value.chromium.launch.return_value.new_context.return_value.new_page.return_value
    page.url = 'https://example.com/'
    page.content.return_value = '<html></html>'

    def goto(url, **kwargs):
        if url.endswith('idx=193'):
            if isinstance(status, Exception):
                raise status
            return MagicMock(status=status)
        return MagicMock(status=200, url=url, text=lambda: '<html><p>상품</p></html>')

    page.goto.side_effect = goto
    monkeypatch.setattr(mod, 'sync_playwright', driver)
    monkeypatch.setattr(mod.time, 'sleep', lambda _: None)
    monkeypatch.setattr(mod.httpx, 'get', lambda *a, **k: MagicMock(status_code=403))
    s.save_events = MagicMock(return_value=dict(new=0, updated=1, deleted=0, failed=0))
    s.log_result = MagicMock()
    s.run()
    assert s._build_events.call_args.args[1] == {'194'}
    assert s.log_result.call_args.kwargs['status'] == 'partial'
    assert '상세 1건 미확인' in s.partial_reason
    assert not s.collection_complete and not s.DELETE_STALE


def test_modparty_sample_uses_matching_heading_and_product_without_site_slogan():
    from bs4 import BeautifulSoup
    s = ModpartyScraper()
    name = '[라피네] 3040청담 싱글 와인파티'
    html = f'''<meta property="og:title" content="{name} : 모드파티 | 로테이션 소개팅의 기준">
        <h1 class="view_tit">{name}<span>BEST</span></h1>
        <script type="application/ld+json">{{"@type":"Product","name":"{name}"}}</script>'''
    for page, valid in [(html, True), (html.replace('라피네', '시그니처', 2), False),
                        (html + '<h1 class="view_tit">다른 상품</h1>', False)]:
        data = {}
        s._enrich_from_detail(data, BeautifulSoup(page, 'html.parser'))
        assert (data['title'] == name) is valid


def test_weekday_specific_time_never_carries_over_to_another_day():
    scraper = ModpartyScraper()
    hours = '(금) 19:30~21:30 / (토) 19:10~21:10'
    for day in (1, 8):
        friday = datetime(2027, 1, day)
        assert scraper._time_for_date(hours, friday) == (19, 30)
        assert scraper._time_for_date(hours, friday + timedelta(days=1)) == (19, 10)
        assert scraper._time_for_date('(토) 19:10~21:10', friday) is None
