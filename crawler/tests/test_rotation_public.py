from datetime import datetime
from unittest.mock import MagicMock

import pytest

from rotation_public import LOGO, PublicSupplement, parse_page
from utils.date_filter import KST

NOW=datetime(2026,12,21,10,tzinfo=KST)
PAGE=['12.25(금)13:30 삼산 달동 | 로테이션 소개팅 (https://rotationmeeting.com/schedule/11005)',
      '[미혼] [87~97년생] DATE','# 🎄 CHRISTMAS D-DAY, 너에게 가는 길',
      '8대8 울산 삼산 달동 로테이션 소개팅','12.25(금)13:30 삼산 달동',
      '2026-12-25 울산 삼산 달동','### 참여하기','출발확정']


def prepare():
    s=PublicSupplement.__new__(PublicSupplement)
    s.now=NOW
    s.supabase=MagicMock()
    s.company_id='c'
    s.company_slug='rotationmeeting'
    s.company_name='너를 만나러 가는 길'
    s.logger=MagicMock()
    s.cleanup_skip_reason='공개 상세 보완'
    event=parse_page(PAGE,NOW)
    r={**event.model_dump(),'event_date':event.event_date.isoformat(),
       'is_active':True,'verified':False,'updated_at':'v1','id':'e','company_id':'c'}
    return s,r,dict(kst_date='2026-12-21',pages=[PAGE])


@pytest.mark.parametrize('index,new',[(0,PAGE[0].replace('rotationmeeting','example')),
    (1,'[미혼] 연령 미상'),(4,'12.25(금)14:30 삼산 달동'),(5,'2027-12-25 울산 삼산 달동'),
    (5,'2026-12-25 서울 강남'),(6,'신청 마감'),(7,'남성 마감')])
def test_no_guesses_from_wrong_source_or_ambiguous_schedule(index,new):
    page=PAGE.copy()
    page[index]=new
    with pytest.raises(ValueError):
        parse_page(page,NOW)


def test_existing_full_match_and_missing_or_verified_ignored():
    s,r,d=prepare()
    rows={r['source_url']:r,'other':{**r,'source_url':'other'}}
    result=s.reconcile(rows,d,True)
    assert result['matched']==1 and result['unresolved']==['other']
    r['verified']=True
    d['pages']=[PAGE[:-1]+['마감']]
    assert s.reconcile(rows,d,True)['matched']==0
    assert not s.supabase.table.called


def test_no_stale_or_conflicting_details():
    s,r,d=prepare()
    d['pages'].append(PAGE[:-1]+['취소'])
    assert s.reconcile({r['source_url']:r},d,True)['conflicts']==[r['source_url']]
    d['kst_date']='2026-12-20'
    with pytest.raises(ValueError):
        s.reconcile({},d,True)
    assert not s.supabase.table.called


def test_new_uses_only_approved_brand_and_tags_without_inventing_fee(monkeypatch):
    s,r,d=prepare()
    s._load_type_hashtags=lambda _: [dict(match_keywords=['너를 만나러 가는 길'],hashtags=['#신원검증'])]
    s._select_all=lambda *a,**kw:[]
    monkeypatch.setattr('scrapers.base_scraper.is_within_one_month',lambda _:True)
    monkeypatch.setattr('scrapers.base_scraper.optimize_thumbnails',lambda x:x)
    tab=s.supabase.table.return_value
    tab.insert.return_value.execute.return_value.data=[{'id':'new'}]
    res=s.reconcile({},d,True)
    assert res['inserted']==1 and not tab.upsert.called and not tab.update.called
    saved=tab.insert.call_args.args[0]
    assert saved['thumbnail_urls']==[LOGO] and saved['hashtags']==['#신원검증']
    assert saved.get('price_male') is None and saved.get('price_female') is None
    assert saved['age_male']=='29~39'


def test_size_only_change_retains_same_venue_and_guards():
    s,r,d=prepare()
    page=PAGE.copy()
    page[3]=page[3].replace('8대8','6대6')
    d['pages']=[page]
    rows={r['source_url']:r}
    assert s.reconcile(rows,d)['changes']==[r['source_url']]
    assert not s.supabase.table.called
    query=s.supabase.table.return_value.update.return_value
    query.eq.return_value=query
    query.execute.return_value.data=[dict(r,location_detail=page[3])]
    assert s.reconcile(rows,d,True)['updated']==1
    s.supabase.table.return_value.update.assert_called_once_with({'location_detail':page[3]})
    query.eq.assert_any_call('verified',False)
    query.eq.assert_any_call('updated_at','v1')
    for change in [dict(verified=True),dict(location_detail='8대8 울산 다른지점 로테이션 소개팅'),
                   dict(location_detail='8대6 울산 삼산 달동 로테이션 소개팅'),dict(age_male='25~39')]:
        assert s.reconcile({r['source_url']:dict(r,**change)},d,True)['matched']==0
    assert s.supabase.table.return_value.update.call_count==1


@pytest.mark.parametrize('suffix', ['DATE 현장 스케치 촬영 없음', 'HOBBY 현장 스케치 촬영', 'COLOR 현장 스케치 촬영'])
def test_official_program_and_camera_notice(suffix):
    page = PAGE.copy()
    page[1] = page[1].replace('DATE', suffix)
    assert parse_page(page, NOW) == parse_page(PAGE, NOW)
    page[1] += ' 취소'
    with pytest.raises(ValueError):
        parse_page(page, NOW)


def test_year_rollover_only_updates_exact_previous_age_for_unverified_official_event():
    s, r, d = prepare()
    s.now = datetime(2027, 1, 1, 11, tzinfo=KST)
    page = [line.replace('12.25(금)', '1.3(일)').replace('2026-12-25', '2027-01-03')
            for line in PAGE]
    d = dict(kst_date='2027-01-01', pages=[page])
    event = parse_page(page, s.now)
    r['event_date'] = event.event_date.isoformat()
    rows = {r['source_url']:r}
    ages = dict(age_male='30~40', age_female='30~40', age_range_min=30, age_range_max=40)
    assert s.reconcile(rows,d)['changes'] == [r['source_url']]
    query = s.supabase.table.return_value.update.return_value
    query.eq.return_value = query
    query.execute.return_value.data = [dict(r, **ages)]
    assert s.reconcile(rows,d,True)['updated'] == 1
    s.supabase.table.return_value.update.assert_called_once_with(ages)
    query.eq.assert_any_call('verified', False)
    query.eq.assert_any_call('updated_at', 'v1')
    for edited in [dict(r, verified=True), dict(r, age_range_max=41), dict(r, age_male='28~39')]:
        assert s.reconcile({r['source_url']:edited},d,True)['matched'] == 0
    assert s.supabase.table.return_value.update.call_count == 1


def test_official_jeju_region_and_legacy_repeated_region_keep_update_guards():
    s, r, _ = prepare()
    s.now = datetime(2027, 1, 2, 9, tzinfo=KST)
    page = [
        '1.2(토)14:00 제주 연동·노형동 | 로테이션 소개팅 (https://rotationmeeting.com/schedule/11056)',
        '[미혼] [88~99년생] HOBBY 현장 스케치 촬영', '# 🥠 2027 첫 운세 뽑으러 가는 길',
        '8대8 제주 연동·노형동 로테이션 소개팅', '1.2(토)14:00 제주 연동·노형동',
        '2027-01-02 제주 연동·노형동', '### 참여하기', '마감',
    ]
    event = parse_page(page, s.now)
    r.update(event.model_dump(), event_date=event.event_date.isoformat())
    r.update(location_detail='8대8 제주 제주 연동·노형동 로테이션 소개팅', is_closed=False)
    missing = dict(r, source_url='https://rotationmeeting.com/schedule/other')
    document = dict(kst_date='2027-01-02', pages=[page])
    rows = {r['source_url']: r, missing['source_url']: missing}
    assert s.reconcile(rows, document)['changes'] == [r['source_url']]
    query = s.supabase.table.return_value.update.return_value
    query.eq.return_value = query
    query.execute.return_value.data = [dict(r, location_detail=page[3], is_closed=True)]
    result = s.reconcile(rows, document, True)
    assert result['updated'] == 1 and result['unresolved'] == [missing['source_url']]
    s.supabase.table.return_value.update.assert_called_once_with(dict(location_detail=page[3], is_closed=True))
    query.eq.assert_any_call('verified', False)
    query.eq.assert_any_call('updated_at', 'v1')
    for change in [dict(verified=True), dict(location_detail='8대8 제주 제주시청 로테이션 소개팅'),
                   dict(location_detail='8대6 제주 제주 연동·노형동 로테이션 소개팅')]:
        assert s.reconcile({r['source_url']: dict(r, **change)}, document, True)['matched'] == 0
    assert s.supabase.table.return_value.update.call_count == 1
