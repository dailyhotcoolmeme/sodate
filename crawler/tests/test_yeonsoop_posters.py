from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
import inspect

import pytest

from scrapers.yeonsoop import YeonsoopScraper, KST
from utils.poster_ocr import PosterOCR
from scrapers.base_scraper import BaseScraper


def source():
    date = (datetime.now(KST) + timedelta(days=7)).replace(hour=13, minute=30, second=0, microsecond=0)
    post = dict(timestamp=datetime.now(timezone.utc).isoformat(), shortCode='poster',
                url='https://www.instagram.com/p/poster/', ownerUsername='yeon_soop_',
                images=['https://scontent.cdninstagram.com/image.jpg'])
    text = f"연숲 로테이션 소개팅\n{date:%m.%d} 토요일 오후 1시 30분\n언주역\n참가비 58,000원"
    return date, post, text


def test_official_caption_without_price_requires_complete_recruitment_details():
    date, post, _ = source()
    caption = (f'▪️ 일시: {date.month}월 {date.day}일 오후 1:30\n'
               '▪️ 장소: 언주역 인근\n▪️ 신청: 프로필 링크 클릭\n\n#로테이션소개팅')
    s = scraper()
    parsed = s._parse_post(dict(post, caption=caption), datetime.now())
    assert parsed['event_date'] == date.replace(tzinfo=None)
    assert parsed['price_male'] is None and parsed['price_female'] is None
    assert parsed['_poster']  # 기존 일정의 마감·나이 등 보존 경로
    for incomplete in (caption.replace('오후 ', ''), caption.replace('언주역', '서울'),
                       caption.replace('신청:', '후기:'), caption.replace('#로테이션소개팅', '')):
        assert s._parse_post(dict(post, caption=incomplete), datetime.now()) is None


def scraper():
    s = YeonsoopScraper.__new__(YeonsoopScraper)
    s.logger = MagicMock()
    s._get_profile_bio = lambda: ''
    s.get_company_id = lambda: 'c'
    s._select_all = lambda *a, **kw: []
    return s


def test_profile_and_same_poster_must_agree_on_explicit_date_time_station():
    date, post, _ = source()
    s = scraper()
    s._get_profile_bio = lambda: f'로테이션 소개팅\n{date:%m/%d}(토) 오후 1:30 언주역\n{date+timedelta(days=1):%m/%d} 오후 2시 언주역'
    texts = (f'로테이션 소개팅\n{date:%m/%d}(토) 1:30PM', '소개팅 언주역')
    found = s._corroborate_poster(post, texts)
    assert found['event_date'] == date.replace(tzinfo=None)
    assert found['price_male'] is None and found['source_url'] == post['url']
    for changed in (
        (texts[0].replace('1:30PM', '1:30'), texts[1]),
        (texts[0].replace('1:30PM', '2:30PM'), texts[1]),
        (texts[0], '소개팅 사당역'),
        (texts[0], '소개팅 언주역 사당역'),
        ('로테이션 소개팅', texts[1]),
    ):
        assert s._corroborate_poster(post, changed) is None
    s._get_profile_bio = lambda: f'로테이션 소개팅\n{date:%m/%d} 1:30 언주역'
    assert s._corroborate_poster(post, texts) is None


def test_korean_hour_minute_is_not_truncated_to_hour():
    assert YeonsoopScraper._parse_datetime('10.17 토요일 오후 1시 30분', datetime(2026, 9, 29)) == datetime(2026, 10, 17, 13, 30)


def test_confirmed_poster_needs_no_caption_or_other_image():
    date, post, text = source()
    candidate = scraper()._parse_poster_text(text, post)
    assert candidate['event_date'] == date.replace(tzinfo=None)
    assert candidate['location_region'] == '언주역'
    assert candidate['price_male'] == candidate['price_female'] == 58000


def test_english_pm_poster_retries_unreadable_dates_without_guessing_price():
    date, post, _ = source()
    text = f"연숲 로테이션 소개팅\n{date:%m/%d}(토) 1:30PM 언주역\n참가비 58,000원"
    reader = MagicMock()
    reader.read.side_effect = [
        ('로테이션 소개팅 1:30PM 언주역', '소개팅 1:30PM 언주역'),
        (text, text),
    ]
    candidates = scraper()._parse_posters(post, reader)
    assert len(candidates) == 1
    assert candidates[0]['event_date'] == date.replace(tzinfo=None)
    assert candidates[0]['location_region'] == '언주역'
    assert candidates[0]['price_male'] is None
    reader.read.assert_called_with(post['images'][0], normalize_size=True)


def test_one_ocr_missing_clock_still_retries_but_requires_two_matching_results():
    date, post, _ = source()
    text = f"연숲 로테이션 소개팅\n{date:%m/%d}(토) 1:30PM 언주역"
    reader = MagicMock()
    reader.read.side_effect = [(text.replace('언주역', ''), '소개팅 언주역'), (text, text)]
    assert len(scraper()._parse_posters(post, reader)) == 1
    reader.read.side_effect = [(text.replace('언주역', ''), '소개팅 언주역'), (text, '소개팅 언주역')]
    assert scraper()._parse_posters(post, reader) == []


def test_recruitment_date_retries_even_when_both_initial_readings_miss_pm():
    date, post, _ = source()
    # 12/13 서버 DgytRocP11p: 날짜·소개팅·언주역은 읽었지만 clocks=[]였다.
    initial = f'로테이션 소개팅\n{date:%m/%d} 라인업\n언주역'
    confirmed = f'로테이션 소개팅\n{date:%m/%d}(토) 1:30PM 언주역'
    reader = MagicMock()
    reader.read.side_effect = [(initial, initial), (confirmed, confirmed)]
    found = scraper()._parse_posters(post, reader)
    assert len(found) == 1
    assert found[0]['event_date'] == date.replace(tzinfo=None)
    assert found[0]['price_male'] is None
    reader.read.assert_called_with(post['images'][0], normalize_size=True)


def test_retry_cannot_invent_meridiem_missing_from_all_readings():
    date, post, _ = source()
    initial = f'로테이션 소개팅\n{date:%m/%d} 라인업\n언주역'
    ambiguous = f'로테이션 소개팅\n{date:%m/%d} 1:30 언주역'
    reader = MagicMock()
    reader.read.side_effect = [(initial, initial), (ambiguous, ambiguous), (ambiguous, ambiguous)]
    assert scraper()._parse_posters(post, reader) == []
    assert reader.read.call_count == 3


def test_original_station_and_normalized_clock_must_agree_in_both_modes():
    date, post, _ = source()
    original = f'로테이션 소개팅\n{date:%m/%d} 라인업\n언주역'
    normalized = f'로테이션 소개팅\n{date:%m/%d}(토) 1:30PM'
    reader = MagicMock()
    reader.read.side_effect = [(original, original), (normalized, normalized)]
    found = scraper()._parse_posters(post, reader)
    assert len(found) == 1 and found[0]['event_date'] == date.replace(tzinfo=None)
    assert found[0]['location_region'] == '언주역' and found[0]['price_male'] is None
    assert reader.read.call_count == 2
    reader.read.side_effect = [(original, original.replace('언주역', '사당역')), (normalized, normalized)]
    assert scraper()._parse_posters(post, reader) == []


def test_same_source_existing_session_can_be_reconfirmed_without_guessing_its_type():
    date, post, _ = source()
    s = scraper()
    row = dict(source_url=post['url'], title='기존 원본 확인 회차', event_date=date.isoformat(),
               location_region='홍대', is_active=True, verified=False, price_male=None)
    s._poster_existing_rows = [row]
    text = f'{date:%m/%d}(일) 오후 1:30 홍대\n20대 회차'
    found = s._reconfirm_existing_poster(post, (text, text))
    assert found['source_url'] == row['source_url'] and found['event_date'] == date.replace(tzinfo=None)
    assert found['price_male'] is None
    # 다른 게시물/역/시각/오전오후 미표기는 기존 회차에서도 추정하지 않는다.
    for wrong in (text.replace('홍대', '합정'), text.replace('1:30', '2:30'), text.replace('오후 ', '')):
        assert s._reconfirm_existing_poster(post, (text, wrong)) is None
    assert s._reconfirm_existing_poster(dict(post, url=post['url']+'different'), (text, text)) is None
    row['verified'] = True
    assert s._reconfirm_existing_poster(post, (text, text)) is None
    s._poster_existing_rows = []
    assert s._reconfirm_existing_poster(post, (text, text)) is None


def test_station_and_clock_from_different_images_cannot_be_paired():
    date, post, _ = source()
    original = f'로테이션 소개팅\n{date:%m/%d} 라인업\n언주역'
    clock_only = f'로테이션 소개팅\n{date:%m/%d}(토) 1:30PM'
    post['images'].append('https://scontent.cdninstagram.com/other.jpg')
    reader = MagicMock()
    reader.read.side_effect = [
        (original, original), (original, original), (original, original),
        (clock_only, clock_only), (clock_only, clock_only), (clock_only, clock_only),
    ]
    assert scraper()._parse_posters(post, reader) == []
    assert reader.read.call_count == 6


def test_date_without_recruitment_signals_does_not_expand_ocr_work():
    _, post, _ = source()
    reader = MagicMock()
    reader.read.return_value = ('12/19 후기', '12/19 후기')
    assert scraper()._parse_posters(post, reader) == []
    reader.read.assert_called_once_with(post['images'][0])


def test_yeonsoop_partial_collection_never_deletes_existing_or_verified_rows():
    from tests.test_base import MockScraper
    s = YeonsoopScraper.__new__(YeonsoopScraper)
    fake = MockScraper()
    s.__dict__.update(fake.__dict__)
    s._load_type_hashtags = MagicMock(return_value=[])
    protected = 'https://example.com/verified'
    s._select_all = MagicMock(side_effect=lambda columns, **filters:
        [{'source_url': protected}] if filters.get('verified') else
        [{'id': 'unseen', 'source_url': 'https://example.com/unseen', 'is_closed': False}])
    date, _, _ = source()
    from models.event import EventModel
    events = [EventModel(title='확인 회차', event_date=date, location_region='언주역', source_url=url)
              for url in ('https://example.com/confirmed', protected)]
    result = s.save_events(events)
    table = s.supabase.table.return_value
    table.upsert.assert_called_once()
    table.update.assert_not_called()
    table.delete.assert_not_called()
    assert result == dict(new=1, updated=1, deleted=0, failed=0)


def test_photo_background_requires_agreement_in_poster_layout_and_no_conflicting_prior():
    date, post, _ = source()
    text = f"로테이션 소개팅\n{date:%m/%d}(토) 1:30PM 언주역"
    reader = MagicMock()
    reader.read.side_effect = [(text.replace('언주역', ''), '소개팅'), ('소개팅', '소개팅'), (text, text)]
    found = scraper()._parse_posters(post, reader)
    assert len(found) == 1 and found[0]['price_male'] is None
    reader.read.assert_called_with(post['images'][0], layout='poster')
    other = text.replace(date.strftime('%m/%d'), (date + timedelta(days=1)).strftime('%m/%d'))
    reader.read.side_effect = [(text, '소개팅'), ('소개팅', '소개팅'), (other, other)]
    assert scraper()._parse_posters(post, reader) == []


@pytest.mark.parametrize('replacement', ['1:30', '1시 30분'])
def test_ambiguous_meridiem_is_never_guessed(replacement):
    _, post, text = source()
    assert scraper()._parse_poster_text(text.replace('오후 1시 30분', replacement), post) is None


def test_different_ocr_dates_do_not_create_a_candidate():
    date, post, text = source()
    later = (date + timedelta(days=1)).strftime('%m.%d')
    reader = SimpleNamespace(read=lambda _: (text, text.replace(date.strftime('%m.%d'), later)))
    assert scraper()._parse_posters(post, reader) == []


def test_price_disagreement_is_unknown_not_a_chosen_price():
    _, post, text = source()
    reader = SimpleNamespace(read=lambda _: (text, text.replace('58,000', '53,000')))
    candidates = scraper()._parse_posters(post, reader)
    assert len(candidates) == 1
    assert candidates[0]['price_male'] is None


def test_price_only_slide_cannot_supply_price_to_another_slide():
    _, post, text = source()
    no_price = text.split('참가비')[0]
    assert scraper()._parse_poster_text(no_price, post)['price_male'] is None
    assert scraper()._parse_poster_text('참가비 58,000원', post) is None


def test_old_poster_is_not_reused_as_next_year_event():
    _, post, text = source()
    post['timestamp'] = (datetime.now(timezone.utc)-timedelta(days=90)).isoformat()
    old = (datetime.now(KST)-timedelta(days=90)).strftime('%m.%d')
    text = text.replace((datetime.now(KST)+timedelta(days=7)).strftime('%m.%d'), old)
    assert scraper()._parse_poster_text(text, post) is None


def test_multiple_dates_or_stations_are_rejected():
    date, post, text = source()
    assert scraper()._parse_poster_text(text+'\n사당역', post) is None
    assert scraper()._parse_poster_text(text+f'\n{date+timedelta(days=1):%m.%d} 오후 1시 30분', post) is None


def test_non_instagram_image_cannot_trigger_an_http_request():
    with patch('utils.poster_ocr.httpx.stream') as request:
        with pytest.raises(ValueError):
            PosterOCR().read('https://127.0.0.1/private')
    request.assert_not_called()


def test_replay_uses_get_only_and_rejects_old_runs():
    response = MagicMock(status_code=200)
    response.json.return_value = {'data': {'finishedAt': (datetime.now(timezone.utc)-timedelta(hours=20)).isoformat(), 'defaultDatasetId':'old'}}
    with patch.dict('os.environ', {'APIFY_TOKEN': 'fake', 'YEONSOOP_REUSE_LAST_RUN': '1'}), patch('scrapers.yeonsoop.httpx.get', return_value=response), patch('scrapers.yeonsoop.httpx.post') as paid:
        with pytest.raises(RuntimeError, match='18시간'):
            scraper()._fetch_posts()
        paid.assert_not_called()


def test_server_preview_never_runs_or_saves_and_forces_cached_get_mode():
    from scrapers.yeonsoop import preview_existing_collection
    with patch('scrapers.yeonsoop.YeonsoopScraper') as cls, patch.dict('os.environ', {}, clear=True):
        cls.return_value.scrape.return_value = ['candidate']
        assert preview_existing_collection() == ['candidate']
        import os
        assert os.environ['YEONSOOP_REUSE_LAST_RUN'] == '1'
        cls.return_value.run.assert_not_called()
        cls.return_value.save_events.assert_not_called()
        cls.return_value.log_result.assert_not_called()


def test_scrape_reuses_existing_url_and_preserves_unconfirmed_fields():
    date, post, text = source()
    s = scraper()
    s._fetch_posts = lambda: [post]
    s.get_company_id = lambda: 'c'
    existing = dict(source_url='https://www.instagram.com/p/original/', external_id='original', event_date=date.isoformat(),
                    title='오너가 확인한 기존 제목', location_region='언주역', event_type='dating',
                    is_closed=True, age_range_min=30, age_range_max=40)
    s._select_all = lambda *a, **kw: [existing]
    with patch('scrapers.yeonsoop.PosterOCR') as reader:
        reader.return_value.read.return_value = (text, text)
        events = s.scrape()
    assert len(events) == 1
    assert events[0].source_url == existing['source_url']
    assert events[0].external_id == existing['external_id']
    assert events[0].is_closed is True
    assert events[0].age_range_min == 30
    assert s.DELETE_STALE is False and s.PRESERVE_MISSING_PRICES is True


def test_same_post_price_slide_is_preferred_over_header_without_price():
    _, post, text = source()
    post['images'].append('https://scontent.cdninstagram.com/price.jpg')
    s = scraper()
    s._fetch_posts = lambda: [post]
    s.get_company_id = lambda: 'c'
    s._select_all = lambda *a, **kw: []
    header = text.split('참가비')[0]
    with patch('scrapers.yeonsoop.PosterOCR') as reader:
        reader.return_value.read.side_effect = [(header, header), (text, text)]
        events = s.scrape()
    assert len(events) == 1 and events[0].price_male == 58000


def test_unseen_open_future_event_keeps_partial_status_and_resets_next_scrape():
    date, post, text = source()
    s = scraper()
    s._fetch_posts = lambda: [post]
    s.get_company_id = lambda: 'c'
    known = dict(source_url=post['url'], event_date=date.isoformat(),
                 location_region='언주역', is_active=True, is_closed=False)
    missing = dict(known, source_url='https://www.instagram.com/p/missing/',
                   event_date=(date + timedelta(days=1)).isoformat())
    rows = [known, missing]
    s._select_all = lambda *a, **kw: rows
    with patch('scrapers.yeonsoop.PosterOCR') as reader:
        reader.return_value.read.return_value = (text, text)
        assert len(s.scrape()) == 1
        assert '기존 1건 미확인' in s.partial_reason
        missing['is_closed'] = True
        assert len(s.scrape()) == 1
        assert s.partial_reason is None


def test_existing_event_update_keeps_verified_guard_at_write_time():
    code = inspect.getsource(BaseScraper.save_events)
    assert ".eq('source_url', event.source_url)\n                            .eq('verified', False)" in code


def owner_row():
    date, _, _ = source()
    return dict(id='owner', verified=True, is_active=True,
                title='오너 확인 일정', event_date=date.isoformat(),
                location_region='언주역', price_male=48000, price_female=48000,
                source_url='https://form.naver.com/response/confirmed')


def profile_response(row, clock='1:30', station='언주역', date_offset=0):
    import html
    date = datetime.fromisoformat(row['event_date']) + timedelta(days=date_offset)
    text = f'(@yeon_soop_) on Instagram: "💚{date.month}/{date.day}(토) {station} {clock}\n신청은 프로필링크"'
    return SimpleNamespace(text=f'<meta name="description" content="{html.escape(text, quote=True)}">',
                           raise_for_status=lambda: None)


def test_profile_only_reconfirms_existing_verified_event_without_writes():
    s = scraper(); row = owner_row()
    s.get_company_id = lambda: 'c'
    s._select_all = MagicMock(return_value=[row])
    with patch('scrapers.yeonsoop.httpx.get', return_value=profile_response(row)):
        events = s._reconfirm_owner_events()
    s._select_all.assert_called_once_with('*', company_id='c', verified=True, is_active=True)
    assert len(events) == 1 and events[0].event_date.hour == 13
    assert events[0].source_url == row['source_url'] and events[0].price_male == 48000


@pytest.mark.parametrize('kwargs', [dict(clock='2:30'), dict(clock='1:30am'),
                                  dict(clock='오전 1:30'), dict(station='사당역'), dict(date_offset=1)])
def test_changed_profile_does_not_reconfirm_owner_schedule(kwargs):
    s = scraper(); row = owner_row()
    s.get_company_id = lambda: 'c'; s._select_all = lambda *a, **kw: [row]
    with patch('scrapers.yeonsoop.httpx.get', return_value=profile_response(row, **kwargs)):
        assert s._reconfirm_owner_events() == []


def test_profile_never_creates_events_without_owner_row():
    s = scraper(); s.get_company_id = lambda: 'c'; s._select_all = lambda *a, **kw: []
    with patch('scrapers.yeonsoop.httpx.get') as request:
        assert s._reconfirm_owner_events() == []
    request.assert_not_called()


def test_provider_error_item_uses_confirmed_profile_instead_of_timestamp_keyerror():
    s = scraper(); row = owner_row()
    s._fetch_posts = lambda: [dict(error='no_items')]
    s._reconfirm_owner_events = lambda: [__import__('models.event', fromlist=['EventModel']).EventModel(**row)]
    assert len(s.scrape()) == 1


def test_provider_error_without_source_confirmation_still_fails():
    s = scraper(); s._fetch_posts = lambda: [dict(error='no_items')]
    s._reconfirm_owner_events = lambda: []
    with pytest.raises(RuntimeError, match='정상 게시물'):
        s.scrape()


@pytest.mark.parametrize('target,births', [
    ('남성 97-01년생, 여성 97~03 (연령 제한은 가이드라인이며, 기타 밸런스에 따라 승인여부가 결정됩니다)', (1997, 2001, 1997, 2003)),
    ('남성 92-97년생, 여성 96~00 (연령 제한은 가이드라인이며, 기타 밸런스에 따라 승인여부가 결정됩니다)', (1992, 1997, 1996, 2000)),
])
def test_price_unpublished_caption_keeps_explicit_gender_birth_guidelines(target, births):
    date, post, _ = source()
    post['caption'] = (f'▪️ 일시: {date.month}월 {date.day}일 오후 1:30\n'
                       f'▪️ 장소: 언주역 인근\n▪️ 대상: {target}\n'
                       '▪️ 신청: 프로필 링크 클릭\n#로테이션소개팅')
    s = scraper()
    s._fetch_posts = lambda: [post]
    s.get_company_id = lambda: 'c'
    old = dict(source_url=post['url'], event_date=date.isoformat(), location_region='언주역',
               event_type='dating', title='기존 제목', is_closed=True,
               age_male=None, age_female=None, age_range_min=None, age_range_max=None)
    s._select_all = lambda *a, **kw: [old]
    event, = s.scrape()
    ages = [date.year - y for y in births]
    assert event.age_male == f'{min(ages[:2])}~{max(ages[:2])}세 (가이드라인)'
    assert event.age_female == f'{min(ages[2:])}~{max(ages[2:])}세 (가이드라인)'
    assert (event.age_range_min, event.age_range_max) == (min(ages), max(ages))
    assert event.price_male is None and event.price_female is None
    assert event.source_url == old['source_url'] and event.title == old['title']
    assert event.event_date == date.replace(tzinfo=None) and event.is_closed
    assert not s.DELETE_STALE and not s.WRITES_AGE and s.PRESERVE_MISSING_PRICES


@pytest.mark.parametrize('target', [
    '남성 25-29세, 여성 23-29세', '남성 97-01년생',
    '남성 97-01세, 여성 97~03년생', '남성 97-01년생, 여성 03~15',
    '남성 97-01년생, 여성 97~03 또는 92~00',
])
def test_unconfirmed_or_mixed_caption_ages_are_not_filled(target):
    assert YeonsoopScraper._caption_birth_ages(target, 2026) == {}


def test_replay_keeps_all_existing_and_unconfirmed_rows_without_cleanup(monkeypatch):
    from scrapers.yeonsoop import replay_existing_collection
    monkeypatch.setenv('YEONSOOP_REUSE_LAST_RUN', '0')
    s = scraper()
    s.get_company_id = lambda: 'c'
    old = [dict(id='confirmed', source_url='same', verified=False),
           dict(id='unknown', source_url='missing', verified=False),
           dict(id='owner', source_url='owner', verified=True)]
    s._select_all = lambda *a, **kw: old
    s.save_events = MagicMock(return_value=dict(new=0,updated=1,deleted=0,failed=0))
    def run():
        assert s.cleanup_skip_reason
        s.save_events([SimpleNamespace(source_url='same'),SimpleNamespace(source_url='owner')])
        return {'status':'success'}
    s.run = run
    monkeypatch.setattr('scrapers.yeonsoop.YeonsoopScraper', lambda: s)
    assert replay_existing_collection()['status']=='success'
    assert __import__('os').environ['YEONSOOP_REUSE_LAST_RUN']=='1'


def test_table_requires_matching_profile_date_time_station_and_distinct_urls():
    s = scraper()
    date, post, _ = source()
    day = date.strftime('%m.%d')
    s._get_profile_bio = lambda: f'💚{date:%m/%d} 12:30PM 홍대💚\n💚{date:%m/%d} 4:30PM 홍대💚'
    rows = [(day, '12:30', '홍대', '', '20대회차'), (day, '4:30', '홍대', '', '여93~98년생남91~96년생'),
            (day, '4:30', '언주역', '', ''), (day, '2:00', '홍대', '', ''), (day, None, '홍대', '', '')]
    events = s._schedule_events(post, rows)
    assert s._schedule_incomplete
    assert [e['event_date'].hour for e in events] == [12, 16]
    assert len({e['source_url'] for e in events}) == 2
    assert events[0]['age_male'] == events[0]['age_female'] == '20대'
    assert events[1]['age_male'] == f'{date.year-1996}~{date.year-1991}세'
    assert s._schedule_events(post, rows[:1] * 2) == []
    for invalid in ('', f'{date:%m/%d} 4:30 홍대', f'{date:%m/%d} 4:30PM 홍대 (마감)',
                    f'{date:%m/%d} 4:30PM 홍대\n{date:%m/%d} 4:30AM 홍대'):
        s._get_profile_bio = lambda: invalid
        assert s._schedule_events(post, rows) == []


def test_table_only_closes_unique_existing_same_day_with_both_markers():
    s = scraper()
    date, post, _ = source()
    row = dict(source_url='original', title='언주역 로테이션 소개팅', event_date=date.isoformat(),
               event_type='dating', location_region='언주역', is_active=True, verified=False)
    s._poster_existing_rows = [row]
    stamp = (date.strftime('%m.%d'), '1:30', '언주역', '마감', '')
    s._get_profile_bio = lambda: f'🖤{date:%m/%d} (마감)🖤'
    event, = s._schedule_events(post, [stamp])
    assert event['is_closed'] and event['source_url'] == 'original'
    assert event['event_date'] == date.replace(tzinfo=None)
    for bad in ('', None, '여성마감'):
        assert not s._schedule_events(post, [(*stamp[:3], bad, '')])
    for protected in ([], [row, row], [dict(row, verified=True)], [dict(row, location_region='홍대')],
                      [dict(row, event_date=(date + timedelta(hours=1)).isoformat())]):
        s._poster_existing_rows = protected
        assert not s._schedule_events(post, [stamp])
    s._poster_existing_rows = [row]
    s._get_profile_bio = lambda: f'{date:%m/%d} 1:30PM 언주'
    assert not s._schedule_events(post, [stamp])


def test_table_preserves_closed_prior_entry_and_no_partial_cleanup():
    s = scraper()
    date, post, _ = source()
    old = dict(source_url='old', title='홍대 로테이션 소개팅', event_date=date.isoformat(),
               location_region='홍대', event_type='dating', is_active=True, is_closed=True,
               age_male='기존 조건', verified=False)
    s.get_company_id = lambda: 'company'
    s._select_all = lambda *args, **kwargs: [old]
    s._fetch_posts = lambda: [post]
    s._get_profile_bio = lambda: f'{date:%m/%d} 1:30PM 홍대'
    with patch('scrapers.yeonsoop.PosterOCR') as reader:
        reader.return_value.read.side_effect = [('로테이션 소개팅 일정',) * 2,
            [(date.strftime('%m.%d'), '1:30', '홍대', '', '20대회차'), (None, None, None, None, None)]]
        event, = s.scrape()
    assert event.source_url == 'old' and event.is_closed and event.age_male == '기존 조건'
    assert s.partial_reason and s.cleanup_skip_reason and not s.DELETE_STALE


def test_schedule_ocr_keeps_columns_in_one_band_and_rejects_disagreement():
    from PIL import Image, ImageDraw
    img = Image.new('L', (1088, 1352), 30)
    draw = ImageDraw.Draw(img)
    for y in (400, 520):
        draw.rectangle((90, y-53, 998, y+53), fill=245)
        for x in (120, 330, 465, 820):
            draw.rectangle((x, y-6, x+12, y+6), fill=40)
    ocr = PosterOCR()
    with patch.object(ocr, '_read_pair', side_effect=[
        ('12.20', '12.20'), ('1:30', '4:30'), ('홍대', '홍대'), ('20대 회차', '20대회차'),
        ('12.27', '12.27'), ('4:30', '4:30'), ('언주역', '언주역'), ('20대회차', '20대회차'),
    ]):
        assert ocr._schedule_rows(img) == (
            ('12.20', None, '홍대', '', '20대회차'), ('12.27', '4:30', '언주역', '', '20대회차'))
    assert not ocr._schedule_rows(Image.new('L', (1088, 1352), 255))


def test_profile_confirms_only_explicit_unique_time_and_place_without_writing():
    date, post, _ = source()
    s = scraper()
    line = f'💚{date:%m/%d} 1:30PM 언주💚 20대'
    row = dict(event_date=date.astimezone(timezone.utc).isoformat(), event_type='dating',
               location_region='언주역', is_active=True, is_closed=False, verified=False,
               source_url=post['url'] + f'#evt={date:%Y%m%d%H%M}-언주')
    s._get_profile_bio = lambda: '하이엔드 소개팅\n' + line
    assert s.profile_time_matches([row]) == {row['source_url']}
    assert not s.profile_time_matches([row, dict(row, source_url=post['url'])])
    for change in (dict(verified=True), dict(is_closed=True), dict(is_active=False),
                   dict(location_region='홍대'), dict(event_type='social'),
                   dict(event_date=(date + timedelta(days=1)).isoformat()), dict(source_url='unknown')):
        assert not s.profile_time_matches([dict(row, **change)])
    for invalid in ('', line, '소개팅\n' + line.replace('PM', ''), '소개팅\n' + line.replace('PM', 'AM'),
                    f'소개팅\n{line}\n{line}', f'소개팅\n{line}\n{date:%m/%d} 마감'):
        s._get_profile_bio = lambda: invalid
        assert not s.profile_time_matches([row])


def test_profile_only_match_does_not_count_as_scraped_event_or_clear_partial():
    date, post, text = source()
    s = scraper()
    s._fetch_posts = lambda: [post]
    missing = dict(event_date=(date + timedelta(days=1)).isoformat(), event_type='dating',
                   location_region='홍대', is_active=True, is_closed=False, verified=False,
                   source_url='https://www.instagram.com/p/missing/')
    before = missing.copy()
    s._get_profile_bio = lambda: f'소개팅\n💚{date+timedelta(days=1):%m/%d} 1:30PM 홍대💚'
    s._select_all = lambda *a, **kw: [missing]
    with patch('scrapers.yeonsoop.PosterOCR') as reader:
        reader.return_value.read.return_value = (text, text)
        event, = s.scrape()
    assert event.source_url == post['url']
    assert '프로필 일시·지역 일치 1건' in s.partial_reason
    assert missing == before and not s.DELETE_STALE


def test_profile_age_suffix_requires_same_poster_condition_for_table_import():
    date, post, _ = source()
    s = scraper()
    s._get_profile_bio = lambda: f'소개팅\n💚{date:%m/%d} 4:30PM 언주💚 20대'
    row = (date.strftime('%m.%d'), '4:30', '언주역', '')
    for age in ('', '여93~98년생남91~96년생'):
        assert s._schedule_events(post, [(*row, age)]) == []
    event, = s._schedule_events(post, [(*row, '20대회차')])
    assert event['event_date'].hour == 16 and event['age_male'] == event['age_female'] == '20대'


def test_profile_exact_clocks_and_venue_only_no_partial_closures():
    date, post, _ = source()
    s = scraper()
    line = f'🖤{date:%m/%d} 12:30PM 1:30PM 홍대🖤 (마감)'
    row = dict(event_date=date.isoformat(), event_type='dating', location_region='홍대',
               is_active=True, is_closed=False, verified=False, source_url=post['url'])
    s._get_profile_bio = lambda: '하이엔드 소개팅\n' + line
    other = dict(row, location_region='합정역', source_url='https://www.instagram.com/p/other/')
    assert s.profile_closed_matches([row, other]) == {row['source_url']}
    assert not s.profile_time_matches([row])
    assert not s.profile_closed_matches([row, row])
    for change in (dict(verified=True), dict(is_active=False), dict(is_closed=True),
                   dict(event_date=date.replace(hour=1).isoformat()), dict(location_region='합정')):
        assert not s.profile_closed_matches([dict(row, **change)])
    for bad in (line.replace('PM', ''), line.replace('마감', '남성마감'), line + '\n' + line,
                line.replace('홍대', ''), line.replace('1:30PM', '2:30PM')):
        s._get_profile_bio = lambda: '소개팅\n' + bad
        assert not s.profile_closed_matches([row])
    s._get_profile_bio = lambda: f'소개팅\n💚{date:%m/%d} 1:30PM 홍대💚(🙋‍♀️잔여4)'
    assert s.profile_time_matches([row]) == {row['source_url']}
    assert not s.profile_closed_matches([row])


def test_profile_only_slots_do_not_infer_status_or_change_same_day_session():
    date, post, _ = source()
    s = scraper()
    row = dict(event_date=date.isoformat(), event_type='dating', location_region='언주역',
               is_active=True, is_closed=False, verified=False, source_url=post['url'])
    s._get_profile_bio = lambda: (
        f'소개팅\n💚{date:%m/%d} 1:30PM 언주💚(🙋‍♀️잔여1🙋‍♂️4)\n'
        f'💚{date:%m/%d} 4:00PM 언주💚(🙋‍♀️잔여1🙋‍♂️)\n'
        f'💚{date:%m/%d} 5:00 언주💚\n💚2/31 1:00PM 홍대💚')
    assert s.profile_time_matches([row]) == {row['source_url']}
    assert not s.profile_closed_matches([row])
    assert s.profile_only_slots([row]) == [(date.replace(hour=16, minute=0), '언주')]
    assert row['is_closed'] is False and row['event_date'] == date.isoformat()


def test_waitlist_profile_can_confirm_times_only():
    date, post, _ = source()
    s = scraper()
    row = dict(event_date=date.isoformat(), event_type='dating', location_region='언주역',
               is_active=True, is_closed=False, verified=False, source_url=post['url'])
    bio = (f'소개팅\n🖤{date:%m/%d} 1:30PM 언주🖤(대기만가능)\n'
           f'🖤{date:%m/%d} 4:00PM 언주🖤(대기만가능)')
    s._get_profile_bio = lambda: bio
    assert s.profile_time_matches([row]) == {post['url']}
    assert not s.profile_closed_matches([row])
    assert not s.profile_only_slots([row])
    assert row['is_closed'] is False
    s._get_profile_bio = lambda: bio.replace('1:30PM', '1:30AM')
    assert not s.profile_time_matches([row])


def test_profile_age_suffix_without_space_and_comma_closed_times():
    date, post, _ = source()
    s = scraper()
    row = dict(event_date=date.isoformat(), event_type='dating', location_region='언주역',
               is_active=True, is_closed=False, verified=False, source_url=post['url'])
    s._get_profile_bio = lambda: f'소개팅\n💚{date:%m/%d} 1:30PM 언주💚20대'
    assert s.profile_only_slots([]) == [(date, '언주')]
    assert s.profile_time_matches([row]) == {post['url']}
    s._get_profile_bio = lambda: f'소개팅\n🖤{date:%m/%d} 1:30PM, 4:00PM 언주🖤(마감)'
    assert s.profile_closed_matches([row]) == {post['url']}
    assert not s.profile_closed_matches([{**row, 'event_date':date.replace(hour=16).isoformat()}])
    assert not s.profile_only_slots([])
