from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from scrapers.otr_lounge import OtrLoungeScraper
from scrapers.base_scraper import BaseScraper
import watchdog


KNOWN = ['참가자 현황✨', '📸 [인스타그램] @otr.lounge_', '💬 [카카오톡] 공식 카카오톡 채널']


def scraper(buttons):
    s = OtrLoungeScraper.__new__(OtrLoungeScraper)
    s.company_slug = 'otr-lounge'
    s.logger = MagicMock()
    s._fetch_buttons = lambda: buttons
    return s


def test_only_exact_known_nonschedule_list_confirms_empty_source():
    s = scraper(KNOWN)
    assert s.scrape() == [] and s.empty_source_confirmed is True
    s._fetch_buttons = lambda: []
    assert s.scrape() == [] and s.empty_source_confirmed is False


@pytest.mark.parametrize('place,expected', [('종로','종로'), ('연남동','연남'),
                                          ('을지로','을지로'), ('','종로/을지로')])
def test_explicit_schedule_region_overrides_legacy_default(place, expected):
    s = scraper([f'11.14(토) 14:00 {place} (얼리버드 할인)'])
    events = s.scrape()
    assert len(events) == 1
    assert events[0].location_region == expected
    assert expected in events[0].title
    assert events[0].source_url.endswith('#e=1114_1400')
    assert events[0].event_date.hour == 14
    assert s.collection_complete is True


def test_unknown_region_is_partial_and_cannot_delete_missing_events():
    s = scraper(['11.8(일) 13:00 종로', '11.14(토) 14:00 새장소'])
    assert len(s.scrape()) == 1
    assert s.collection_complete is False and s.DELETE_STALE is False
    s._fetch_buttons = lambda: ['11.14(토) 14:00 연남동']
    assert len(s.scrape()) == 1
    assert s.collection_complete is True and s.DELETE_STALE is True


def test_source_region_before_time_is_collected_alongside_existing_format():
    s = scraper(['12.4(금) 을지로 20:00 (얼리버드+평일 할인)', '12.6(일) 13:00 종로 (얼리버드 할인)'])
    events = s.scrape()
    assert len(events) == 2
    event = next(e for e in events if e.location_region == '을지로')
    assert (event.event_date.month, event.event_date.day, event.event_date.hour, event.event_date.minute) == (12, 4, 20, 0)
    assert event.source_url.endswith('#e=1204_2000')
    assert event.description == '얼리버드+평일 할인'
    assert event.price_male is None and event.price_female is None
    assert s.collection_complete is True


@pytest.mark.parametrize('label', ['12.4(금) 을지로 시각미정', '12.4(금) 을지로 20:00 종로'])
def test_unknown_time_or_conflicting_locations_cannot_delete_missing_events(label):
    s = scraper(['12.6(일) 13:00 종로', label])
    assert len(s.scrape()) == 1
    assert s.collection_complete is False and s.DELETE_STALE is False


@pytest.mark.parametrize('buttons', [[], KNOWN[:2], KNOWN+['10월 31일 신규 신청'], ['접속 오류']])
def test_missing_unknown_or_changed_buttons_keep_alert_path(buttons):
    s = scraper(buttons)
    assert s.scrape() == [] and s.empty_source_confirmed is False


@pytest.mark.parametrize('upcoming', [False, True])
def test_normal_run_logs_evidence_only_if_no_existing_future_event(upcoming):
    s = scraper(KNOWN)
    s._has_upcoming_events = lambda: upcoming
    s.save_events = MagicMock(return_value=dict(new=0, updated=0, deleted=0, failed=0))
    s.log_result = MagicMock()
    result = BaseScraper.run(s)
    assert result['status'] == ('failed' if upcoming else 'success')
    error = s.log_result.call_args.kwargs['error']
    assert error.startswith('NO_PUBLISHED_EVENTS:') is (not upcoming)


@pytest.mark.parametrize('marker,future,expected', [
    ('NO_PUBLISHED_EVENTS: 원본 목록 정상', [], 0),
    ('NO_PUBLISHED_EVENTS: 원본 목록 정상', [{'id':'new'}], 1),
    (None, [], 1),
])
def test_watchdog_only_excludes_source_confirmed_empty_without_future_rows(marker, future, expected):
    sb = MagicMock()
    company = SimpleNamespace(data=[dict(id='c',name='오프더레코드')])
    log = SimpleNamespace(data=[dict(company_id='c',status='success',events_found=0,error_message=marker)])
    def table(name):
        q = MagicMock()
        for method in ['select','gte','order','eq','limit']:
            getattr(q,method).return_value = q
        q.execute.return_value = {'companies':company,'crawl_logs':log,'events':SimpleNamespace(data=future)}[name]
        return q
    sb.table.side_effect = table
    with patch.object(watchdog,'check_failing_crawls',return_value=[]), \
         patch.object(watchdog,'check_silent_crawls',return_value=[]):
        assert len(watchdog.check_empty_crawls(sb)) == expected


def test_empty_collection_does_not_delete_future_or_verified_events():
    from copy import deepcopy
    from datetime import datetime, timedelta, timezone
    now = datetime.now(timezone.utc)
    rows = [dict(id='future', company_id='c', verified=False, is_active=True,
                 event_date=(now+timedelta(days=3)).isoformat(), source_url='future'),
            dict(id='verified', company_id='c', verified=True, is_active=True,
                 event_date=(now-timedelta(days=3)).isoformat(), source_url='verified')]
    before = deepcopy(rows)
    class Query:
        def __init__(self): self.filters=[]; self.deleting=False
        def select(self,*a,**kw): return self
        def delete(self): self.deleting=True; return self
        def eq(self,k,v): self.filters.append(lambda r:r.get(k)==v); return self
        def lt(self,k,v): self.filters.append(lambda r:r[k]<v); return self
        def execute(self):
            found=[r for r in rows if all(f(r) for f in self.filters)]
            if self.deleting:
                for r in found: rows.remove(r)
            return SimpleNamespace(data=found)
    s = scraper([]); s.get_company_id=lambda:'c'
    s._load_type_hashtags=lambda *a:[]
    s._select_all=lambda fields,**kw:[r for r in rows if all(r.get(k)==v for k,v in kw.items())]
    s.supabase=SimpleNamespace(table=lambda *a:Query())
    assert s.save_events([])['deleted'] == 0
    assert rows == before


def test_source_recheck_workflow_excludes_paid_crawl_and_followup_jobs():
    from pathlib import Path
    import re
    source=(Path(__file__).resolve().parents[2]/'.github/workflows/crawl.yml').read_text()
    jobs = dict(re.findall(r'^  ([a-z_]+):\n(.*?)(?=^  [a-z_]+:\n|\Z)',
                           source.split('\njobs:', 1)[1], re.M | re.S))
    # Each isolated replay/recheck must skip both paid collection and followups.
    # Additional safety guards between these inputs must not break this test.
    modes = ('yeonsoop_replay', 'yeonsoop_preview', 'otr_recheck',
             'lovecasting_recheck', 'unibridge_recheck', 'loco_recheck')
    for name in ('crawl', 'post'):
        condition = re.search(r'^    if: (.+)$', jobs[name], re.M).group(1)
        for mode in modes:
            assert f'inputs.{mode} != true' in condition, (name, mode)
    job=jobs['otr_recheck']
    assert 'APIFY_TOKEN' not in job and 'main.py' not in job
    assert 'python recheck_otr.py' in job
