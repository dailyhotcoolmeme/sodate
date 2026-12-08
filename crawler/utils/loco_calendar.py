"""공식 월간 달력의 월 이름·요일 열·날짜 셀·지점별 시각을 대조한다."""
import csv
import io
import re
import statistics
import subprocess
from datetime import datetime

WEEKDAYS = ('SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT')
MONTHS = ('january', 'february', 'march', 'april', 'may', 'june',
          'july', 'august', 'september', 'october', 'november', 'december')


def words(tsv):
    return [dict(text=r['text'].strip(), x=int(r['left']) + int(r['width']) / 2,
                 y=int(r['top']) + int(r['height']) / 2,
                 left=int(r['left']), right=int(r['left']) + int(r['width']),
                 height=int(r['height']))
            for r in csv.DictReader(io.StringIO(tsv), delimiter='\t')
            if r.get('text', '').strip() and r.get('level') == '5']


def grid(items):
    headers = {w['text']: w for w in items if w['text'] in WEEKDAYS}
    if len(headers) < 5 or not {'FRI', 'SAT'} <= headers.keys():
        return None
    ordered = sorted((WEEKDAYS.index(k), v) for k, v in headers.items())
    spacing = statistics.median((b['x'] - a['x']) / (j-i)
                                for (i, a), (j, b) in zip(ordered, ordered[1:]))
    if spacing <= 0:
        return None
    left = statistics.median(w['x'] - i * spacing for i, w in ordered)
    top = statistics.median(w['y'] for _, w in ordered)
    if any(abs(w['x'] - (left+i*spacing)) > spacing*.15 or
           abs(w['y'] - top) > spacing*.15 for i, w in ordered):
        return None
    return left, top, spacing


def calendar_schedules(tsv, month, now):
    items = words(tsv)
    layout = grid(items)
    if not layout:
        return set()
    left, top, spacing = layout
    anchors = []
    for w in items:
        if not re.fullmatch(r'[1-9]|[12][0-9]|3[01]', w['text']) or w['y'] <= top:
            continue
        column = round((w['x']-left)/spacing)
        if not 0 <= column <= 6 or abs(w['x']-(left+column*spacing)) > spacing*.22:
            continue
        try:
            date = datetime(now.year + (month < now.month), month, int(w['text']))
        except ValueError:
            continue
        if (date.weekday()+1) % 7 == column:
            anchors.append((column, w['y'], date))
    result = set()
    for w in items:
        if not re.fullmatch(r'(?:1\d|2[0-3]):[0-5]\d', w['text']):
            continue
        column = round((w['x']-left)/spacing)
        candidates = [(y, d) for col, y, d in anchors
                      if col == column and 0 < w['y']-y < spacing*.95]
        if not candidates:
            continue
        _, date = max(candidates)
        # 같은 셀·같은 줄의 지점만 읽는다. 옆 열이나 다른 줄의 지점을 빌리지 않는다.
        labels = sorted((p for p in items if p['right'] <= w['left'] + 2
                         and w['left']-p['left'] < spacing*.65
                         and abs(p['y']-w['y']) < max(w['height'], p['height'])*.55),
                        key=lambda p: p['left'])
        label = ''.join(p['text'] for p in labels)
        venues = re.findall(r'(사당|수원)점', label)
        if len(venues) != 1:
            continue
        hour, minute = map(int, w['text'].split(':'))
        dt = date.replace(hour=hour, minute=minute)
        if now <= dt and (dt-now).days <= 31:
            result.add((venues[0], dt))
    return result


def read_calendar_schedules(image, path, now, expected_dates, logger):
    """월은 이미지에서 두 번 읽고, 셀의 일시·지점은 세 분할 중 두 번 일치해야 한다."""
    def ocr(mode, language='kor+eng', tsv=False):
        command = ['tesseract', str(path), 'stdout', '-l', language, '--psm', mode]
        if tsv:
            command.append('tsv')
        return subprocess.run(command, capture_output=True, check=True, timeout=35).stdout.decode('utf-8')

    image.convert('RGB').save(path, format='PNG')
    first = ocr('4', tsv=True)
    layout = grid(words(first))
    if not layout:
        return set()
    left, top, spacing = layout
    # 요일 헤더로 월 이름 영역을 찾는다. 이미지별 고정 픽셀 좌표를 쓰지 않는다.
    header = image.convert('RGB').crop((max(0, int(left-spacing*.6)),
             max(0, int(top-spacing*2)), min(image.width, int(left+spacing*6.6)),
             int(top-spacing*.5)))
    pixels = header.load()
    for y in range(header.height):
        for x in range(header.width):
            r, g, b = pixels[x, y]
            v = 0 if r > g*1.2 and r > b*1.2 and r < 240 else 255
            pixels[x, y] = (v, v, v)
    header.resize((header.width*3, header.height*3)).save(path, format='PNG')
    months = []
    for mode in ('6', '7', '13'):
        text = ocr(mode, 'eng').lower()
        matches = [i+1 for i, name in enumerate(MONTHS) if re.search(r'\b'+name+r'\b', text)]
        months.append(matches[0] if len(matches) == 1 else None)
    recognized = {m for m in months if m is not None}
    if len(recognized) != 1 or months.count(next(iter(recognized))) < 2:
        logger.info('로꼬 달력 월 이름 두 방식 불일치: %s', months)
        return set()
    month = next(iter(recognized))
    if month not in {m for m, _ in expected_dates}:
        return set()
    image.convert('RGB').save(path, format='PNG')
    readings = [calendar_schedules(t, month, now) for t in
                (first, ocr('6', tsv=True), ocr('11', tsv=True))]
    from collections import Counter
    votes = Counter(pair for reading in readings for pair in reading)
    agreed = {pair for pair, count in votes.items() if count >= 2
              and (pair[1].month, pair[1].day) in expected_dates
              and len({dt for reading in readings for venue, dt in reading
                       if venue == pair[0] and dt.date() == pair[1].date()}) == 1}
    logger.info('로꼬 달력 대조: month=%s readings=%s agreed=%s', month,
                [len(r) for r in readings], sorted((v, d.isoformat()) for v, d in agreed))
    return agreed
