from datetime import datetime
from unittest.mock import MagicMock, patch

import pytest

from scrapers.lovecommunity import LovecommunityLoco
from utils.date_filter import KST
from utils.loco_booking import slot, suwon_times

NOW = datetime(2026, 12, 26, 9)
FRIDAY = datetime(2027, 1, 1, 19, 30)
TEXT = "1. 1. (금) · 시간을 선택해 주세요\n2027. 1\n일\n월\n1\n2\n오후\n7:30\n닫기"
PRICES = {'male': (59000, False), 'female': (39000, True)}


def test_selected_date_and_single_time_are_required():
    assert slot(FRIDAY.date(), TEXT) == FRIDAY
    for invalid in [TEXT.replace('금', '토'), TEXT.replace('2027', '2026'),
                    TEXT.replace('오후', ''), TEXT + '\n8:30', '금 오후 7:30',
                    TEXT.replace('1. 1.', '1. 2.')]:
        assert slot(FRIDAY.date(), invalid) is None


def test_skipped_and_incomplete_options_do_not_open_booking():
    ctx = MagicMock()
    widget = {(1, 1): PRICES, (1, 2): {'male': (59000, False)}, (2, 25): PRICES}
    assert not suwon_times(ctx, NOW, widget, {(1, 1)}, MagicMock())
    ctx.browser.new_page.assert_not_called()


@pytest.mark.parametrize('region,idx', [('수원', '1'), ('사당', '3'), ('사당', '1'), ('수원', '3')])
def test_cross_check_only_suwon_and_keep_gender_status(region, idx):
    scraper = LovecommunityLoco.__new__(LovecommunityLoco)
    scraper.logger = MagicMock()
    page = MagicMock()
    page.content.return_value = f'<meta property="og:title" content="{region} 와인 파티">'
    widget = {(1, 1): PRICES, (1, 2): PRICES}
    clock = MagicMock(wraps=datetime)
    clock.now.return_value = NOW.replace(tzinfo=KST)

    def conflict(*args, observed, **kwargs):
        observed.update({('수원', datetime(2027, 1, 2, hour)) for hour in (18, 19)})
        return set()

    with patch('scrapers.lovecommunity.gender_soldout_loco', return_value=widget), \
         patch('scrapers.lovecommunity.read_roster_schedules', side_effect=conflict), \
         patch('scrapers.lovecommunity.datetime', clock), \
         patch('scrapers.lovecommunity.suwon_times', return_value={
             ('수원', FRIDAY), ('수원', datetime(2027, 1, 2, 18)), ('수원', datetime(2027, 1, 8, 19))
         }) as check:
        _, events = scraper._read_loaded_product(page, idx)
    if region == '수원' and idx == '1':
        assert (1, 2) in check.call_args.args[3]
        assert [e.event_date for e in events] == [FRIDAY]
        event = events[0]
        assert (event.price_male, event.price_female) == (59000, 39000)
        assert event.seats_left_female == 0 and event.seats_left_male is None and not event.is_closed
    else:
        check.assert_not_called()
        assert not events


def test_booking_auto_moves_to_first_available_month_without_double_advance():
    from utils.loco_booking import show_month

    for observations, clicks, expected in [
        (['2027. 1'], 0, True),
        (['2026. 12', '2026. 12', '2027. 1'], 0, True),
        (['2026. 12'] * 3 + ['2027. 1'], 1, True),
        (['2026. 12'] * 3 + ['2027. 2'], 1, False),
        (['2026. 12\n2027. 1'] * 2, 0, False),
    ]:
        tab = MagicMock()
        tab.locator.return_value.inner_text.side_effect = observations
        assert show_month(tab, NOW, FRIDAY.date()) is expected
        assert tab.get_by_role.return_value.first.click.call_count == clicks
