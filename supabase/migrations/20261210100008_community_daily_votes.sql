-- Anonymous daily participation votes. Only the board Edge Function can read/write.
create table public.community_daily_votes (
  owner_token text not null,
  participation_day date not null,
  question_key text not null,
  option_id text not null,
  created_at timestamptz not null default now(),
  primary key (owner_token, participation_day)
);
alter table public.community_daily_votes enable row level security;
revoke all on public.community_daily_votes from public, anon, authenticated;
grant select, insert, update, delete on public.community_daily_votes to service_role;
comment on table public.community_daily_votes is '기기 시크릿의 해시별 하루 참여 투표. 앱 직접 접근 금지, board 서버만 저장.';

-- Latest real post per device, including removed posts so earned first participation persists.
create index board_posts_participation_owner_idx on public.board_posts (owner_token, created_at desc)
  where post_kind = 'post' and is_notice = false;
