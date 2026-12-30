-- Reports on work (docs/logic.md, section 41): facts about tasks for analytics, workload and dashboards.
-- The app counts them in src/lib/work.ts, the same for a page and for a shared link.

create table public.dashboards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  owner_id uuid default auth.uid() references auth.users (id) on delete set null,
  name text not null check (btrim(name) <> '' and length(name) <= 80),
  team boolean not null default false,
  projects uuid[] not null default '{}' check (cardinality(projects) <= 100),
  period text not null default '30' check (period in ('7', '30', '90', '365', 'month', 'last_month', 'quarter', 'year')),
  widgets jsonb not null default '[]',
  token text not null unique,
  is_on boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz not null default now(),
  -- A link only for what owners and admins can see is there.
  check (team or not is_on)
);
create index on public.dashboards (workspace_id);
create index on public.dashboards (owner_id);

create function public.dashboard_ready() returns trigger language plpgsql security definer set search_path = '' as $$
declare w jsonb; ids text[] := '{}';
begin
  new.name := btrim(new.name);
  if new.name = '' then raise exception 'Name required'; end if;
  if tg_op = 'INSERT' then
    if (select count(*) from public.dashboards d where d.workspace_id = new.workspace_id) >= 200 then raise exception 'An agency can have 200 dashboards'; end if;
    new.token := public.long_key();
  else
    new.edited_at := now();
    if not new.team then new.is_on := false; end if;
  end if;
  if jsonb_typeof(new.widgets) <> 'array' then raise exception 'Widgets required'; end if;
  if jsonb_array_length(new.widgets) > 30 then raise exception 'A dashboard can have 30 widgets'; end if;
  if length(new.widgets::text) > 100000 then raise exception 'This dashboard is too long'; end if;
  for w in select * from jsonb_array_elements(new.widgets) loop
    if jsonb_typeof(w) <> 'object' or coalesce(w ->> 'id', '') !~ '^[0-9a-f-]{36}$' or w ->> 'id' = any (ids)
      or coalesce(w ->> 'kind', '') not in ('number', 'over', 'ranking', 'progress', 'table', 'tasks', 'text') then raise exception 'This widget can''t be saved'; end if;
    ids := ids || (w ->> 'id');
  end loop;
  return new;
end $$;
create trigger ready before insert or update on public.dashboards for each row execute function public.dashboard_ready();

alter table public.dashboards enable row level security;
create policy "its maker or the team" on public.dashboards for select to authenticated using (public.is_member(workspace_id) and (owner_id = auth.uid() or team));
create policy "teammates add their own" on public.dashboards for insert to authenticated with check (public.is_member(workspace_id) and owner_id = auth.uid());
create policy "its maker or an admin edits" on public.dashboards for update to authenticated
  using (public.is_member(workspace_id) and (owner_id = auth.uid() or team and public.is_admin(workspace_id)))
  with check (public.is_member(workspace_id) and (owner_id = auth.uid() or team and public.is_admin(workspace_id)));
create policy "its maker or an admin deletes" on public.dashboards for delete to authenticated using (public.is_member(workspace_id) and (owner_id = auth.uid() or team and public.is_admin(workspace_id)));
revoke all on public.dashboards from anon, authenticated;
grant select (id, workspace_id, owner_id, name, team, projects, period, widgets, is_on, created_at, edited_at), delete,
  insert (id, workspace_id, name, team, projects, period, widgets), update (name, team, projects, period, widgets) on public.dashboards to authenticated;
grant all on public.dashboards to service_role;

/* Turns the link on or off, or replaces it. Answers with the link's key, or nothing when it's off. */
create function public.dashboard_link(p_id uuid, p_on boolean default null, p_new boolean default false) returns text language plpgsql security definer set search_path = '' as $$
declare d public.dashboards;
begin
  select * into d from public.dashboards x where x.id = p_id for update;
  if d.id is null or not public.is_member(d.workspace_id) or not (d.owner_id = auth.uid() or d.team and public.is_admin(d.workspace_id)) then raise exception 'Dashboard not found'; end if;
  if p_on and not d.team then raise exception 'Share it with the team first'; end if;
  if p_on is not null or p_new then
    update public.dashboards x set is_on = coalesce(p_on, x.is_on), token = case when p_new then public.long_key() else x.token end where x.id = d.id returning * into d;
  end if;
  return case when d.is_on then d.token end;
end $$;

/* Shares a dashboard with the team, or stops that. An owner or admin can stop it for a teammate, and then doesn't see it any more either. */
create function public.dashboard_team(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.dashboards d set team = p_on where d.id = p_id and public.is_member(d.workspace_id) and (d.owner_id = auth.uid() or d.team and public.is_admin(d.workspace_id));
  if not found then raise exception 'Dashboard not found'; end if;
end $$;

/* The facts, for one person: tasks that are open, or were added or finished since a day, and the time logged since then. Without what's empty.
   A task that was finished before, but got time since, is there as 'past': only its time counts. */
create function public.work_facts(p_ws uuid, p_who uuid, p_projects uuid[], p_since date) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select x.id, x.timezone, public.agency_today(x.id) today from public.workspaces x where x.id = p_ws),
  p as materialized (select x.* from public.projects x join w on w.id = x.workspace_id where (cardinality(p_projects) = 0 or x.id = any (p_projects)) and public.project_sees(x, p_who)),
  b as materialized (select e.* from public.time_entries e join p on p.id = e.project_id where e.day >= p_since),
  t as materialized (select t.*, p.key, s.name state, s.kind, x.recent from public.tasks t join p on p.id = t.project_id join public.project_states s on s.id = t.state_id
    cross join lateral (select t.done_at is null or greatest(t.done_at, t.created_at) >= p_since::timestamp at time zone (select timezone from w) recent) x
    where t.trashed_at is null and (x.recent or t.id in (select b.task_id from b)))
  select jsonb_build_object('today', (select today from w), 'since', p_since,
    'projects', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'name', p.name, 'client', (select c.name from public.companies c where c.id = p.company_id), 'in', p.estimate_in, 'archived', case when p.archived_at is not null then true end)) order by p.name, p.id), '[]') from p),
    'people', (select coalesce(jsonb_object_agg(u.id, u.email), '{}') from auth.users u where u.id in (select unnest(t.assignees) from t union select t.owner_id from t union select b.user_id from b union select m.user_id from public.workspace_members m where m.workspace_id = p_ws)),
    'labels', (select coalesce(jsonb_agg(x.name order by lower(x.name)), '[]') from (select l.name from public.task_labels l where l.workspace_id = p_ws and l.project_id in (select p.id from p) union select unnest(t.labels) from t) x),
    'types', (select coalesce(jsonb_agg(distinct y.name), '[]') from public.task_types y join p on p.id = y.project_id),
    'cycles', (select coalesce(jsonb_agg(jsonb_build_array(c.id, c.name, c.project_id) order by c.start_on), '[]') from public.cycles c join p on p.id = c.project_id),
    'milestones', (select coalesce(jsonb_agg(jsonb_build_array(m.id, m.name, m.project_id) order by m.name), '[]') from public.milestones m join p on p.id = m.project_id),
    'modules', (select coalesce(jsonb_agg(jsonb_build_array(z.id, z.name, z.project_id) order by z.name), '[]') from public.modules z join p on p.id = z.project_id),
    'states', (select coalesce(jsonb_agg(jsonb_build_array(x.name, x.kind) order by x.at, x.name), '[]') from (select s.name, min(s.kind) kind, min(s.position) at from public.project_states s join p on p.id = s.project_id group by s.name) x),
    'tasks', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', t.id, 'code', t.key || '-' || t.number, 'title', t.title, 'project', t.project_id, 'state', t.state, 'kind', t.kind,
        'priority', nullif(t.priority, 'none'), 'who', nullif(to_jsonb(t.assignees), '[]'), 'labels', nullif(to_jsonb(t.labels), '[]'), 'by', t.owner_id,
        'type', y.name, 'cycle', t.cycle_id, 'milestone', t.milestone_id, 'modules', nullif(to_jsonb(t.modules), '[]'), 'past', case when not t.recent then true end,
        'made', (t.created_at at time zone w.timezone)::date, 'done', (t.done_at at time zone w.timezone)::date, 'took', case when t.done_at is not null then round(extract(epoch from greatest(t.done_at - t.created_at, interval '0')) / 86400, 2) end,
        'start', t.start_on, 'due', t.due_at, 'estimate', t.estimate)) order by t.created_at, t.id), '[]')
      from t cross join w left join public.task_types y on y.id = t.type_id),
    'time', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('project', e.project_id, 'task', e.task_id, 'who', e.user_id, 'left', e.gone, 'day', e.day, 'minutes', e.minutes)) order by e.day), '[]')
      from (select b.project_id, b.task_id, b.user_id, case when b.user_id is null then nullif(b.person, '') end gone, b.day, sum(b.minutes) minutes from b group by 1, 2, 3, 4, 5) e))
$$;

/* How long finished tasks were in each column, from their history: for tasks finished in these days, by the name of the column. */
create function public.work_waits(p_ws uuid, p_projects uuid[], p_from date, p_to date, p_cycle uuid default null) returns table (state text, days numeric, middle numeric, tasks int) language plpgsql stable security definer set search_path = '' as $$
declare zone text := (select w.timezone from public.workspaces w where w.id = p_ws);
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  return query with t as materialized (select t.id, t.created_at, t.done_at, s.name from public.tasks t join public.projects p on p.id = t.project_id join public.project_states s on s.id = t.state_id
      where p.workspace_id = p_ws and (cardinality(p_projects) = 0 or p.id = any (p_projects)) and public.project_sees(p, auth.uid()) and t.trashed_at is null and s.kind = 'done'
        and t.done_at >= p_from::timestamp at time zone zone and t.done_at < (p_to + 1)::timestamp at time zone zone and (p_cycle is null or t.cycle_id = p_cycle)),
    e as (select e.id, e.task_id, e.created_at, e.was #>> '{}' was, e.now #>> '{}' now from public.task_events e join t on t.id = e.task_id where e.field = 'state'),
    marks as (select t.id task, t.created_at at, 0::bigint n, coalesce((select e.was from e where e.task_id = t.id order by e.id limit 1), t.name) name from t
      union all select e.task_id, e.created_at, e.id, e.now from e),
    spans as (select m.task, m.name, extract(epoch from lead(m.at) over (partition by m.task order by m.n) - m.at) / 86400 took from marks m),
    each as (select s.task, s.name, sum(s.took) took from spans s where s.took is not null group by 1, 2)
    select x.name, round(avg(x.took)::numeric, 2), round((percentile_cont(0.5) within group (order by x.took))::numeric, 2), count(*)::int from each x where x.name is not null group by x.name;
end $$;

/* The facts for whoever asks. Two years at most, so nobody loads everything. */
create function public.work_load(p_ws uuid, p_projects uuid[] default '{}', p_since date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  return public.work_facts(p_ws, auth.uid(), coalesce(p_projects, '{}'), greatest(coalesce(p_since, public.agency_today(p_ws)), public.agency_today(p_ws) - 800));
end $$;

/* What a link shows, for the server to work out: with what its maker sees now. As far back as its period and the one before need. */
create function public.dashboard_open(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d public.dashboards; w public.workspaces; back int;
begin
  select * into d from public.dashboards x where x.token = p_token and x.is_on;
  if d.id is null or not public.on_team(d.workspace_id, d.owner_id) then return null; end if;
  select * into w from public.workspaces x where x.id = d.workspace_id;
  back := case when d.widgets @> '[{"kind":"progress"}]' then 800 else case d.period when '7' then 14 when '30' then 60 when '90' then 180 when 'month' then 62 when 'last_month' then 93 when 'quarter' then 184 else 732 end end;
  return jsonb_build_object('name', d.name, 'period', d.period, 'widgets', d.widgets, 'agency', w.name, 'facts', public.work_facts(w.id, d.owner_id, d.projects, public.agency_today(w.id) - back));
end $$;

-- Older parts that learn about it ------------------------------------------------------------------------------------------

-- The history says the name of a column. When it gets another one, so does the history, or its time would be split in two.
create function public.state_renamed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.task_events e set was = case when e.was = to_jsonb(old.name) then to_jsonb(new.name) else e.was end, now = case when e.now = to_jsonb(old.name) then to_jsonb(new.name) else e.now end
    from public.tasks t where t.project_id = new.project_id and e.task_id = t.id and e.field = 'state' and to_jsonb(old.name) in (e.was, e.now);
  return null;
end $$;
create trigger renamed after update of name on public.project_states for each row when (old.name is distinct from new.name) execute function public.state_renamed();

do $$
declare d text;
begin
  select pg_get_constraintdef(c.oid) into d from pg_constraint c where c.conrelid = 'public.views'::regclass and c.conname = 'views_object_check';
  if position('ARRAY[''time''::text' in d) = 0 then raise exception 'views_object_check has changed: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || replace(d, 'ARRAY[''time''::text', 'ARRAY[''report_tasks''::text, ''report_workload''::text, ''time''::text');
end $$;
do $$
declare was text := pg_get_functiondef('public.brand_of(text, text)'::regprocedure);
begin
  if position('      when ''workspace'' then' in was) = 0 then raise exception 'brand_of has changed'; end if;
  execute replace(was, '      when ''workspace'' then', '      when ''dashboard'' then (select x.workspace_id from public.dashboards x where x.token = p_key and x.is_on)
      when ''workspace'' then');
end $$;

revoke all on function public.state_renamed(), public.dashboard_team(uuid, boolean), public.dashboard_ready(), public.dashboard_link(uuid, boolean, boolean), public.work_facts(uuid, uuid, uuid[], date), public.work_waits(uuid, uuid[], date, date, uuid), public.work_load(uuid, uuid[], date), public.dashboard_open(text) from public, anon, authenticated;
grant execute on function public.dashboard_team(uuid, boolean), public.dashboard_link(uuid, boolean, boolean), public.work_waits(uuid, uuid[], date, date, uuid), public.work_load(uuid, uuid[], date) to authenticated;
grant execute on function public.dashboard_open(text) to service_role;
