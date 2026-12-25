"""운영 메일은 수집 대상 DB 명단 전체를 쓰고 실제 공개 항목만 평가한다."""
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest

import watchdog
from price_accuracy_check import check_completeness
from scrapers.new_vendors import NEW_VENDOR_BY_SLUG, NEW_VENDOR_SCRAPERS


def companies(*slugs):
    return [dict(id=i, name=f'업체{i}', slug=slug, crawl_enabled=slug != 'off')
            for i, slug in enumerate(slugs)]


def test_dynamic_coverage_with_hidden_fields_and_disabled_vendor():
    sb = MagicMock()
    sb.table().select().order().execute().data = companies('mora', 'rotationmeeting', 'future', 'off')
    price_only = dict(price_male=30000, price_female=25000, age_male=None, age_female=None)
    age_only = dict(price_male=None, price_female=None, age_male='20~29', age_female='20~29')
    coverage = []
    with patch('price_accuracy_check.select_all',
               side_effect=[[price_only]*5, [age_only]*7, [price_only]*3]) as read:
        issues = check_completeness(sb, coverage=coverage)
    assert read.call_count == 3
    assert [i['company'] for i in issues] == ['future']
    assert coverage == [('업체0', 5, '나이 비공개'), ('업체1', 7, '가격 비공개'), ('업체2', 3, '')]


@pytest.mark.parametrize('slug,field', [('mora', '가격'), ('rotationmeeting', '나이'), ('finance-lounge', '나이')])
def test_missing_public_data_and_zero_are_still_reported(slug, field):
    sb = MagicMock()
    sb.table().select().order().execute().data = companies(slug)
    empty = dict(price_male=None, price_female=None, age_male=None, age_female=None)
    with patch('price_accuracy_check.select_all', side_effect=[[empty]*6, []]):
        assert f'완성도({field}) 0/6' in check_completeness(sb)[0]['msg']
        assert '미래 이벤트 0건' in check_completeness(sb)[0]['msg']


@pytest.mark.parametrize('slug', ['rotationmeeting', 'finance-lounge'])
def test_price_exemption_preserves_other_drift_checks(slug):
    sb = MagicMock()
    sb.table().select().execute().data = companies(slug, 'other')
    sb.table().select().gte().range().execute().data = [
        dict(company_id=cid, is_closed=True, price_male=None, price_female=None)
        for cid in (0, 1) for _ in range(8)]
    sb.table().select().order().limit().execute().data = []
    messages = [i['msg'] for i in watchdog.check_data_drift(sb)]
    assert len(messages) == 3
    assert sum('마감' in msg for msg in messages) == 2
    assert [msg.split(':')[0] for msg in messages if '전부 가격 없음' in msg] == ['업체1']


def test_digest_shows_all_companies_but_does_not_trigger_extra_mail():
    sb = MagicMock()
    coverage = [(f'업체{i}', 1, '') for i in range(25)]
    issues = [dict(level='ERROR', kind='ops', msg='결측')] * 15
    with patch.object(watchdog, 'record_alert'), patch.object(watchdog, 'load_alert_state', return_value={}) as state:
        assert watchdog.build_ops_digest(sb, [], coverage=coverage) == (None, None)
        subject, body = watchdog.build_ops_digest(sb, issues, coverage=coverage)
        assert '15건' in subject and '수집 대상 25곳' in body
        assert '업체24 1건' in body and '외 3건 더' in body
        state.return_value = {watchdog.OPS_DIGEST_FINGERPRINT: {'last_sent_at': datetime.now(timezone.utc).isoformat()}}
        assert watchdog.build_ops_digest(sb, issues, coverage=coverage) == (None, None)


def test_one_registration_per_source():
    from main import GROUPS, SCRAPERS, _in_group
    from refresh_soldout import _nonimweb_scrapers
    assert len(NEW_VENDOR_SCRAPERS) == len(NEW_VENDOR_BY_SLUG)
    for slug, cls in NEW_VENDOR_BY_SLUG.items():
        assert SCRAPERS.count(cls) == 1
        assert _nonimweb_scrapers()[slug] is cls
        assert [g for g in [*GROUPS, 'rest'] if _in_group(slug, g)] == ['new-vendors']


def test_public_gender_gap_is_not_hidden_by_private_field():
    sb = MagicMock()
    sb.table().select().order().execute().data = companies('mora')
    row = dict(price_male=30000, price_female=None, age_male=None, age_female=None)
    with patch('price_accuracy_check.select_all', return_value=[row]*6):
        assert '완성도(가격) 0/6' in check_completeness(sb)[0]['msg']


def test_recheck_does_not_run_disabled_or_unregistered_sources():
    import recheck_new_vendors as recheck
    sb = MagicMock()
    sb.table().select().execute().data = companies('on', 'off')
    active, disabled = MagicMock(), MagicMock()
    active.return_value.company_slug = 'on'
    active.return_value.run.return_value = dict(status='success')
    with patch.object(recheck, 'get_supabase', return_value=sb), patch.object(
            recheck, 'NEW_VENDOR_BY_SLUG', {'on': active, 'off': disabled, 'other': disabled}):
        assert recheck.main() == 0
    active.return_value.run.assert_called_once()
    disabled.assert_not_called()


def test_finance_regular_base_fee_is_not_a_per_session_price():
    sb = MagicMock()
    sb.table().select().order().execute().data = companies('finance-lounge')
    row = dict(price_male=None, price_female=None, age_male='29~35', age_female='26~32')
    coverage = []
    with patch('price_accuracy_check.select_all', side_effect=[[row]*11, [dict(row, age_male=None)]*11]):
        assert not check_completeness(sb, coverage=coverage)
        assert '회차별 가격 미공개' in coverage[0][2]
        assert '완성도(나이)' in check_completeness(sb)[0]['msg']


@pytest.mark.parametrize('slug', ['munto', 'trevari', 'donghaeng'])
def test_socialing_unlisted_age_is_not_a_failure_but_prices_still_count(slug):
    sb = MagicMock()
    sb.table().select().order().execute().data = companies(slug)
    row = dict(event_type='socialing', title='독서 모임', price_male=10000,
               price_female=10000, age_male=None, age_female=None)
    with patch('price_accuracy_check.select_all', return_value=[row] * 10):
        assert not check_completeness(sb)
        row.update(price_male=None, price_female=None)
        assert '가격' in check_completeness(sb)[0]['msg']


@pytest.mark.parametrize('slug', ['munto', 'donghaeng'])
def test_required_age_is_checked_separately_even_if_most_events_need_none(slug):
    sb = MagicMock()
    sb.table().select().order().execute().data = companies(slug)
    row = dict(event_type='socialing', title='독서 모임', price_male=20000,
               price_female=20000, age_male=None, age_female=None)
    target = dict(row, event_type='dating') if slug == 'munto' else dict(row, title='독서 모임 (25-35세)')
    coverage = []
    with patch('price_accuracy_check.select_all', return_value=[row] * 98 + [target] * 4):
        issues = check_completeness(sb, coverage=coverage)
        assert coverage[0][1] == 102
        assert '나이' in issues[0]['msg'] and '0/4' in issues[0]['msg']
        target.update(age_male='25~35', age_female='25~35')
        assert not check_completeness(sb)
