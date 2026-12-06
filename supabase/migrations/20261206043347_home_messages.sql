-- Reuse board moderation and admin tooling without exposing home messages in the old board.
alter table public.board_posts add column if not exists post_kind text not null default 'post'
  check (post_kind in ('post', 'home_message'));
create index if not exists board_home_messages_created_idx
  on public.board_posts (created_at desc, id desc) where post_kind = 'home_message' and is_active;
drop policy if exists board_posts_read on public.board_posts;
create policy board_posts_read on public.board_posts for select to anon, authenticated
  using (is_active and post_kind = 'post');
-- Home message reads/writes use the existing board server, not anonymous table access.
