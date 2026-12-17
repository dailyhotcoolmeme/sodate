import pytest
from utils.diff import changed_fields


@pytest.mark.parametrize('stored,incoming', [
    ('2026-12-18T11:00:00+00:00', '2026-12-18T20:00:00+09:00'),
    ('2026-12-18T11:00:00Z', '2026-12-18T20:00:00+09:00'),
    ('2026-12-18T11:00:00.000000+00:00', '2026-12-18T11:00:00+00:00'),
])
def test_equal_instants_do_not_trigger_writes(stored, incoming):
    assert changed_fields({'event_date': stored}, {'event_date': incoming}) == {}


@pytest.mark.parametrize('incoming', ['2026-12-18T20:01:00+09:00', '2026-12-19T20:00:00+09:00',
                                    '2026-12-18T11:00:00', 'unconfirmed', None])
def test_different_or_unconfirmed_dates_are_not_treated_as_equal(incoming):
    assert changed_fields({'event_date': '2026-12-18T11:00:00+00:00'},
                          {'event_date': incoming}) == {'event_date': incoming}


def test_timezone_normalization_keeps_actual_seat_change():
    assert changed_fields({'event_date': '2026-12-18T11:00:00+00:00', 'seats_left_female': None},
                          {'event_date': '2026-12-18T20:00:00+09:00', 'seats_left_female': 1}) == {'seats_left_female': 1}
