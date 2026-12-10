"""동행클럽 공통 수집/저장 경로 검증. 기존 일정·이미지·verified 행 보존."""
from dotenv import load_dotenv
load_dotenv()

from scrapers.donghaeng import DonghaengScraper


def main():
    scraper=DonghaengScraper()
    scraper.cleanup_skip_reason='부분 수집 보호 검증: 기존 일정·이미지 보존'
    save=scraper.save_events

    def guarded_save(events):
        cid=scraper.get_company_id()
        before=scraper._select_all('*',company_id=cid)
        confirmed={e.source_url for e in events}
        result=save(events)
        after={r['id']:r for r in scraper._select_all('*',company_id=cid)}
        for row in before:
            assert row['id'] in after, '기존 일정 삭제'
            if row.get('verified') or row['source_url'] not in confirmed:
                assert row==after[row['id']], 'verified/미확인 기존 행 변경'
        assert result['deleted']==0
        print('DONGHAENG_PRESERVATION',len(before),'IDs preserved; deleted=0')
        return result

    scraper.save_events=guarded_save
    result=scraper.run()
    print('DONGHAENG_RESULT',result)
    if result['status'] != 'success':
        raise SystemExit(1)


if __name__=='__main__':
    main()
