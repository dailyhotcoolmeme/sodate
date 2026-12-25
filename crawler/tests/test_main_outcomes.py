from unittest.mock import MagicMock

import pytest

import main


@pytest.mark.parametrize("results,code", [
    ([dict(status='partial', new=41, updated=658, failed=0)], 0),
    ([dict(status='partial', new=0, updated=0)], 1),
    ([dict(status='partial', new=0, updated=5, failed=1)], 1),
    ([dict(status='failed', new=41, updated=658)], 1),
    ([dict(status='partial', updated=1), dict(status='failed')], 1),
    ([dict(status='success'), dict(status='partial', updated=1)], 0),
    ([], 0),
])
def test_group_outcomes(monkeypatch, results, code):
    scrapers = []
    for result in results:
        scraper = MagicMock()
        scraper.company_slug = 'frip'
        scraper.run.return_value = result
        scrapers.append(lambda scraper=scraper: scraper)
    logger = MagicMock()
    monkeypatch.setattr(main, 'logger', logger)
    monkeypatch.setattr(main, 'SCRAPERS', scrapers)
    monkeypatch.setattr(main, 'get_disabled_slugs', set)
    assert main.run_all('frip') == code
    if any(r['status'] == 'partial' for r in results):
        assert any('frip' in str(call) and '부분 수집' in str(call)
                   for call in logger.warning.call_args_list)


def test_missing_frip_options_keep_cleanup_disabled_and_report_the_session():
    scraper = object.__new__(main.FripScraper)
    scraper.logger = MagicMock()
    client = MagicMock()
    client.post.return_value.json.return_value = {'data': {'product': {'selectItems': []}}}
    assert scraper._fetch_select_items('123', '456', client) == []
    assert scraper.collection_complete is False
    assert scraper.cleanup_skip_reason == scraper.partial_reason
    scraper.logger.warning.assert_called_once_with('프립 상품 123 회차 456 옵션 미확인')
