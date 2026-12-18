-- 연애운 기능 종료: 기존 기록과 일반 이용 분석은 보존하고 신규 공개 입력만 막는다.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'analytics_events' and policyname = 'analytics_reject_retired_fortune') then
create policy analytics_reject_retired_fortune
  on public.analytics_events
  as restrictive
  for insert
  to anon, authenticated
  with check (event_type <> 'fortune_view');
  end if;
end $$;
