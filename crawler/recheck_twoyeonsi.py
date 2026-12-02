"""공식 원본을 재수집하고 verified/미확인 행 보존 및 가격 저장을 대조한다."""
from scrapers.twoyeonsi import TwoYeonsiScraper
import time


def main():
    started = time.monotonic()
    scraper = TwoYeonsiScraper()
    company_id = scraper.get_company_id()
    before = scraper._select_all('*', company_id=company_id)
    events = scraper.scrape()
    assert events and all(e.price_male is not None and e.price_female is not None for e in events), '원본 가격 검증 미완료'
    # 진단 실행에서는 정기 경로와 같은 저장 함수를 쓰되 기존 행 정리는 전부 금지한다.
    scraper.cleanup_skip_reason = '원본 대조 전용 — 기존 일정 정리 금지'
    result = scraper.save_events(events)
    hidden = 0
    for row in before:
        if row.get('verified') or not row.get('is_active') or row['source_url'] not in scraper.excluded_source_urls:
            continue
        scraper.supabase.table('events').update({'is_active': False}).eq('id', row['id']).eq('company_id', company_id).eq('verified', False).eq('source_url', row['source_url']).eq('event_date', row['event_date']).eq('is_active', True).execute()
        hidden += 1
    after = {r['id']: r for r in scraper._select_all('*', company_id=company_id)}
    confirmed = {e.source_url: e for e in events}
    for row in before:
        assert row['id'] in after, '기존 일정 삭제됨'
        current = after[row['id']]
        if row.get('verified') or row['source_url'] not in confirmed and row['source_url'] not in scraper.excluded_source_urls:
            assert current == row, '보호 행이 변경됨'
        if not row.get('verified') and row['source_url'] in confirmed:
            event = confirmed[row['source_url']]
            assert (current['price_male'], current['price_female']) == (event.price_male, event.price_female)
        if not row.get('verified') and row['source_url'] in scraper.excluded_source_urls:
            assert current['is_active'] is False
    assert result['failed'] == 0
    # 실제 재수집/저장/보호 대조가 끝난 결과만 새 이력으로 남긴다. 과거 이력은 수정하지 않는다.
    scraper.log_result(status='partial' if scraper.partial_reason else 'success',
                       events_found=len(events), new=result['new'], updated=result['updated'],
                       error=scraper.partial_reason, duration_ms=int((time.monotonic()-started)*1000))
    print('SOURCE_CONFIRMED', len(events), 'HIDDEN', hidden, 'DELETED', result['deleted'], 'PRESERVATION_OK', result)


if __name__ == '__main__':
    main()
