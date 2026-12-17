"""이음살롱 2026-12-17 공식 프로필의 성별 잔여석 표기 회귀 검증."""
from datetime import datetime
from unittest.mock import MagicMock
import pytest
from scrapers.new_vendors import EumSalonScraper
from utils.date_filter import KST


def parse(status):
    s = EumSalonScraper.__new__(EumSalonScraper)
    s.now = datetime(2026, 12, 17, 9, tzinfo=KST)
    s.logger = MagicMock()
    return s.parse_line('[가산] 12월18일 금 (오후 8시) 93~01년생 💖 / ' + status,
                        'https://naver.me/official-session', ['https://cdn.litt.ly/official.jpg'])


def test_official_one_female_seat_keeps_session_and_male_waiting():
    event = parse('남성 대기가능, 여성 1자리')
    assert event.seats_left_male is None
    assert event.seats_left_female == 1
    assert not event.is_closed
    assert '남성 대기가능' in event.title
    assert event.price_male is None and event.price_female is None
    assert event.event_date == datetime(2026, 12, 18, 20, tzinfo=KST)


@pytest.mark.parametrize('status,expected,closed', [
    ('남성 2자리, 여성 3 자리', (2, 3), False),
    ('남성 마감, 여성 1자리', (0, 1), False),
    ('남성 0자리, 여성 마감', (0, 0), True),
    ('남성 모집중, 여성 임시대기', (None, None), False),
])
def test_explicit_seats_and_existing_statuses(status, expected, closed):
    event = parse(status)
    assert (event.seats_left_male, event.seats_left_female) == expected
    assert event.is_closed == closed


@pytest.mark.parametrize('status', ['남성 대기가능, 여성 1자리 추정', '남성 알수없음, 여성 모집중',
                                  '남성 모집중, 여성 모집중 변경안내', '여성 1자리'])
def test_unknown_status_remains_unconfirmed(status):
    with pytest.raises(ValueError, match='신청 상태 확인 필요'):
        parse(status)
