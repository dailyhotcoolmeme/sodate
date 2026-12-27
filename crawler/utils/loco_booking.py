"""로꼬가 공식 프로필에서 연결한 수원 예약처. 날짜별 시간만 읽고 예약하지 않는다."""
import re
from datetime import datetime, timedelta

SUWON = 'https://m.booking.naver.com/booking/6/bizes/1546772/items/7339800?lang=ko'


def slot(day, text):
    """월·일·요일이 선택된 상태에서 한 개의 명시적인 시각만 허용한다."""
    header = f'{day.month}. {day.day}. ({"월화수목금토일"[day.weekday()]}) · 시간을 선택해 주세요'
    lines = [s.strip() for s in text.splitlines() if s.strip()]
    if lines.count(header) != 1:
        return None
    calendar = lines[lines.index(header) + 1:]
    if not calendar or calendar[0] != f'{day.year}. {day.month}':
        return None
    periods = [x for x in calendar if x in ('오전', '오후')]
    times = [x for x in calendar if re.fullmatch(r'(?:[1-9]|1[0-2]):[0-5]\d', x)]
    if len(periods) != 1 or len(times) != 1 or calendar.index(times[0]) != calendar.index(periods[0]) + 1:
        return None
    hh, mm = map(int, times[0].split(':'))
    return datetime(day.year, day.month, day.day, hh % 12 + (12 if periods[0] == '오후' else 0), mm)


def show_month(tab, now, target):
    """초기 달력은 예약 가능한 첫 달로 자동 이동할 수 있다. 그때 한 달 더 넘기지 않는다."""
    current = f'{now.year}. {now.month}'
    wanted = f'{target.year}. {target.month}'

    def months():
        return [line.strip() for line in tab.locator('body').inner_text().splitlines()
                if re.fullmatch(r'20[0-9]{2}\. (?:[1-9]|1[0-2])', line.strip())]

    if months() == [wanted]:
        return True
    if target <= now.date() or current == wanted or months() != [current]:
        return False
    # 첫 렌더 시점에는 이번 달이 잠시 나타났다 사라진다.
    tab.wait_for_timeout(1300)
    visible = months()
    if visible == [wanted]:
        return True
    if visible != [current]:
        return False
    tab.get_by_role('button', name='다음달').first.click(timeout=3000)
    tab.wait_for_timeout(1200)
    return months() == [wanted]


def suwon_times(context, now, widget, skip, logger):
    candidates = []
    for n in range(32):
        day = now.date() + timedelta(days=n)
        key = day.month, day.day
        opts = widget.get(key) or {}
        if key not in skip and all(opts.get(k) and opts[k][0] for k in ('male', 'female')):
            candidates.append(day)
    if not candidates:
        return set()
    tab = None
    found = set()
    try:
        tab = context.browser.new_page(locale="ko-KR", timezone_id="Asia/Seoul")
        res = tab.goto(SUWON, wait_until='domcontentloaded', timeout=20000)
        if not res or res.status != 200 or tab.url.split('?')[0] != SUWON.split('?')[0]:
            return set()
        # 초기 HTML 단계의 버튼은 동작하지 않아 달력이 뜨지 않는다.
        tab.wait_for_load_state("load", timeout=10000)
        tab.wait_for_timeout(1800)
        tab.get_by_role('button', name='예약하기', exact=True).first.click(timeout=7000)
        tab.get_by_role('button', name='다음달').first.wait_for(timeout=6500)
        if tab.title() != '네이버 예약 :: 로꼬 와인 소개팅' or '로테이션 소개팅 로꼬 스튜디오' not in tab.locator('body').inner_text():
            return set()
        tab.wait_for_timeout(1200)
        for day in candidates:
            if not show_month(tab, now, day):
                continue
            button = tab.get_by_text(str(day.day), exact=True)
            if button.count() != 1 or not button.is_visible():
                continue
            button.click(timeout=2500)
            tab.wait_for_timeout(650)
            first = slot(day, tab.locator('body').inner_text())
            if first is None or first <= now:
                continue
            clock = tab.get_by_role('button', name=f'{first.hour % 12 or 12}:{first.minute:02d}', exact=True)
            if clock.count() != 1 or not clock.is_enabled():
                continue
            tab.wait_for_timeout(550)
            if slot(day, tab.locator('body').inner_text()) == first:
                found.add(('수원', first))
    except Exception as exc:
        logger.warning('수원 날짜별 예약 시간 미확인: %s', type(exc).__name__)
    finally:
        if tab:
            tab.close()
    return found
