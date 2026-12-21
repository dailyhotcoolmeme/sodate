"""전체 목록·일정과 공개 가격 대조. 쓰기, 외부 OCR 및 알림 없이 정기 수집 경로를 사용한다."""
from datetime import datetime, timezone

from scrapers.modparty import ModpartyScraper
from utils.date_filter import KST
from refresh_soldout import _report_modparty_pending


class PriceProbe(ModpartyScraper):
    def _fetch_age(self, img_url):
        # 가격 검증에는 외부 이미지 판독이 필요 없다.
        return None


def compare(scraper):
    events = scraper.scrape()
    rows = scraper._select_all(
        'source_url,event_date,price_male,price_female,price_detail,is_closed', company_id=scraper.get_company_id(),
        is_active=True, verified=False, gte=('event_date', datetime.now(timezone.utc).isoformat()))
    source = {e.source_url: e for e in events}
    _report_modparty_pending(
        [dict(id=row['source_url'], source_url=row['source_url']) for row in rows], set(source))
    matched = different = missing = 0
    for row in rows:
        event = source.get(row['source_url'])
        if event is None:
            missing += 1
            print('원본 또는 옵션 미확인', row['event_date'])
            continue
        dt = event.event_date
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=KST)
        if (dt == datetime.fromisoformat(row['event_date'].replace('Z', '+00:00'))
                and (event.price_male, event.price_female) == (row['price_male'], row['price_female'])
                and event.price_detail == row['price_detail']
                and event.is_closed == row['is_closed']):
            matched += 1
        else:
            different += 1
            print('일시·가격표·마감 중 불일치', row['event_date'])
    print(f'모드파티 전체 원본 확인 {len(source)}건, 미검증 공개 대상 {len(rows)}건, '
          f'일치 {matched}건, 불일치 {different}건, 미확인 {missing}건')
    print(scraper.partial_reason or '수집 종료', 'DB 미변경')
    return bool(matched and not different and not missing and not scraper.partial_reason
                and len(source) == len(events))


if __name__ == '__main__':
    raise SystemExit(0 if compare(PriceProbe()) else 1)
