"""워치독 20분 주기를 가상 시각과 전송 대역으로 검증한다."""
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest
import watchdog as w


@pytest.fixture
def monitor(monkeypatch):
    class Clock(datetime):
        current = datetime(2026, 12, 23, 0, 20, tzinfo=timezone.utc)

        @classmethod
        def now(cls, tz=None):
            return cls.current.astimezone(tz)

    monkeypatch.setattr(w, 'datetime', Clock)
    state, sent, issues = {}, [], []
    sb = MagicMock()

    def read(fps):
        return MagicMock(execute=lambda: MagicMock(data=[state[f] for f in fps if f in state]))
    sb.table().select().in_.side_effect = lambda col, fps: read(fps)

    def write(row, **kwargs):
        fp = row['fingerprint']
        return MagicMock(execute=lambda: state.setdefault(fp, {}).update(row))
    sb.table().upsert.side_effect = write
    monkeypatch.setattr(w, 'get_supabase', lambda: sb)
    for name in ('check_heartbeats', 'check_completeness', 'check_field_consistency',
                 'check_data_drift', 'check_missing_image_types'):
        monkeypatch.setattr(w, name, lambda *a, **kw: [])
    monkeypatch.setattr(w, 'check_empty_crawls', lambda _: [dict(i) for i in issues])
    monkeypatch.setenv('RESEND_API_KEY', 'test')
    monkeypatch.setenv('ALERT_EMAIL', 'watch@example.org')

    def post(*args, **kw):
        sent.append(kw['json'])
        return w.httpx.Response(200)
    monkeypatch.setattr(w.httpx, 'post', post)
    return Clock, sb, state, sent, issues


def incident(name='로꼬', days=9):
    return dict(level='ERROR', company=name, msg=f'{name}: 일부 일정만 확인됨 {days}일 전',
                persisted_days=days)


def test_long_incident_one_alert_then_daily_with_ops_and_new_alert_is_separate(monitor):
    clock, _, _, sent, issues = monitor
    issues.append(incident())
    w.run()
    assert len(sent) == 1 and '긴급' in sent[0]['subject']
    issues.extend(dict(level='ERROR', kind='ops', msg=f'운영 과제 {n}') for n in range(15))
    for k in range(1, 73):
        clock.current += timedelta(minutes=20)
        issues[0] = incident(days=9+k//72)
        if k == 18:
            issues.append(incident('연숲', 1))
        w.run()
    assert [m['subject'][0] for m in sent] == ['🚨', '📋', '🚨']
    assert '로꼬' in sent[1]['text'] and '외 3건 더' in sent[1]['text']
    assert '연숲' in sent[2]['text'] and '로꼬' not in sent[2]['text']
    assert all('방치' not in str(m) for m in sent)


def test_daily_still_reports_unresolved_when_no_ops_and_stops_after_recovery(monitor):
    clock, _, state, sent, issues = monitor
    issues.append(incident())
    state[w._fingerprint(issues[0])] = dict(fingerprint=w._fingerprint(issues[0]),
        last_sent_at=(clock.current-timedelta(hours=4)).isoformat(),last_seen_at=clock.current.isoformat())
    for _ in range(73):
        w.run()
        clock.current += timedelta(minutes=20)
    assert len(sent) == 2 and all(m['subject'].startswith('📋') for m in sent)
    issues.clear()
    clock.current += timedelta(days=2)
    assert not w.run()[1]


def test_partial_and_failed_switches_escalate_once_until_real_recovery(monitor):
    clock, sb, _, sent, issues = monitor
    ok = clock.current - timedelta(days=9)
    for status in ('partial', 'failed', 'partial', 'failed', 'partial'):
        log = dict(company_id='c', status=status, events_found=3, events_updated=3,
                   events_new=0, executed_at=clock.current.isoformat())
        sb.table().select().gte().order().limit().execute().data = [
            log, dict(log, status='success', executed_at=ok.isoformat())]
        issues[:] = w.check_failing_crawls(sb, {'c': '너만길'})
        w.run()
        clock.current += timedelta(hours=12)
    assert len([m for m in sent if m['subject'].startswith('🚨')]) == 2
    clock.current += timedelta(hours=2)
    # 같은 장애가 반복 표시되더라도 실제 성공 후 재발은 다시 알린다.
    sb.table().select().gte().order().limit().execute().data = [
        dict(log, status='failed', executed_at=clock.current.isoformat()),
        dict(log, status='success', executed_at=(clock.current-timedelta(hours=25)).isoformat())]
    issues[:] = w.check_failing_crawls(sb, {'c': '너만길'})
    w.run()
    assert sum(m['subject'].startswith('🚨') for m in sent) == 3


@pytest.mark.parametrize('status', [429, 500])
def test_delivery_failure_does_not_hide_next_attempt(monitor, monkeypatch, status):
    clock, _, state, sent, issues = monitor
    issues.extend([incident(), dict(level='ERROR', kind='ops', msg='가격')])
    with monkeypatch.context() as patch:
        patch.setattr(w.httpx, 'post', lambda *a, **kw: w.httpx.Response(status))
        assert w.run() == (2, False)
        assert all(not r.get('last_sent_at') for r in state.values())
    clock.current += timedelta(minutes=20)
    assert w.run() == (2, True)
    assert len(sent) == 2
    assert w.run() == (2, False)


def test_auto_restart_loop_alerts_once(monitor):
    clock, _, _, sent, issues = monitor
    issues.append(dict(level='ERROR', msg='일정 자동 재발화함'))
    for _ in range(6):
        w.run()
        clock.current += timedelta(minutes=20)
    assert len([m for m in sent if m['subject'].startswith('⚠️')]) == 1


def test_old_failure_is_not_new_when_success_leaves_query_window(monitor):
    clock, sb, _, sent, issues = monitor
    failed = dict(company_id='c', status='failed', events_found=0, events_new=0, events_updated=0,
                  executed_at=clock.current.isoformat())
    ok = dict(failed, status='success', events_found=4, events_updated=4,
              executed_at=(clock.current - timedelta(days=13)).isoformat())
    for logs in ([failed, ok], [failed], [failed]):
        sb.table().select().gte().order().limit().execute().data = logs
        issues[:] = w.check_failing_crawls(sb, {'c': '로꼬'})
        w.run()
        clock.current += timedelta(hours=12)
    assert sum(m['subject'].startswith('🚨') for m in sent) == 1


def test_recovery_rearms_heartbeat_within_same_day_and_distinct_failures(monitor):
    clock, _, _, sent, issues = monitor
    issues.append(dict(level='ERROR', msg='워크플로 실행 실패',
                       last_success_at=(clock.current - timedelta(hours=1)).isoformat()))
    w.run()
    clock.current += timedelta(minutes=20)
    w.run()
    issues[0]['last_success_at'] = clock.current.isoformat()
    clock.current += timedelta(hours=1)
    w.run()
    assert sum(m['subject'].startswith('🚨') for m in sent) == 2


@pytest.mark.parametrize('total, extra', [(5, 0), (6, 1), (53, 48)])
def test_image_type_summary_counts_only_groups_not_already_shown(monkeypatch, total, extra):
    sb = MagicMock()
    query = sb.table.return_value.select.return_value
    query.execute.return_value.data = [{'id': 'company', 'name': '업체'}]
    query.eq.return_value.execute.return_value.data = []
    events = query.eq.return_value.eq.return_value.gte.return_value.limit.return_value
    events.execute.return_value.data = [{'title': '행사', 'source_url': 'test'}]
    groups = [dict(keyword=f'그룹{i}', rep='행사', rows=[{}] * w.MISSING_TYPE_MIN_EVENTS)
              for i in range(total)]
    monkeypatch.setattr(w, 'suggest_groups', lambda rows: groups)
    issues = w.check_missing_image_types(sb)
    assert len(issues) == 5 + bool(extra)
    assert all(i.get('company') == '업체' for i in issues[:5])
    if extra:
        assert f'세트가 {extra}개 더' in issues[-1]['msg']
