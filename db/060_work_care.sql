-- Work kept right (docs/logic.md, sections 35 to 38 and 41): a timer's hours land on the days they were worked and nobody's are lost, a column's type
-- can be changed back, two people can sort one board or change one task at once, links that can't hold are refused, and repeating work finds someone.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- Time ---------------------------------------------------------------------------------------------------------------------

-- What was counted before the last pause, by day. What isn't in here was counted before this existed, on the day the timer started.
alter table public.timers add column worked jsonb not null default '{}';

-- A stretch of time cut at midnight where the agency is. A day is as long as it was: 23 or 25 hours when the clocks change.
create function public.day_parts(p_from timestamptz, p_to timestamptz, p_tz text) returns table (day date, seconds numeric) language sql stable set search_path = '' as $$
  select d::date, extract(epoch from least(p_to, (d + interval '1 day') at time zone p_tz) - greatest(p_from, d at time zone p_tz))
    from generate_series((p_from at time zone p_tz)::date::timestamp, (p_to at time zone p_tz)::date::timestamp, interval '1 day') d
    where least(p_to, (d + interval '1 day') at time zone p_tz) > greatest(p_from, d at time zone p_tz);
$$;

create function public.timer_days(r public.timers) returns table (day date, seconds numeric) language sql stable set search_path = '' as $$
  select x.day, sum(x.seconds) from (
    select z.k::date as day, z.v::numeric as seconds from jsonb_each_text(r.worked) z (k, v)
    union all select r.day, r.seconds - coalesce((select sum(z.v::numeric) from jsonb_each_text(r.worked) z (k, v)), 0)
    union all select d.day, d.seconds from public.workspaces w cross join lateral public.day_parts(r.since, least(now(), r.since + interval '30 days'), w.timezone) d where w.id = r.workspace_id and r.since is not null) x
  where x.seconds > 0 group by 1 order by 1;
$$;

-- The minutes to log on each day. Less than was counted fills the first days and leaves the last one short; more goes to the last day, as far as it has
-- room. Without an amount it's what was counted, one day's worth at most, because nobody looked at it.
create function public.timer_split(r public.timers, p_minutes int default null) returns table (day date, minutes int) language plpgsql stable set search_path = '' as $$
declare days date[]; has int[]; got int[] := '{}'; n int; i int;
begin
  -- Seconds left over on one day count on the next, so the days add up to the whole.
  select array_agg(x.day order by x.day), array_agg(least(floor(x.upto / 60) - floor((x.upto - x.seconds) / 60), 1440)::int order by x.day) into days, has
    from (select d.day, d.seconds, sum(d.seconds) over (order by d.day) upto from public.timer_days(r) d) x;
  if days is null then days := array[r.day]; has := array[0]; end if;
  n := case when p_minutes is null then least((select sum(h) from unnest(has) h), 1440) else greatest(least(p_minutes, 1440 * cardinality(days)), 0) end;
  for i in 1 .. cardinality(days) loop got[i] := least(has[i], n); n := n - got[i]; end loop;
  for i in reverse cardinality(days) .. 1 loop has[i] := least(1440 - got[i], n); got[i] := got[i] + has[i]; n := n - has[i]; end loop;
  return query select d, m from unnest(days, got) x (d, m) where m > 0;
end $$;
revoke all on function public.day_parts(timestamptz, timestamptz, text), public.timer_days(public.timers), public.timer_split(public.timers, int) from public, anon, authenticated;
grant execute on function public.day_parts(timestamptz, timestamptz, text) to service_role;

select public.patch_function('public.timer_pause(uuid, uuid)', 'set seconds = public.timer_seconds(x), since = null', $b$set seconds = public.timer_seconds(x), since = null, worked = coalesce((select jsonb_object_agg(d.day, round(d.seconds, 3)) from public.timer_days(x) d), '{}')$b$);
select public.patch_function('public.timer_now(uuid)', $a$'seconds', public.timer_seconds(r),$a$, $b$'seconds', public.timer_seconds(r), 'days', (select coalesce(jsonb_agg(d.day), '[]') from public.timer_days(r) d),$b$);
select public.patch_function('public.timer_log(uuid, integer, text, boolean, uuid)', 'n := least(coalesce(p_minutes, public.timer_seconds(r) / 60), 1440);', 'select coalesce(sum(s.minutes), 0) into n from public.timer_split(r, p_minutes) s;');
select public.patch_function('public.timer_log(uuid, integer, text, boolean, uuid)', $a$values (p_ws, r.project_id, t.id, t.title, auth.uid(), coalesce((select u.email from auth.users u where u.id = auth.uid()), ''), r.day, n, left(btrim(coalesce(p_note, '')), 2000), coalesce(p_billable, p.billable));$a$,
  $b$select p_ws, r.project_id, t.id, t.title, auth.uid(), coalesce((select u.email from auth.users u where u.id = auth.uid()), ''), s.day, s.minutes, left(btrim(coalesce(p_note, '')), 2000), coalesce(p_billable, p.billable) from public.timer_split(r, p_minutes) s;$b$);
-- Forgotten since Friday: someone looks at it first, whichever way the next one starts.
select public.patch_function('public.timer_start(uuid)', 'if r.task_id is not null then n :=', $b$if r.task_id is not null and public.timer_seconds(r) >= 28800 then
    raise exception 'The timer on your other task counted % hours. Stop it first and check the time', public.timer_seconds(r) / 3600 using hint = 'check_timer';
  end if;
  if r.task_id is not null then n :=$b$);
select public.patch_function('public.time_follows()', 'r.day, least(public.timer_seconds(r) / 60, 1440), p.billable', 's.day, s.minutes, p.billable');
select public.patch_function('public.time_follows()', 'from public.timers r join public.projects p', 'from public.timers r cross join lateral public.timer_split(r) s join public.projects p');
-- Time that was counted is logged, also when the plan changed meanwhile or the task is being deleted.
select public.patch_function('public.plan_part()', 'if auth.uid() is null or', $b$if auth.uid() is null or tg_table_name = 'time_entries' and (pg_trigger_depth() > 1 or coalesce(current_setting('flex.time', true), '') = 'on') or$b$);
-- An entry made while someone is removed is theirs, and not of the person who removes them.
select public.patch_function('public.time_after()', $a$e.task_id, auth.uid(), 'time'$a$, $b$e.task_id, case when tg_op = 'INSERT' then coalesce(new.user_id, auth.uid()) else auth.uid() end, 'time'$b$);

-- Repeating work -------------------------------------------------------------------------------------------------------------

-- Who takes over when everyone chosen is gone: whoever gets the project's new tasks, then its lead.
create function public.project_heir(p public.projects, p_not uuid default null) returns uuid language sql stable security definer set search_path = '' as $$
  select x.u from (values (1, p.default_assignee), (2, p.lead_id)) x (n, u) where x.u is not null and x.u is distinct from p_not and public.project_takes(p, x.u) order by x.n limit 1;
$$;

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'notices_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'notices_kind_check has changed: %', d; end if;
  alter table public.notices drop constraint notices_kind_check;
  execute 'alter table public.notices add constraint notices_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''repeat''::text, ');
end $$;

-- Someone leaves the team, whichever way: the timer they left running is logged, and whoever leads their repeating tasks hears of it.
create function public.member_leaves() returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.timers; p public.projects; mail text; secs int; n int; one text; to_ uuid;
begin
  -- With the agency itself, everything goes.
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then return old; end if;
  mail := coalesce((select u.email from auth.users u where u.id = old.user_id), '');
  select * into r from public.timers x where x.workspace_id = old.workspace_id and x.user_id = old.user_id for update;
  if r.task_id is not null then
    secs := public.timer_seconds(r);
    insert into public.time_entries (workspace_id, project_id, task_id, title, user_id, person, day, minutes, note, billable)
      select r.workspace_id, r.project_id, t.id, t.title, (select u.id from auth.users u where u.id = old.user_id), mail, s.day, s.minutes,
          case when secs >= 28800 then 'Logged when they left the team. The timer had counted ' || secs / 3600 || ' hours, so 8 were logged. Please check.' else 'Logged when they left the team. Please check.' end, j.billable
        from public.timer_split(r, case when secs >= 28800 then 480 end) s join public.tasks t on t.id = r.task_id join public.projects j on j.id = r.project_id;
  end if;
  for p in select * from public.projects x where x.workspace_id = old.workspace_id and x.archived_at is null and exists (select 1 from public.task_repeats y where y.project_id = x.id and y.data::text like '%' || old.user_id || '%') loop
    select count(*), min(y.data ->> 'title') into n, one from public.task_repeats y where y.project_id = p.id and y.paused_at is null and (y.until_on is null or y.until_on >= public.agency_today(p.workspace_id)) and y.data::text like '%' || old.user_id || '%';
    continue when n = 0;
    to_ := case when p.lead_id <> old.user_id and public.project_takes(p, p.lead_id) then p.lead_id else public.project_heir(p, old.user_id) end;
    if to_ is null then select m.user_id into to_ from public.workspace_members m where m.workspace_id = p.workspace_id and m.role = 'owner' and m.user_id <> old.user_id order by m.created_at limit 1; end if;
    if to_ is not null then insert into public.notices (workspace_id, user_id, project_id, kind, data) values (p.workspace_id, to_, p.id, 'repeat', jsonb_build_object('gone', mail, 'n', n, 'text', left(one, 300))); end if;
  end loop;
  return old;
end $$;
create trigger leaves before delete on public.workspace_members for each row execute function public.member_leaves();

select public.patch_function('public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb)', $a$array(select a::uuid from jsonb_array_elements_text(coalesce(s -> 'assignees', '[]')) a where public.project_sees(p, a::uuid)),$a$,
  $b$coalesce(nullif(array(select a::uuid from jsonb_array_elements_text(coalesce(s -> 'assignees', '[]')) a where public.project_sees(p, a::uuid)), '{}'),
        -- Repeating work whose people are all gone isn't left for nobody to see.
        case when (more ? 'repeat' or more ? 'heir') and jsonb_array_length(coalesce(s -> 'assignees', '[]')) > 0 then array(select h from public.project_heir(p) h where h is not null) end, '{}'),$b$);
select public.patch_function('public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb)', $a$jsonb_build_object('service', more ->> 'service')$a$, $b$jsonb_build_object('service', more ->> 'service', 'heir', case when more ? 'repeat' or more ? 'heir' then true end)$b$);

-- It couldn't be made: the settings say why, and its lead and whoever set it up hear it.
create function public.repeat_failed(p_id uuid, p_why text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.task_repeats; p public.projects;
begin
  update public.task_repeats x set problem = left(p_why, 300) where x.id = p_id returning * into r;
  select * into p from public.projects x where x.id = r.project_id;
  insert into public.notices (workspace_id, user_id, project_id, kind, data)
    select distinct p.workspace_id, w, p.id, 'repeat', jsonb_build_object('title', left(r.data ->> 'title', 300), 'text', r.problem) from unnest(array[p.lead_id, r.created_by]) w where w is not null and public.project_takes(p, w);
end $$;
select public.patch_function('public.plan_tick(timestamptz)', 'update public.task_repeats x set problem = left(sqlerrm, 300) where x.id = r.id;', 'perform public.repeat_failed(r.id, sqlerrm);');
select public.patch_function('public.plan_tick(timestamptz)', 'last_cycle = c.id, problem = left(sqlerrm, 300) where x.id = r.id;', 'last_cycle = c.id where x.id = r.id;
      perform public.repeat_failed(r.id, sqlerrm);');

-- The one that couldn't be made, for the day it was meant for.
create function public.repeat_make(p_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.task_repeats; made uuid; today date;
begin
  select * into r from public.task_repeats x where x.id = p_id and public.can_project(x.project_id) for update;
  if r.id is null then raise exception 'This repeating task is gone'; end if;
  if exists (select 1 from public.projects p where p.id = r.project_id and p.archived_at is not null) then raise exception 'This project is archived'; end if;
  if r.problem is null or r.last_on is null then return null; end if;
  today := public.agency_today(r.workspace_id);
  select t.id into made from public.tasks t where t.repeat_id = r.id and t.repeat_on = r.last_on;
  if made is null then
    made := public.seed_task(r.project_id, r.data, r.last_on, r.created_by, null, jsonb_strip_nulls(jsonb_build_object('repeat', r.id, 'on', r.last_on, 'service', r.service_id, 'cycle', case
      when r.every = 'cycle' then (select c.id from public.cycles c where c.id = r.last_cycle and c.ended_at is null)
      when r.to_cycle then (select c.id from public.cycles c where c.project_id = r.project_id and c.ended_at is null and c.start_on <= today and c.end_on >= today) end)));
  end if;
  update public.task_repeats x set problem = null where x.id = r.id;
  return made;
end $$;
revoke all on function public.project_heir(public.projects, uuid), public.member_leaves(), public.repeat_failed(uuid, text), public.repeat_make(uuid) from public, anon, authenticated;
grant execute on function public.repeat_make(uuid) to authenticated;

-- Columns --------------------------------------------------------------------------------------------------------------------

-- When a column's type turns its tasks open again, this keeps when they were finished and archived, for when that's undone. A task that's moved since has
-- a new story, so its line goes.
create table public.task_closings (
  task_id uuid primary key references public.tasks (id) on delete cascade,
  state_id uuid not null references public.project_states (id) on delete cascade,
  done_at timestamptz not null,
  archived_at timestamptz
);
create index task_closings_state on public.task_closings (state_id);
alter table public.task_closings enable row level security;
revoke all on table public.task_closings from public, anon, authenticated;

create function public.closing_over() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.task_closings c where c.task_id = new.id;
  return null;
end $$;
create trigger closing_over after update on public.tasks for each row when (old.state_id is distinct from new.state_id) execute function public.closing_over();
revoke all on function public.closing_over() from public, anon, authenticated;

select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', 'gone public.project_states;', 'gone public.project_states; names jsonb;');
select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', 'for s in select x.value v, x.ordinality::int i', $b$select coalesce(jsonb_object_agg(x.id, x.name), '{}') into names from public.project_states x where x.project_id = p_project;
  perform set_config('flex.names', 'on', true);
  for s in select x.value v, x.ordinality::int i$b$);
select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', 'for gone in select', $b$perform set_config('flex.names', 'off', true);
  -- The history takes all the new names at once, or two columns that swap theirs would become one.
  select coalesce(jsonb_object_agg(names ->> x.id::text, x.name), '{}') into names from public.project_states x where x.project_id = p_project and names ->> x.id::text <> x.name;
  if names <> '{}' then
    update public.task_events e set was = coalesce(names -> (e.was #>> '{}'), e.was), now = coalesce(names -> (e.now #>> '{}'), e.now)
      from public.tasks t where t.project_id = p_project and e.task_id = t.id and e.field = 'state' and (names ? (e.was #>> '{}') or names ? (e.now #>> '{}'));
  end if;
  for gone in select$b$);
select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', '-- A column that changed kind takes its tasks along.', $b$-- A column that changed kind takes its tasks along, and gives them their dates back when that's undone.
  insert into public.task_closings as c (task_id, state_id, done_at, archived_at) select t.id, t.state_id, t.done_at, t.archived_at from public.tasks t join public.project_states x on x.id = t.state_id
    where t.project_id = p_project and t.done_at is not null and x.kind not in ('done', 'cancelled') on conflict (task_id) do update set state_id = excluded.state_id, done_at = excluded.done_at, archived_at = excluded.archived_at;$b$);
select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', $a$set done_at = case when x.kind in ('done', 'cancelled') then now() end from$a$, $b$set done_at = case when x.kind in ('done', 'cancelled') then coalesce((select c.done_at from public.task_closings c where c.task_id = t.id), now()) end,
      archived_at = case when x.kind in ('done', 'cancelled') then (select c.archived_at from public.task_closings c where c.task_id = t.id) end from$b$);
select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', '<> (t.done_at is not null);', $b$<> (t.done_at is not null);
  delete from public.task_closings c using public.tasks t where t.id = c.task_id and t.project_id = p_project and t.done_at is not null;$b$);
select public.patch_function('public.state_renamed()', 'update public.task_events e', $b$if coalesce(current_setting('flex.names', true), '') = 'on' then return null; end if;
  update public.task_events e$b$);

-- Cancelled and picked up again is finished when it's done, and so the other way round. A column that's removed leaves its tasks their dates.
select public.patch_function('public.guard_task()', 'new.done_at := case when closed then coalesce(new.done_at, now()) end;', $b$if closed and not moved and new.done_at = old.done_at and coalesce(current_setting('flex.move', true), '') <> 'on'
        and (select s.kind from public.project_states s where s.id = new.state_id) is distinct from (select s.kind from public.project_states s where s.id = old.state_id) then new.done_at := now(); end if;
      new.done_at := case when closed then coalesce(new.done_at, now()) end;$b$);

-- Boards ---------------------------------------------------------------------------------------------------------------------

/* Puts a card between two others. The places are read as they are now, with everyone else who moves a card here waiting, so nobody's order is
   written over. p_above and p_below are the cards around it where it was dropped, and p_over the ones above it that had no place on that screen: those
   that still have none get one first, or the card couldn't be under them. Gives back every place it looked at or changed. */
create function public.board_place(p_ws uuid, p_object text, p_id uuid, p_above uuid default null, p_below uuid default null, p_over uuid[] default '{}') returns jsonb language plpgsql set search_path = '' as $$
declare t text := public.record_table(p_object); home uuid; here text; ours text := coalesce(current_setting('flex.task', true), ''); a double precision; b double precision; n double precision; at_ double precision; all_ boolean := false; got jsonb; hit int;
begin
  if t is null then raise exception 'Unknown record type'; end if;
  if cardinality(p_over) > 2000 then raise exception 'Too many cards at once'; end if;
  if t = 'tasks' then select x.project_id into home from public.tasks x where x.id = coalesce(p_id, p_over[1]); end if;
  here := format('r.workspace_id = %L and r.id is distinct from %L', p_ws, p_id) || case when t = 'tasks' then format(' and r.project_id is not distinct from %L', home) else '' end;
  perform pg_advisory_xact_lock(hashtextextended('board:' || p_ws || t || coalesce(home::text, ''), 0));
  -- Archived tasks keep their place among the rest when all are numbered again.
  perform set_config('flex.task', 'on', true);
  execute format('update public.%1$I r set board_position = z.top + z.n * 1024 from (select r.id, row_number() over (order by u.n) n, (select coalesce(max(r.board_position), 0) from public.%1$I r where %2$s) top
    from unnest($1) with ordinality u (id, n) join public.%1$I r on r.id = u.id where r.board_position is null and %2$s) z where r.id = z.id', t, here) using p_over;
  if p_id is not null then
    for hit in 1 .. 2 loop
      execute format('select max(r.board_position) filter (where r.id = $1), max(r.board_position) filter (where r.id = $2) from public.%I r where r.id in ($1, $2) and %s', t, here) into a, b using p_above, p_below;
      if p_below is null or a is null and b is null and p_above is not null then
        execute format('select coalesce(max(r.board_position), 0) + 1024 from public.%I r where %s', t, here) into at_;
      elsif p_above is null then
        execute format('select coalesce(min(r.board_position), 2048) - 1024 from public.%I r where %s', t, here) into at_;
      elsif a is not null then
        execute format('select min(r.board_position) from public.%I r where r.board_position > $1 and %s', t, here) into n using a;
        if b = a then n := a; end if;
        at_ := coalesce(a + (n - a) / 2, a + 1024);
      else
        -- The one above is gone.
        execute format('select max(r.board_position) from public.%I r where r.board_position < $1 and %s', t, here) into n using b;
        at_ := coalesce(b - (b - n) / 2, b - 1024); a := b;
      end if;
      exit when all_ or n is null or abs(n - a) > 1e-6;
      -- No room between them any more: everything is numbered again, in the same order.
      all_ := true;
      execute format('update public.%1$I r set board_position = z.n * 1024 from (select r.id, row_number() over (order by r.board_position, case r.id when $1 then 0 when $2 then 2 else 1 end, r.id) n from public.%1$I r where r.board_position is not null and %2$s) z where r.id = z.id', t, here) using p_above, p_below;
    end loop;
    execute format('update public.%I r set board_position = $1 where r.id = $2 and r.workspace_id = $3', t) using at_, p_id, p_ws;
    get diagnostics hit = row_count;
    if hit = 0 then raise exception 'This card is gone'; end if;
  end if;
  perform set_config('flex.task', ours, true);
  execute format('select coalesce(jsonb_agg(jsonb_build_object(''id'', r.id, ''position'', r.board_position)), ''[]'') from public.%I r where r.board_position is not null and (r.id = any ($1) or $2 and %s)', t, here) into got using p_over || p_id || p_above || p_below, all_;
  return got;
end $$;
revoke all on function public.board_place(uuid, text, uuid, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.board_place(uuid, text, uuid, uuid, uuid, uuid[]) to authenticated;

-- Labels, people and modules put on and taken off, so two people changing one task both get what they did.
drop function public.tasks_adjust(uuid[], text[], text[], uuid[], uuid[]);
create function public.tasks_adjust(p_ids uuid[], p_add_labels text[] default '{}', p_drop_labels text[] default '{}', p_add_people uuid[] default '{}', p_drop_people uuid[] default '{}', p_add_modules uuid[] default '{}', p_drop_modules uuid[] default '{}') returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  update public.tasks t set labels = array(select l from unnest(t.labels || p_add_labels) l where not lower(l) = any (select lower(d) from unnest(p_drop_labels) d)), assignees = array(select a from unnest(t.assignees || p_add_people) a where not a = any (p_drop_people)),
    modules = array(select m from unnest(t.modules || p_add_modules) m where not m = any (p_drop_modules)) where t.id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.tasks_adjust(uuid[], text[], text[], uuid[], uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.tasks_adjust(uuid[], text[], text[], uuid[], uuid[], uuid[], uuid[]) to authenticated, service_role;

-- Links between tasks ----------------------------------------------------------------------------------------------------------

-- SITE-3, or its title for a to-do outside projects.
create function public.task_code(p_task uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(p.key || '-' || t.number, '"' || left(t.title, 60) || '"') from public.tasks t left join public.projects p on p.id = t.project_id where t.id = p_task;
$$;

-- Two tasks have one link. Another one takes its place only when that's what was asked for (p_replace).
drop function public.task_relate(uuid, uuid, text);
create function public.task_relate(p_task uuid, p_other uuid, p_kind text, p_replace boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; a_ uuid := p_task; b_ uuid := p_other; k text := p_kind; x uuid; old public.task_relations;
begin
  if not public.can_task(p_task) or not public.can_task(p_other) then raise exception 'Task not found'; end if;
  if p_task = p_other then raise exception 'Pick another task'; end if;
  select t.workspace_id into ws from public.tasks t where t.id = p_task;
  if not exists (select 1 from public.tasks t where t.id = p_other and t.workspace_id = ws) then raise exception 'Task not found'; end if;
  if exists (select 1 from public.tasks t where t.id = p_task and t.archived_at is not null) then raise exception 'Restore this task to change it'; end if;
  if p_kind in ('blocked', 'duplicated', 'started', 'finished') then a_ := p_other; b_ := p_task; k := case p_kind when 'blocked' then 'blocks' when 'duplicated' then 'duplicate' when 'started' then 'starts' else 'finishes' end; end if;
  -- Two links made at once could close a circle that neither sees.
  perform pg_advisory_xact_lock(hashtextextended('task-links:' || ws, 0));
  select * into old from public.task_relations r where least(r.a, r.b) = least(a_, b_) and greatest(r.a, r.b) = greatest(a_, b_);
  if old.kind = k and (old.a = a_ or k = 'related') then return; end if;
  if old.id is not null and not coalesce(p_replace, false) then
    raise exception '% % %', public.task_code(old.a), case old.kind when 'blocks' then 'already blocks' when 'starts' then 'already starts before' when 'finishes' then 'already finishes before' when 'duplicate' then 'is already a duplicate of' else 'is already related to' end, public.task_code(old.b) using hint = 'linked';
  end if;
  -- A circle that's there from before can be taken apart: only the link being made is looked at.
  if k = 'blocks' and exists (with recursive after_ (id) as (select b_ union select r.b from after_ z join public.task_relations r on r.a = z.id and r.kind = 'blocks' and r.id is distinct from old.id join public.tasks t on t.id = r.b and t.trashed_at is null) select 1 from after_ z where z.id = a_) then
    raise exception '% already waits for %, so it can''t block it', public.task_code(a_), public.task_code(b_);
  end if;
  insert into public.task_relations as r (workspace_id, a, b, kind) values (ws, a_, b_, k) on conflict (least(a, b), greatest(a, b)) do update set a = excluded.a, b = excluded.b, kind = excluded.kind;
  foreach x in array array[p_task, p_other] loop
    insert into public.task_events (workspace_id, task_id, actor_id, field) select ws, x, auth.uid(), 'relation' from public.tasks t where t.id = x and t.project_id is not null;
  end loop;
end $$;
revoke all on function public.task_code(uuid), public.task_relate(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.task_relate(uuid, uuid, text, boolean) to authenticated, service_role;

-- Cycles, updates, reports and templates -------------------------------------------------------------------------------------

-- Everyone in the project reads a saved number, so hidden tasks aren't in it.
select public.patch_function('public.cycle_count(uuid)', 'and t.trashed_at is null and', 'and t.trashed_at is null and not t.private and');
select public.patch_function('public.cycle_close(public.cycles, uuid)', 'if p_to is not null then', $b$if p_to is not null then
    select count(*) into moved from public.tasks t where t.cycle_id = c.id and t.done_at is null and t.trashed_at is null and not t.private;$b$);
select public.patch_function('public.cycle_close(public.cycles, uuid)', E'\n    get diagnostics moved = row_count;', '');
select public.patch_function('public.guard_update()', 'and t.parent_id is null and t.trashed_at is null and', 'and t.parent_id is null and t.trashed_at is null and not t.private and');

-- All that was logged on an open task, whenever that was, for the hours that are left.
select public.patch_function('public.work_facts(uuid, uuid, uuid[], date)', $a$'estimate', t.estimate)) order by$a$, $b$'estimate', t.estimate,
        'logged', case when t.estimate is not null and t.done_at is null then (select sum(x.minutes) from public.time_entries x where x.task_id = t.id) end)) order by$b$);

-- Counted as they're kept below: hidden and cancelled tasks aren't in a template.
select public.patch_function('public.project_picture(uuid, boolean, boolean)', 'if (select count(*) from public.tasks t where t.project_id = p.id and t.trashed_at is null and t.archived_at is null) > 1000',
  $b$if (select count(*) from public.tasks t join public.project_states s on s.id = t.state_id where t.project_id = p.id and not t.private and t.trashed_at is null and t.archived_at is null and s.kind <> 'cancelled') > 1000$b$);

drop function public.patch_function(text, text, text);
