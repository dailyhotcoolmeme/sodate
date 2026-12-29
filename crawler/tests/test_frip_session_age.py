from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock
from scrapers.frip import FripScraper

KST = timezone(timedelta(hours=9))
TEXT = '12월 25일 ( 금 ) 13시 92-04년생 참석가능 12월 25일 (금) 17시 87-98년생 참석가능'


def parse(body=TEXT, options='남성 일반 참석권'):
    s = object.__new__(FripScraper)
    s.logger = MagicMock()
    s._fetch_detail = lambda *args: {'contents': [{'content': body}]}
    s._fetch_schedules_multi = lambda *args: [
        {'id': str(h), 'startedAt': int(datetime(2026,12,25,h,tzinfo=KST).timestamp()*1000),
         'remains': 3, 'quota': 10}
        for h in (13, 17, 19)]
    s._fetch_select_items = lambda *args: [
        {'name': options, 'item': {'price': {'sale': '59000.00'}}, 'remains': 2},
        {'name': '여성 일반 참석권', 'item': {'price': {'sale': '39000.00'}}, 'remains': 1}]
    return s._product_to_events({'id':'190954','title':'솔로오프 로테이션 소개팅'}, None)


def test_session_age_is_scoped_and_missing_update_does_not_clear_ages(monkeypatch):
    import scrapers.frip as frip
    class Now(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026,12,24,tzinfo=tz)
    monkeypatch.setattr(frip, 'datetime', Now)
    a,b,c = parse()
    assert (a.age_male,a.age_female,a.age_range_min,a.age_range_max) == ('22~34','22~34',22,34)
    assert (b.age_male,b.age_female,b.age_range_min,b.age_range_max) == ('28~39','28~39',28,39)
    for unknown in [c, parse(TEXT+' 12월 25일 (금) 13시 83-92년생 참석가능')[0],
                    parse(TEXT.replace('금','토'))[0], parse('')[0]]:
        assert not unknown.is_closed
        assert not any(k.startswith('age_') for k in unknown.model_dump())
        assert unknown.price_male == 59000
    assert parse(options='남성 30~36세 일반 참석권')[0].age_male == '30~36'


def test_highball_promo_requires_body_and_complete_matching_tickets(monkeypatch):
    import scrapers.frip as frip
    class Now(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026,12,29,tzinfo=tz)
    monkeypatch.setattr(frip,'datetime',Now)
    s=object.__new__(FripScraper)
    s.logger=MagicMock()
    node=dict(id='171806',title='12.31 얼리버드 이벤트 (여성 30%)',_category=2352)
    body={'content':'소울메이트 남자 12명 🙋 여자 12명 커플 탄생 호스트밀착케어'}
    s._fetch_detail=lambda *a:dict(id=node['id'],contents=[body])
    s._fetch_schedules_multi=lambda *a:[dict(id='1',startedAt=int(datetime(2027,1,23,19,1,tzinfo=KST).timestamp()*1000),remains=6)]
    def option(g,years,normal,sale):
        return dict(name=f'[{g}자  얼리버드] 2030 하이볼파티 ({years}년생) {normal:,} -> {sale:,}',
                    item={'price':dict(sale=str(sale))},remains=2,quota=2)
    tickets=[option('남','01~96',47500,43500),option('남','95~89',51500,48500),
             option('여','01~89',29500,25500)]
    s._fetch_select_items=lambda *a:tickets
    e,=s._product_to_events(node,None)
    assert e.title=='[프립] 소울메이트 2030 하이볼파티'
    assert e.price_detail==dict(male=dict(regular=47500,regular_max=51500),female=dict(regular=29500))
    assert (e.price_male,e.price_female,e.age_male,e.age_female)==(47500,29500,'26~38','26~38')
    assert e.source_url.endswith('202701231901')
    assert not s._product_to_events(dict(node,id='42'),None)
    assert not frip._highball_terms(tickets[1:],2027)
    assert not frip._highball_terms(tickets[:2],2027)
    tickets[0]['item']['price']['sale']='30000'
    assert not s._product_to_events(node,None) and s.collection_complete is False
    tickets[0]['item']['price']['sale']='43500'
    body['content']='소울메이트 남자 12명 여자 12명'
    assert not s._product_to_events(node,None) and s.cleanup_skip_reason
