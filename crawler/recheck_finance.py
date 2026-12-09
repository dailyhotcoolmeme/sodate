"""파이낸스라운지 공통 수집/저장 경로 재검증. 미확인·verified 행 보존."""
from dotenv import load_dotenv
load_dotenv()

from scrapers.finance_lounge import FinanceLoungeScraper


def main():
    scraper=FinanceLoungeScraper()
    scraper.cleanup_skip_reason='명단 이미지 복구 검증: 기존 행·이미지 보존'
    save=scraper.save_events
    rehost=scraper._rehost_image
    images=[]

    def checked_image(*args):
        url=rehost(*args)
        images.append(url)
        return url

    def checked_save(events):
        before=scraper._select_all('*',company_id=scraper.get_company_id())
        urls={e.source_url for e in events}
        result=save(events)
        after={r['id']:r for r in scraper._select_all('*',company_id=scraper.get_company_id())}
        for row in before:
            assert row['id'] in after, '기존 행 삭제'
            if row.get('verified') or row['source_url'] not in urls:
                assert row == after[row['id']], 'verified/미확인 행 변경'
        assert result['deleted']==0
        print('FINANCE_PRESERVATION',len(before),'IDs preserved; deleted=0')
        return result

    scraper._rehost_image=checked_image
    scraper.save_events=checked_save
    result=scraper.run()
    print('FINANCE_RESULT',result,'images',len(images),'failed_images',images.count(None))
    if result['status'] != 'success' or not images or any(url is None for url in images):
        raise SystemExit(1)


if __name__=='__main__':
    main()
