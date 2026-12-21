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
