from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from PIL import Image

from utils.loco_calendar import calendar_schedules, read_calendar_schedules

NOW = datetime(2026, 12, 8, 17)
DATES = {(12, d) for d in (11, 12, 18, 19, 25, 26)}
FIXTURES = Path(__file__).parent / 'fixtures/loco-calendar'


def fixture(mode):
    return (FIXTURES / f'psm{mode}.tsv').read_text()


def read_with_months(months, readings=None):
    outputs = [fixture(4), *months, *(readings or [fixture(6), fixture(11)])]
    with patch('utils.loco_calendar.subprocess.run', side_effect=[
            SimpleNamespace(stdout=t.encode()) for t in outputs]):
        return read_calendar_schedules(Image.new('RGB', (1080, 1350), 'white'),
            Path('/tmp/not-written-by-mock.png'), NOW, DATES, MagicMock())


def test_real_calendar_cells_include_all_twelve_sessions_and_christmas_exception():
    # 공식 수원·사당 본문의 동일 달력을 2026-12-08에 직접 대조한 OCR 표본.
    found = read_with_months(['December', 'December', 'December'])
    assert len(found) == 12
    for venue in ('사당', '수원'):
        assert (venue, datetime(2026, 12, 18, 19, 30)) in found
        assert (venue, datetime(2026, 12, 25, 18, 30)) in found
        assert (venue, datetime(2026, 12, 25, 19, 30)) not in found


@pytest.mark.parametrize('months', [('December', '', ''),
    ('December', 'November', 'December'), ('November', 'November', 'November')])
def test_unknown_conflicting_or_other_month_never_borrows_widget_month(months):
    assert read_with_months(months) == set()


def test_clock_disagreement_vetoes_even_two_matching_other_modes():
    altered = fixture(6).replace('18:30', '20:30')
    found = read_with_months(['December']*3, [altered, fixture(11)])
    assert not any(d.day == 25 for _, d in found)


def test_single_read_is_insufficient_and_missing_venue_is_not_filled():
    empty = fixture(4).splitlines()[0] + '\n'
    assert read_with_months(['December']*3, [empty, empty]) == set()
    text = fixture(4).replace('수원점', '알수없음').replace('사\n', 'X\n')
    assert not any(v == '수원' for v, _ in calendar_schedules(text, 12, NOW))


def test_calendar_grid_and_weekdays_are_required():
    text = fixture(4).replace('FRI', 'UNKNOWN')
    assert calendar_schedules(text, 12, NOW) == set()
    assert calendar_schedules(fixture(4), 11, NOW) == set()


def test_calendar_is_limited_to_dates_available_for_this_product():
    with patch('utils.loco_calendar.subprocess.run', side_effect=[
            SimpleNamespace(stdout=t.encode()) for t in
            [fixture(4), 'December', 'December', 'December', fixture(6), fixture(11)]]):
        found = read_calendar_schedules(Image.new('RGB', (1080, 1350), 'white'),
            Path('/tmp/not-written-by-mock.png'), NOW, {(12, 25)}, MagicMock())
    assert found == {(v, datetime(2026,12,25,18,30)) for v in ('사당', '수원')}
