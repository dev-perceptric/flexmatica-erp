-- Planning (docs/logic.md, section 37): cycles, modules, milestones, estimates, repeating tasks, templates for tasks and projects,
-- a project's own links and files, and updates on how it's going.

alter table public.projects
  -- What a project turned on. A new one starts with none.
  add column parts text[] not null default '{}' constraint projects_parts check (parts <@ array['cycles', 'modules', 'milestones']),
  add column estimate_in text not null default 'hours' check (estimate_in in ('hours', 'points', 'sizes')),
  -- Cycles that make themselves, from this day on.
  add column cycle_every text check (cycle_every in ('week', 'two_weeks', 'month', 'billing')),
  add column cycle_from date check (cycle_from between '2000-01-01' and '2200-01-01'),
  add column cycle_roll boolean not null default true,
  add column last_cycle int not null default 0;
grant update (parts, estimate_in, cycle_every, cycle_from, cycle_roll) on public.projects to authenticated;

create table public.cycles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  name text not null default '' check (length(name) <= 100),
  goal text not null default '' check (length(goal) <= 2000),
  start_on date not null,
  -- Its last day, which still counts.
  end_on date not null,
  ended_at timestamptz,
  -- How it stood when it ended: {total, done, moved, work, worked}.
  result jsonb,
  created_at timestamptz not null default now(),
  constraint cycles_dates check (end_on >= start_on and end_on - start_on <= 366),
  unique (project_id, id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index cycles_ws on public.cycles (workspace_id, start_on);
create index cycles_open on public.cycles (end_on) where ended_at is null;

-- What was left at the end of each day.
create table public.cycle_days (
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  day date not null,
  total int not null,
  done int not null,
  work numeric not null default 0,
  worked numeric not null default 0,
  primary key (cycle_id, day)
);

create table public.modules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  about text not null default '' check (length(about) <= 4000),
  lead_id uuid,
  status text not null default 'planned' check (status in ('planned', 'active', 'hold', 'done', 'cancelled')),
  start_on date,
  due_on date,
  position double precision not null default extract(epoch from clock_timestamp()),
  created_at timestamptz not null default now(),
  constraint modules_dates check (due_on is null or start_on is null or due_on >= start_on),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  foreign key (workspace_id, lead_id) references public.workspace_members (workspace_id, user_id) on delete set null (lead_id)
);
create unique index modules_name on public.modules (project_id, lower(btrim(name)));

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  about text not null default '' check (length(about) <= 4000),
  due_on date,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create unique index milestones_name on public.milestones (project_id, lower(btrim(name)));

-- A task made again and again. `data` is the task as a seed, see seed_ready.
create table public.task_repeats (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  every text not null check (every in ('day', 'week', 'month', 'cycle')),
  step int not null default 1 check (step between 1 and 30),
  -- For weeks: 0 is Sunday. None means the weekday it starts on.
  days int[] not null default '{}' check (days <@ array[0, 1, 2, 3, 4, 5, 6]),
  start_on date not null check (start_on between '2000-01-01' and '2200-01-01'),
  until_on date,
  paused_at timestamptz,
  -- Puts each one in the cycle that's running.
  to_cycle boolean not null default false,
  data jsonb not null,
  next_on date,
  last_on date,
  -- The cycle the last one was made for. Its first day can still change.
  last_cycle uuid,
  -- Why the last one couldn't be made.
  problem text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index task_repeats_project on public.task_repeats (project_id);
create index task_repeats_next on public.task_repeats (next_on) where paused_at is null;

alter table public.tasks
  add column cycle_id uuid,
  add column milestone_id uuid,
  add column modules uuid[] not null default '{}' check (cardinality(modules) <= 20),
  add column repeat_id uuid references public.task_repeats (id) on delete set null,
  add column repeat_on date,
  add constraint tasks_cycle_fkey foreign key (project_id, cycle_id) references public.cycles (project_id, id) on delete set null (cycle_id),
  add constraint tasks_milestone_fkey foreign key (project_id, milestone_id) references public.milestones (project_id, id) on delete set null (milestone_id);
create index tasks_cycle on public.tasks (cycle_id) where cycle_id is not null;
create index tasks_milestone on public.tasks (milestone_id) where milestone_id is not null;
create index tasks_modules on public.tasks using gin (modules) where modules <> '{}';
-- One task for each day of a repeating one, however often the job runs.
create unique index tasks_repeat on public.tasks (repeat_id, repeat_on) where repeat_id is not null;

-- For one project, or without one for the whole agency.
create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid,
  name text not null check (length(btrim(name)) between 1 and 120),
  data jsonb not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index task_templates_ws on public.task_templates (workspace_id, project_id);

-- A project as it was when it was saved, see project_picture.
create table public.project_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  about text not null default '' check (length(about) <= 1000),
  data jsonb not null,
  tasks int generated always as (jsonb_array_length(data -> 'tasks')) stored,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  saved_at timestamptz not null default now()
);
create unique index project_templates_name on public.project_templates (workspace_id, lower(btrim(name)));

create table public.project_updates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  health text not null check (health in ('on_track', 'at_risk', 'off_track')),
  doc jsonb,
  body text not null default '',
  -- How far the project was: {total, done, late}.
  progress jsonb not null default '{}',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index project_updates_project on public.project_updates (project_id, created_at desc);

create table public.project_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  url text not null check (url ~* '^https?://[^\s<>"]+$' and length(url) <= 2000),
  title text not null default '' check (length(title) <= 200),
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index project_links_project on public.project_links (project_id, created_at);
create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  data text not null check (data ~ '^[A-Za-z0-9+/]+={0,2}$' and length(data) <= 14000000),
  size int generated always as (length(data) / 4 * 3) stored,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
alter table public.project_files alter column data set storage external;
create index project_files_project on public.project_files (project_id, created_at);
create index project_files_ws on public.project_files (workspace_id);

-- The Inbox can also hold news about a project itself.
alter table public.notices
  alter column task_id drop not null,
  add column project_id uuid,
  add constraint notices_project_fkey foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  add constraint notices_about check (num_nonnulls(task_id, project_id) = 1),
  drop constraint notices_kind_check,
  add constraint notices_kind_check check (kind in ('assigned', 'mentioned', 'comment', 'state', 'change', 'created', 'due', 'update'));
create index notices_project on public.notices (project_id) where project_id is not null;

-- Who sees what -------------------------------------------------------------------------------------------------------

create function public.can_cycle(p_cycle uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cycles c where c.id = p_cycle and public.can_project(c.project_id));
$$;

alter table public.cycles enable row level security;
alter table public.cycle_days enable row level security;
alter table public.modules enable row level security;
alter table public.milestones enable row level security;
alter table public.task_repeats enable row level security;
alter table public.task_templates enable row level security;
alter table public.project_templates enable row level security;
alter table public.project_updates enable row level security;
alter table public.project_links enable row level security;
alter table public.project_files enable row level security;

create policy "who works in it" on public.cycles for all to authenticated using (public.can_project(project_id)) with check (public.can_project(project_id));
create policy "who works in it" on public.cycle_days for select to authenticated using (public.can_cycle(cycle_id));
create policy "who works in it" on public.modules for all to authenticated using (public.can_project(project_id)) with check (public.can_project(project_id));
create policy "who works in it" on public.milestones for all to authenticated using (public.can_project(project_id)) with check (public.can_project(project_id));
create policy "who works in it" on public.task_repeats for all to authenticated using (public.can_project(project_id)) with check (public.can_project(project_id));
create policy "who can use it" on public.task_templates for select to authenticated using (public.is_member(workspace_id) and (project_id is null or public.can_project(project_id)));
create policy "who keeps it" on public.task_templates for all to authenticated
  using (case when project_id is null then public.is_admin(workspace_id) else public.can_project(project_id) end)
  with check (case when project_id is null then public.is_admin(workspace_id) else public.can_project(project_id) end);
create policy "the team" on public.project_templates for select to authenticated using (public.is_member(workspace_id));
create policy "its maker or an admin" on public.project_templates for update to authenticated
  using (public.is_member(workspace_id) and (created_by = auth.uid() or public.is_admin(workspace_id))) with check (public.is_member(workspace_id));
create policy "its maker or an admin deletes" on public.project_templates for delete to authenticated using (public.is_member(workspace_id) and (created_by = auth.uid() or public.is_admin(workspace_id)));
create policy "who sees the project" on public.project_updates for select to authenticated using (public.can_project(project_id));
create policy "who sees the project adds" on public.project_updates for insert to authenticated with check (author_id = auth.uid() and public.can_project(project_id));
create policy "authors edit" on public.project_updates for update to authenticated using (author_id = auth.uid() and public.can_project(project_id)) with check (author_id = auth.uid());
create policy "authors or the lead delete" on public.project_updates for delete to authenticated using (public.can_project(project_id) and (author_id = auth.uid() or public.can_manage_project(project_id)));
create policy "who sees the project" on public.project_links for all to authenticated using (public.can_project(project_id)) with check (public.can_project(project_id));
create policy "who sees the project" on public.project_files for all to authenticated using (public.can_project(project_id)) with check (public.can_project(project_id));

create function public.can_notice(p_task uuid, p_project uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_task is not null then public.can_task(p_task) else public.can_project(p_project) end;
$$;
drop policy "your own" on public.notices;
drop policy "your own changes" on public.notices;
create policy "your own" on public.notices for select to authenticated using (user_id = auth.uid() and public.can_notice(task_id, project_id));
create policy "your own changes" on public.notices for update to authenticated using (user_id = auth.uid() and public.can_notice(task_id, project_id)) with check (user_id = auth.uid());

grant select, delete on public.cycles, public.modules, public.milestones, public.task_repeats, public.task_templates, public.project_templates, public.project_updates, public.project_links, public.project_files to authenticated;
grant select on public.cycle_days to authenticated;
grant insert (workspace_id, project_id, name, goal, start_on, end_on), update (name, goal, start_on, end_on) on public.cycles to authenticated;
grant insert (workspace_id, project_id, name, about, lead_id, status, start_on, due_on), update (name, about, lead_id, status, start_on, due_on, position) on public.modules to authenticated;
grant insert (workspace_id, project_id, name, about, due_on), update (name, about, due_on, done_at) on public.milestones to authenticated;
grant insert (workspace_id, project_id, every, step, days, start_on, until_on, to_cycle, data), update (every, step, days, start_on, until_on, paused_at, to_cycle, data) on public.task_repeats to authenticated;
grant insert (workspace_id, project_id, name, data), update (name, data) on public.task_templates to authenticated;
grant update (name, about) on public.project_templates to authenticated;
grant insert (workspace_id, project_id, health, doc), update (health, doc) on public.project_updates to authenticated;
grant insert (workspace_id, project_id, url, title), update (url, title) on public.project_links to authenticated;
grant insert (workspace_id, project_id, name, data) on public.project_files to authenticated;
grant all on public.cycles, public.cycle_days, public.modules, public.milestones, public.task_repeats, public.task_templates, public.project_templates, public.project_updates, public.project_links, public.project_files to service_role;

-- Seeds ---------------------------------------------------------------------------------------------------------------
-- A task that's still to be made: {title, doc, priority, assignees, labels, estimate, start_in, due_in, modules, milestone, subs}.
-- start_in and due_in count days from the day it's made. subs are seeds too.

-- A text without its pictures, which belong to the task they were added to.
create function public.rich_drop(n jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare kids jsonb;
begin
  if jsonb_typeof(n -> 'content') is distinct from 'array' then return n; end if;
  with y as materialized (select public.rich_drop(c) k, i from jsonb_array_elements(n -> 'content') with ordinality x (c, i) where c ->> 'type' is distinct from 'picture') select jsonb_agg(k order by i) into kids from y;
  return (n - 'content') || case when kids is null then '{}' else jsonb_build_object('content', kids) end;
end $$;

create function public.seed_ready(s jsonb, depth int default 0) returns jsonb language plpgsql immutable set search_path = '' as $$
declare out jsonb; k text; doc_ jsonb; subs_ jsonb;
  id_ constant text := '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
begin
  if jsonb_typeof(s) is distinct from 'object' then raise exception 'This task can''t be saved'; end if;
  if depth = 0 and length(s::text) > 400000 then raise exception 'This is too long'; end if;
  if nullif(btrim(s ->> 'title'), '') is null then raise exception 'A name is needed'; end if;
  out := jsonb_build_object('title', left(btrim(s ->> 'title'), 300), 'priority', case when s ->> 'priority' in ('low', 'medium', 'high', 'urgent') then s ->> 'priority' else 'none' end);
  if jsonb_typeof(s -> 'doc') = 'object' then
    doc_ := public.rich_ready(public.rich_drop(s -> 'doc'));
    if doc_ is not null then out := out || jsonb_build_object('doc', doc_); end if;
  end if;
  foreach k in array array['assignees', 'modules'] loop
    if jsonb_typeof(s -> k) = 'array' then out := out || jsonb_build_object(k, (select coalesce(jsonb_agg(x), '[]') from (select distinct x from jsonb_array_elements_text(s -> k) x where x ~ id_ limit 20) y)); end if;
  end loop;
  if jsonb_typeof(s -> 'labels') = 'array' then out := out || jsonb_build_object('labels', (select coalesce(jsonb_agg(x), '[]') from (select left(btrim(x), 40) x from jsonb_array_elements_text(s -> 'labels') x where btrim(x) <> '' limit 20) y)); end if;
  if s ->> 'milestone' ~ id_ then out := out || jsonb_build_object('milestone', s ->> 'milestone'); end if;
  if s ->> 'estimate' ~ '^\d{1,5}(\.\d{1,4})?$' and round((s ->> 'estimate')::numeric, 2) > 0 then out := out || jsonb_build_object('estimate', round((s ->> 'estimate')::numeric, 2)); end if;
  foreach k in array array['start_in', 'due_in'] loop
    if s ->> k ~ '^\d{1,4}$' then out := out || jsonb_build_object(k, (s ->> k)::int); end if;
  end loop;
  if (out ->> 'due_in')::int < (out ->> 'start_in')::int then raise exception 'The due date is before the start date'; end if;
  if jsonb_typeof(s -> 'subs') = 'array' and jsonb_array_length(s -> 'subs') > 0 then
    if depth >= 5 or jsonb_array_length(s -> 'subs') > 100 then raise exception 'A template can have 100 subtasks'; end if;
    with y as materialized (select public.seed_ready(x, depth + 1) k, i from jsonb_array_elements(s -> 'subs') with ordinality z (x, i)) select jsonb_agg(y.k order by y.i) into subs_ from y;
    out := out || jsonb_build_object('subs', subs_);
  end if;
  return out;
end $$;

-- Makes the task and its subtasks. People and modules the project doesn't have (any more) are left out. `more` can give the task itself
-- its column, cycle and repeating task.
create function public.seed_task(p_project uuid, s jsonb, p_day date, p_by uuid default null, p_parent uuid default null, more jsonb default '{}') returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects; made uuid; sub jsonb; ours text := coalesce(current_setting('flex.task', true), '');
begin
  select * into p from public.projects x where x.id = p_project;
  if p.id is null then raise exception 'Project not found'; end if;
  perform set_config('flex.task', 'on', true);
  insert into public.tasks (workspace_id, project_id, parent_id, state_id, title, doc, priority, assignees, labels, estimate, start_on, due_at, modules, milestone_id, cycle_id, repeat_id, repeat_on, owner_id)
    values (p.workspace_id, p.id, p_parent, (more ->> 'state')::uuid, s ->> 'title', s -> 'doc', coalesce(s ->> 'priority', 'none'),
      array(select a::uuid from jsonb_array_elements_text(coalesce(s -> 'assignees', '[]')) a where public.project_sees(p, a::uuid)),
      array(select jsonb_array_elements_text(coalesce(s -> 'labels', '[]'))), (s ->> 'estimate')::numeric, p_day + (s ->> 'start_in')::int, p_day + (s ->> 'due_in')::int,
      array(select jsonb_array_elements_text(coalesce(s -> 'modules', '[]'))::uuid), (select m.id from public.milestones m where m.project_id = p.id and m.id = (s ->> 'milestone')::uuid),
      (more ->> 'cycle')::uuid, (more ->> 'repeat')::uuid, (more ->> 'on')::date, case when public.on_team(p.workspace_id, p_by) then p_by end) returning id into made;
  for sub in select * from jsonb_array_elements(coalesce(s -> 'subs', '[]')) loop perform public.seed_task(p_project, sub, p_day, p_by, made); end loop;
  perform set_config('flex.task', ours, true);
  return made;
end $$;

-- Guards --------------------------------------------------------------------------------------------------------------

create function public.guard_cycle() returns trigger language plpgsql security definer set search_path = '' as $$
declare other public.cycles; today date := public.agency_today(new.workspace_id); ours boolean := coalesce(current_setting('flex.task', true), '') = 'on'; n int;
begin
  -- What follows names things in the project, and it runs before the row rules do.
  if auth.uid() is not null and not public.can_project(new.project_id) then raise exception 'Project not found'; end if;
  -- Two saved at the same moment would otherwise both pass.
  perform pg_advisory_xact_lock(hashtextextended('cycles:' || new.project_id::text, 0));
  new.name := btrim(new.name);
  if new.end_on < new.start_on then raise exception 'The last day is before the first day'; end if;
  if new.end_on - new.start_on > 366 then raise exception 'A cycle is a year at most'; end if;
  if tg_op = 'UPDATE' then
    if new.name = '' then new.name := old.name; end if;
    if not ours and old.ended_at is not null and (new.start_on, new.end_on) is distinct from (old.start_on, old.end_on) then raise exception 'This cycle has ended'; end if;
  end if;
  if not ours and new.end_on < today and (tg_op = 'INSERT' or new.end_on <> old.end_on) then raise exception 'The last day is today or later'; end if;
  if tg_op = 'INSERT' or (new.start_on, new.end_on) is distinct from (old.start_on, old.end_on) then
    select * into other from public.cycles c where c.project_id = new.project_id and c.id <> new.id and c.start_on <= new.end_on and c.end_on >= new.start_on limit 1;
    if other.id is not null then raise exception 'These days overlap with %', other.name; end if;
  end if;
  if new.name = '' then
    loop
      update public.projects p set last_cycle = p.last_cycle + 1 where p.id = new.project_id returning p.last_cycle into n;
      new.name := 'Cycle ' || n;
      exit when not exists (select 1 from public.cycles c where c.project_id = new.project_id and lower(c.name) = lower(new.name));
    end loop;
  -- Lists and filters go by the name.
  elsif exists (select 1 from public.cycles c where c.project_id = new.project_id and c.id <> new.id and lower(c.name) = lower(new.name)) then raise exception 'This name is already used'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.cycles for each row execute function public.guard_cycle();

create function public.guard_plan() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.can_project(new.project_id) then raise exception 'Project not found'; end if;
  new.name := btrim(new.name);
  if new.name = '' then raise exception 'A name is needed'; end if;
  if exists (select 1 from public.modules m where tg_table_name = 'modules' and m.project_id = new.project_id and m.id <> new.id and lower(m.name) = lower(new.name))
    or exists (select 1 from public.milestones m where tg_table_name = 'milestones' and m.project_id = new.project_id and m.id <> new.id and lower(m.name) = lower(new.name)) then raise exception 'This name is already used'; end if;
  if tg_table_name = 'modules' then
    if new.due_on < new.start_on then raise exception 'The due date is before the start date'; end if;
    if new.lead_id is not null and (tg_op = 'INSERT' or new.lead_id is distinct from old.lead_id) and not exists (select 1 from public.projects p where p.id = new.project_id and public.project_sees(p, new.lead_id)) then raise exception 'Add this person to the project first'; end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.modules for each row execute function public.guard_plan();
create trigger guard before insert or update on public.milestones for each row execute function public.guard_plan();

create function public.module_gone() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('flex.still', 'on', true);
  update public.tasks t set modules = array_remove(t.modules, old.id) where t.modules @> array[old.id];
  perform set_config('flex.still', 'off', true);
  return null;
end $$;
create trigger gone after delete on public.modules for each row execute function public.module_gone();

-- The first day after this one that a task repeats on. Null for those that come with a cycle.
create function public.repeat_next(r public.task_repeats, p_after date) returns date language plpgsql immutable security definer set search_path = '' as $$
declare d date; k int; days_ int[];
begin
  if r.every = 'day' then
    return case when p_after < r.start_on then r.start_on else r.start_on + ((p_after - r.start_on) / r.step + 1) * r.step end;
  elsif r.every = 'week' then
    days_ := case when r.days = '{}' then array[extract(dow from r.start_on)::int] else r.days end;
    d := greatest(p_after + 1, r.start_on);
    -- Weeks start on Monday.
    for k in 0 .. 7 * r.step + 7 loop
      if extract(dow from d)::int = any (days_) and ((date_trunc('week', d)::date - date_trunc('week', r.start_on)::date) / 7) % r.step = 0 then return d; end if;
      d := d + 1;
    end loop;
  elsif r.every = 'month' then
    k := greatest(0, ((extract(year from p_after) - extract(year from r.start_on)) * 12 + extract(month from p_after) - extract(month from r.start_on))::int / r.step - 1);
    loop
      d := public.step_day(r.start_on, extract(day from r.start_on)::int, k * r.step);
      if d > p_after and d >= r.start_on then return d; end if;
      k := k + 1;
    end loop;
  end if;
  return null;
end $$;

create function public.guard_repeat() returns trigger language plpgsql security definer set search_path = '' as $$
declare today date := public.agency_today(new.workspace_id); ours boolean := coalesce(current_setting('flex.task', true), '') = 'on';
begin
  if ours then return new; end if;
  if tg_op = 'INSERT' or new.data is distinct from old.data then new.data := public.seed_ready(new.data); end if;
  if new.until_on < new.start_on then raise exception 'The last day is before the first day'; end if;
  new.days := array(select distinct d from unnest(new.days) d order by d);
  if tg_op = 'INSERT' or (new.every, new.step, new.days, new.start_on, new.until_on) is distinct from (old.every, old.step, old.days, old.start_on, old.until_on) or (old.paused_at is not null and new.paused_at is null) then
    new.problem := null;
    new.next_on := public.repeat_next(new, greatest(new.start_on, today) - 1);
    -- What was made already isn't made again today.
    if new.next_on <= new.last_on then new.next_on := public.repeat_next(new, new.last_on); end if;
    if new.next_on > new.until_on then new.next_on := null; end if;
    -- With cycles, the one that's running has started without it.
    if new.every = 'cycle' then
      new.last_on := greatest(new.last_on, (select max(c.start_on) from public.cycles c where c.project_id = new.project_id and c.start_on <= today));
      new.last_cycle := (select c.id from public.cycles c where c.project_id = new.project_id and c.start_on <= today order by c.start_on desc limit 1);
    end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.task_repeats for each row execute function public.guard_repeat();

create function public.guard_task_template() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.name := btrim(new.name);
  if new.name = '' then raise exception 'A name is needed'; end if;
  if tg_op = 'INSERT' or new.data is distinct from old.data then new.data := public.seed_ready(new.data); end if;
  if new.project_id is null then new.data := new.data - 'modules' - 'milestone'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.task_templates for each row execute function public.guard_task_template();

-- Everything an agency stores, in bytes.
create function public.storage_used(p_ws uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(x.size) from public.task_files x where x.workspace_id = p_ws), 0) + coalesce((select sum(x.size) from public.project_files x where x.workspace_id = p_ws), 0)
    + coalesce((select sum(x.size) from public.files x where x.workspace_id = p_ws), 0) + coalesce((select sum(x.size) from public.form_files x where x.workspace_id = p_ws), 0);
$$;
create or replace function public.guard_task_file() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('files:' || new.workspace_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('form-files:' || new.workspace_id::text, 0));
  if public.storage_used(new.workspace_id) + length(new.data) / 4 * 3 > 300000000 then raise exception 'File storage is full'; end if;
  return new;
end $$;
create trigger guard before insert on public.project_files for each row execute function public.guard_task_file();

-- Updates -------------------------------------------------------------------------------------------------------------

create function public.guard_update() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.doc is distinct from old.doc then
    new.doc := case when new.doc is not null then public.rich_ready(public.rich_drop(new.doc)) end;
    new.body := coalesce(public.rich_text(new.doc), '');
  end if;
  if tg_op = 'INSERT' then
    new.progress := (select jsonb_build_object('total', count(*), 'done', count(t.done_at), 'late', count(*) filter (where t.done_at is null and t.due_at < public.agency_today(new.workspace_id)))
      from public.tasks t join public.project_states s on s.id = t.state_id where t.project_id = new.project_id and t.parent_id is null and t.trashed_at is null and s.kind <> 'cancelled');
  elsif (new.health, new.doc) is distinct from (old.health, old.doc) then new.edited_at := now(); end if;
  return new;
end $$;
create trigger guard before insert or update on public.project_updates for each row execute function public.guard_update();

-- Whoever follows the project hears about it, and so do its lead and the people it names.
create function public.update_tell() returns trigger language plpgsql security definer set search_path = '' as $$
declare p public.projects; who uuid;
begin
  select * into p from public.projects x where x.id = new.project_id;
  for who in select f.user_id from public.project_followers f where f.project_id = p.id union select p.lead_id where p.lead_id is not null union select unnest(public.rich_mentions(new.doc)) loop
    continue when who = auth.uid() or not public.project_sees(p, who);
    insert into public.notices (workspace_id, user_id, project_id, kind, actor_id, data) values (p.workspace_id, who, p.id, 'update', new.author_id, jsonb_build_object('health', new.health, 'text', left(new.body, 300)));
  end loop;
  return null;
exception when others then raise warning 'project update: %', sqlerrm; return null;
end $$;
create trigger tell after insert on public.project_updates for each row execute function public.update_tell();

-- Cycles that start and end -------------------------------------------------------------------------------------------

-- How a cycle stands now. Cancelled tasks don't count.
create function public.cycle_count(p_cycle uuid) returns table (total int, done int, work numeric, worked numeric) language sql stable security definer set search_path = '' as $$
  select count(*)::int, count(t.done_at)::int, coalesce(sum(t.estimate), 0), coalesce(sum(t.estimate) filter (where t.done_at is not null), 0)
    from public.tasks t join public.project_states s on s.id = t.state_id where t.cycle_id = p_cycle and t.trashed_at is null and s.kind <> 'cancelled';
$$;
create function public.cycle_day(p_cycle uuid, p_day date) returns void language sql security definer set search_path = '' as $$
  insert into public.cycle_days (cycle_id, day, total, done, work, worked) select p_cycle, p_day, n.total, n.done, n.work, n.worked from public.cycle_count(p_cycle) n on conflict do nothing;
$$;
-- Ends a cycle and moves what's unfinished to another one, or leaves it when there's none.
create function public.cycle_close(c public.cycles, p_to uuid) returns int language plpgsql security definer set search_path = '' as $$
declare n record; moved int := 0; was text := coalesce(current_setting('flex.copy', true), ''); ours text := coalesce(current_setting('flex.task', true), '');
begin
  select * into n from public.cycle_count(c.id);
  -- In each task's history, without news for anyone.
  perform set_config('flex.copy', 'on', true);
  perform set_config('flex.task', 'on', true);
  if p_to is not null then
    update public.tasks t set cycle_id = p_to where t.cycle_id = c.id and t.done_at is null and t.trashed_at is null;
    get diagnostics moved = row_count;
  end if;
  if c.ended_at is null then
    delete from public.cycle_days d where d.cycle_id = c.id and d.day >= c.end_on;
    insert into public.cycle_days (cycle_id, day, total, done, work, worked) values (c.id, c.end_on, n.total, n.done, n.work, n.worked);
    update public.cycles x set ended_at = now(), end_on = c.end_on, result = jsonb_build_object('total', n.total, 'done', n.done, 'work', n.work, 'worked', n.worked, 'moved', moved) where x.id = c.id;
  elsif moved > 0 then
    update public.cycles x set result = x.result || jsonb_build_object('moved', coalesce((x.result ->> 'moved')::int, 0) + moved) where x.id = c.id;
  end if;
  perform set_config('flex.copy', was, true);
  perform set_config('flex.task', ours, true);
  return moved;
end $$;
-- By hand: ends the running cycle today, or moves what's left in one that has ended.
create function public.cycle_end(p_cycle uuid, p_to uuid default null) returns int language plpgsql security definer set search_path = '' as $$
declare c public.cycles; today date;
begin
  select * into c from public.cycles x where x.id = p_cycle and public.can_project(x.project_id) for update;
  if c.id is null then raise exception 'Cycle not found'; end if;
  today := public.agency_today(c.workspace_id);
  if c.start_on > today then raise exception 'This cycle hasn''t started'; end if;
  if p_to is not null and not exists (select 1 from public.cycles x where x.id = p_to and x.id <> c.id and x.project_id = c.project_id and x.ended_at is null) then raise exception 'Pick a cycle that hasn''t ended'; end if;
  if c.ended_at is null then c.end_on := least(c.end_on, today); end if;
  return public.cycle_close(c, p_to);
end $$;

-- The last day of a cycle that starts on this one.
create function public.cycle_last(p public.projects, p_start date) returns date language sql stable security definer set search_path = '' as $$
  select case p.cycle_every when 'week' then p_start + 6 when 'two_weeks' then p_start + 13
    else public.billing_from(p_start + 1, coalesce(case when p.cycle_every = 'billing' then (select b.anchor from public.billing b where b.company_id = p.company_id) end, extract(day from coalesce(p.cycle_from, p_start))::int)) - 1 end;
$$;
-- A project that makes its own cycles has one for today and the one after it. One added by hand is left where it is, and the days before it are filled.
create function public.cycles_ahead(p public.projects, p_today date) returns void language plpgsql security definer set search_path = '' as $$
declare s date; e date; c public.cycles; d date := greatest(p_today, coalesce(p.cycle_from, p_today)); i int := 0;
begin
  if p.cycle_every is null or not 'cycles' = any (p.parts) or p.archived_at is not null or p.status in ('hold', 'done') then return; end if;
  while i < 2 loop
    i := i + 1;
    select * into c from public.cycles x where x.project_id = p.id and x.start_on <= d and x.end_on >= d;
    if c.id is null then
      s := coalesce(greatest((select max(x.end_on) from public.cycles x where x.project_id = p.id and x.end_on < d) + 1, p.cycle_from), d);
      -- After a break, days that are over aren't made up for.
      if s < d and p.cycle_every in ('week', 'two_weeks') then s := s + (d - s) / (public.cycle_last(p, s) - s + 1) * (public.cycle_last(p, s) - s + 1); end if;
      loop
        e := public.cycle_last(p, s);
        exit when e >= d;
        s := e + 1;
      end loop;
      e := least(e, (select min(x.start_on) from public.cycles x where x.project_id = p.id and x.start_on > d) - 1);
      insert into public.cycles (workspace_id, project_id, start_on, end_on) values (p.workspace_id, p.id, s, e) returning * into c;
    end if;
    exit when c.start_on > p_today;
    d := c.end_on + 1;
  end loop;
end $$;
-- Right after it's turned on, so nobody waits for the job.
create function public.cycles_now() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.cycles_ahead(new, public.agency_today(new.workspace_id));
  return null;
end $$;
create trigger cycles_now after update on public.projects for each row
  when (new.cycle_every is not null and (new.cycle_every, new.parts, new.cycle_from, new.status, new.archived_at) is distinct from (old.cycle_every, old.parts, old.cycle_from, old.status, old.archived_at)) execute function public.cycles_now();

-- One agency's time zone that nobody knows would stop the jobs of all.
create function public.guard_timezone() returns trigger language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.timezone;
  return new;
exception when invalid_parameter_value then raise exception 'Pick a time zone from the list';
end $$;
create trigger guard_timezone before insert or update of timezone on public.workspaces for each row execute function public.guard_timezone();
do $$
declare w record;
begin
  for w in select x.id, x.timezone from public.workspaces x loop
    begin perform now() at time zone w.timezone;
    exception when invalid_parameter_value then update public.workspaces x set timezone = 'America/New_York' where x.id = w.id; end;
  end loop;
end $$;

-- Every minute, by the day it is where the agency is. A problem in one project never stops the others.
create function public.plan_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare q record; p public.projects; c public.cycles; r public.task_repeats; today date; d date; n date;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('plan-tick', 0)) then return; end if;
  -- The next cycle is there before the last one ends, so unfinished tasks have somewhere to go.
  for q in select x a, (p_now at time zone w.timezone)::date today from public.projects x join public.workspaces w on w.id = x.workspace_id
    where x.cycle_every is not null and 'cycles' = any (x.parts) and x.archived_at is null and x.status not in ('hold', 'done')
      and not exists (select 1 from public.cycles y join public.cycles z on z.project_id = y.project_id and z.start_on = y.end_on + 1
        where y.project_id = x.id and (p_now at time zone w.timezone)::date between y.start_on and y.end_on) loop
    p := q.a; today := q.today;
    begin perform public.cycles_ahead(p, today); exception when others then raise warning 'cycles of %: %', p.id, sqlerrm; end;
  end loop;
  for q in select x a, (p_now at time zone w.timezone)::date today from public.cycles x join public.workspaces w on w.id = x.workspace_id
    where x.ended_at is null and x.start_on <= (p_now at time zone w.timezone)::date order by x.start_on loop
    today := q.today;
    begin
      -- As it is now: someone may have ended it since the list was made.
      select * into c from public.cycles x where x.id = (q.a).id and x.ended_at is null for update;
      continue when c.id is null;
      if c.end_on < today then
        select * into p from public.projects x where x.id = c.project_id;
        perform public.cycle_close(c, case when p.cycle_roll then (select x.id from public.cycles x where x.project_id = c.project_id and x.ended_at is null and x.start_on > c.start_on and x.end_on >= today order by x.start_on limit 1) end);
      elsif today > c.start_on and not exists (select 1 from public.cycle_days y where y.cycle_id = c.id and y.day = today - 1) then
        perform public.cycle_day(c.id, today - 1);
      end if;
    exception when others then raise warning 'cycle %: %', c.id, sqlerrm; end;
  end loop;
  for q in select x a, (p_now at time zone w.timezone)::date today from public.task_repeats x join public.workspaces w on w.id = x.workspace_id
    where x.paused_at is null and x.next_on <= (p_now at time zone w.timezone)::date loop
    today := q.today;
    begin
      select * into r from public.task_repeats x where x.id = (q.a).id and x.paused_at is null and x.next_on <= today for update;
      continue when r.id is null;
      perform set_config('flex.task', 'on', true);
      select * into p from public.projects x where x.id = r.project_id;
      d := r.next_on;
      loop n := public.repeat_next(r, d); exit when n is null or n > today or n > r.until_on; d := n; end loop;
      update public.task_repeats x set next_on = case when n <= coalesce(r.until_on, n) then n end, last_on = d, problem = null where x.id = r.id;
      if p.archived_at is null and p.status not in ('hold', 'done') then
        begin
          perform public.seed_task(p.id, r.data, d, r.created_by, null, jsonb_strip_nulls(jsonb_build_object('repeat', r.id, 'on', d,
            'cycle', case when r.to_cycle then (select x.id from public.cycles x where x.project_id = p.id and x.ended_at is null and x.start_on <= today and x.end_on >= today) end)));
        exception when unique_violation then null; when others then update public.task_repeats x set problem = left(sqlerrm, 300) where x.id = r.id;
        end;
      end if;
    exception when others then raise warning 'repeating task %: %', r.id, sqlerrm; end;
  end loop;
  for q in select x a, y b, pr.archived_at is not null or pr.status in ('hold', 'done') still from public.task_repeats x join public.cycles y on y.project_id = x.project_id join public.projects pr on pr.id = x.project_id join public.workspaces w on w.id = x.workspace_id
    where x.every = 'cycle' and x.paused_at is null and y.ended_at is null and y.start_on <= (p_now at time zone w.timezone)::date and y.start_on >= x.start_on and y.start_on <= coalesce(x.until_on, y.start_on)
      and y.start_on > coalesce(x.last_on, '-infinity') and x.last_cycle is distinct from y.id order by y.start_on loop
    c := q.b;
    begin
      select * into r from public.task_repeats x where x.id = (q.a).id and x.paused_at is null and x.last_cycle is distinct from c.id for update;
      continue when r.id is null;
      perform set_config('flex.task', 'on', true);
      update public.task_repeats x set last_on = c.start_on, last_cycle = c.id, problem = null where x.id = r.id;
      -- On hold, this one is left out for good, like the ones that go by day.
      continue when q.still;
      perform public.seed_task(r.project_id, r.data, c.start_on, r.created_by, null, jsonb_build_object('repeat', r.id, 'on', c.start_on, 'cycle', c.id));
    exception when unique_violation then null;
    when others then
      update public.task_repeats x set last_on = c.start_on, last_cycle = c.id, problem = left(sqlerrm, 300) where x.id = r.id;
    end;
  end loop;
  perform set_config('flex.task', 'off', true);
end $$;

-- What the screens ask ------------------------------------------------------------------------------------------------

-- How far each cycle, module and milestone is, of one project or of all. Cancelled tasks don't count.
create function public.plan_progress(p_ws uuid, p_project uuid default null) returns table (kind text, id uuid, total int, done int, late int, work numeric, worked numeric) language sql stable set search_path = '' as $$
  with t as materialized (select x.cycle_id, x.milestone_id, x.modules, x.done_at, x.estimate, x.done_at is null and x.due_at < public.agency_today(p_ws) late from public.tasks x join public.project_states s on s.id = x.state_id
      where x.workspace_id = p_ws and (p_project is null or x.project_id = p_project) and s.kind <> 'cancelled' and (x.cycle_id is not null or x.milestone_id is not null or x.modules <> '{}')),
    one as (select 'cycle' kind, t.cycle_id id, t.done_at, t.estimate, t.late from t where t.cycle_id is not null
      union all select 'milestone', t.milestone_id, t.done_at, t.estimate, t.late from t where t.milestone_id is not null
      union all select 'module', m, t.done_at, t.estimate, t.late from t cross join unnest(t.modules) m)
  select o.kind, o.id, count(*)::int, count(o.done_at)::int, count(*) filter (where o.late)::int, coalesce(sum(o.estimate), 0), coalesce(sum(o.estimate) filter (where o.done_at is not null), 0) from one o group by 1, 2;
$$;

-- The subtasks of a template, under a task that was just made from it.
create function public.task_add_subs(p_task uuid, p_subs jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks; sub jsonb; today date;
begin
  select * into t from public.tasks x where x.id = p_task and public.can_task(x.id);
  if t.project_id is null or t.archived_at is not null then raise exception 'Task not found'; end if;
  today := public.agency_today(t.workspace_id);
  for sub in select * from jsonb_array_elements(coalesce(public.seed_ready(jsonb_build_object('title', 'x', 'subs', p_subs)) -> 'subs', '[]')) loop perform public.seed_task(t.project_id, sub, today, auth.uid(), t.id); end loop;
end $$;

-- What happened in a project last, newest first.
create function public.project_activity(p_project uuid, p_before bigint default null) returns table (id bigint, field text, was jsonb, now jsonb, actor_id uuid, created_at timestamptz, task_id uuid, title text, number int) language sql stable security definer set search_path = '' as $$
  select e.id, e.field, e.was, e.now, e.actor_id, e.created_at, t.id, t.title, t.number from public.task_events e join public.tasks t on t.id = e.task_id
    where public.can_project(p_project) and t.project_id = p_project and t.trashed_at is null and (p_before is null or e.id < p_before) order by e.id desc limit 30;
$$;

-- What the last update of each project says.
create function public.project_health(p_ws uuid) returns table (project_id uuid, health text, created_at timestamptz) language sql stable set search_path = '' as $$
  select distinct on (u.project_id) u.project_id, u.health, u.created_at from public.project_updates u where u.workspace_id = p_ws order by u.project_id, u.created_at desc;
$$;

-- Templates of projects -----------------------------------------------------------------------------------------------

-- A project as data. Every date counts from `base`: the project's first day, or the earliest date in it. Files and comments stay behind,
-- and so do cancelled tasks, and pictures unless it's for a copy.
create function public.project_picture(p_project uuid, p_tasks boolean, p_pictures boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.projects; base date; tasks_ jsonb := '[]'; rel jsonb := '[]';
begin
  select * into p from public.projects x where x.id = p_project;
  base := coalesce(p.start_on, least((select min(least(t.start_on, t.due_at)) from public.tasks t where t.project_id = p.id and t.trashed_at is null and t.archived_at is null),
    (select min(least(m.start_on, m.due_on)) from public.modules m where m.project_id = p.id), (select min(m.due_on) from public.milestones m where m.project_id = p.id), p.due_on), public.agency_today(p.workspace_id));
  if p_tasks then
    if (select count(*) from public.tasks t where t.project_id = p.id and t.trashed_at is null and t.archived_at is null) > 1000 then raise exception 'A template can hold 1,000 tasks'; end if;
    with recursive kept as materialized (select t.id, t.parent_id from public.tasks t join public.project_states s on s.id = t.state_id where t.project_id = p.id and t.trashed_at is null and t.archived_at is null and s.kind <> 'cancelled'),
      deep as (select t.id, 0 lvl from kept t where not exists (select 1 from kept u where u.id = t.parent_id) union all select t.id, d.lvl + 1 from deep d join kept t on t.parent_id = d.id)
      select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key', t.id, 'up', t.parent_id, 'state', t.state_id, 'title', t.title, 'description', nullif(t.description, ''),
          'doc', case when p_pictures then t.doc else public.rich_drop(t.doc) end, 'priority', t.priority, 'assignees', t.assignees, 'labels', t.labels, 'estimate', t.estimate, 'modules', t.modules, 'milestone', t.milestone_id,
          'start_in', t.start_on - base, 'due_in', t.due_at - base, 'position', t.board_position, 'links', (select jsonb_agg(jsonb_build_object('url', l.url, 'title', l.title) order by l.created_at) from public.task_links l where l.task_id = t.id))) order by d.lvl, t.number), '[]')
        into tasks_ from deep d join public.tasks t on t.id = d.id;
    select coalesce(jsonb_agg(jsonb_build_object('a', r.a, 'b', r.b, 'kind', r.kind)), '[]') into rel from public.task_relations r join public.tasks a on a.id = r.a join public.tasks b on b.id = r.b
      where a.project_id = p.id and b.project_id = p.id and a.trashed_at is null and b.trashed_at is null and a.archived_at is null and b.archived_at is null;
  end if;
  return jsonb_build_object('color', p.color, 'description', p.description, 'parts', p.parts, 'estimate_in', p.estimate_in, 'cycle_every', p.cycle_every, 'cycle_roll', p.cycle_roll, 'days', p.due_on - base,
    'states', (select jsonb_agg(jsonb_build_object('key', s.id, 'name', s.name, 'kind', s.kind) order by s.position) from public.project_states s where s.project_id = p.id),
    'labels', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'color', l.color, 'grp', l.grp) order by l.position, l.name), '[]') from public.task_labels l where l.project_id = p.id),
    'modules', (select coalesce(jsonb_agg(jsonb_build_object('key', m.id, 'name', m.name, 'about', m.about, 'lead', m.lead_id, 'start_in', m.start_on - base, 'due_in', m.due_on - base) order by m.position), '[]') from public.modules m where m.project_id = p.id),
    'milestones', (select coalesce(jsonb_agg(jsonb_build_object('key', m.id, 'name', m.name, 'about', m.about, 'due_in', m.due_on - base) order by m.due_on, m.created_at), '[]') from public.milestones m where m.project_id = p.id),
    'repeats', (select coalesce(jsonb_agg(jsonb_build_object('every', r.every, 'step', r.step, 'days', r.days, 'start_in', greatest(r.start_on - base, 0), 'until_in', case when r.until_on is not null then greatest(r.until_on - base, 0) end, 'to_cycle', r.to_cycle, 'data', r.data) order by r.created_at), '[]') from public.task_repeats r where r.project_id = p.id and r.paused_at is null and (r.until_on is null or r.until_on >= public.agency_today(p.workspace_id))),
    'templates', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'data', t.data) order by t.created_at), '[]') from public.task_templates t where t.project_id = p.id),
    'tasks', tasks_, 'relations', rel);
end $$;

-- A seed with the modules and milestone of the new project in place of the old one's.
create function public.seed_moved(s jsonb, p_map jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select (s - 'modules' - 'milestone') || jsonb_strip_nulls(jsonb_build_object('modules', (select jsonb_agg(p_map ->> m) filter (where p_map ? m) from jsonb_array_elements_text(coalesce(s -> 'modules', '[]')) m), 'milestone', p_map ->> (s ->> 'milestone')));
$$;

-- Fills a project that was just made. The dates count from p_start.
create function public.project_fill(p_project uuid, d jsonb, p_start date) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects; map jsonb := '{}'; x jsonb; made uuid; s text; f record; pics jsonb; i int := 0; first_ uuid;
begin
  select * into p from public.projects y where y.id = p_project;
  perform set_config('flex.task', 'on', true);
  perform set_config('flex.copy', 'on', true);
  -- One email says how many tasks someone got. The Inbox isn't filled with them.
  perform set_config('flex.still', 'on', true);
  delete from public.project_states y where y.project_id = p.id;
  for x in select * from jsonb_array_elements(d -> 'states') loop
    i := i + 1;
    insert into public.project_states (project_id, name, kind, position) values (p.id, x ->> 'name', x ->> 'kind', i) returning id into made;
    map := map || jsonb_build_object(x ->> 'key', made);
    if x ->> 'kind' not in ('done', 'cancelled') then map := map || jsonb_build_object('open:' || (x ->> 'key'), made); end if;
  end loop;
  insert into public.task_labels (workspace_id, project_id, name, color, grp, position) select p.workspace_id, p.id, l ->> 'name', l ->> 'color', coalesce(l ->> 'grp', ''), n from jsonb_array_elements(d -> 'labels') with ordinality z (l, n) on conflict do nothing;
  for x in select * from jsonb_array_elements(d -> 'modules') loop
    insert into public.modules (workspace_id, project_id, name, about, lead_id, start_on, due_on) values (p.workspace_id, p.id, x ->> 'name', coalesce(x ->> 'about', ''), case when public.project_sees(p, (x ->> 'lead')::uuid) then (x ->> 'lead')::uuid end, p_start + (x ->> 'start_in')::int, p_start + (x ->> 'due_in')::int) returning id into made;
    map := map || jsonb_build_object(x ->> 'key', made);
  end loop;
  for x in select * from jsonb_array_elements(d -> 'milestones') loop
    insert into public.milestones (workspace_id, project_id, name, about, due_on) values (p.workspace_id, p.id, x ->> 'name', coalesce(x ->> 'about', ''), p_start + (x ->> 'due_in')::int) returning id into made;
    map := map || jsonb_build_object(x ->> 'key', made);
  end loop;
  first_ := public.project_state(p.id, array['todo', 'backlog', 'doing']);
  for x in select * from jsonb_array_elements(coalesce(d -> 'tasks', '[]')) loop
    -- Pictures are copied along with the text that shows them.
    s := x ->> 'doc'; pics := '[]';
    if s like '%"picture"%' then
      for f in select y.id, gen_random_uuid() new_id from public.task_files y where y.task_id = (x ->> 'key')::uuid and y.workspace_id = p.workspace_id and y.inline and position(y.id::text in s) > 0 loop
        s := replace(s, f.id::text, f.new_id::text);
        pics := pics || jsonb_build_object('was', f.id, 'now', f.new_id);
      end loop;
    end if;
    insert into public.tasks (workspace_id, project_id, parent_id, state_id, title, description, doc, priority, assignees, labels, estimate, modules, milestone_id, start_on, due_at)
      values (p.workspace_id, p.id, (map ->> (x ->> 'up'))::uuid, coalesce((map ->> ('open:' || (x ->> 'state')))::uuid, first_), x ->> 'title', coalesce(x ->> 'description', ''), s::jsonb, coalesce(x ->> 'priority', 'none'),
        array(select a::uuid from jsonb_array_elements_text(coalesce(x -> 'assignees', '[]')) a where public.project_sees(p, a::uuid)), array(select jsonb_array_elements_text(coalesce(x -> 'labels', '[]'))), (x ->> 'estimate')::numeric,
        array(select (map ->> m)::uuid from jsonb_array_elements_text(coalesce(x -> 'modules', '[]')) m where map ? m), (map ->> (x ->> 'milestone'))::uuid, p_start + (x ->> 'start_in')::int, p_start + (x ->> 'due_in')::int) returning id into made;
    -- A new task has no place on the board until it's given one.
    if x ? 'position' then update public.tasks t set board_position = (x ->> 'position')::double precision where t.id = made; end if;
    map := map || jsonb_build_object(x ->> 'key', made);
    insert into public.task_files (id, workspace_id, task_id, name, data, inline) select (y ->> 'now')::uuid, o.workspace_id, made, o.name, o.data, true from jsonb_array_elements(pics) y join public.task_files o on o.id = (y ->> 'was')::uuid;
    insert into public.task_links (workspace_id, task_id, url, title) select p.workspace_id, made, l ->> 'url', coalesce(l ->> 'title', '') from jsonb_array_elements(coalesce(x -> 'links', '[]')) l;
  end loop;
  insert into public.task_relations (workspace_id, a, b, kind) select p.workspace_id, (map ->> (r ->> 'a'))::uuid, (map ->> (r ->> 'b'))::uuid, r ->> 'kind' from jsonb_array_elements(coalesce(d -> 'relations', '[]')) r where map ? (r ->> 'a') and map ? (r ->> 'b') on conflict do nothing;
  perform set_config('flex.task', 'off', true);
  perform set_config('flex.copy', 'off', true);
  perform set_config('flex.still', 'off', true);
  insert into public.task_templates (workspace_id, project_id, name, data) select p.workspace_id, p.id, t ->> 'name', public.seed_moved(t -> 'data', map) from jsonb_array_elements(coalesce(d -> 'templates', '[]')) t;
  insert into public.task_repeats (workspace_id, project_id, every, step, days, start_on, until_on, to_cycle, data)
    select p.workspace_id, p.id, r ->> 'every', (r ->> 'step')::int, array(select jsonb_array_elements_text(r -> 'days')::int), p_start + (r ->> 'start_in')::int, p_start + (r ->> 'until_in')::int, coalesce((r ->> 'to_cycle')::boolean, false), public.seed_moved(r -> 'data', map) from jsonb_array_elements(coalesce(d -> 'repeats', '[]')) r;
  update public.projects y set color = d ->> 'color', description = coalesce(d ->> 'description', ''), parts = array(select jsonb_array_elements_text(d -> 'parts')), estimate_in = d ->> 'estimate_in', cycle_roll = coalesce((d ->> 'cycle_roll')::boolean, true),
    cycle_every = d ->> 'cycle_every', cycle_from = case when d ->> 'cycle_every' is not null then p_start end, start_on = p_start, due_on = p_start + greatest((d ->> 'days')::int, 0) where y.id = p.id;
end $$;

-- A new project from a template, or as a copy of another one.
create function public.project_make(p_ws uuid, p_name text, p_company uuid default null, p_private boolean default false, p_template uuid default null, p_copy uuid default null, p_start date default null, p_tasks boolean default true) returns uuid language plpgsql security definer set search_path = '' as $$
declare d jsonb; pid uuid; src public.projects;
begin
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if p_template is not null then
    select t.data into d from public.project_templates t where t.id = p_template and t.workspace_id = p_ws;
    if d is null then raise exception 'Template not found'; end if;
  elsif p_copy is not null then
    select * into src from public.projects p where p.id = p_copy and p.workspace_id = p_ws and public.can_project(p.id);
    if src.id is null then raise exception 'Project not found'; end if;
    d := public.project_picture(p_copy, p_tasks, true);
  end if;
  pid := public.project_create(p_ws, p_name, p_company, p_private);
  if src.id is not null then
    insert into public.project_members (project_id, workspace_id, user_id) select pid, p_ws, m.user_id from public.project_members m where m.project_id = src.id
      union select pid, p_ws, src.lead_id where src.lead_id is not null on conflict do nothing;
  end if;
  if d is not null then perform public.project_fill(pid, d, coalesce(p_start, public.agency_today(p_ws))); end if;
  return pid;
end $$;

-- Saves a project as a template, new or in place of one.
create function public.project_template_save(p_project uuid, p_name text, p_about text default '', p_tasks boolean default true, p_id uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare ws uuid; made uuid; d jsonb;
begin
  if not public.can_manage_project(p_project) then raise exception 'Only the project lead and admins can save it as a template'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'A name is needed'; end if;
  select p.workspace_id into ws from public.projects p where p.id = p_project;
  if exists (select 1 from public.project_templates t where t.workspace_id = ws and lower(t.name) = lower(btrim(p_name)) and t.id is distinct from p_id) then raise exception 'Another template has this name'; end if;
  d := public.project_picture(p_project, p_tasks, false);
  if length(d::text) > 8000000 then raise exception 'This project is too large for a template. Save it without its tasks'; end if;
  if p_id is null then
    insert into public.project_templates (workspace_id, name, about, data) values (ws, btrim(p_name), coalesce(p_about, ''), d) returning id into made;
  else
    update public.project_templates t set name = btrim(p_name), about = coalesce(p_about, ''), data = d, saved_at = now() where t.id = p_id and t.workspace_id = ws and (t.created_by = auth.uid() or public.is_admin(ws)) returning t.id into made;
    if made is null then raise exception 'Only the person who made this template, or an admin, can change it'; end if;
  end if;
  return made;
end $$;

-- What was there before -----------------------------------------------------------------------------------------------

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure);
begin
  if position(p_from in was) = 0 then raise exception '% has changed: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'default_assignee' then 'uuid' end$a$,
  $b$when 'default_assignee' then 'uuid' when 'parts' then 'text[]' when 'estimate_in' then 'text' when 'cycle_every' then 'text' when 'cycle_from' then 'date' when 'cycle_roll' then 'boolean' end$b$);
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'labels' then 'text[]' end$a$, $b$when 'labels' then 'text[]' when 'cycle_id' then 'uuid' when 'milestone_id' then 'uuid' when 'modules' then 'uuid[]' end$b$);
select public.patch_function('public.guard_task()', $a$  if new.due_at < new.start_on then$a$, $b$  -- A cycle, a milestone and modules belong to one project.
  if tg_op = 'UPDATE' and moved then new.cycle_id := null; new.milestone_id := null; new.modules := '{}'; end if;
  if new.project_id is null then new.cycle_id := null; new.milestone_id := null; new.modules := '{}'; end if;
  if not ours then
    if tg_op = 'INSERT' then new.repeat_id := null; new.repeat_on := null;
    else new.repeat_on := old.repeat_on; if new.repeat_id is not null then new.repeat_id := old.repeat_id; end if; end if;
  end if;
  if new.cycle_id is not null and not ours and (tg_op = 'INSERT' or new.cycle_id is distinct from old.cycle_id) and exists (select 1 from public.cycles c where c.id = new.cycle_id and c.ended_at is not null) then raise exception 'This cycle has ended'; end if;
  if new.modules <> '{}' and (tg_op = 'INSERT' or new.modules is distinct from old.modules) then
    new.modules := array(select m.id from public.modules m where m.project_id = new.project_id and m.id = any (new.modules) order by m.position);
  end if;
  if new.due_at < new.start_on then$b$);
select public.patch_function('public.guard_task()', 'An estimate is between 0.01 and 99,999 hours', 'An estimate is between 0.01 and 99,999');
select public.patch_function('public.task_after()', $a$      if wrote then insert$a$, $b$      -- Told apart from moving to another project, which takes these off by itself.
      if new.project_id is not distinct from old.project_id then
        if new.cycle_id is distinct from old.cycle_id then insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (new.workspace_id, new.id, auth.uid(), 'cycle', (select to_jsonb(c.name) from public.cycles c where c.id = old.cycle_id), (select to_jsonb(c.name) from public.cycles c where c.id = new.cycle_id)); end if;
        if new.milestone_id is distinct from old.milestone_id then insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (new.workspace_id, new.id, auth.uid(), 'milestone', (select to_jsonb(m.name) from public.milestones m where m.id = old.milestone_id), (select to_jsonb(m.name) from public.milestones m where m.id = new.milestone_id)); end if;
        if new.modules is distinct from old.modules then insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (new.workspace_id, new.id, auth.uid(), 'modules', (select jsonb_agg(m.name order by m.position) from public.modules m where m.id = any (old.modules)), (select jsonb_agg(m.name order by m.position) from public.modules m where m.id = any (new.modules))); end if;
      end if;
      if wrote then insert$b$);
select public.patch_function('public.task_event_tell()', $a$when 'estimate' then 'Changed the estimate'$a$, $b$when 'estimate' then 'Changed the estimate' when 'modules' then 'Changed the modules'
    when 'cycle' then coalesce('Moved it to ' || (new.now #>> '{}'), 'Took it out of its cycle') when 'milestone' then coalesce('Moved it to the milestone ' || (new.now #>> '{}'), 'Took it out of its milestone')$b$);
-- A copy in the same project stays in its cycle, milestone and modules.
select public.patch_function('public.task_copy(uuid, uuid)', $a$  insert into public.task_files (id,$a$, $b$  if to_ is not null and to_ = t.project_id then
    perform set_config('flex.still', 'on', true);
    update public.tasks x set milestone_id = t.milestone_id, modules = t.modules, cycle_id = (select c.id from public.cycles c where c.id = t.cycle_id and c.ended_at is null) where x.id = made;
    perform set_config('flex.still', 'off', true);
  end if;
  insert into public.task_files (id,$b$);
-- A project's own files count wherever a file is added.
select public.patch_function('public.guard_file()', $a$(select coalesce(sum(x.size), 0) from public.task_files x where x.workspace_id = new.workspace_id)$a$,
  $b$(select coalesce(sum(x.size), 0) from public.task_files x where x.workspace_id = new.workspace_id) + (select coalesce(sum(x.size), 0) from public.project_files x where x.workspace_id = new.workspace_id)$b$);
select public.patch_function('public.form_upload(uuid, text, text, text, text, text)', $a$(select coalesce(sum(x.size), 0) from public.task_files x where x.workspace_id = f.workspace_id)$a$,
  $b$(select coalesce(sum(x.size), 0) from public.task_files x where x.workspace_id = f.workspace_id) + (select coalesce(sum(x.size), 0) from public.project_files x where x.workspace_id = f.workspace_id)$b$);
drop function public.patch_function(text, text, text);

revoke execute on function public.guard_timezone(), public.can_cycle(uuid), public.can_notice(uuid, uuid), public.rich_drop(jsonb), public.seed_ready(jsonb, int), public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb), public.guard_cycle(), public.guard_plan(), public.module_gone(),
  public.repeat_next(public.task_repeats, date), public.guard_repeat(), public.guard_task_template(), public.storage_used(uuid), public.guard_update(), public.update_tell(), public.cycle_count(uuid), public.cycle_day(uuid, date), public.cycle_close(public.cycles, uuid),
  public.cycle_end(uuid, uuid), public.cycle_last(public.projects, date), public.cycles_ahead(public.projects, date), public.cycles_now(), public.plan_tick(timestamptz), public.plan_progress(uuid, uuid), public.task_add_subs(uuid, jsonb), public.project_activity(uuid, bigint), public.project_health(uuid),
  public.project_picture(uuid, boolean, boolean), public.seed_moved(jsonb, jsonb), public.project_fill(uuid, jsonb, date), public.project_make(uuid, text, uuid, boolean, uuid, uuid, date, boolean), public.project_template_save(uuid, text, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.can_cycle(uuid), public.can_notice(uuid, uuid), public.cycle_end(uuid, uuid), public.plan_progress(uuid, uuid), public.agency_today(uuid), public.task_add_subs(uuid, jsonb), public.project_activity(uuid, bigint), public.project_health(uuid),
  public.project_make(uuid, text, uuid, boolean, uuid, uuid, date, boolean), public.project_template_save(uuid, text, text, boolean, uuid) to authenticated, service_role;
grant execute on function public.plan_tick(timestamptz), public.repeat_next(public.task_repeats, date) to service_role;
