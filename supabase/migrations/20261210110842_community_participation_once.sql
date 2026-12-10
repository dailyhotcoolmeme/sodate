-- Durable device participation: deleting a post must not revoke an earned completion.
create table public.community_participation (
  owner_token text primary key,
  first_post_id uuid not null,
  completed_at timestamptz not null default now()
);
alter table public.community_participation enable row level security;
revoke all on public.community_participation from public, anon, authenticated;
grant select, insert, update, delete on public.community_participation to service_role;

create function public.record_community_participation()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.community_participation(owner_token, first_post_id, completed_at)
    values (new.owner_token, new.id, new.created_at)
    on conflict (owner_token) do nothing;
  return new;
end;
$$;
revoke all on function public.record_community_participation() from public, anon, authenticated;
grant execute on function public.record_community_participation() to service_role;
create trigger board_post_records_participation
  after insert on public.board_posts for each row
  when (new.post_kind = 'post' and not new.is_notice)
  execute function public.record_community_participation();

insert into public.community_participation(owner_token, first_post_id, completed_at)
  select distinct on (owner_token) owner_token, id, created_at
  from public.board_posts where post_kind = 'post' and not is_notice
  order by owner_token, created_at, id
  on conflict (owner_token) do nothing;
comment on table public.community_participation is '기기별 최초 커뮤니티 글 등록 이력. 글 삭제 후에도 유지, 서버만 접근.';
