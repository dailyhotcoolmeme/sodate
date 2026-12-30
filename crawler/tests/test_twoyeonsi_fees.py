from datetime import datetime
from bs4 import BeautifulSoup
import pytest
from scrapers.twoyeonsi import TwoYeonsiScraper


HTML = '''<div data-ys-fee="sheet">
<div class="ys-fee-promo">💗 12월 31일까지 여성 특별가</div>
<div class="fee-price-item male"><strong>7만원</strong><span>재도전 6만원</span></div>
<div class="fee-price-item female"><strong>2만5천원</strong><s class="ys-fee-was">4만원</s><span>재도전 2만원</span></div>
<div>여성 28세 이하 신규 2만원</div>
<p class="ys-fee-fix">미니 육각형·돌싱 특집·80~90년생 사전모집은 정가 (남 7만원 · 여 4만원)</p></div>'''


@pytest.mark.parametrize('label,day,expected', [
    ('낮 134기 95-02년생', datetime(2026,12,5,15), (70000,25000)),
    ('밤 미니 육각형', datetime(2026,12,5,20), (70000,40000)),
    ('돌싱 특집', datetime(2026,12,6,15), (70000,40000)),
    ('80~90년생 사전모집', datetime(2026,12,6,15), (70000,40000)),
    ('일반', datetime(2027,1,1,15), (None,None)),
])
def test_source_fee_conditions(label, day, expected):
    assert TwoYeonsiScraper._fee_sheet_prices(BeautifulSoup(HTML,'html.parser'),label,day,datetime(2026,12,1)) == expected


@pytest.mark.parametrize('html', [HTML.replace('12월 31일까지','당분간'),
                                HTML.replace('2만5천원','미정'), '<h1>Forbidden</h1>'])
def test_unknown_fee_does_not_invent_values(html):
    values=TwoYeonsiScraper._fee_sheet_prices(BeautifulSoup(html,'html.parser'),'일반',datetime(2026,12,5),datetime(2026,12,1))
    assert None in values
    assert TwoYeonsiScraper.PRESERVE_MISSING_PRICES is True


def test_conflicting_regular_fee_is_rejected():
    html=HTML.replace('정가 (남 7만원 · 여 4만원)','정가 (남 8만원 · 여 4만원)')
    assert TwoYeonsiScraper._fee_sheet_prices(BeautifulSoup(html,'html.parser'),'미니 육각형',datetime(2026,12,5),datetime(2026,12,1)) == (None,None)


def test_year_change_does_not_extend_expired_promotion():
    assert TwoYeonsiScraper._fee_sheet_prices(BeautifulSoup(HTML,'html.parser'),'일반',datetime(2027,1,3),datetime(2027,1,1)) == (None,None)


@pytest.mark.parametrize('label,block,expected', [
    ('12/2(수) 19:30|상무지구|퇴근 후 COFFEE', [], True),
    ('12/9(수) 19:00|동명동|퇴근 후 맛있는 저녁 DINING', [], True),
    ('크리스천 특집', ['모집이 완료되면 토/일 중 날짜가 정해집니다.'], True),
    ('12/13(일) 19:00|2층|미니 육각형 43기', ['남 (모집중)'], False),
    ('일반 859기', ['일반 859기', '남 모집중', '여 모집중', '예약하기', '날짜미정', '다른 사전모집', '모집이 완료되면 토/일 중 날짜가 정해집니다.'], False),
])
def test_only_confirmed_dating_sessions_are_collected(label, block, expected):
    assert TwoYeonsiScraper._excluded_session(label,block) is expected


NEW_YEAR = HTML.replace('12월 31일까지 여성 특별가', '신년 특별가').replace(
    '여 4만원)</p>', '여 4만원)<br/>1월 1일 소개팅부터 적용</p>')


@pytest.mark.parametrize('label,day,fees', [
    ('일반', datetime(2026, 12, 31, 20), (None, None)),
    ('일반', datetime(2027, 1, 1, 15), (70000, 25000)),
    ('돌싱 특집', datetime(2027, 1, 2, 20), (70000, 40000)),
    ('80~90년생 사전모집', datetime(2027, 1, 3, 20), (70000, 40000)),
    ('미니 육각형', datetime(2027, 1, 3, 19), (70000, 40000)),
    ('일반', datetime(2027, 2, 1, 15), (None, None)),
])
def test_january_promo_only_on_announced_sessions(label, day, fees):
    now = datetime(2026, 12, 30) if day.month != 2 else datetime(2027, 1, 28)
    assert TwoYeonsiScraper._fee_sheet_prices(BeautifulSoup(NEW_YEAR, 'html.parser'), label, day, now) == fees


@pytest.mark.parametrize('old,new', [('1월 1일','1월 5일'), ('4만원)', '5만원)'),
                                     ('2만5천원', '미정'), ('신년 특별가','특별가')])
def test_january_promo_unknown_rule_preserves_previous(old, new):
    sheet = BeautifulSoup(NEW_YEAR.replace(old, new), 'html.parser')
    assert TwoYeonsiScraper._fee_sheet_prices(
        sheet, '일반', datetime(2027, 1, 4, 15), datetime(2027, 1, 3)) == (None, None)
