from datetime import datetime, timedelta
from unittest.mock import MagicMock

import pytest

from models.event import EventModel
from refresh_soldout import _refresh_via_scraper
from scrapers.talkblossom import TalkblossomScraper, _option_date
from tests.test_refresh_scraper_safety import DB, row
from utils.date_filter import KST

NOW = datetime(2026, 12, 28, 9, tzinfo=KST)


def test_kst_year_boundary():
    assert _option_date('1월 3일 일', '13:30', NOW) == datetime(2027, 1, 3, 13, 30, tzinfo=KST)
    jan = datetime(2027, 1, 1, tzinfo=KST)
    assert _option_date('1월 3일 일', '13:30', jan).year == 2027


@pytest.mark.parametrize('label,clock', [
    ('1월 3일 토', '13:30'), ('1월 3일 일', ''), ('1월 3일', '13:30'),
    ('12월 27일 일', '16:30'), ('2026년 1월 3일 토', '13:30'), ('1월 3일 일', '24:00'),
])
def test_no_guess(label, clock):
    assert _option_date(label, clock, NOW) is None


def test_only_same_option_gender_prices(monkeypatch):
    import scrapers.talkblossom as mod
    monkeypatch.setattr(mod, 'datetime', MagicMock(now=lambda tz: NOW, side_effect=datetime))
    monkeypatch.setattr(mod, 'is_within_one_month', lambda dt: True)
    obj = TalkblossomScraper.__new__(TalkblossomScraper)
    opt = '1월 3일 일|13:30|99-86|STAR'

    def stock(gender, price, label=opt):
        return dict(option_value_orginal=[gender, label], stock_price='0.00',
                    is_display='T', is_selling='T', option_price=price)

    def parse(*items):
        options = obj._parse_raw_option_stock_data(dict(enumerate(items)))
        return obj._parse_content('로테이션 소개팅', '2026-12-27 후기 30,000원 쿠폰 15,000원',
                                  'https://talkblossom.co.kr/product/name/17/', None, options)

    male, female = stock('남자', 49000), stock('여자', 45000)
    event, = parse(male, female, stock('여자', 43000, opt+'|리뷰필수'))
    assert (event.event_date.year, event.price_male, event.price_female) == (2027, 49000, 45000)
    assert not parse(male)
    assert not parse(male, female, stock('여자', 60000, opt+'VIP'))
    assert not parse()


def test_partial_cannot_delete_or_auto_close():
    obj = TalkblossomScraper.__new__(TalkblossomScraper)
    obj.logger = obj.supabase = MagicMock()
    obj.company_id, obj.company_name, obj.company_slug = 'company', '토크블라썸', 'talkblossom'
    obj._load_type_hashtags = MagicMock(return_value=[])
    obj._select_all = MagicMock(side_effect=lambda fields, **kw: [] if kw.get('verified') else [row(2)])
    events = [EventModel(title='로테이션 소개팅', source_url=f'https://example.com/{i}',
              event_date=(datetime.now(KST)+timedelta(days=i+1)).replace(hour=18), location_region='서울역')
              for i in range(2)]
    obj.scrape = lambda: events
    assert obj.save_events(events)['deleted'] == 0
    obj.supabase.table.return_value.delete.assert_not_called()
    db = DB([row(i) for i in range(3)])
    _refresh_via_scraper(db, 'company', lambda: obj)
    assert db.writes == []


def test_mvp_only_combines_complete_same_session_tiers(monkeypatch):
    import scrapers.talkblossom as mod
    monkeypatch.setattr(mod, 'datetime', MagicMock(now=lambda tz: NOW, side_effect=datetime))
    monkeypatch.setattr(mod, 'is_within_one_month', lambda dt: True)
    obj = TalkblossomScraper.__new__(TalkblossomScraper)
    specs = [('다득표 인증 가능자', 59000), ('재력 전문직 사업가 비쥬얼 인증 가능자', 74900)]
    items = [dict(option_value_orginal=[sex, f'1월 30일 토|18:30|99-86|MVP모임 ({name})'],
                  stock_price=str(price-49000), option_price=price, is_display='T', is_selling='T',
                  use_stock_original='F', stock_number=0)
             for name, price in specs for sex in ('남자', '여자')]

    def parse(raw):
        obj.partial_reason = None
        options = obj._parse_raw_option_stock_data(dict(enumerate(raw)))
        return obj._parse_content('로테이션 소개팅', '서울역', 'https://talkblossom.co.kr/product/name/17/',
                                  None, options)

    event, = parse(items[::-1])
    assert not obj.partial_reason and event.source_url.endswith('#evt=202701301830')
    assert 'MVP' in event.title and (event.price_male, event.price_female) == (59000, 59000)
    assert event.age_male == event.age_female == '27~40'
    assert event.price_detail == {g: {'regular':59000, 'regular_max':74900} for g in ('male','female')}
    assert event.seats_left_male is event.seats_left_female is None and not event.is_closed
    assert parse([items[0],dict(items[1],option_price=58000),*items[2:]])[0].price_female == 58000
    for bad in [items[:2], items[:-1], [*items[:-1],dict(items[-1],is_selling='F')],
                [*items[:-1],dict(items[-1],use_soldout_original='T')],
                [*items,dict(items[-1],option_price=75000)]]:
        assert not parse(bad) and obj.partial_reason
    for replacement in ('97-88|MVP모임', '99-86|신규모임', '99-86|MVP다른조건'):
        changed = [dict(v,option_value_orginal=[sex, label.replace('99-86|MVP모임', replacement)])
                   for v in items[2:] for sex,label in [v['option_value_orginal']]]
        assert not parse(items[:2] + changed) and obj.partial_reason
