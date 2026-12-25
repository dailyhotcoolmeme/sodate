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
