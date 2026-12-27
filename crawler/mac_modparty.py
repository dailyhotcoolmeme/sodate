"""Read only the missing sessions from a recent main run. No login or external OCR."""
import argparse
import fcntl
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
from refresh_soldout import (_MOD_SESSION, YEONIN_SESSION, apply_confirmed_refresh,
                             matching_option, yeonin_fields, save_confirmed_patch)
from utils.diff import changed_fields
from utils.imweb_options import gender_soldout_yeonin
from scrapers.modparty import ModpartyScraper
from scrapers.yeonin import YeoninScraper
from utils.date_filter import KST
from utils.supplement_config import configure_supplement

REPO = 'dailyhotcoolmeme/sodate'
STATE = Path.home() / 'Library/Application Support/Sodate/modparty'
WORKFLOW = 'refresh-nonimweb.yml'
FIELDS = ('price_male', 'price_female', 'price_detail', 'is_closed',
          'seats_left_male', 'seats_left_female')


def gh(*args):
    return subprocess.run(['gh', *args, '--repo', REPO], capture_output=True,
                          check=True, text=True, timeout=75).stdout


def pending(log, marker='MODPARTY_PENDING_V1='):
    markers = [line.split(marker, 1)[1].strip()
               for line in log.splitlines() if marker in line]
    if len(markers) != 1:
        raise ValueError('회차 목록 없음 또는 중복')
    if markers[0] == '-':
        return set()
    tokens = set(markers[0].split(','))
    if not all(re.fullmatch('[0-9]{1,12}:[0-9]{12}', t) for t in tokens):
        raise ValueError('잘못된 회차 목록')
    return tokens


def latest(workflow):
    runs = json.loads(gh('run', 'list', '--branch', 'main', '--workflow', workflow,
                         '--status', 'completed', '--limit', '5' if workflow == WORKFLOW else '1',
                         '--json', 'databaseId,createdAt,conclusion,event,headBranch'))
    # gh는 생성 순으로 돌려준다. 전체 갱신 중 대기하다 취소된 짧은 작업이
    # 나중에 끝난 실제 갱신을 가리지 않도록 취소된 항목만 건너뛴다.
    run = next((r for r in runs if r['conclusion'] != 'cancelled'), None)
    if run is None:
        return None
    if run['event'] not in ('schedule', 'workflow_dispatch'):
        return None
    if run['conclusion'] not in ('success', 'failure'):
        return None
    if run.get('headBranch') != 'main':
        return None
    age = datetime.now(timezone.utc) - datetime.fromisoformat(run['createdAt'].replace('Z', '+00:00'))
    return str(int(run['databaseId'])) if timedelta() <= age < timedelta(minutes=55) else None


def targets(rows, tokens, pattern=_MOD_SESSION):
    found = {}
    for row in rows:
        url = row.get('source_url') or ''
        m = pattern.fullmatch(url)
        if not m or ':'.join(m.groups()) not in tokens:
            continue
        if row['verified'] is not False or not row['is_active'] or not row['updated_at']:
            continue
        dt = datetime.fromisoformat(row['event_date'])
        if dt.astimezone(KST).strftime('%Y%m%d%H%M') != m[2]:
            continue
        if url in found:
            raise ValueError('회차 중복')
        found[url] = row
    return found


class PublicProducts(ModpartyScraper):
    def _fetch_age(self, img_url):
        return None

    def read_products(self, urls):
        products = {}
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='chrome', headless=True)
            try:
                page = browser.new_page()
                for url in sorted({u.split('#')[0] for u in urls}):
                    idx = url.split('idx=')[-1]
                    try:
                        res = page.goto(url, wait_until='domcontentloaded', timeout=20000)
                        if not res or res.status != 200 or res.url != url:
                            if res and res.status in (403, 429):
                                break
                            continue
                        info = {'url': url}
                        self._enrich_from_detail(info, BeautifulSoup(res.text(), 'html.parser'))
                        page.wait_for_timeout(1500)
                        info['prices_by_date'] = self._extract_gender_prices(page, idx)
                        products[idx] = info
                    except Exception as exc:
                        print('상품 확인 보류', idx, type(exc).__name__)
            finally:
                browser.close()
        return self._build_events(products, set(products))


def reconcile(sb, selected, events, apply):
    matched, changed = set(), 0
    for event in events:
        row = selected.get(event.source_url)
        if not row or event.source_url in matched:
            continue
        dt = event.event_date
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=KST)
        if dt != datetime.fromisoformat(row['event_date']) or dt <= datetime.now(timezone.utc):
            continue
        if event.price_male is None or event.price_female is None or event.price_detail is None:
            continue
        fields = {key: getattr(event, key) for key in FIELDS}
        if any(fields[k] is not None and fields[k] < 0 for k in ('seats_left_male','seats_left_female')):
            continue
        if apply:
            changed += apply_confirmed_refresh(sb, row, fields)
        matched.add(event.source_url)
    return {'requested': len(selected), 'matched': len(matched), 'changed': changed,
            'unresolved': sorted(set(selected)-matched)}


def read_yeonin(selected):
    widgets = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', headless=True)
        try:
            page = browser.new_page()
            for url in sorted({u.split('#')[0] for u in selected}):
                idx = url.split('idx=')[-1]
                try:
                    res = page.goto(url, wait_until='domcontentloaded', timeout=20000)
                    if not res or res.status != 200 or res.url != url:
                        if res and res.status in (403,429):
                            break
                        continue
                    widgets[url] = gender_soldout_yeonin(page,idx)
                except Exception as exc:
                    print('연인어때 미확인',idx,type(exc).__name__)
        finally:
            browser.close()
    return widgets


def reconcile_yeonin(sb, selected, widgets, apply):
    matched, changed = set(), 0
    for url, row in selected.items():
        dt = datetime.fromisoformat(row['event_date']).astimezone(KST)
        if dt <= datetime.now(KST) or not YEONIN_SESSION.fullmatch(url) or row['source_url'] != url:
            continue
        gd = matching_option('yeonin', widgets.get(url.split('#')[0], {}), dt)
        fields = yeonin_fields(row,gd,dt) if gd else {}
        if not fields:
            continue
        if apply:
            changed += save_confirmed_patch(sb, row, changed_fields(row, fields))
        matched.add(url)
    return dict(requested=len(selected), matched=len(matched), changed=changed,
                unresolved=sorted(set(selected)-matched))


def recover(tokens, apply, *, yeonin=False):
    if not tokens:
        return {'requested': 0, 'matched': 0, 'changed': 0, 'unresolved': []}
    s = YeoninScraper() if yeonin else PublicProducts()
    cid = s.get_company_id()
    if not s.supabase.table('companies').select('id').eq('id', cid).eq(
            'crawl_enabled', True).eq('app_visible', True).execute().data:
        raise RuntimeError('비활성 업체')
    rows = s._select_all('id,company_id,event_type,event_date,updated_at,verified,is_active,source_url,'
                         + ','.join(FIELDS), company_id=cid, verified=False, is_active=True,
                         gte=('event_date', datetime.now(timezone.utc).isoformat()))
    if yeonin:
        selected = targets(rows, tokens, YEONIN_SESSION)
        return reconcile_yeonin(s.supabase, selected, read_yeonin(selected) if selected else {}, apply)
    selected = targets(rows, tokens)
    return reconcile(s.supabase, selected, s.read_products(selected) if selected else [], apply)


def main(*, yeonin=False):
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--check-run', help='전체 가격 대조 실행 번호')
    args = parser.parse_args()
    os.umask(0o077)
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE/'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        workflow = 'price-accuracy-recheck.yml' if args.check_run else WORKFLOW
        if yeonin:
            workflow = 'refresh-soldout.yml'
        marker = 'YEONIN_PENDING_V1=' if yeonin else 'MODPARTY_PENDING_V1='
        run_id = latest(workflow)
        if not run_id or (args.check_run and args.check_run != run_id):
            print('최근 실행 없음')
            return
        state = STATE / (workflow + '.json')
        if state.exists() and json.loads(state.read_text())['run'] == run_id:
            return
        log = gh('run', 'view', run_id, '--log')
        if marker not in log:
            print('누락 목록 없는 실행, 일정 유지', run_id)
            return
        tokens = pending(log, marker)
        if args.apply and latest(workflow) != run_id:
            return
        if tokens:
            configure_supplement()
        stats = recover(tokens, args.apply, yeonin=True) if yeonin else recover(tokens, args.apply)
        result = dict(run=run_id, at=datetime.now(KST).isoformat(), **stats)
        print(json.dumps(result, ensure_ascii=False))
        if args.apply:
            temp = state.with_suffix('.tmp')
            temp.write_text(json.dumps(result, ensure_ascii=False))
            temp.replace(state)


if __name__ == '__main__':
    main()
    if sys.argv[1:] == ['--apply']:
        main(yeonin=True)
