"""신규 공식 업체만 정규 저장 경로로 재확인. 다른 업체·유료 API 호출 없음."""
import json
from dotenv import load_dotenv

load_dotenv()

from scrapers.new_vendors import NEW_VENDOR_BY_SLUG
from utils.supabase_client import get_supabase


def main():
    results = {}
    companies = get_supabase().table('companies').select('slug,crawl_enabled').execute().data
    enabled = {c['slug'] for c in companies if c['crawl_enabled']}
    for slug, scraper_class in NEW_VENDOR_BY_SLUG.items():
        if slug not in enabled:
            print(f'[{slug}] 수집 대상 아님 — 건너뜀')
            continue
        scraper = scraper_class()
        results[scraper.company_slug] = scraper.run()
    print(json.dumps(results, ensure_ascii=False))
    return int(any(r['status'] != 'success' or r.get('failed') for r in results.values()))


if __name__ == '__main__':
    raise SystemExit(main())
