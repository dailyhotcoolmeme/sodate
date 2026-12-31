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
    body['content'] += ' 1.23 (토) 19:00~ 22:30'
    assert not s._product_to_events(node,None)
    assert s.partial_reason and s.cleanup_skip_reason and s.collection_complete is False
    body['content'] = body['content'].replace('19:00~', '19:01~')
    assert len(s._product_to_events(node,None)) == 1
    assert not s._product_to_events(dict(node,id='42'),None)
    assert not frip._highball_terms(tickets[1:],2027)
    assert not frip._highball_terms(tickets[:2],2027)
    # 1월 공고에는 남녀 정원 숫자가 없다. 해당 회차 원문의 시각·출생연도·모집 안내가 모두 필요하다.
    january = ('~ 27년 1월 모임 ~ 1.23 (토) 19:01~ 22:00 01-89년생 🍸하이볼 & 칵테일 '
               '💛 남자 절찬 모집중💛 💛 여자 절찬 모집중💛 ---- 소울메이트 커플 탄생 호스트밀착케어')
    body['content'] = january
    assert s._product_to_events(node,None)[0].price_detail == e.price_detail
    for before, after in [('01-89','02-90'), ('1.23','1.30'), ('27년','26년'), ('토','일'),
                          ('소울메이트', '소울메이트 남자 9명 여자 10명'), ('여자 절찬 모집중',''),
                          ('하이볼 & 칵테일','시음회'), ('19:01','19:00'),
                          ('1.23', '1.23 (토) 19:01~ 22:00 02-90년생 1.23')]:
        body['content'] = january.replace(before, after)
        assert not s._product_to_events(node,None)
    body['content'] = january
    tickets[0]['item']['price']['sale']='30000'
    assert not s._product_to_events(node,None) and s.collection_complete is False
    tickets[0]['item']['price']['sale']='43500'
    body['content']='소울메이트 남자 12명 여자 12명'
    assert not s._product_to_events(node,None) and s.cleanup_skip_reason


def test_highball_after_earlybird_requires_matching_male_retail_and_female_sale():
    from scrapers.frip import _highball_terms
    def option(label, years, price, text=''):
        return dict(name=f'[{label}] 2030 하이볼파티 ({years}년생) {text}',
                    item={'price': {'sale':price, 'retail':price}})
    tickets = [option('남자 할인', '00~94', '47500.00'), option('남자 할인', '93~88', '51500.00'),
               option('여자  30% 이벤트', '00~88', '19500.00', '29,500 -> 19,500')]
    ages, tiers = _highball_terms(tickets, 2026)
    assert ages['male'] == ages['female'] == set(range(26,39))
    assert tiers == {'male': {'regular':47500, 'regular_max':51500}, 'female': {'regular':29500}}
    assert not _highball_terms(tickets[1:], 2026)
    for bad in (None, '51000.00', '무료'):
        tickets[0]['item']['price']['retail'] = bad
        assert not _highball_terms(tickets, 2026)
    tickets[0]['item']['price']['retail'] = '47500.00'
    tickets[2]['item']['price']['sale'] = '25500.00'
    assert not _highball_terms(tickets, 2026)
