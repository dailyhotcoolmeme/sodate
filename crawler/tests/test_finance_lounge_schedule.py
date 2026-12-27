from datetime import datetime
from unittest.mock import patch

from scrapers.finance_lounge import FinanceLoungeScraper


def test_notion_schedule_accepts_both_orders_and_explicit_minutes():
    lines = [
        '11.14 영등포 14시(20대, 남4/여1)',
        '11.14. 영등포 16시반 (남1/여1)',
        '11.15 삼성 10시(20대)',
        '11.15 삼성 12시45분',
        '11.16 20시 삼성(마감)',
        '11.17 삼성 12시65분',
    ]
    blocks = [dict(text=line, has_img=False, img_src=None) for line in lines]
    with patch('scrapers.base_scraper.get_supabase'), patch(
        'scrapers.finance_lounge.datetime', wraps=datetime
    ) as clock:
        clock.now.return_value = datetime(2026, 11, 8)
        scraper = FinanceLoungeScraper()
        with patch.object(scraper, '_fetch_blocks', return_value=blocks):
            events = scraper._notion_events()
    assert [(e.event_date, e.location_region, e.is_closed) for e in events] == [
        (datetime(2026, 11, 14, 14), '영등포', False),
        (datetime(2026, 11, 14, 16, 30), '영등포', False),
        (datetime(2026, 11, 15, 10), '삼성', False),
        (datetime(2026, 11, 15, 12, 45), '삼성', False),
        (datetime(2026, 11, 16, 20), '삼성', True),
    ]
    assert all(e.price_male is None and e.price_female is None for e in events)


def _fixture():
    return dict(id=67, title='Finance Lounge 97기', dateKey='2027-01-01', schedule='1.1.(금) 19:00',
                location='남성역 인근', description='✔️남자(91-97년생)\n✔️여자(94-00년생)', active=1)


def _collect(rows, forms, db=()):
    with patch('scrapers.base_scraper.get_supabase'), patch(
        'scrapers.finance_lounge.datetime', wraps=datetime
    ) as clock, patch('scrapers.finance_lounge._sessions', side_effect=[
        {r['id']: r for r in rows}, {r['id']: r for r in forms}
    ]):
        clock.now.return_value = datetime(2026, 12, 24)
        s = FinanceLoungeScraper()
        s.get_company_id = lambda: 'test'
        s._select_all = lambda *a, **kw: db
        s._notion_events = lambda: []
        events = s.scrape()
        assert s.cleanup_skip_reason and not s.DELETE_STALE
        return events, getattr(s, 'partial_reason', None)


def test_calendar_form_match_uses_explicit_year_and_gender_ranges():
    row = _fixture()
    events, pending = _collect([row], [row])
    assert not pending
    event, = events
    assert event.event_date == datetime(2027, 1, 1, 19)
    assert event.source_url == 'https://apply.financelounge.kr/?sessionId=67'
    assert (event.age_male, event.age_female) == ('29~35', '26~32')
    assert not event.is_closed and event.price_male is event.price_female is None
    assert event.thumbnail_urls and event.location_region == '남성역'


def test_mismatched_partial_and_verified_preserve_existing():
    row = _fixture()
    old = dict(_collect([row], [row])[0][0].model_dump(), is_active=True, verified=False,
               event_date='2027-01-01T10:00:00+00:00')
    for cal, app in [([], []), ([row], []), ([dict(row, active=0)], [row]),
                     ([row], [dict(row, location='삼성역 인근')]),
                     ([row, dict(row, id=222)], [row])]:
        events, pending = _collect(cal, app, [old])
        assert not events and pending
    for change in [dict(dateKey='2026-01-01'), dict(schedule='1.1.(토) 19:00'),
                   dict(description='남자(91-97)'), dict(schedule='1.1.(금) 20:00')]:
        changed = dict(row, **change)
        assert _collect([changed], [changed], [old])[0] == []
    closed = dict(row, active=0, description='')
    assert not _collect([closed], [], [dict(old, verified=True)])[0]
    assert not _collect([closed], [])[0]
    e, = _collect([closed], [], [old])[0]
    assert e.is_closed and e.age_male == old['age_male'] and not old['is_closed']


def test_legacy_link_kept_only_for_matching_transition_session():
    from scrapers.finance_lounge import INSTAGRAM_URL
    from urllib.parse import quote
    row = dict(_fixture(), id=73, dateKey='2026-12-26', schedule='12.26.(토) 21:20')
    url = INSTAGRAM_URL + '#e=1226_2120_' + quote('이수')
    old = dict(source_url=url, is_active=True, verified=False, is_closed=False,
               event_date='2026-12-26T12:20:00+00:00')
    events, pending = _collect([row], [row], [old])
    assert [e.source_url for e in events] == [url] and not pending
    other = dict(row, id=123)
    assert not _collect([other], [other], [old])[0]


def test_cache_and_duplicate_ids_rejected():
    import pytest
    from scrapers.finance_lounge import CALENDAR, _sessions
    with patch('scrapers.finance_lounge.httpx.get') as get:
        for source, rows in [('cache', [_fixture()]), ('live', [_fixture()] * 2), ('live', [_fixture()])]:
            get.return_value.json.return_value = dict(
                sessions=rows, source=source, checkedAt='2020-01-01T00:00:00Z')
            with pytest.raises(ValueError):
                _sessions(CALENDAR)


def test_premium_session_with_tilde_ranges_requires_both_sources_and_genders():
    row = dict(_fixture(), id=75, dateKey='2027-01-02', schedule='1.2.(토) 14:00',
               location='삼성역 인근', title='Finance Lounge 1.2 특별회차(프리미엄)',
               description='✔️ 남자(92~99년생)\n✔️ 여자(94~01년생)')
    events, pending = _collect([row], [row])
    event, = events
    assert not pending and event.event_date == datetime(2027, 1, 2, 14)
    assert (event.age_male, event.age_female) == ('27~34', '25~32')
    assert event.price_male is event.price_female is None
    for invalid in ['남자(92~99년생)', '남자(99~92년생) 여자(94~01년생)',
                    '남자(92~99년생) 여자(94~01년생) 여자(95~00년생)']:
        bad = dict(row, description=invalid)
        assert not _collect([bad], [bad])[0]
        assert not _collect([row], [bad])[0]
