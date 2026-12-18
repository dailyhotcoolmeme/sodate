from pathlib import Path

from bs4 import BeautifulSoup
import pytest

from scrapers.twoyeonsi import TwoYeonsiScraper


@pytest.mark.parametrize('source,expected', [
    ('https://www.2yeonsi.com/_files/brand.jpg', ['https://www.2yeonsi.com/_files/brand.jpg']),
    ('/_files/brand.jpg', ['https://2yeonsi.com/_files/brand.jpg']),
    ('  https://2yeonsi.com/_files/brand.png  ', ['https://2yeonsi.com/_files/brand.png']),
    ('https://another-company.example/_files/brand.jpg', []),
    ('http://2yeonsi.com/_files/brand.jpg', []),
    ('https://2yeonsi.com.evil.example/_files/brand.jpg', []),
    ('https://2yeonsi.com@evil.example/_files/brand.jpg', []),
    ('https://2yeonsi.com/other/brand.jpg', []),
    ('', []),
])
def test_uses_only_the_official_representative_image(source, expected):
    soup = BeautifulSoup(f'<meta property="og:image" content="{source}">', 'html.parser')
    assert TwoYeonsiScraper._official_thumbnail(soup) == expected


def test_missing_representative_image_is_not_replaced_by_another_photo():
    soup = BeautifulSoup('<img src="https://2yeonsi.com/_files/other-session.jpg">', 'html.parser')
    assert TwoYeonsiScraper._official_thumbnail(soup) == []


def test_targeted_workflow_skips_other_crawlers_and_followup_notifications():
    source = (Path(__file__).resolve().parents[2] / '.github/workflows/crawl.yml').read_text()
    for name in ['crawl', 'post', 'yeonsoop_replay', 'otr_recheck', 'lovecasting_recheck', 'unibridge_recheck', 'loco_recheck']:
        block = source.split(f'\n  {name}:\n', 1)[1]
        condition = next(line for line in block.splitlines() if line.strip().startswith('if:'))
        assert 'inputs.twoyeonsi_recheck != true' in condition
    block = source.split('\n  twoyeonsi_recheck:\n', 1)[1]
    assert 'inputs.twoyeonsi_recheck == true' in block.splitlines()[0]
    assert 'self.cleanup_skip_reason =' in block
    assert 'events = super().scrape()' in block
    assert 'PreservingRecheck().run()' in block
    assert 'APIFY_TOKEN' not in block
    assert 'R2_ACCESS_KEY_ID' in block
