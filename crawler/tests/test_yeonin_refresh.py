from datetime import datetime
from unittest.mock import MagicMock

import pytest
from playwright.sync_api import TimeoutError as PlaywrightTimeout

from refresh_soldout import matching_option, yeonin_refresh
from utils.imweb_options import yeonin_closed, gender_soldout_yeonin
from utils.list_navigation import open_listing


@pytest.mark.parametrize('label,closed', [
    ('마감 임박 12/26(토) 오후 3시 ₩48,000', False),
    ('마감임박', False), ('마감 임박 (품절)', True), ('접수 마감', True),
])
def test_badge_is_not_a_sold_out_ticket(label, closed):
    assert yeonin_closed(label) is closed


def test_selectable_and_soldout_same_time(monkeypatch):
    def opt(label):
        return f"changeCartSelectRequireOption(52,'Oa','Ob', '{label}')"
    def slot(onclick, text):
        return f'<div class="dropdown-item"><a onclick="{onclick}">{text}</a></div>'
    monkeypatch.setattr('utils.imweb_options._load_option', MagicMock(side_effect=[
        opt('압구정').replace('Oa', 'Oc'), opt('남성') + opt('여성'),
        slot(opt('좌석'), '마감 임박 12/26(토) 오후 3시 ₩48,000'),
        slot('return false;', '12/26(토) 오후 3시 ₩28,000 (품절)')]))
    widget = gender_soldout_yeonin(None, '52')
    assert widget[(12, 26, 15, 0)] == dict(male=(48000, False), female=(28000, True))
    assert matching_option('yeonin', widget, datetime(2026, 12, 26, 15, 30)) is None


def test_reopen_exact_slot_only_and_skip_unchanged():
    dt = datetime(2026, 12, 26, 15)
    row = dict(is_closed=True, verified=False, event_type='dating', is_active=True,
               source_url='https://yeonin.co.kr/shop_view?idx=52#evt=202612261500',
               seats_left_male=0, seats_left_female=0, price_male=48000, price_female=28000)
    status = dict(male=(48000, False), female=(28000, True))
    patch = yeonin_refresh(row, status, dt)
    assert patch == dict(is_closed=False, seats_left_male=None,
        price_detail=dict(male=dict(regular=48000), female=dict(regular=28000, regular_soldout=True)))
    assert not yeonin_refresh({**row, **patch}, status, dt)
    assert not yeonin_refresh(row, dict(male=(48000, True)), dt)
    assert not yeonin_refresh(row, status, dt.replace(minute=30))
    assert not yeonin_refresh(dict(row, verified=True), status, dt)
    assert not yeonin_refresh(dict(row, is_active=False), status, dt)


def test_only_retry_listing_navigation_timeout_once():
    page = MagicMock()
    page.goto.side_effect = [PlaywrightTimeout('timeout'), 'ok']
    assert open_listing(page, 'url', timeout=20000, logger=MagicMock()) == 'ok'
    assert page.goto.call_count == 2
    assert [call.kwargs["timeout"] for call in page.goto.call_args_list] == [20000, 45000]
    page.goto.side_effect = PlaywrightTimeout('timeout')
    with pytest.raises(PlaywrightTimeout):
        open_listing(page, 'url', timeout=20000, logger=MagicMock())
    assert page.goto.call_count == 4
    page.goto.side_effect = RuntimeError('unrelated')
    with pytest.raises(RuntimeError):
        open_listing(page, 'url', timeout=20000, logger=MagicMock())
    assert page.goto.call_count == 5


def test_option_error_keeps_existing_branch_and_other_sessions(monkeypatch):
    from scrapers.yeonin import YeoninScraper
    scraper = YeoninScraper.__new__(YeoninScraper)
    scraper.logger = MagicMock()
    driver = MagicMock()
    page = driver.return_value.__enter__.return_value.chromium.launch.return_value.new_context.return_value.new_page.return_value
    page.eval_on_selector_all.side_effect = [
        [dict(h='https://yeonin.co.kr/schedule?idx=1', t='로테이션 소개팅 일정')],
        [dict(h='https://yeonin.co.kr/shop_view?idx=52', t='[압구정] 소개팅')]]
    monkeypatch.setattr('scrapers.yeonin.sync_playwright', driver)
    scraper._load_option = MagicMock(side_effect=RuntimeError('network'))
    assert scraper.scrape() == []
    assert scraper.collection_complete is False
    assert scraper.partial_reason


def test_only_unconfirmed_public_sessions_are_listed(capsys):
    from refresh_soldout import _report_modparty_pending, YEONIN_SESSION
    prefix = 'https://yeonin.co.kr/shop_view?idx=52#evt='
    rows = [dict(id=1,source_url=prefix+'202612261500'),dict(id=2,source_url=prefix+'202612261800'),
            dict(id=3,source_url='https://example.com/'+prefix)]
    _report_modparty_pending(rows,{1},pattern=YEONIN_SESSION,marker='YEONIN_PENDING_V1=')
    assert capsys.readouterr().out.strip()=='YEONIN_PENDING_V1=52:202612261800'


def test_mac_only_checks_unconfirmed_right_vendor_and_date(monkeypatch):
    from mac_modparty import targets, pending, reconcile_yeonin
    from refresh_soldout import YEONIN_SESSION
    from utils.date_filter import KST
    from datetime import timedelta
    dt=(datetime.now(KST)+timedelta(days=2)).replace(second=0,microsecond=0)
    suffix=dt.strftime('%Y%m%d%H%M')
    prefix='https://yeonin.co.kr/shop_view?idx=52'
    url=prefix+'#evt='+suffix
    row=dict(id='ok',event_type='dating',company_id='yeonin',updated_at='before',verified=False,
             is_active=True,event_date=dt.isoformat(),source_url=url,price_male=48000,
             price_female=28000,is_closed=False,seats_left_male=None,seats_left_female=None,
             price_detail=dict(male=dict(regular=48000),female=dict(regular=28000)))
    tokens=pending('YEONIN_PENDING_V1=52:'+suffix, 'YEONIN_PENDING_V1=')
    for change in [dict(verified=True),dict(is_active=False),dict(event_date=(dt+timedelta(minutes=1)).isoformat()),
                   dict(source_url=url.replace('yeonin','other'))]:
        assert targets([dict(row, **change)],tokens,YEONIN_SESSION)=={}
    selected=targets([row],tokens,YEONIN_SESSION)
    sb=MagicMock()
    key=(dt.month,dt.day,dt.hour,dt.minute)
    gd=dict(male=(48000,False),female=(28000,False))
    for widgets in [{},{prefix:{key:dict(male=gd['male'])}},{prefix+'1':{key:gd}}]:
        assert reconcile_yeonin(sb,selected,widgets,True)['unresolved']==[url]
    assert reconcile_yeonin(sb,selected,{prefix:{key:gd}},True)['matched']==1
    assert not sb.table.called
    gd['male']=(48000,True)
    query=sb.table.return_value.update.return_value
    query.eq.return_value=query
    query.execute.return_value.data=[dict(row,seats_left_male=0,price_detail=dict(
        male=dict(regular=48000,regular_soldout=True),female=dict(regular=28000)))]
    assert reconcile_yeonin(sb,selected,{prefix:{key:gd}},True)['changed']==1
    assert set(sb.table.return_value.update.call_args.args[0])=={'price_detail','seats_left_male'}
    query.eq.assert_any_call('verified',False)
    query.eq.assert_any_call('updated_at','before')
