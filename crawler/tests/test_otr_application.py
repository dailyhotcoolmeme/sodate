import json
from copy import deepcopy
from datetime import datetime
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from scrapers.otr_lounge import OtrLoungeScraper, PROFILE_URL, APPLICATION_URL
from utils.date_filter import KST

DATA = json.loads((Path(__file__).parent/'fixtures/otr-cohorts.json').read_text())
API = 'https://script.google.com/macros/s/official_cohorts/exec'


def scraper():
    s = OtrLoungeScraper.__new__(OtrLoungeScraper)
    s.logger = MagicMock()
    s.application_url = APPLICATION_URL
    s.partial_reason = None
    s.collection_complete = True
    s.DELETE_STALE = True
    return s


def parse(rows):
    s = scraper()
    with patch('scrapers.otr_lounge.datetime', wraps=datetime) as clock:
        clock.now.return_value = datetime(2026,12,9,9,tzinfo=KST)
        return s, s._parse_application_cohorts(rows)


def test_actual_source_six_sessions_and_existing_url_keys_are_preserved():
    s, events = parse(DATA['cohorts'])
    assert [(e.event_date.day, e.event_date.hour, e.event_date.minute, e.location_region)
            for e in events] == [(10,20,0,'을지로'), (13,13,0,'종로'), (13,16,30,'종로'),
                                (18,20,0,'을지로'), (20,13,0,'종로'), (20,16,30,'종로')]
    assert events[1].source_url == PROFILE_URL+'#e=1213_1300'
    assert events[2].source_url == PROFILE_URL+'#e=1213_1630'
    assert all(e.price_male==65000 and e.price_female==65000 for e in events)
    assert all(e.age_male=='28~34' and e.age_female=='25~31' for e in events)
    assert s.partial_reason is None


@pytest.mark.parametrize('field,value', [('date','12-13'), ('date','2026-02-30'),
    ('time','1시'), ('time','오후 13시'), ('time','오후 1시 67분'), ('branch','미확인 장소')])
def test_invalid_session_keeps_confirmed_sessions_and_protects_all_existing_rows(field,value):
    rows = deepcopy(DATA['cohorts']);rows[0][field] = value
    s, events = parse(rows)
    assert len(events) == 5
    assert s.partial_reason and not s.collection_complete and not s.DELETE_STALE


def test_explicit_past_year_is_not_changed_to_next_year():
    row = dict(DATA['cohorts'][0], date='2025-12-10')
    _, events = parse([row])
    assert events == []


def test_missing_price_age_does_not_borrow_html_defaults_or_discounts():
    row=dict(DATA['cohorts'][0],price={'early':47000},age={})
    _, events=parse([row])
    assert events[0].price_male is None and events[0].price_female is None
    assert events[0].age_male is None and events[0].age_female is None
    assert events[0].age_range_min is None


def test_conflicting_sessions_never_share_an_existing_source_key():
    rows = deepcopy(DATA['cohorts']);rows.append(dict(rows[0],branch='종로'))
    s, events = parse(rows)
    assert len(events) == 5 and not any(e.event_date.day==10 for e in events)
    assert s.partial_reason and not s.DELETE_STALE


def test_application_api_uses_only_public_cohort_get_and_not_demo_or_submissions():
    s = scraper()
    page = MagicMock(text=f"const CONFIG={{SCRIPT_URL:'{API}',DEMO:[{{date:'2027-01-10'}}]}}")
    response = MagicMock();response.json.return_value = DATA
    with patch('scrapers.otr_lounge.httpx.get',side_effect=[page,response]) as get, \
         patch('scrapers.otr_lounge.datetime',wraps=datetime) as clock:
        clock.now.return_value = datetime(2026,12,9,9,tzinfo=KST)
        assert len(s._fetch_application_events()) == 6
    assert get.call_args_list[1].args == (API,)
    assert get.call_args_list[1].kwargs['params'] == {'action':'cohorts'}


@pytest.mark.parametrize('setting', ['', "SCRIPT_URL:'https://untrusted.example/exec'"])
def test_missing_or_untrusted_api_does_not_use_embedded_demo(setting):
    s = scraper()
    with patch('scrapers.otr_lounge.httpx.get',return_value=MagicMock(
            text="CONFIG={"+setting+",DEMO:[{date:'2026-12-13'}]}")) as get:
        with pytest.raises(ValueError):
            s._fetch_application_events()
    assert get.call_count == 1


@pytest.mark.parametrize('data',[{'ok':False,'cohorts':DATA['cohorts']},
    {'ok':True,'cohorts':[]},{'ok':True,'cohorts':'invalid'}])
def test_api_failure_or_empty_result_keeps_failure_protection(data):
    s = scraper()
    def buttons():
        s.application_url=APPLICATION_URL
        return ['신청 가능 일정✨']
    s._fetch_buttons=buttons
    response=MagicMock();response.json.return_value=data
    with patch('scrapers.otr_lounge.httpx.get',side_effect=[MagicMock(text=f"SCRIPT_URL:'{API}'"),response]):
        assert s.scrape() == []
    assert not s.empty_source_confirmed and s.partial_reason and not s.DELETE_STALE


def test_linkfly_application_button_must_have_official_destination():
    s = scraper()
    buttons=[{'title':'신청 가능 일정✨','link':APPLICATION_URL}]
    with patch('scrapers.otr_lounge.httpx.get',side_effect=[
            MagicMock(text='"bio":{"id":"official"}'),
            MagicMock(json=lambda:{'contents':[{'buttons':buttons}]})]):
        assert s._fetch_buttons() == ['신청 가능 일정✨']
    assert s.application_url == APPLICATION_URL


def test_sinsa_requires_matching_place_and_uses_its_own_times_and_fees():
    row = dict(cohort='58기', branch='신사', date='2027-01-03', time='오후 3시',
               place='신사 인근 분위기 좋은 공간', age={'남': [1993, 1999], '여': [1996, 2002]},
               price={'regular': 65000, 'special': 55000, 'early': 49000})
    s, events = parse([row])
    assert len(events) == 1 and not s.partial_reason
    event = events[0]
    assert event.location_region == '신사' and event.source_url == PROFILE_URL + '#e=0103_1500'
    assert event.price_male == event.price_female == 65000
    assert (event.age_male, event.age_female) == ('27~33', '24~30')
    for place in ('종로 인근', '', '신사옥 근처'):
        s, events = parse([dict(row, place=place)])
        assert not events and s.partial_reason and not s.collection_complete and not s.DELETE_STALE


@pytest.mark.parametrize('stage', ['page', 'cohorts'])
def test_read_timeout_retries_only_the_failed_public_get(stage):
    from httpx import ReadTimeout
    s = scraper()
    page = MagicMock(text=f"SCRIPT_URL:'{API}'")
    response = MagicMock()
    response.json.return_value = DATA
    replies = [page, response]
    index = int(stage == 'cohorts')
    replies.insert(index, ReadTimeout('timeout'))
    with patch('scrapers.otr_lounge.httpx.get', side_effect=replies) as get, \
         patch('scrapers.otr_lounge.datetime', wraps=datetime) as clock:
        clock.now.return_value = datetime(2026, 12, 9, 9, tzinfo=KST)
        assert len(s._fetch_application_events()) == 6
    assert get.call_count == 3
    timeout = get.call_args_list[-1].kwargs["timeout"]
    assert timeout.connect == 25 and timeout.read == 55
    assert get.call_args_list[index] == get.call_args_list[index+1]


def test_repeated_timeout_preserves_existing_sessions():
    from httpx import ReadTimeout
    s = scraper()
    def buttons():
        s.application_url = APPLICATION_URL
        return ['신청 가능 일정✨']
    s._fetch_buttons = buttons
    with patch('scrapers.otr_lounge.httpx.get', side_effect=ReadTimeout('timeout')) as get:
        assert s.scrape() == []
    assert get.call_count == 2
    assert s.partial_reason and not s.DELETE_STALE and not s.collection_complete
    assert not s.empty_source_confirmed
