from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

import watchdog


def check(status, reason, found=1, updated=1):
    now = datetime.now(timezone.utc)
    log = dict(company_id='vendor', events_found=found, events_new=0, events_updated=updated,
               status=status, error_message=reason, executed_at=now.isoformat())
    sb = MagicMock()
    sb.table().select().gte().order().limit().execute().data = [
        log, dict(log, status='success', executed_at=(now - timedelta(days=4)).isoformat())]
    issue, = watchdog._tag(watchdog.check_failing_crawls(sb, {'vendor': '업체'}), watchdog.URGENT_KIND)
    return issue


@pytest.mark.parametrize('status,reason,expected', [
    ('failed', '수집 0건 — 원본 페이지 시간 초과, 기존 일정 보존', '응답 시간 초과'),
    ('failed', 'Page.goto: Timeout 30000ms exceeded. secret', '응답 시간 초과'),
    ('failed', 'Apify HTTP 402 Payment Required — 사용량/결제 한도 확인 필요', 'Apify HTTP 402'),
    ('failed', "Client error '403 Forbidden' for url 'https://rotationmeeting.com/schedule'\nsecret",
     '일정 목록 요청 거부(HTTP 403)'),
    ('partial', 'Loco 원본 시각 미확인: idx=1(01-01/01-02), idx=3(01-01/01-02)', '01/01, 01/02'),
    ('partial', '일부 일정만 확인됨 — 1건 처리, 모집 중인 기존 3건 미확인; 기존 일정·이미지 보존 '
                '(이 중 프로필 일시·지역 일치 2건, 마감·가격 미확인)', '이 중 2건은 프로필 일시·지역만 일치'),
])
def test_source_note_keeps_urgent_status_and_original_repeat_key(status, reason, expected):
    issue = check(status, reason)
    assert issue['kind'] == watchdog.URGENT_KIND and issue['action'] == 'owner'
    assert expected in issue['msg'] and 'secret' not in issue['msg'] and '로그인 만료' not in issue['msg']
    original = check(status, 'other secret')
    if status == 'failed':
        original = dict(company='업체', msg='업체: 크롤이 계속 실패 중 — 마지막 성공이 4일 0시간 전. '
                        '그동안 이 업체 일정은 갱신되지 않고 그대로 노출됩니다(사이트 변경·로그인 만료 의심)')
    else:
        original.pop('fingerprint_msg', None)
    assert watchdog._fingerprint(issue) == watchdog._fingerprint(original)
    assert 'secret' not in original['msg']


def test_only_confirmed_dearmelo_conflict_reports_both_times_in_daily_digest():
    reason = '디어멜로 공개 정보 확인 필요 (부산 전포 하이엔드 12/26 15:00와 안내문 오후 4시 0분 불일치)'
    issue = check('partial', reason)
    assert issue['kind'] == watchdog.OPS_KIND
    assert '12/26 목록 15:00, 안내문 오후 4시 0분' in issue['msg']
    numbered = check('partial', reason.replace('하이엔드', '하이엔드 13기'))
    assert numbered == issue
    mixed = check('partial', reason + '; 상세 조회 실패 secret')
    assert mixed['kind'] == watchdog.URGENT_KIND and 'secret' not in mixed['msg']


@pytest.mark.parametrize('urgent,daily', [(True, True), (True, False), (False, True), (False, False)])
def test_watchdog_sends_only_unsuppressed_emails(monkeypatch, urgent, daily):
    monkeypatch.setattr(watchdog, 'get_supabase', MagicMock())
    for check in ('check_heartbeats', 'check_completeness', 'check_field_consistency',
                  'check_empty_crawls', 'check_data_drift', 'check_missing_image_types'):
        monkeypatch.setattr(watchdog, check, MagicMock(return_value=[]))
    expected = []
    for enabled, builder, title in [(urgent, 'build_urgent_message', '긴급'),
                                    (daily, 'build_ops_digest', '일간')]:
        result = (title, title + ' 본문') if enabled else (None, None)
        monkeypatch.setattr(watchdog, builder, MagicMock(return_value=result))
        if enabled:
            expected.append(result)
    monkeypatch.setenv('RESEND_API_KEY', 'test')
    monkeypatch.setenv('ALERT_EMAIL', 'watchdog@example.org')
    post = MagicMock(return_value=watchdog.httpx.Response(200, json={}))
    monkeypatch.setattr(watchdog.httpx, 'post', post)
    _, sent = watchdog.run()
    assert sent == bool(expected)
    assert post.call_count == len(expected)
    for request, (title, body) in zip(post.call_args_list, expected):
        assert request.args == ('https://api.resend.com/emails',)
        assert request.kwargs['json']['subject'] == title
        assert request.kwargs['json']['text'] == body
        assert request.kwargs['json']['to'] == ['watchdog@example.org']


def test_urgent_mail_uses_korean_date_across_utc_midnight(monkeypatch):
    clock = MagicMock(wraps=datetime)
    clock.now.return_value = datetime(2026, 12, 20, 23, 21, tzinfo=timezone.utc)
    monkeypatch.setattr(watchdog, 'datetime', clock)
    monkeypatch.setattr(watchdog, 'load_alert_state', lambda *_: {})
    monkeypatch.setattr(watchdog, 'record_alert', MagicMock())
    issue = dict(level='ERROR', action='owner', company='업체', msg='확인')
    _, body = watchdog.build_urgent_message(MagicMock(), [issue])
    assert body.splitlines()[0] == '소개팅모아 워치독 12/21 08:21 KST'


@pytest.mark.parametrize('changed', [0, 2])
def test_rotation_public_counts_confirmations_separately_and_preserves_alert(changed):
    reason = '너만길 공식 공개 상세 보완 46건, 기존 미확인 24건. 전체 목록 미확인'
    issue = check('partial', reason, 46, changed)
    assert '공식 상세 46건 확인' in issue['msg'] and '24건 미확인·보존' in issue['msg']
    assert f'신규·변경 {changed}건' in issue['msg'] and '전체 목록 미확인' in issue['msg']
    assert issue['kind'] == watchdog.URGENT_KIND
    assert watchdog._fingerprint(issue) == watchdog._fingerprint(check('partial', '', 46, changed))
    assert '46건 확인' not in check('partial', reason, 45, changed)['msg']


def test_failed_crawl_does_not_claim_no_partial_updates():
    message = check('failed', 'secret', found=0, updated=0)['msg']
    assert '최근 수집 실패' in message and '마지막 전체 수집 성공' in message
    assert '갱신되지 않고' not in message and 'secret' not in message


def test_only_matching_yeonsoop_venue_conflict_with_all_other_rows_checked_is_ops():
    note = '연숲 장소 불일치 보류 01/03 16:00 홍대/언주역'
    item = check('partial', note, 4, 4)
    assert item['kind']==watchdog.OPS_KIND and '01/03 16:00 홍대/언주역' in item['msg']
    assert check('partial', note, 4, 2)['kind']==watchdog.URGENT_KIND
    assert check('partial', note+'; Timeout', 4, 4)['kind']==watchdog.URGENT_KIND
    assert check('partial', note, 0, 0)['kind']==watchdog.URGENT_KIND
