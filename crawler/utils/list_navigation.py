"""아임웹 일정 목록의 읽기 전용 페이지 이동에만 사용한다."""
from playwright.sync_api import TimeoutError as PlaywrightTimeout


def open_listing(page, url, *, timeout, logger):
    """부가 이미지 로딩은 기다리지 않고, 본문 로딩 시간 초과만 한 번 재시도한다."""
    try:
        return page.goto(url, wait_until='domcontentloaded', timeout=timeout)
    except PlaywrightTimeout:
        logger.warning('목록 로딩 시간 초과 — 한 번만 다시 확인')
        page.wait_for_timeout(2000)
        return page.goto(url, wait_until='domcontentloaded', timeout=max(timeout, 45000))
