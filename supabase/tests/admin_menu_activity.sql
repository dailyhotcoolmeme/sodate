-- Run with the database owner. Read-only assertions for all four menus.
do $tests$
declare
 d jsonb:=public.admin_device_stats();
 a timestamptz := date_trunc('day',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
 v jsonb:=public.admin_analytics_range(a,a+interval '1 day');
 m jsonb;
 t text;
 n int;
 k integer;
begin
 if d->'today' is distinct from v->'devices' or (d->>'today')::int is distinct from
   coalesce((select visitors::int from admin_visitor_stats(a,a+interval '1 day','all',30)),0) then
   raise exception 'today devices'; end if;
 if jsonb_array_length(d->'daily_trend')<>14 or
    (d->'daily_trend'->13->>'event_view')::int <> coalesce((v->'counts'->>'event_view')::int,0) then
   raise exception 'daily trend'; end if;
 foreach t in array array['dating','board','socialing','honsul'] loop
   foreach k in array array[0,7,30,90] loop
    m:=public.admin_menu_stats(t,k)->'behavior';
    if (m->>'menu_views')::int <> (select coalesce(sum((r->>'views')::int),0) from jsonb_array_elements(m->'daily') r) then
     raise exception 'daily inconsistency';end if;
    select count(*) into n from analytics_events x left join events e on e.id=x.event_id
     where x.created_at >= a-make_interval(days=>greatest(k-1,0)) and
     ((x.event_type='outlink_click' and x.menu=t) or
      (x.event_type='event_apply_click' and x.menu is null and x.app_version is null and e.event_type=t and t in ('socialing','dating')));
    if (m->>'outlinks')::int is distinct from n then raise exception 'click mismatch';end if;
    select count(*) into n from analytics_events x left join events e on e.id=x.event_id
     where x.created_at >= a-make_interval(days=>greatest(k-1,0)) and
     ((x.event_type='item_view' and x.menu=t) or
      (x.event_type='event_view' and x.menu is null and x.app_version is null and e.event_type=t and t in ('socialing','dating')));
    if (m->>'item_views')::int is distinct from n then raise exception 'detail mismatch';end if;
   end loop;
 end loop;
 if exists(select 1 from pg_proc where proname in ('admin_menu_stats','admin_device_stats','admin_analytics_range') and
 (has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute') or not has_function_privilege('service_role',oid,'execute'))) then raise exception 'grants';end if;
end $tests$;
