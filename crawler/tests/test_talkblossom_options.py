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
