from datetime import datetime
from unittest.mock import patch

import httpx
import pytest

with patch.dict('os.environ', SUPABASE_URL='https://example.invalid', SUPABASE_SERVICE_ROLE_KEY='test'):
    from qa_validator import confirmed_early_socialing


SOURCE = dict(event_type='socialing', source_url='https://www.munto.kr/ko/socialing?id=719444')
DATE = datetime.fromisoformat('2027-01-01T04:00:00+09:00')


def test_early_socialing_needs_exact_original_start():
    with patch('qa_validator.httpx.get') as get:
        get.return_value = httpx.Response(200, json={'startDate': '2026-12-31T19:00:00Z'})
        assert confirmed_early_socialing(SOURCE, DATE)
        assert get.call_args.args[0] == 'https://api.munto.kr/api/web/v1/socialing/719444'
        for bad in ('2026-12-31T19:01:00Z', '2027-01-01T04:00:00', 'bad', None):
            get.return_value = httpx.Response(200, json={'startDate': bad})
            assert not confirmed_early_socialing(SOURCE, DATE)
        get.return_value = httpx.Response(429)
        assert not confirmed_early_socialing(SOURCE, DATE)
        get.side_effect = httpx.ReadTimeout('timeout')
        assert not confirmed_early_socialing(SOURCE, DATE)


@pytest.mark.parametrize('event', [dict(SOURCE, event_type='dating'), dict(SOURCE, source_url='https://example.org/?id=719444')])
def test_other_sources_and_dating_keep_time_alert(event):
    with patch('qa_validator.httpx.get') as get:
        assert not confirmed_early_socialing(event, DATE)
        get.assert_not_called()
