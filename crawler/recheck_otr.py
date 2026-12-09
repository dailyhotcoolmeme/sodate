"""공식 신청사이트 전환 복구. 기존 행·이미지를 삭제하지 않고 공통 저장 경로 검증."""
from dotenv import load_dotenv
load_dotenv()

from scrapers.otr_lounge import OtrLoungeScraper


def main():
    scraper = OtrLoungeScraper()
    scraper.cleanup_skip_reason = '오프더레코드 원본 전환 검증: 기존 행·이미지 보존'
    save = scraper.save_events

    def guarded_save(events):
        cid = scraper.get_company_id()
        before = scraper._select_all('*', company_id=cid)
        confirmed = {e.source_url for e in events}
        result = save(events)
        after = {r['id']:r for r in scraper._select_all('*', company_id=cid)}
        for row in before:
            assert row['id'] in after, '기존 행 삭제'
            if row.get('verified') or row['source_url'] not in confirmed:
                assert after[row['id']] == row, 'verified/미확인 기존 행 변경'
        assert result['deleted'] == 0
        print('OTR_PRESERVATION', len(before), 'existing IDs preserved; deleted=0')
        return result

    scraper.save_events = guarded_save
    result = scraper.run()
    print('OTR_SAVE_RESULT', result)
    if result['status'] != 'success':
        raise SystemExit(1)


if __name__ == '__main__':
    main()
