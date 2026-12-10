from datetime import datetime
from unittest.mock import MagicMock, patch

import pytest

from scrapers.donghaeng import DonghaengScraper, KST
from tests.test_base import MockScraper


def item(i):
    return {'meetup':dict(id=i,title='공식 공개 회차',price=25000,
        sessions=[{'date':'2026-12-12T18:00:00+09:00'}])}


def response(items=(), total=0, status=200):
    r=MagicMock(status_code=status)
    r.json.return_value={'data':{'meetups':list(items),'totalCount':total}}
    return r


def scrape(responses, processor=None):
    s=DonghaengScraper.__new__(DonghaengScraper);s.logger=MagicMock()
    if processor:
        s._process=processor
    with patch('scrapers.donghaeng.httpx.Client') as client, \
         patch('scrapers.donghaeng.time.sleep'), \
         patch('scrapers.donghaeng.datetime',wraps=datetime) as clock, \
         patch('scrapers.donghaeng.is_within_one_month',return_value=True):
        clock.now.return_value=datetime(2026,12,10,9,tzinfo=KST)
        client.return_value.__enter__.return_value.get.side_effect=responses
        events=s.scrape()
    return s,events


def test_later_page_failure_marks_partial_even_with_more_than_half_confirmed():
    s,events=scrape([response([item(i) for i in range(1,33)],64),
        response(status=503),response(),response(),response()])
    assert len(events)==32 and 'HTTP=503' in s.partial_reason
    # 32/40=80%는 기존 50% 안전판을 통과한다. 명시적 partial이 있어야 삭제를 막는다.
    old=[dict(id=f'old{i}',source_url=f'https://donghaeng.club/meetups/{i}') for i in range(1,41)]
    storage=MockScraper();storage.DELETE_STALE=True;storage.partial_reason=s.partial_reason
    storage._load_type_hashtags=MagicMock(return_value=[])
    storage._select_all=MagicMock(side_effect=lambda fields,**filters:
        [] if filters.get('verified') else old)
    assert storage.save_events(events)['deleted']==0
    storage.supabase.table.return_value.delete.assert_not_called()


@pytest.mark.parametrize('bad', [response([],64),response([item(33)],64)])
def test_empty_or_short_page_before_declared_total_is_partial(bad):
    s,events=scrape([response([item(i) for i in range(1,33)],64),bad,
        response(),response(),response()])
    assert len(events)>=32 and s.partial_reason


@pytest.mark.parametrize('body', [{}, {'data':{}}, {'data':{'meetups':{},'totalCount':1}}])
def test_malformed_success_response_is_not_a_complete_empty_collection(body):
    r=response();r.json.return_value=body
    s,events=scrape([r])
    assert not events and s.partial_reason


def test_failed_item_preserves_confirmed_items_and_marks_partial():
    s,events=scrape([response([item(1)],1),response(),response(),response()],
                   processor=MagicMock(side_effect=ValueError('invalid source item')))
    assert not events and '항목 파싱 실패' in s.partial_reason


def test_complete_followup_resets_partial_state():
    s=DonghaengScraper.__new__(DonghaengScraper);s.logger=MagicMock();s.partial_reason='이전 실패'
    with patch('scrapers.donghaeng.httpx.Client') as client:
        client.return_value.__enter__.return_value.get.return_value=response()
        assert s.scrape()==[]
    assert s.partial_reason is None
