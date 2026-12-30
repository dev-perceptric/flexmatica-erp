-- Time: what people logged on tasks, and one running timer for each person.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure);
begin
  if position(p_from in was) = 0 then raise exception '% has changed: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

alter table public.projects drop constraint projects_parts, add constraint projects_parts check (parts <@ array['cycles', 'modules', 'milestones', 'time']),
  -- What a new entry starts as.
  add column billable boolean not null default true;
grant update (billable) on public.projects to authenticated;

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid not null,
  -- Empty once the task is deleted for good. Its title stays.
  task_id uuid references public.tasks (id) on delete set null,
  title text not null default '',
  -- Someone who left the team stays known by their email address.
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  person text not null default '',
  day date not null,
  minutes int not null check (minutes between 1 and 1440),
  note text not null default '' check (length(note) <= 2000),
  billable boolean not null default true,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  constraint time_entries_project_fkey foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index time_entries_days on public.time_entries (workspace_id, day);
create index time_entries_project on public.time_entries (project_id, day);
create index time_entries_task on public.time_entries (task_id);

create table public.timers (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  -- Where it's logged. A task taken out of its project later still has its time there.
  project_id uuid not null references public.projects (id) on delete cascade,
  -- The day it began, which is the day it's logged on.
  day date not null,
  -- Counted before the last pause. Empty `since` means it's paused.
  seconds int not null default 0,
  since timestamptz,
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index timers_task on public.timers (task_id);
create index timers_project on public.timers (project_id);

alter table public.time_entries enable row level security;
alter table public.timers enable row level security;
create policy "who opens the project" on public.time_entries for select to authenticated using (public.is_member(workspace_id) and public.can_project(project_id));
create policy "your own" on public.time_entries for insert to authenticated with check (user_id = auth.uid() and public.can_task(task_id));
create policy "yours or an admin's" on public.time_entries for update to authenticated using (public.can_project(project_id) and (user_id = auth.uid() or public.is_admin(workspace_id)));
create policy "yours or an admin's to delete" on public.time_entries for delete to authenticated using (public.can_project(project_id) and (user_id = auth.uid() or public.is_admin(workspace_id)));
create policy "your own" on public.timers for select to authenticated using (user_id = auth.uid());
grant select, delete on public.time_entries to authenticated;
grant insert (workspace_id, task_id, day, minutes, note, billable), update (day, minutes, note, billable) on public.time_entries to authenticated;
grant select on public.timers to authenticated;
grant all on public.time_entries, public.timers to service_role;

-- An entry follows its task's project, and says who and what by itself.
create function public.guard_time() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; p public.projects; own boolean := coalesce(current_setting('flex.time', true), '') = 'on';
begin
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  if own then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    -- This runs before the row rules do, so nothing is said about a task that isn't open to them.
    if auth.uid() is not null and not public.can_task(new.task_id) then raise exception 'This task is gone'; end if;
    -- Moving it to another project waits, so the entry goes along.
    select * into t from public.tasks x where x.id = new.task_id for share;
    if t.id is null or t.workspace_id <> new.workspace_id then raise exception 'This task is gone'; end if;
    if t.project_id is null then raise exception 'Time is logged on tasks in a project'; end if;
    new.project_id := t.project_id; new.title := t.title; new.user_id := coalesce(auth.uid(), new.user_id);
    new.person := coalesce((select u.email from auth.users u where u.id = new.user_id), '');
  else
    select * into t from public.tasks x where x.id = old.task_id;
  end if;
  select * into p from public.projects x where x.id = coalesce(new.project_id, old.project_id);
  if p.archived_at is not null then raise exception 'This project is archived'; end if;
  if t.archived_at is not null then raise exception 'This task is archived. Restore it first.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'INSERT' and not 'time' = any (p.parts) then raise exception 'Time is off in this project'; end if;
  if new.day > public.agency_today(new.workspace_id) then raise exception 'Time can''t be logged on a day to come'; end if;
  if new.day < date '2000-01-01' then raise exception 'Pick a later day'; end if;
  new.note := btrim(new.note);
  if tg_op = 'UPDATE' then new.edited_at := now(); end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.time_entries for each row execute function public.guard_time();

-- Adding and taking away time, and changing how long or which day, is in the task's history. Nobody gets news of it.
create function public.time_after() returns trigger language plpgsql security definer set search_path = '' as $$
declare e public.time_entries := coalesce(new, old);
begin
  if tg_op = 'UPDATE' and new.minutes = old.minutes and new.day = old.day then return null; end if;
  if e.task_id is not null and exists (select 1 from public.tasks t where t.id = e.task_id) and auth.uid() is not null then
    insert into public.task_events (workspace_id, task_id, actor_id, field, was, now)
      values (e.workspace_id, e.task_id, auth.uid(), 'time', case when tg_op <> 'INSERT' then to_jsonb(old.minutes) end, case when tg_op <> 'DELETE' then to_jsonb(new.minutes) end);
  end if;
  return null;
end $$;
create trigger after_ after insert or update of minutes, day or delete on public.time_entries for each row execute function public.time_after();
select public.patch_function('public.task_event_tell()', $a$begin
  if coalesce$a$, $b$begin
  if new.field = 'time' then return null; end if;
  if coalesce$b$);

-- Time goes along to another project, and keeps the title of a task that goes for good.
create function public.time_follows() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.time_entries e set title = old.title where e.task_id = old.id;
    -- A timer that's on it is logged first. With the agency itself, everything goes.
    if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      insert into public.time_entries (workspace_id, project_id, title, user_id, person, day, minutes, billable)
        select r.workspace_id, r.project_id, old.title, r.user_id, coalesce(u.email, ''), r.day, least(public.timer_seconds(r) / 60, 1440), p.billable
          from public.timers r join public.projects p on p.id = r.project_id left join auth.users u on u.id = r.user_id where r.task_id = old.id and public.timer_seconds(r) >= 60;
    end if;
    delete from public.timers r where r.task_id = old.id;
    return old;
  end if;
  if new.project_id is not null then
    update public.time_entries e set project_id = new.project_id where e.task_id = new.id;
    update public.timers r set project_id = new.project_id where r.task_id = new.id;
  end if;
  return null;
end $$;
create trigger time_gone before delete on public.tasks for each row execute function public.time_follows();
create trigger time_moves after update of project_id on public.tasks for each row when (new.project_id is distinct from old.project_id) execute function public.time_follows();

-- Deleting the agency itself still takes everything.
create function public.project_has_time() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 1 and exists (select 1 from public.time_entries e where e.project_id = old.id) then raise exception 'Time is logged in this project, so it can only be archived'; end if;
  if pg_trigger_depth() = 1 and exists (select 1 from public.timers r where r.project_id = old.id) then raise exception 'A timer is on in this project. Stop it first, or archive the project.'; end if;
  return old;
end $$;
create trigger has_time before delete on public.projects for each row execute function public.project_has_time();

-- The timer --------------------------------------------------------------------------------------------------------------

create function public.timer_seconds(r public.timers) returns int language sql stable set search_path = '' as $$
  select least(r.seconds + coalesce(extract(epoch from now() - r.since), 0), 86400 * 30)::int;
$$;

-- Logs what's counted and takes the timer away. `p_minutes` is what the person made of it. Empty logs the timer as it is.
-- `p_task` is the task they were looking at. With another timer on by now, nothing happens and nothing comes back.
create function public.timer_log(p_ws uuid, p_minutes int, p_note text, p_billable boolean, p_task uuid default null) returns int language plpgsql security definer set search_path = '' as $$
declare r public.timers; t public.tasks; n int; p public.projects;
begin
  -- The task first and then the timer, in the order moving or deleting a task takes them.
  select x.* into t from public.timers r_ join public.tasks x on x.id = r_.task_id where r_.workspace_id = p_ws and r_.user_id = auth.uid() and (p_task is null or r_.task_id = p_task) for share of x;
  select * into r from public.timers x where x.workspace_id = p_ws and x.user_id = auth.uid() and x.task_id = t.id for update;
  if r.task_id is null then return null; end if;
  delete from public.timers x where x.workspace_id = p_ws and x.user_id = auth.uid();
  n := least(coalesce(p_minutes, public.timer_seconds(r) / 60), 1440);
  if n < 1 then return 0; end if;
  select * into p from public.projects x where x.id = r.project_id;
  -- What was counted is kept, even when the task was archived or the part turned off meanwhile.
  perform set_config('flex.time', 'on', true);
  insert into public.time_entries (workspace_id, project_id, task_id, title, user_id, person, day, minutes, note, billable)
    values (p_ws, r.project_id, t.id, t.title, auth.uid(), coalesce((select u.email from auth.users u where u.id = auth.uid()), ''), r.day, n, left(btrim(coalesce(p_note, '')), 2000), coalesce(p_billable, p.billable));
  perform set_config('flex.time', 'off', true);
  return n;
end $$;

-- Starts one on a task. One that runs on another task is logged first, and how many minutes that was comes back.
create function public.timer_start(p_task uuid) returns int language plpgsql security definer set search_path = '' as $$
declare t public.tasks; p public.projects; r public.timers; n int;
begin
  if not public.can_task(p_task) then raise exception 'This task is gone'; end if;
  select * into t from public.tasks x where x.id = p_task for share;
  select * into p from public.projects x where x.id = t.project_id;
  if p.id is null then raise exception 'Time is logged on tasks in a project'; end if;
  if not 'time' = any (p.parts) then raise exception 'Time is off in this project'; end if;
  if p.archived_at is not null then raise exception 'This project is archived'; end if;
  if t.archived_at is not null then raise exception 'This task is archived. Restore it first.'; end if;
  -- Two tabs that start one at the same moment take turns.
  perform pg_advisory_xact_lock(hashtextextended('timer:' || t.workspace_id || auth.uid(), 0));
  select * into r from public.timers x where x.workspace_id = t.workspace_id and x.user_id = auth.uid();
  if r.task_id = p_task then
    update public.timers x set since = coalesce(x.since, now()) where x.workspace_id = t.workspace_id and x.user_id = auth.uid();
    return null;
  end if;
  if r.task_id is not null then n := public.timer_log(t.workspace_id, null, null, null); end if;
  insert into public.timers (workspace_id, user_id, task_id, project_id, day, since) values (t.workspace_id, auth.uid(), p_task, p.id, public.agency_today(t.workspace_id), now());
  return n;
end $$;
create function public.timer_pause(p_ws uuid, p_task uuid default null) returns void language sql security definer set search_path = '' as $$
  update public.timers x set seconds = public.timer_seconds(x), since = null where x.workspace_id = p_ws and x.user_id = auth.uid() and x.since is not null and (p_task is null or x.task_id = p_task);
$$;
create function public.timer_discard(p_ws uuid, p_task uuid default null) returns void language sql security definer set search_path = '' as $$
  delete from public.timers x where x.workspace_id = p_ws and x.user_id = auth.uid() and (p_task is null or x.task_id = p_task);
$$;
-- The running timer with its task, for the sidebar on every page.
create function public.timer_now(p_ws uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('task_id', t.id, 'title', t.title, 'number', t.number, 'key', p.key, 'project_id', p.id, 'billable', p.billable, 'day', r.day, 'seconds', public.timer_seconds(r), 'running', r.since is not null)
  from public.timers r join public.tasks t on t.id = r.task_id left join public.projects p on p.id = t.project_id where r.workspace_id = p_ws and r.user_id = auth.uid();
$$;

-- Sums -------------------------------------------------------------------------------------------------------------------

-- Minutes on each task of a project, for the Logged column.
create function public.time_by_task(p_ws uuid, p_project uuid default null) returns table (task_id uuid, minutes int) language sql stable set search_path = '' as $$
  select e.task_id, sum(e.minutes)::int from public.time_entries e where e.workspace_id = p_ws and (p_project is null or e.project_id = p_project) and e.task_id is not null group by 1;
$$;
-- A period, one row for each person and project and day. The page adds these up its own way, so it's right however many entries there are.
create function public.time_sums(p_ws uuid, p_from date, p_to date, p_project uuid default null) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select e.day, e.project_id, e.user_id, e.person, sum(e.minutes)::int minutes, coalesce(sum(e.minutes) filter (where e.billable), 0)::int billable
    from public.time_entries e where e.workspace_id = p_ws and e.day between p_from and p_to and (p_project is null or e.project_id = p_project) group by 1, 2, 3, 4) x;
$$;

-- Older parts that learn about it ------------------------------------------------------------------------------------------

select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'cycle_roll' then 'boolean'$a$, $b$when 'cycle_roll' then 'boolean' when 'billable' then 'boolean'$b$);
select public.patch_function('public.project_picture(uuid, boolean, boolean)', $a$'parts', p.parts,$a$, $b$'parts', p.parts, 'billable', p.billable,$b$);
select public.patch_function('public.project_fill(uuid, jsonb, date)', $a$estimate_in = d ->> 'estimate_in',$a$, $b$estimate_in = d ->> 'estimate_in', billable = coalesce((d ->> 'billable')::boolean, true),$b$);
do $$
declare d text;
begin
  select pg_get_constraintdef(c.oid) into d from pg_constraint c where c.conrelid = 'public.views'::regclass and c.conname = 'views_object_check';
  if position('ARRAY[''all_task''::text' in d) = 0 then raise exception 'views_object_check has changed: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || replace(d, 'ARRAY[''all_task''::text', 'ARRAY[''time''::text, ''report_time''::text, ''all_task''::text');
end $$;
drop function public.patch_function(text, text, text);

revoke execute on function public.guard_time(), public.time_after(), public.time_follows(), public.project_has_time(), public.timer_seconds(public.timers), public.timer_log(uuid, int, text, boolean, uuid), public.timer_start(uuid),
  public.timer_pause(uuid, uuid), public.timer_discard(uuid, uuid), public.timer_now(uuid), public.time_by_task(uuid, uuid), public.time_sums(uuid, date, date, uuid) from public, anon, authenticated;
grant execute on function public.timer_log(uuid, int, text, boolean, uuid), public.timer_start(uuid), public.timer_pause(uuid, uuid), public.timer_discard(uuid, uuid), public.timer_now(uuid), public.time_by_task(uuid, uuid), public.time_sums(uuid, date, date, uuid) to authenticated, service_role;
