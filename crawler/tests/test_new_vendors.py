"""2026-12-14 공식 원본의 축약 fixture + 부분 수집/저장 보호 검증."""
import csv
import io
import json
from copy import deepcopy
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from scrapers.new_vendors import (MoraScraper, WoollimScraper, SeolremOneScraper,
                                  RotationMeetingScraper, NEW_VENDOR_SCRAPERS)
from models.event import EventModel
from utils.date_filter import KST
from tests.test_refresh_scraper_safety import DB, row
from refresh_soldout import _refresh_via_scraper

FIXTURES = Path(__file__).parent / 'fixtures/new_vendors'


def fixture(name):
    return (FIXTURES / name).read_text()


def scraper(cls):
    obj = cls.__new__(cls)
    obj.logger = MagicMock()
    obj._reset()
    obj.now = datetime(2026, 12, 14, 14, tzinfo=KST)
    return obj


def test_mora_adds_gender_option_to_base_price_not_display_base_alone():
    obj = scraper(MoraScraper)
    events = obj.parse_detail(fixture('mora.html'), MoraScraper.BASE + 'item.php?it_id=S00012')
    assert len(events) == 8
    first = events[0]
    assert (first.price_male, first.price_female) == (50000, 29000)
    assert first.event_date == datetime(2026, 12, 18, 20, tzinfo=KST)
    assert first.age_male is None and first.age_female is None
    assert first.source_url.endswith('#schedule=1579')
    assert events[2].price_detail['male']['earlybird'] == 45000
    assert 'earlybird' not in events[0].price_detail['male']


def test_mora_gender_aliases_and_no_annual_rollover():
    obj = scraper(MoraScraper)
    html = fixture('mora.html').replace('value="남성"', 'value="남자"')
    assert obj.parse_detail(html, MoraScraper.BASE + 'item.php?it_id=S00012')[0].price_male == 50000
    obj.now = datetime(2027, 12, 14, 14, tzinfo=KST)
    assert obj.parse_detail(html, MoraScraper.BASE + 'item.php?it_id=S00012') == []


def test_mora_one_gender_closed_does_not_close_both():
    obj = scraper(MoraScraper)
    html = fixture('mora.html').replace('로그인 후 확인 가능', '남성 마감 · 여성 모집중')
    assert not obj.parse_detail(html, MoraScraper.BASE + 'item.php?it_id=S00012')[0].is_closed


def test_mora_missing_or_ambiguous_time_preserves_other_sessions():
    obj = scraper(MoraScraper)
    html = fixture('mora.html').replace('2026-12-18(금) / 20:00', '2026-12-18(금) / 8시')
    events = obj.parse_detail(html, MoraScraper.BASE + 'item.php?it_id=S00012')
    assert len(events) == 7
    assert obj.partial_reason and obj.collection_complete is False


def test_woollim_reads_current_offer_price_and_exact_age():
    obj = scraper(WoollimScraper)
    event = obj.parse_detail(fixture('woollim.html'), WoollimScraper.BASE + 'party/79/')
    assert (event.price_male, event.price_female) == (55000, 39000)
    assert (event.age_male, event.age_female) == ('35~40', '35~40')
    assert event.seats_left_male == event.capacity_male == 8
    assert event.thumbnail_urls[0].startswith('https://thewoollim.com/uploads/parties/')
    assert not event.is_closed


def test_woollim_gender_soldout_is_not_mistaken_for_whole_event():
    obj = scraper(WoollimScraper)
    html = fixture('woollim.html').replace('InStock', 'SoldOut', 1).replace('남성 0/8', '남성 8/8')
    event = obj.parse_detail(html, WoollimScraper.BASE + 'party/79/')
    assert event.price_detail['male']['regular_soldout']
    assert not event.is_closed and event.seats_left_female == 8


def test_rotationmeeting_retains_full_year_and_hidden_price_stays_unknown():
    obj = scraper(RotationMeetingScraper)
    event = obj.parse_detail(fixture('rotationmeeting.html'), RotationMeetingScraper.BASE + 'schedule/10986')
    assert event.event_date == datetime(2026, 12, 19, 13, 30, tzinfo=KST)
    assert event.age_male == event.age_female == '29~39'
    assert event.price_male is None and event.price_female is None and event.price_detail is None
    assert event.location_region == '을지로 종로'
    assert '/storage/brand/og.png' in event.thumbnail_urls[0]


def test_rotationmeeting_mismatched_full_date_is_not_guessed():
    obj = scraper(RotationMeetingScraper)
    html = fixture('rotationmeeting.html').replace('2026-12-19', '2026-12-20')
    with pytest.raises(ValueError, match='일시 불일치'):
        obj.parse_detail(html, RotationMeetingScraper.BASE + 'schedule/10986')


def test_rotationmeeting_divorced_badge_uses_its_actual_css_variant():
    obj = scraper(RotationMeetingScraper)
    html = fixture('rotationmeeting.html').replace('chip--marital', 'chip--marital-div').replace('[미혼]', '[돌싱]')
    event = obj.parse_detail(html, RotationMeetingScraper.BASE + 'schedule/10999')
    assert '[돌싱]' in event.title


def test_wide_brand_image_keeps_both_edges_in_a_square_list_thumbnail():
    from PIL import Image, ImageDraw
    raw = Image.new('RGB', (1200, 630), 'white')
    draw = ImageDraw.Draw(raw)
    draw.rectangle((0, 250, 40, 380), fill='black')
    draw.rectangle((1160, 250, 1199, 380), fill='black')
    original = io.BytesIO()
    raw.save(original, format='PNG')
    result = Image.open(io.BytesIO(RotationMeetingScraper._square_brand(original.getvalue())))
    assert result.size == (900, 900)
    assert result.getpixel((10, 450))[0] < 30
    assert result.getpixel((890, 450))[0] < 30
    assert result.getpixel((450, 5))[0] > 240


def test_birth_year_display_uses_current_year_even_for_january_events():
    obj = scraper(RotationMeetingScraper)
    html = fixture('rotationmeeting.html').replace('2026-12-19', '2027-01-02').replace('12.19(토)', '1.2(토)')
    event = obj.parse_detail(html, RotationMeetingScraper.BASE + 'schedule/1')
    assert event.event_date.year == 2027
    assert event.age_male == '29~39'  # 2026년 현재 - 1987~1997년생
    obj = scraper(SeolremOneScraper)
    csv_text = fixture('seolrem.csv').replace('12/17,목', '1/7,목')
    event = obj.parse_sheet(csv_text, fixture('seolrem-prices.txt'))[0]
    assert event.event_date.year == 2027
    assert event.age_male == '25~32'


def test_seolrem_price_ranges_match_current_frontend_not_old_static_price():
    obj = scraper(SeolremOneScraper)
    events = obj.parse_sheet(fixture('seolrem.csv'), fixture('seolrem-prices.txt'))
    assert len(events) == 1
    event = events[0]
    assert event.price_detail['male']['regular'] == 65000
    assert event.price_detail['male']['regular_max'] == 68000
    assert event.price_detail['female']['regular'] == 30000
    assert event.price_detail['female']['regular_max'] == 32000
    assert event.age_male == '25~32' and event.age_female == '32세 이하'
    assert event.seats_left_male == event.seats_left_female == 0
    assert event.is_closed
    assert '비흡연자특집' in event.title
    assert '/recruit?b=gwangju#event=' in event.source_url
    assert '참가자' not in event.model_dump_json()


def test_seolrem_stable_url_does_not_use_csv_row_number_or_counts():
    obj = scraper(SeolremOneScraper)
    rows = list(csv.DictReader(io.StringIO(fixture('seolrem.csv'))))
    first = obj.parse_sheet(fixture('seolrem.csv'), fixture('seolrem-prices.txt'))[0]
    rows[0]['남자신청자'] = ''
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerow(rows[0])
    after = obj.parse_sheet(output.getvalue(), fixture('seolrem-prices.txt'))[0]
    assert first.source_url == after.source_url
    assert after.seats_left_male == 9


def test_seolrem_unknown_future_clock_is_partial_but_past_rows_not_next_year():
    obj = scraper(SeolremOneScraper)
    bad = fixture('seolrem.csv').replace('20:00', '8시')
    assert obj.parse_sheet(bad, fixture('seolrem-prices.txt')) == []
    assert obj.partial_reason
    obj = scraper(SeolremOneScraper)
    old = fixture('seolrem.csv').replace('12/17', '12/10')
    assert obj.parse_sheet(old, fixture('seolrem-prices.txt')) == []
    assert obj.partial_reason is None


@pytest.mark.parametrize('cls', NEW_VENDOR_SCRAPERS)
def test_new_vendor_save_preserves_missing_and_verified_rows_and_skips_unchanged(cls):
    obj = scraper(cls)
    obj.company_id, obj.company_name, obj.company_slug = 'company', '업체', 'new'
    obj.supabase = MagicMock()
    obj._load_type_hashtags = MagicMock(return_value=[])
    protected, missing = 'https://example.com/protected', 'https://example.com/missing'
    obj._select_all = MagicMock(side_effect=lambda fields, **filters:
        [{'source_url': protected}] if filters.get('verified') else [{'source_url': missing}])
    event = EventModel(title='확인된 소개팅', source_url='https://example.com/confirmed',
                       # 실행 시각과 무관하게 저장 대상 시간대(10~22시)에서 검증한다.
                       event_date=(datetime.now(KST) + timedelta(days=3)).replace(
                           hour=19, minute=0, second=0, microsecond=0), location_region='잠실')
    protected_event = event.model_copy(update={'source_url': protected})
    obj.partial_reason, obj.collection_complete = '일부 상세 조회 실패', False
    result = obj.save_events([event, protected_event])
    table = obj.supabase.table.return_value
    assert result['new'] == 1 and result['updated'] == 1 and result['deleted'] == 0
    table.upsert.assert_called_once()
    table.delete.assert_not_called()
    table.update.assert_not_called()
    saved = table.upsert.call_args.args[0]
    obj.supabase = MagicMock()
    obj._select_all = MagicMock(side_effect=lambda fields, **filters:
        [] if filters.get('verified') else [saved])
    result = obj.save_events([event])
    assert result['new'] == 0 and result['updated'] == 1
    obj.supabase.table.return_value.update.assert_not_called()
    obj.supabase.table.return_value.upsert.assert_not_called()


@pytest.mark.parametrize('cls', NEW_VENDOR_SCRAPERS)
def test_partial_refresh_with_majority_reconfirmed_does_not_close_missing(cls):
    database = DB([row(i) for i in range(3)])
    obj = scraper(cls)
    obj.scrape = lambda: [EventModel(title='공식 소개팅', source_url=f'https://example.com/{i}',
        event_date=datetime.now(KST) + timedelta(days=2), location_region='잠실') for i in range(2)]
    obj.collection_complete = False
    _refresh_via_scraper(database, 'company', lambda: obj)
    assert database.writes == []
    assert not database.rows[2]['is_closed']


def test_new_vendor_group_and_refresh_are_both_wired():
    import main
    from refresh_soldout import _nonimweb_scrapers
    classes = {MoraScraper, WoollimScraper, SeolremOneScraper, RotationMeetingScraper}
    assert classes.issubset(set(main.SCRAPERS))
    assert classes.issubset(set(_nonimweb_scrapers().values()))
    assert {'mora', 'thewoollim', 'seolrem-one', 'rotationmeeting'} <= main.GROUPS['new-vendors']
    assert all(not main._in_group(slug, 'rest') for slug in main.GROUPS['new-vendors'])


def test_curated_types_use_existing_vocabulary_and_specific_variants_win():
    from scrapers.base_scraper import BaseScraper
    typed = [dict(match_keywords=['너를'], hashtags=['#1:1', '#신원검증']),
             dict(match_keywords=['[돌싱]'], hashtags=['#돌싱', '#1:1', '#신원검증'])]
    assert BaseScraper._type_hashtags_for('[너를 만나러 가는 길] [돌싱] 첫눈', typed)[0] == '#돌싱'
    assert BaseScraper._type_hashtags_for('[너를 만나러 가는 길] 첫눈', typed) == ['#1:1', '#신원검증']


def test_rotationmeeting_official_listing_when_sitemap_fails_preserves_unseen_rows():
    obj = scraper(RotationMeetingScraper)
    link = obj.BASE + 'schedule/10986'
    listing = ('<a href="/schedule/10986">상세보기</a><a href="' + link + '">상세보기</a>'
               '<a href="https://unrelated.invalid/schedule/5">상세보기</a>'
               '<a href="/schedule/10986?x=2">신청</a>')
    def get(url):
        if url == obj.BASE + 'sitemap.xml':
            raise OSError('sitemap unavailable')
        if url == obj.BASE + 'schedule':
            return listing
        assert url == link
        return fixture('rotationmeeting.html').replace('모집중', '마감')
    obj._get = MagicMock(side_effect=get)
    db = DB([{**row(1), 'source_url': link}, row(2), {**row(3), 'verified': True}])
    original = deepcopy(db.rows)
    with patch('scrapers.new_vendors.datetime', wraps=datetime) as clock:
        clock.now.return_value = obj.now
        assert _refresh_via_scraper(db, 'company', lambda: obj) == 1
    assert db.writes == [('1', {'is_closed': True})] and db.rows[1:] == original[1:]
    assert not obj.collection_complete and obj.partial_reason and obj.cleanup_skip_reason
    assert obj._get.call_count == 3


def test_rotationmeeting_blocked_listing_does_not_request_unlisted_details():
    obj = scraper(RotationMeetingScraper)
    obj._get = MagicMock(side_effect=['<html>Forbidden</html>', '<html>login</html>'])
    with pytest.raises(ValueError, match='공개 일정'):
        obj.scrape()
    assert not obj.collection_complete and obj._get.call_count == 2


def test_rotationmeeting_no_false_closure_or_reopening_from_ambiguous_status():
    obj = scraper(RotationMeetingScraper)
    url = obj.BASE + 'schedule/10986'
    html = fixture('rotationmeeting.html')
    assert not obj.parse_detail(html.replace('모집중', '마감임박'), url).is_closed
    for state in ('', '남성 마감', '대기 확인 필요'):
        with pytest.raises(ValueError, match='참여 상태'):
            obj.parse_detail(html.replace('모집중', state), url)


def test_woollim_requires_complete_past_application_list_for_empty_source():
    obj = scraper(WoollimScraper)
    obj._reset = lambda: None
    old = '<a href="/party/77/">2026년 12월 11일 (금) 20:00</a>'
    listing = '<section id="apply"><h2>파티 신청</h2>' + old + '{}</section>'
    obj._get = lambda _: listing.format('')
    assert not obj.scrape() and obj.empty_source_confirmed
    obj._get = lambda _: listing.format('<a href="/party/78/">미정</a>')
    assert not obj.scrape() and not obj.empty_source_confirmed and obj.partial_reason
    obj.partial_reason = None
    obj._get = lambda _: listing.format('<a href="/future/">추가 신청</a>')
    assert not obj.scrape() and not obj.empty_source_confirmed
    obj._get = lambda _: listing.format('<a href="/party/78/">2027년 1월 31일 15:00</a>')
    assert not obj.scrape() and not obj.empty_source_confirmed


def test_woollim_yearless_list_uses_same_party_structured_year_and_checks_age():
    obj = scraper(WoollimScraper)
    obj._reset = lambda: None
    obj.now = datetime(2026, 12, 30, tzinfo=KST)
    listing = '<a href="/party/79/">1월 1일(금) 20:00 · 8:8 로테이션 소개팅 · 만 35~40세 싱글</a>'
    detail = (fixture('woollim.html').replace('2026-12-18', '2027-01-01')
              .replace('12월 18일', '1월 1일'))
    data = detail.split('</script>')[0] + '</script> 만 35~40세 싱글'
    obj._get = lambda url: listing if url == obj.BASE else data
    event, = obj.scrape()
    assert event.event_date == datetime(2027, 1, 1, 20, tzinfo=KST)
    assert event.age_male == event.age_female == '35~40'
    assert not obj.partial_reason and not obj.collection_complete
    for bad in (listing.replace('금', '토'), listing.replace('20:00', '19:00'),
                listing.replace('35~40', '30~40'), listing.replace('79/', '78/')):
        obj._get = lambda url: bad if url == obj.BASE else data
        obj.partial_reason = None
        assert not obj.scrape() and obj.partial_reason and obj.cleanup_skip_reason
    with pytest.raises(ValueError, match='연령'):
        obj.parse_detail(data.replace('35~40', '30~40'), obj.BASE + 'party/79/')
