from refresh_soldout import _report_modparty_pending


def test_report_only_official_unmatched_including_closed(capsys):
    prefix = 'https://www.modparty.co.kr/shop_view/?idx='
    _report_modparty_pending([
        dict(id=1, source_url=prefix+'248#evt=202612261910', is_closed=True),
        dict(id=2, source_url=prefix+'248#evt=202701021910'),
        dict(id=3, source_url='https://other.com/shop_view/?idx=99#evt=202612261910'),
        dict(id=4, source_url=prefix+'0#evt=202612261910?bad'),
    ], {2})
    assert capsys.readouterr().out == 'MODPARTY_PENDING_V1=248:202612261910\n'
    _report_modparty_pending([], set())
    assert capsys.readouterr().out == 'MODPARTY_PENDING_V1=-\n'


from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock
import pytest
from mac_modparty import pending, reconcile, targets
from refresh_soldout import apply_confirmed_refresh
from utils.date_filter import KST


def case():
    date = (datetime.now(KST)+timedelta(days=3)).replace(second=0, microsecond=0)
    url = 'https://www.modparty.co.kr/shop_view/?idx=248#evt='+date.strftime('%Y%m%d%H%M')
    row = dict(id='x', company_id='c', source_url=url, verified=False, is_active=True,
               updated_at='v1',event_type='dating',event_date=date.isoformat(),
               price_male=50000, price_female=30000, price_detail={},
               seats_left_male=1, seats_left_female=2,is_closed=False)
    event = SimpleNamespace(**{**row, 'event_date':date,'price_female':35000,'seats_left_male':None})
    return row, event


def test_pending_only_unverified_exact_time():
    row,e = case()
    tokens=pending('step  MODPARTY_PENDING_V1=248:'+e.source_url[-12:])
    assert targets([row],tokens)=={e.source_url:row}
    for edit in [dict(verified=True),dict(is_active=False),dict(updated_at=None),
                 dict(event_date=(e.event_date+timedelta(minutes=30)).isoformat())]:
        assert not targets([{**row,**edit}],tokens)
    assert pending('MODPARTY_PENDING_V1=-') == set()
    for bad in ['','MODPARTY_PENDING_V1=http://x','MODPARTY_PENDING_V1=-\nMODPARTY_PENDING_V1=-']:
        with pytest.raises(ValueError):
            pending(bad)


def test_recovery_writes_only_changed_known_fields_with_guard():
    row,e=case()
    sb=MagicMock()
    table=sb.table.return_value
    q=table.update.return_value
    q.eq.return_value=q
    q.execute.return_value.data=[{**row,'price_female':35000}]
    result=reconcile(sb,{e.source_url:row},[e,e],True)
    assert result['matched']==result['changed']==1
    table.update.assert_called_once_with({'price_female':35000})
    checks=dict(call.args for call in q.eq.call_args_list)
    assert checks['verified'] is False and checks['updated_at']=='v1'
    assert checks['id']=='x' and checks['source_url']==e.source_url
    q.execute.return_value.data=[]
    with pytest.raises(RuntimeError):
        apply_confirmed_refresh(sb,row,dict(price_female=35000))


@pytest.mark.parametrize('change', ['time','url','price','partial'])
def test_recovery_does_not_touch_other_or_unconfirmed_sessions(change):
    row,e=case()
    sb=MagicMock()
    if change=='time': e.event_date+=timedelta(minutes=30)
    if change=='url': e.source_url=e.source_url.replace('248','330')
    if change=='price': e.price_male=None
    result=reconcile(sb,{row['source_url']:row},[] if change=='partial' else [e],True)
    assert result['matched']==result['changed']==0 and not sb.table.called



def test_refresh_preserves_session_report_without_poster_requests(capsys):
    from refresh_soldout import _nonimweb_scrapers, _refresh_via_scraper
    from tests.test_refresh_scraper_safety import DB
    cls = _nonimweb_scrapers()['modparty']
    s = cls.__new__(cls)
    assert s._fetch_age('not-used') is None
    row, e = case()
    s.collection_complete = False
    s.scrape = lambda: []
    db = DB([row])
    assert _refresh_via_scraper(db, 'c', lambda: s) == 0
    assert pending(capsys.readouterr().out) == {'248:'+e.source_url[-12:]}
    assert not db.writes


def test_macos_relaunch_processes_one_run_once(tmp_path, monkeypatch):
    import sys
    import mac_modparty as worker
    monkeypatch.setattr(worker, 'STATE', tmp_path)
    monkeypatch.setattr(sys,'argv',['mac_modparty.py','--apply'])
    monkeypatch.setattr(worker,'latest',lambda workflow:'100')
    monkeypatch.setattr(worker,'configure_supplement',lambda:None)
    line='MODPARTY_PENDING_V1=248:202612261910'
    log=MagicMock(side_effect=['older run',line])
    monkeypatch.setattr(worker,'gh',log)
    mock=MagicMock(return_value=dict(matched=1,changed=0))
    monkeypatch.setattr(worker,'recover',mock)
    worker.main()
    mock.assert_not_called()
    worker.main()
    worker.main()
    mock.assert_called_once_with({'248:202612261910'},True)
    assert log.call_count==2


def test_cancelled_queue_entry_does_not_hide_full_refresh(monkeypatch):
    import json
    from datetime import datetime, timezone, timedelta
    import mac_modparty as worker
    now = datetime.now(timezone.utc)
    prior = dict(databaseId=101, event='workflow_dispatch', headBranch='main',
                 createdAt=(now - timedelta(minutes=35)).isoformat(), conclusion='success')
    cancelled = dict(prior, databaseId=102, conclusion='cancelled')
    runs = [cancelled, prior]
    monkeypatch.setattr(worker, 'gh', lambda *args: json.dumps(runs))
    assert worker.latest(worker.WORKFLOW) == '101'
    prior['createdAt'] = (now - timedelta(minutes=56)).isoformat()
    assert worker.latest(worker.WORKFLOW) is None
    runs.pop()
    assert worker.latest(worker.WORKFLOW) is None
