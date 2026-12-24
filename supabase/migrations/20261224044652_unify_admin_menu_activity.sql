-- 관리자용 집계만 교체. 원본 이벤트와 기존 실행 권한은 유지한다.
CREATE OR REPLACE FUNCTION public.admin_menu_stats(p_menu text, p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  -- p_days = 0 은 '오늘'이다. 지난 24시간이 아니라 **한국시간 자정부터** 지금까지 —
  -- 오너가 보는 '오늘 하루'는 달력 하루이지 24시간 창이 아니다(2026-09-03).
  v_since timestamptz := case
    when p_days <= 0 then date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
    else ((now() at time zone 'Asia/Seoul')::date - (p_days - 1))::timestamp at time zone 'Asia/Seoul'
  end;
  v_behavior jsonb;
  v_content  jsonb;
begin
  -- ── ① 사용자 행동(계측) ──────────────────────────────────────────────────
  -- 메뉴 태그가 있는 앱은 menu_view/item_view/outlink_click을 별도로 보내므로
  -- 태그가 없는 이전 앱의 원본만 보완한다. 모르는 일정은 어느 탭에도 할당하지 않는다.
  with activity as (
    select a.device_id, a.created_at, a.menu, a.event_type, a.properties
    from public.analytics_events a
    where a.created_at >= v_since and a.menu = p_menu
      and a.event_type in ('menu_view','item_view','outlink_click','search','filter_apply')
    union all
    select a.device_id, a.created_at, 'dating', 'menu_view', a.properties
    from public.analytics_events a
    where p_menu = 'dating' and a.created_at >= v_since
      and a.menu is null and a.app_version is null and a.event_type = 'screen_view'
      and a.properties->>'screen_name' = 'home'
    union all
    select a.device_id, a.created_at, p_menu,
           case a.event_type when 'event_view' then 'item_view' else 'outlink_click' end,
           jsonb_build_object('title', e.title)
    from public.analytics_events a
    join public.events e on e.id = a.event_id and e.event_type = p_menu
    where p_menu in ('dating','socialing') and a.created_at >= v_since
      and a.menu is null and a.app_version is null
      and a.event_type in ('event_view','event_apply_click')
  )
  select jsonb_build_object(
    'menu_view_devices', count(distinct nullif(device_id, 'unknown')) filter (where event_type = 'menu_view'),
    'menu_views',        count(*)                  filter (where event_type = 'menu_view'),
    'item_views',        count(*)                  filter (where event_type = 'item_view'),
    'outlinks',          count(*)                  filter (where event_type = 'outlink_click'),
    'searches',          count(*)                  filter (where event_type = 'search'),
    'zero_searches',     count(*)                  filter (where event_type = 'search'
                                                        and (properties->>'result_count')::int = 0),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('date', d, 'devices', dev, 'views', v) order by d), '[]'::jsonb)
      from (
        select (created_at at time zone 'Asia/Seoul')::date d,
               count(distinct nullif(device_id, 'unknown')) dev, count(*) v
        from activity
        where menu = p_menu and event_type = 'menu_view' and created_at >= v_since
        group by 1
      ) t
    ),
    -- 상세 열람 상위. 이름 사본(properties.title)으로 묶어서 내용이 지워진 뒤에도 남는다.
    'top_items', (
      select coalesce(jsonb_agg(jsonb_build_object('title', ti, 'views', c) order by c desc), '[]'::jsonb)
      from (
        select coalesce(properties->>'title', '(제목 없음)') ti, count(*) c
        from activity
        where menu = p_menu and event_type = 'item_view' and created_at >= v_since
        group by 1 order by 2 desc limit 10
      ) t
    ),
    'top_searches', (
      select coalesce(jsonb_agg(jsonb_build_object('term', tm, 'count', c, 'avg_results', ar) order by c desc), '[]'::jsonb)
      from (
        select properties->>'term' tm, count(*) c,
               round(avg((properties->>'result_count')::numeric), 1) ar
        from activity
        where menu = p_menu and event_type = 'search' and created_at >= v_since
          and coalesce(properties->>'term','') <> ''
        group by 1 order by 2 desc limit 10
      ) t
    ),
    -- 찾았는데 아무것도 안 나온 검색어. 어느 업체를 더 긁어올지 정하는 근거가 된다.
    'zero_result_searches', (
      select coalesce(jsonb_agg(jsonb_build_object('term', tm, 'count', c) order by c desc), '[]'::jsonb)
      from (
        select properties->>'term' tm, count(*) c
        from activity
        where menu = p_menu and event_type = 'search' and created_at >= v_since
          and (properties->>'result_count')::int = 0
          and coalesce(properties->>'term','') <> ''
        group by 1 order by 2 desc limit 10
      ) t
    ),
    'top_filters', (
      select coalesce(jsonb_agg(jsonb_build_object('kind', k, 'value', val, 'count', c) order by c desc), '[]'::jsonb)
      from (
        select properties->>'kind' k, properties->>'value' val, count(*) c
        from activity
        where menu = p_menu and event_type = 'filter_apply' and created_at >= v_since
        group by 1,2 order by 3 desc limit 12
      ) t
    )
  )
  into v_behavior
  from activity
  where menu = p_menu and created_at >= v_since;

  -- ── ② 콘텐츠 현황(서버 테이블) ───────────────────────────────────────────
  if p_menu in ('dating', 'socialing') then
    select jsonb_build_object(
      'items',      count(*) filter (where is_active),
      'items_new',  count(*) filter (where is_active and created_at >= v_since),
      'companies',  count(distinct company_id) filter (where is_active),
      'by_region', (
        select coalesce(jsonb_agg(jsonb_build_object('name', r, 'count', c) order by c desc), '[]'::jsonb)
        from (
          select coalesce(nullif(location_region, ''), '(미상)') r, count(*) c
          from events where is_active and event_type = p_menu group by 1 order by 2 desc limit 10
        ) t
      ),
      'by_company', (
        select coalesce(jsonb_agg(jsonb_build_object('name', n, 'count', c) order by c desc), '[]'::jsonb)
        from (
          select coalesce(co.name, '(미상)') n, count(*) c
          from events e left join companies co on co.id = e.company_id
          where e.is_active and e.event_type = p_menu group by 1 order by 2 desc limit 10
        ) t
      )
    ) into v_content
    from events where event_type = p_menu;

  elsif p_menu = 'honsul' then
    select jsonb_build_object(
      'items',     count(*) filter (where is_active),
      'items_new', count(*) filter (where is_active and created_at >= v_since),
      'partners',  count(*) filter (where is_active and plan = 'partner'),
      'by_region', (
        select coalesce(jsonb_agg(jsonb_build_object('name', r, 'count', c) order by c desc), '[]'::jsonb)
        from (
          select coalesce(nullif(region, ''), '(미상)') r, count(*) c
          from places where is_active group by 1 order by 2 desc limit 10
        ) t
      ),
      'reviews', (select count(*) from place_reviews where is_active and source = 'user')
    ) into v_content
    from places;

  elsif p_menu = 'board' then
    select jsonb_build_object(
      'items',     (select count(*) from board_posts where is_active),
      'items_new', (select count(*) from board_posts where is_active and created_at >= v_since),
      'comments',  (select count(*) from board_comments where is_active),
      'views',     (select coalesce(sum(view_count), 0) from board_posts where is_active),
      'by_tag', (
        select coalesce(jsonb_agg(jsonb_build_object('name', n, 'count', c) order by c desc), '[]'::jsonb)
        from (
          select coalesce(t.label, '(말머리 없음)') n, count(*) c
          from board_posts p left join board_tags t on t.id = p.tag_id
          where p.is_active group by 1 order by 2 desc limit 10
        ) x
      ),
      -- 조회수 많은 글. 커뮤니티가 조용한 이유를 볼 때 제일 먼저 보는 표다.
      'top_posts', (
        select coalesce(jsonb_agg(jsonb_build_object('title', title, 'views', view_count,
                                                     'comments', comment_count) order by view_count desc), '[]'::jsonb)
        from (select title, view_count, comment_count from board_posts
              where is_active order by view_count desc limit 10) y
      ),
      'daily_posts', (
        select coalesce(jsonb_agg(jsonb_build_object('date', d, 'posts', p, 'comments', c) order by d), '[]'::jsonb)
        from (
          select d, sum(p) p, sum(c) c from (
            select (created_at at time zone 'Asia/Seoul')::date d, count(*) p, 0 c
            from board_posts where is_active and created_at >= v_since group by 1
            union all
            select (created_at at time zone 'Asia/Seoul')::date d, 0 p, count(*) c
            from board_comments where is_active and created_at >= v_since group by 1
          ) u group by d
        ) z
      ),
      -- 글쓰기 시작 대비 완료 = 쓰다 그만둔 비율(계측 심은 뒤부터)
      'write_start',  (select count(*) from analytics_events where event_type = 'write_start'  and created_at >= v_since),
      'write_submit', (select count(*) from analytics_events where event_type = 'write_submit' and created_at >= v_since)
    ) into v_content;
  end if;

  return jsonb_build_object('behavior', coalesce(v_behavior, '{}'::jsonb),
                            'content',  coalesce(v_content,  '{}'::jsonb));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_device_stats()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (
    select device_id, platform, created_at,
           (created_at at time zone 'Asia/Seoul')::date as kst_day
    from public.analytics_events
    where device_id is not null and device_id <> 'unknown'
  ),
  first_seen as (
    select device_id, min(kst_day) as first_day from d group by device_id
  ),
  today as (
    select (now() at time zone 'Asia/Seoul')::date as kd
  )
  select jsonb_build_object(
    'total',     (select count(distinct device_id) from d),
    'd30',       (select count(distinct device_id) from d, today where kst_day > kd - 30),
    'd7',        (select count(distinct device_id) from d, today where kst_day > kd - 7),
    'today',     (select count(distinct device_id) from d, today where kst_day = kd),
    'yesterday', (select count(distinct device_id) from d, today where kst_day = kd - 1),
    -- 브라우저 1,000행 제한을 피하고 한국 날짜별로 14일을 모두 반환한다.
    'daily_trend', (
      select jsonb_agg(jsonb_build_object(
        'date', to_char(day, 'MM-DD'), 'app_open', opens, 'event_view', views,
        'event_apply_click', clicks, 'event_favorite_add', favorites
      ) order by day)
      from (
        select day, count(*) filter (where event_type='app_open') opens,
          count(*) filter (where event_type='event_view') views,
          count(*) filter (where event_type='event_apply_click') clicks,
          count(*) filter (where event_type='event_favorite_add') favorites
        from (select kd-i as day from today cross join generate_series(0,13) i) days
        left join public.analytics_events a
          on a.created_at >= (day::timestamp at time zone 'Asia/Seoul')
          and a.created_at < ((day+1)::timestamp at time zone 'Asia/Seoul')
          and a.event_type in ('app_open','event_view','event_apply_click','event_favorite_add')
        group by day
      ) t
    ),
    'platforms', (
      select coalesce(jsonb_object_agg(platform, c), '{}'::jsonb)
      from (select platform, count(distinct device_id) c from d where platform is not null group by platform) p
    ),
    -- 월별 '신규' 기기 = 그 달에 처음 나타난 기기. 같은 기기가 여러 달에 중복으로 세어지지 않는다.
    'monthly', (
      select coalesce(jsonb_agg(jsonb_build_object('month', m, 'new', c) order by m), '[]'::jsonb)
      from (
        select to_char(first_day, 'YYYY-MM') m, count(*) c
        from first_seen group by 1
      ) t
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.admin_analytics_range(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
with ev as (
  -- 기간을 시작·끝으로 직접 받는다(2026-09-06). 일수만 받던 예전 판은 늘 '오늘까지'만
  -- 돼서, 화면 위쪽 기간 고르개와 방문자 칸이 서로 다른 기간을 보고 있었다.
  select * from public.analytics_events
   where created_at >= p_from and created_at < p_to
)
select jsonb_build_object(
  -- 이벤트 종류별 건수(요약 카드·전환 퍼널·전체 행동 분포가 전부 이걸 쓴다)
  'counts', (
    select coalesce(jsonb_object_agg(event_type, cnt), '{}'::jsonb)
      from (select event_type, count(*) cnt from ev group by event_type) x
  ),
  'devices', (select count(distinct nullif(device_id, 'unknown')) from ev),
  'platforms', (
    select coalesce(jsonb_object_agg(platform, cnt), '{}'::jsonb)
      from (select platform, count(*) cnt from ev
             where platform is not null group by platform) x
  ),
  -- 인기 지역 — 앱은 지역'군' 칩을 쓰면서 region_group 을 보낸다. 예전 화면은 옛 키인
  -- region 만 봐서 사실상 늘 비어 있었다(2026-08-12 확인: 30일간 region=0건,
  -- region_group=141건). 둘 다 세되 없어진 'all'만 뺀다.
  'regions', (
    select coalesce(jsonb_agg(jsonb_build_object('name', reg, 'value', cnt) order by cnt desc), '[]'::jsonb)
      from (select coalesce(properties->>'region_group', properties->>'region') reg, count(*) cnt
              from ev
             where event_type = 'filter_apply'
               and coalesce(properties->>'region_group', properties->>'region') is not null
               and coalesce(properties->>'region_group', properties->>'region') <> 'all'
             group by 1 order by 2 desc limit 8) x
  ),
  -- 인기 나이대 — 예전 '인기 테마' 자리를 대신한다. 테마 필터는 UI에서 이미 사라져
  -- (app/index.tsx handleThemeToggle 이 아무 데서도 안 불림) 영원히 빈 그래프였다.
  -- 반면 age_group 은 계속 쌓이는데 화면에 나오는 곳이 없었다.
  'ages', (
    select coalesce(jsonb_agg(jsonb_build_object('name', ag, 'value', cnt) order by ag), '[]'::jsonb)
      from (select properties->>'age_group' ag, count(*) cnt from ev
             where event_type = 'filter_apply' and properties->>'age_group' is not null
             group by 1) x
  ),
  'sorts', (
    select coalesce(jsonb_agg(jsonb_build_object('name', sb, 'value', cnt) order by cnt desc), '[]'::jsonb)
      from (select properties->>'sort_by' sb, count(*) cnt from ev
             where event_type = 'sort_change' and properties->>'sort_by' is not null
             group by 1) x
  ),
  'companies', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', name, 'view', v, 'apply', a, 'favorite', f) order by v desc), '[]'::jsonb)
      from (
        select coalesce(c.name, left(e.company_id::text, 8)) as name,
               count(*) filter (where e.event_type = 'event_view')          as v,
               count(*) filter (where e.event_type = 'event_apply_click')   as a,
               count(*) filter (where e.event_type = 'event_favorite_add')  as f
          from ev e
          left join public.companies c on c.id = e.company_id
         where e.company_id is not null
         group by 1
      ) y
  )
);
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_menu_stats(text, integer),
  public.admin_device_stats(), public.admin_analytics_range(timestamptz,timestamptz)
  FROM PUBLIC, anon, authenticated;
