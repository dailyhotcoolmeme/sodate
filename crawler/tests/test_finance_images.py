from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from scrapers.finance_lounge import FinanceLoungeScraper


def scraper():
    s=FinanceLoungeScraper.__new__(FinanceLoungeScraper)
    s.logger=MagicMock()
    return s


def test_changed_source_bytes_get_new_url_and_identical_bytes_reuse_existing_object():
    s=scraper(); uploaded=[]
    def upload(key, data, **kwargs):
        uploaded.append((key,data))
        return 'https://sodate-admin.pages.dev/media/'+key
    with patch('scrapers.finance_lounge.httpx.get',side_effect=[
            MagicMock(content=b'old-source'),MagicMock(content=b'new-source'),
            MagicMock(content=b'new-source')]), \
         patch('scrapers.finance_lounge.object_exists',side_effect=[False,False,True]), \
         patch('scrapers.finance_lounge.upload_bytes',side_effect=upload):
        a=s._rehost_image('https://app.notion.com/image/one',12,13,14,0,'영등포구청')
        b=s._rehost_image('https://app.notion.com/image/one',12,13,14,0,'영등포구청')
        c=s._rehost_image('https://app.notion.com/image/one',12,13,14,0,'영등포구청')
    assert a != b and b == c
    assert len(uploaded)==2


def test_image_failure_does_not_supply_a_replacement_url():
    with patch('scrapers.finance_lounge.httpx.get',side_effect=ValueError('source unavailable')), \
         patch('scrapers.finance_lounge.upload_bytes') as put:
        assert scraper()._rehost_image('invalid',12,13,14,0,'영등포구청') is None
    put.assert_not_called()


def test_unresolved_images_do_not_drop_confirmed_schedule_blocks():
    s=scraper()
    with patch('scrapers.finance_lounge.sync_playwright') as playwright:
        browser=playwright.return_value.__enter__.return_value.chromium.launch.return_value
        page=browser.new_context.return_value.new_page.return_value
        page.wait_for_function.side_effect=TimeoutError('image still loading')
        page.eval_on_selector_all.return_value=[dict(text='12.13 영등포구청 14시',has_img=False,img_src=None)]
        assert s._fetch_blocks()[0]['text']=='12.13 영등포구청 14시'
    browser.close.assert_called_once()
