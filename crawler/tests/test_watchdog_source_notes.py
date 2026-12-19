from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

import watchdog


def check(status, reason):
    now = datetime.now(timezone.utc)
    log = dict(company_id='vendor', events_found=1, events_new=0, events_updated=1,
               status=status, error_message=reason, executed_at=now.isoformat())
    sb = MagicMock()
    sb.table().select().gte().order().limit().execute().data = [
        log, dict(log, status='success', executed_at=(now - timedelta(days=4)).isoformat())]
    issue, = watchdog._tag(watchdog.check_failing_crawls(sb, {'vendor': '업체'}), watchdog.URGENT_KIND)
    return issue


@pytest.mark.parametrize('status,reason,expected', [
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
    original.pop('fingerprint_msg', None)
    assert watchdog._fingerprint(issue) == watchdog._fingerprint(original)
    assert 'secret' not in original['msg']


def test_only_confirmed_dearmelo_conflict_reports_both_times_in_daily_digest():
    reason = '디어멜로 공개 정보 확인 필요 (부산 전포 하이엔드 12/26 15:00와 안내문 오후 4시 0분 불일치)'
    issue = check('partial', reason)
    assert issue['kind'] == watchdog.OPS_KIND
    assert '12/26 목록 15:00, 안내문 오후 4시 0분' in issue['msg']
    mixed = check('partial', reason + '; 상세 조회 실패 secret')
    assert mixed['kind'] == watchdog.URGENT_KIND and 'secret' not in mixed['msg']


@pytest.mark.parametrize('status,payload,expected', [
    (200, {'access_token': 'private-value'}, '인증 정상'),
    (400, {'error_code': 'KOE322', 'error_description': 'private-value'}, 'HTTP=400 code=KOE322'),
    (400, {'error_code': 'KOE322 private-value'}, 'code=unknown'),
])
def test_kakao_auth_only_never_sends_or_logs_tokens(monkeypatch, capsys, status, payload, expected):
    for name in ('KAKAO_REST_API_KEY', 'KAKAO_REFRESH_TOKEN', 'KAKAO_CLIENT_SECRET'):
        monkeypatch.setenv(name, 'private-value')
    post = MagicMock(return_value=watchdog.httpx.Response(status, json=payload))
    monkeypatch.setattr(watchdog.httpx, 'post', post)
    assert watchdog.check_kakao_auth() is (status == 200)
    assert post.call_count == 1 and post.call_args.args == ('https://kauth.kakao.com/oauth/token',)
    output = capsys.readouterr().out
    assert expected in output and 'private-value' not in output
