"""Read only the missing sessions from a recent main run. No login or external OCR."""
import argparse
import fcntl
import json
import os
import re
import subprocess
from datetime import datetime, timezone, timedelta
from pathlib import Path

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
from refresh_soldout import _MOD_SESSION, apply_confirmed_refresh
from scrapers.modparty import ModpartyScraper
from utils.date_filter import KST

REPO = 'dailyhotcoolmeme/sodate'
STATE = Path.home() / 'Library/Application Support/Sodate/modparty'
WORKFLOW = 'refresh-nonimweb.yml'
FIELDS = ('price_male', 'price_female', 'price_detail', 'is_closed',
          'seats_left_male', 'seats_left_female')


def gh(*args):
    return subprocess.run(['gh', *args, '--repo', REPO], capture_output=True,
                          check=True, text=True, timeout=75).stdout


def pending(log):
    markers = [line.split('MODPARTY_PENDING_V1=', 1)[1].strip()
               for line in log.splitlines() if 'MODPARTY_PENDING_V1=' in line]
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
                         '--status', 'completed', '--limit', '1',
                         '--json', 'databaseId,createdAt,conclusion,event,headBranch'))
    if not runs:
        return None
    run = runs[0]
    if run['event'] not in ('schedule', 'workflow_dispatch'):
        return None
    if run['conclusion'] not in ('success', 'failure'):
        return None
    if run.get('headBranch') != 'main':
        return None
    age = datetime.now(timezone.utc) - datetime.fromisoformat(run['createdAt'].replace('Z', '+00:00'))
    return str(int(run['databaseId'])) if timedelta() <= age < timedelta(minutes=55) else None


def targets(rows, tokens):
    found = {}
    for row in rows:
        url = row.get('source_url') or ''
        m = _MOD_SESSION.fullmatch(url)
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


def recover(tokens, apply):
    if not tokens:
        return {'requested': 0, 'matched': 0, 'changed': 0, 'unresolved': []}
    s = PublicProducts()
    cid = s.get_company_id()
    if not s.supabase.table('companies').select('id').eq('id', cid).eq(
            'crawl_enabled', True).eq('app_visible', True).execute().data:
        raise RuntimeError('비활성 업체')
    rows = s._select_all('id,company_id,event_type,event_date,updated_at,verified,is_active,source_url,'
                         + ','.join(FIELDS), company_id=cid, verified=False, is_active=True,
                         gte=('event_date', datetime.now(timezone.utc).isoformat()))
    selected = targets(rows, tokens)
    return reconcile(s.supabase, selected, s.read_products(selected) if selected else [], apply)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--check-run', help='전체 가격 대조 실행 번호')
    args = parser.parse_args()
    os.umask(0o077)
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE/'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        # 설치 시점에 명시적으로 지정된 첫 대조만 사용한다. 이후는 정기 갱신 전용.
        initial = STATE/'first-check'
        if args.apply and not args.check_run and initial.exists():
            args.check_run = initial.read_text().strip()
        workflow = 'price-accuracy-recheck.yml' if args.check_run else WORKFLOW
        run_id = latest(workflow)
        if not run_id or (args.check_run and args.check_run != run_id):
            if args.apply and initial.exists() and args.check_run == initial.read_text().strip():
                initial.unlink()
            print('최근 실행 없음')
            return
        state = STATE / (workflow + '.json')
        if state.exists() and json.loads(state.read_text())['run'] == run_id:
            return
        tokens = pending(gh('run', 'view', run_id, '--log'))
        if args.apply and latest(workflow) != run_id:
            return
        if tokens and not os.getenv('SUPABASE_SERVICE_ROLE_KEY'):
            key = Path.home()/'.config/sodate/supabase-service-key-moit'
            os.environ['SUPABASE_URL'] = 'https://kmakdtcavtheaqobktlj.supabase.co'
            os.environ['SUPABASE_SERVICE_ROLE_KEY'] = key.read_text().strip()
        if tokens and os.environ.get('SUPABASE_URL', '').rstrip('/') != 'https://kmakdtcavtheaqobktlj.supabase.co':
            raise ValueError('운영 프로젝트 불일치')
        result = dict(run=run_id, at=datetime.now(KST).isoformat(), **recover(tokens, args.apply))
        print(json.dumps(result, ensure_ascii=False))
        if args.apply:
            temp = state.with_suffix('.tmp')
            temp.write_text(json.dumps(result, ensure_ascii=False))
            temp.replace(state)
            if initial.exists() and args.check_run == initial.read_text().strip():
                initial.unlink()


if __name__ == '__main__':
    main()
