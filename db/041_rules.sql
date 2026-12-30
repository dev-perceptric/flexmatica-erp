-- What a task holds, how it moves and what happens by itself (docs/logic.md, section 40).

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure);
begin
  if position(p_from in was) = 0 then raise exception '% has changed: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

alter table public.projects drop constraint projects_parts, add constraint projects_parts check (parts <@ array['cycles', 'modules', 'milestones', 'time', 'requests', 'types', 'flow', 'rules']);

-- Types and fields -------------------------------------------------------------------------------------------------------

create table public.task_types (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 40),
  color text not null default 'sky' check (color in ('gray', 'brand', 'violet', 'green', 'amber', 'red', 'turquoise', 'sky', 'pink', 'yellow')),
  about text not null default '' check (length(about) <= 300),
  -- A task sits inside one of a higher level.
  level int not null default 0 check (level between 0 and 4),
  position int not null default 0,
  is_default boolean not null default false,
  is_off boolean not null default false,
  created_at timestamptz not null default now(),
  constraint task_types_place unique (project_id, id),
  check (not (is_default and is_off)),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create unique index task_types_name on public.task_types (project_id, lower(name));
create unique index task_types_default on public.task_types (project_id) where is_default;

create table public.task_fields (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('text', 'number', 'choice', 'choices', 'yes', 'date', 'people', 'link', 'rating', 'slider', 'formula')),
  -- For the choices: a list of {id, name, color}.
  options jsonb not null default '[]' check (jsonb_typeof(options) = 'array'),
  -- For a formula. Other fields are written as {their id}.
  formula text not null default '' check (length(formula) <= 2000),
  about text not null default '' check (length(about) <= 300),
  -- Empty is every type.
  type_ids uuid[] not null default '{}' check (cardinality(type_ids) <= 50),
  required boolean not null default false,
  is_off boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  check (not required or kind not in ('yes', 'formula'))
);
create unique index task_fields_name on public.task_fields (project_id, lower(name));

alter table public.tasks
  add column type_id uuid,
  add column fields jsonb not null default '{}' check (jsonb_typeof(fields) = 'object' and length(fields::text) <= 40000),
  add constraint tasks_type_fkey foreign key (project_id, type_id) references public.task_types (project_id, id) on delete set null (type_id);
create index tasks_type on public.tasks (type_id) where type_id is not null;

-- Moves ------------------------------------------------------------------------------------------------------------------

alter table public.project_states
  -- Tasks can't start here.
  add column no_new boolean not null default false,
  -- Where its tasks can go, and who may move them: a list of {to, by}. Empty is anywhere, by everyone.
  add column moves jsonb not null default '[]' check (jsonb_typeof(moves) = 'array'),
  -- With both of these, a task leaves only with an answer.
  add column yes_to uuid,
  add column no_to uuid,
  add column approvers uuid[] not null default '{}' check (cardinality(approvers) <= 20),
  add constraint project_states_answer check ((yes_to is null) = (no_to is null));

-- Automations ------------------------------------------------------------------------------------------------------------

create table public.task_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 80),
  is_on boolean not null default true,
  trigger text not null check (trigger in ('created', 'changed', 'state', 'assigned', 'comment', 'due')),
  -- For 'due': how many days before. After it is under zero.
  days int check (days between -365 and 365),
  -- Any of the conditions is enough.
  any_of boolean not null default false,
  conditions jsonb not null default '[]' check (jsonb_typeof(conditions) = 'array'),
  actions jsonb not null check (jsonb_typeof(actions) = 'array'),
  position int not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  constraint task_rules_days check ((trigger = 'due') = (days is not null)),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index task_rules_project on public.task_rules (project_id, position);

create table public.rule_runs (
  id bigint generated always as identity primary key,
  rule_id uuid not null references public.task_rules (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  -- What went wrong, or empty.
  problem text check (length(problem) <= 300),
  -- One change, however many things it changed, sets a rule off once. So does one due date.
  tx text not null default pg_current_xact_id()::text,
  due_on date,
  created_at timestamptz not null default now()
);
create index rule_runs_rule on public.rule_runs (rule_id, id desc);
create index rule_runs_task on public.rule_runs (task_id);

alter table public.projects
  add column archive_after int check (archive_after between 1 and 24),
  add column close_after int check (close_after between 1 and 24),
  add column close_to uuid;
-- The automation that did it.
alter table public.task_events add column by_rule text default nullif(current_setting('flex.by', true), '');
alter table public.task_comments add column by_rule text default nullif(current_setting('flex.by', true), '');

-- Slack ------------------------------------------------------------------------------------------------------------------

create or replace function public.event_types() returns text[] language sql immutable set search_path = '' as $$
  select array['client.added', 'quote.viewed', 'quote.signed', 'quote.declined', 'payment.received', 'payment.failed', 'agreement.ending', 'task.created', 'task.moved', 'task.done', 'task.commented', 'task.request', 'task.rule'];
$$;
create table public.project_slack (
  project_id uuid primary key,
  workspace_id uuid not null,
  channel_id text not null check (channel_id ~ '^[CG][A-Z0-9]{2,40}$'),
  channel_name text not null check (length(channel_name) between 1 and 200),
  types text[] not null check (types <@ array['task.created', 'task.moved', 'task.done', 'task.commented', 'task.request']),
  problem text check (problem in ('channel', 'private')),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
-- A project's own channel, in place of the agency's.
alter table public.deliveries add column channel_id text;

do $$ declare t text; begin
  foreach t in array array['task_types', 'task_fields', 'task_rules'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "who sees it" on public.%I for select to authenticated using (public.can_project(project_id))', t);
    execute format('create policy "lead or admin adds" on public.%I for insert to authenticated with check (public.can_manage_project(project_id))', t);
    execute format('create policy "lead or admin edits" on public.%I for update to authenticated using (public.can_manage_project(project_id)) with check (public.can_manage_project(project_id))', t);
    execute format('create policy "lead or admin deletes" on public.%I for delete to authenticated using (public.can_manage_project(project_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant insert (workspace_id, project_id, name, color, about, level, position), update (name, color, about, level, position, is_off) on public.task_types to authenticated;
grant insert (id, workspace_id, project_id, name, kind, options, formula, about, type_ids, required, position), update (name, options, formula, about, type_ids, required, is_off, position) on public.task_fields to authenticated;
grant insert (workspace_id, project_id, name, is_on, trigger, days, any_of, conditions, actions, position), update (name, is_on, trigger, days, any_of, conditions, actions, position) on public.task_rules to authenticated;
alter table public.rule_runs enable row level security;
create policy "who sees the rule" on public.rule_runs for select to authenticated using (exists (select 1 from public.task_rules r where r.id = rule_id));
revoke all on public.rule_runs from anon, authenticated;
grant select on public.rule_runs to authenticated;
grant all on public.rule_runs to service_role;
alter table public.project_slack enable row level security;
create policy "who sees it" on public.project_slack for select to authenticated using (public.can_project(project_id));
create policy "admins" on public.project_slack for all to authenticated using (public.is_admin(workspace_id) and public.can_project(project_id)) with check (public.is_admin(workspace_id) and public.can_project(project_id));
revoke all on public.project_slack from anon, authenticated;
grant select, delete, insert (workspace_id, project_id, channel_id, channel_name, types), update (channel_id, channel_name, types, problem) on public.project_slack to authenticated;
grant all on public.project_slack to service_role;
grant insert (type_id, fields), update (type_id, fields) on public.tasks to authenticated;
grant update (archive_after, close_after, close_to) on public.projects to authenticated;

-- Fields: what a value may be --------------------------------------------------------------------------------------------

-- One value as it's kept, or null when there's nothing in it. What doesn't fit is said, or left out when nobody is there to hear it.
create function public.field_ready(f public.task_fields, v jsonb, p public.projects, strict boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s text := btrim(v #>> '{}'); n numeric; out jsonb;
begin
  if v is null or v = 'null' or s = '' or f.kind = 'formula' then return null; end if;
  case f.kind
    when 'text' then
      if length(s) > 5000 then raise exception '% can be 5,000 characters', f.name; end if;
      return to_jsonb(s);
    when 'number', 'rating', 'slider' then
      n := s::numeric;
      if n::text in ('NaN', 'Infinity', '-Infinity') or abs(n) >= 1e15 then raise exception '% needs a number', f.name; end if;
      if f.kind = 'number' then return to_jsonb(round(n, 6)); end if;
      if n <> trunc(n) or f.kind = 'rating' and n not between 1 and 5 or n not between 0 and 10 then raise exception '% goes from % to %', f.name, case f.kind when 'rating' then 1 else 0 end, case f.kind when 'rating' then 5 else 10 end; end if;
      return to_jsonb(n::int);
    when 'yes' then return case when s in ('true', 'yes') then 'true'::jsonb end;
    when 'date' then
      if s !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '% needs a date', f.name; end if;
      return to_jsonb(s::date);
    when 'link' then
      if s !~* '^https?://' then s := 'https://' || s; end if;
      if length(s) > 2000 or s !~* '^https?://[^\s/]+\.[^\s]+$' then raise exception '% needs a web address', f.name; end if;
      return to_jsonb(s);
    when 'choice' then
      select o -> 'id' into out from jsonb_array_elements(f.options) o where o ->> 'id' = s;
      if out is null then raise exception 'This choice of % is gone', f.name; end if;
      return out;
    when 'choices' then
      if jsonb_typeof(v) <> 'array' then v := jsonb_build_array(v); end if;
      select jsonb_agg(o -> 'id' order by i) into out from jsonb_array_elements(f.options) with ordinality x (o, i) where v ? (o ->> 'id');
      return out;
    when 'people' then
      if jsonb_typeof(v) <> 'array' then v := jsonb_build_array(v); end if;
      select jsonb_agg(u) into out from (select distinct u from jsonb_array_elements_text(v) u where u ~ '^[0-9a-f-]{36}$' limit 20) y where public.project_takes(p, u::uuid);
      if out is null and strict then raise exception 'Add this person to the project first'; end if;
      return out;
  end case;
  return null;
exception when others then
  if not strict then return null; end if;
  if sqlstate = 'P0001' then raise; end if;
  raise exception '% needs a %', f.name, case when f.kind = 'date' then 'date' else 'number' end;
end $$;

-- A task's values, checked where they changed.
create function public.fields_ready(p public.projects, v jsonb, was jsonb, strict boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.task_fields; out jsonb := '{}'; one jsonb;
begin
  if jsonb_typeof(v) is distinct from 'object' then return '{}'; end if;
  for f in select * from public.task_fields x where x.project_id = p.id and v ? x.id::text loop
    one := case when was -> f.id::text = v -> f.id::text then v -> f.id::text else public.field_ready(f, v -> f.id::text, p, strict) end;
    if one is not null then out := out || jsonb_build_object(f.id, one); end if;
  end loop;
  return out;
end $$;

-- The values that fit another project: a field with the same name and kind.
create function public.fields_moved(v jsonb, p_from uuid, p public.projects) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.task_fields; b public.task_fields; out jsonb := '{}'; one jsonb;
begin
  for a in select * from public.task_fields x where x.project_id = p_from and v ? x.id::text loop
    select * into b from public.task_fields x where x.project_id = p.id and lower(x.name) = lower(a.name) and x.kind = a.kind;
    continue when b.id is null;
    one := v -> a.id::text;
    if a.kind in ('choice', 'choices') then
      select jsonb_agg(o -> 'id') into one from jsonb_array_elements(b.options) o where lower(o ->> 'name') in
        (select lower(w ->> 'name') from jsonb_array_elements(a.options) w where one ? (w ->> 'id') or one #>> '{}' = w ->> 'id');
      if a.kind = 'choice' then one := one -> 0; end if;
    end if;
    one := public.field_ready(b, one, p, false);
    if one is not null then out := out || jsonb_build_object(b.id, one); end if;
  end loop;
  return out;
end $$;

-- A value for the history, readable after its field is gone.
create function public.field_said(f public.task_fields, v jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', f.name, 'kind', f.kind, 'value', case f.kind when 'choice' then (select o -> 'name' from jsonb_array_elements(f.options) o where o ->> 'id' = v #>> '{}')
    when 'choices' then (select jsonb_agg(o -> 'name' order by i) from jsonb_array_elements(f.options) with ordinality x (o, i) where v ? (o ->> 'id')) else v end);
$$;

create function public.guard_type() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.project_id, new.workspace_id) is distinct from (old.project_id, old.workspace_id) then raise exception 'This stays in its project'; end if;
  new.name := btrim(new.name);
  if new.name = '' then raise exception 'A name is needed'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.task_types x where x.project_id = new.project_id) >= 20 then raise exception 'A project can have 20 types'; end if;
  if exists (select 1 from public.task_types x where x.project_id = new.project_id and x.id <> new.id and lower(x.name) = lower(new.name)) then raise exception 'This name is already used'; end if;
  if new.is_off and new.is_default then raise exception 'New tasks start with this type. Pick another one for that first'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.task_types for each row execute function public.guard_type();
create function public.type_gone() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.projects p where p.id = old.project_id) then return old; end if;
  if old.is_default then raise exception 'New tasks start with this type. Pick another one for that first'; end if;
  -- A field that was only for this type would be for all of them.
  update public.task_fields f set type_ids = array_remove(f.type_ids, old.id), is_off = f.is_off or f.type_ids = array[old.id] where f.project_id = old.project_id and old.id = any (f.type_ids);
  perform set_config('flex.task', 'on', true);
  update public.tasks t set type_id = (select d.id from public.task_types d where d.project_id = old.project_id and d.is_default) where t.type_id = old.id;
  perform set_config('flex.task', 'off', true);
  return old;
end $$;
create trigger gone before delete on public.task_types for each row execute function public.type_gone();
-- Tasks from before the project had types, or from while it did without, get the usual one. Then another usual type doesn't change them.
create function public.types_given(p_project uuid) returns void language plpgsql security definer set search_path = '' as $$
declare ours text := coalesce(current_setting('flex.task', true), ''); quiet text := coalesce(current_setting('flex.still', true), '');
begin
  perform set_config('flex.task', 'on', true); perform set_config('flex.still', 'on', true);
  update public.tasks t set type_id = d.id from public.task_types d where d.project_id = p_project and d.is_default and t.project_id = p_project and t.type_id is null;
  perform set_config('flex.task', ours, true); perform set_config('flex.still', quiet, true);
end $$;
create function public.type_default(p_type uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t public.task_types;
begin
  select * into t from public.task_types x where x.id = p_type;
  if t.id is null or not public.can_manage_project(t.project_id) then raise exception 'Only the project lead and admins can change this'; end if;
  perform 1 from public.projects p where p.id = t.project_id for update;
  perform public.types_given(t.project_id);
  update public.task_types x set is_default = false where x.project_id = t.project_id and x.is_default and x.id <> t.id;
  update public.task_types x set is_default = true, is_off = false where x.id = t.id;
end $$;

create function public.guard_field() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb; out jsonb := '[]'; names text[] := '{}'; ids text[] := '{}'; id_ text;
begin
  if tg_op = 'UPDATE' and (new.project_id, new.workspace_id, new.kind) is distinct from (old.project_id, old.workspace_id, old.kind) then raise exception 'A field keeps its kind'; end if;
  new.name := btrim(new.name);
  if new.name = '' then raise exception 'A name is needed'; end if;
  -- They're how a formula says which field it means.
  if new.name ~ '[{}]' then raise exception 'A field''s name can''t have { or }'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.task_fields x where x.project_id = new.project_id) >= 50 then raise exception 'A project can have 50 fields'; end if;
  if exists (select 1 from public.task_fields x where x.project_id = new.project_id and x.id <> new.id and lower(x.name) = lower(new.name)) then raise exception 'This name is already used'; end if;
  new.type_ids := array(select t.id from public.task_types t where t.project_id = new.project_id and t.id = any (new.type_ids) order by t.position, t.created_at);
  if new.kind = 'formula' and btrim(new.formula) = '' then raise exception 'Formula required'; end if;
  if new.kind <> 'formula' then new.formula := ''; end if;
  if new.kind not in ('choice', 'choices') then new.options := '[]'; return new; end if;
  for o in select * from jsonb_array_elements(new.options) loop
    if nullif(btrim(o ->> 'name'), '') is null then continue; end if;
    if lower(btrim(o ->> 'name')) = any (names) then raise exception 'Give each choice its own name'; end if;
    id_ := case when o ->> 'id' ~ '^[a-z0-9-]{4,40}$' and not o ->> 'id' = any (ids) then o ->> 'id' else gen_random_uuid()::text end;
    names := names || lower(btrim(o ->> 'name')); ids := ids || id_;
    out := out || jsonb_build_object('id', id_, 'name', left(btrim(o ->> 'name'), 60), 'color', case when o ->> 'color' in ('gray', 'brand', 'violet', 'green', 'amber', 'red', 'turquoise', 'sky', 'pink', 'yellow') then o ->> 'color' else 'gray' end);
  end loop;
  if jsonb_array_length(out) not between 1 and 100 then raise exception 'A field like this has 1 to 100 choices'; end if;
  new.options := out;
  return new;
end $$;
create trigger guard before insert or update on public.task_fields for each row execute function public.guard_field();

-- Values go with their field, and with a choice that's taken off.
create function public.field_gone() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text := old.id::text; lost text[]; ours text := coalesce(current_setting('flex.task', true), ''); quiet text := coalesce(current_setting('flex.still', true), '');
begin
  if not exists (select 1 from public.projects p where p.id = old.project_id) then return null; end if;
  if tg_op = 'UPDATE' then
    lost := array(select o ->> 'id' from jsonb_array_elements(old.options) o except select o ->> 'id' from jsonb_array_elements(new.options) o);
    if cardinality(lost) = 0 then return null; end if;
  end if;
  perform set_config('flex.task', 'on', true); perform set_config('flex.still', 'on', true);
  if tg_op = 'DELETE' then update public.tasks t set fields = t.fields - k where t.project_id = old.project_id and t.fields ? k;
  elsif old.kind = 'choice' then update public.tasks t set fields = t.fields - k where t.project_id = old.project_id and t.fields ->> k = any (lost);
  else update public.tasks t set fields = case when (t.fields -> k) - lost = '[]' then t.fields - k else jsonb_set(t.fields, array[k], (t.fields -> k) - lost) end where t.project_id = old.project_id and t.fields -> k ?| lost;
  end if;
  perform set_config('flex.task', ours, true); perform set_config('flex.still', quiet, true);
  return null;
end $$;
create trigger gone after delete or update of options on public.task_fields for each row execute function public.field_gone();

-- The first time a project uses types, there are two.
create function public.types_start() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.task_types t where t.project_id = new.id) then
    insert into public.task_types (workspace_id, project_id, name, color, level, position, is_default) values (new.workspace_id, new.id, 'Task', 'sky', 0, 1, true), (new.workspace_id, new.id, 'Epic', 'violet', 1, 2, false);
  end if;
  perform public.types_given(new.id);
  return null;
end $$;
create trigger types_start after update of parts on public.projects for each row when ('types' = any (new.parts) and not 'types' = any (old.parts)) execute function public.types_start();

-- Someone on the team who can open the project.
create function public.project_takes(p public.projects, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.on_team(p.workspace_id, who) and public.project_sees(p, who);
$$;

-- Moves: who may take a task where ----------------------------------------------------------------------------------------

create function public.state_rules_save(p_state uuid, d jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare s public.project_states; p public.projects; moves_ jsonb; ok uuid[]; yes_ uuid := nullif(d ->> 'yes_to', '')::uuid; no_ uuid := nullif(d ->> 'no_to', '')::uuid;
begin
  select * into s from public.project_states x where x.id = p_state;
  if s.id is null or not public.can_manage_project(s.project_id) then raise exception 'Only the project lead and admins can change this'; end if;
  select * into p from public.projects x where x.id = s.project_id for update;
  ok := array(select x.id from public.project_states x where x.project_id = p.id and x.id <> s.id);
  select coalesce(jsonb_agg(jsonb_build_object('to', m ->> 'to', 'by', (select coalesce(jsonb_agg(distinct u), '[]') from jsonb_array_elements_text(coalesce(m -> 'by', '[]')) u where public.project_takes(p, u::uuid)))), '[]') into moves_
    from (select distinct on (x ->> 'to') x m from jsonb_array_elements(coalesce(d -> 'moves', '[]')) x where (x ->> 'to')::uuid = any (ok)) y;
  -- Someone was picked and none of them can see the project: open to everyone would be the opposite of what was asked.
  if exists (select 1 from jsonb_array_elements(coalesce(d -> 'moves', '[]')) x join jsonb_array_elements(moves_) y on x ->> 'to' = y ->> 'to' where jsonb_array_length(coalesce(x -> 'by', '[]')) > 0 and y -> 'by' = '[]') then raise exception 'Add this person to the project first'; end if;
  if (yes_ is null) <> (no_ is null) then raise exception 'Pick a column for each answer'; end if;
  if yes_ is not null and (not yes_ = any (ok) or not no_ = any (ok)) then raise exception 'Column not found'; end if;
  if coalesce((d ->> 'no_new')::boolean, false) and not exists (select 1 from public.project_states x where x.id = any (ok) and x.kind in ('backlog', 'todo', 'doing') and not x.no_new) then raise exception 'Keep a column where tasks can start'; end if;
  update public.project_states x set no_new = coalesce((d ->> 'no_new')::boolean, false), moves = moves_, yes_to = yes_, no_to = no_,
    approvers = case when yes_ is null then '{}' else array(select distinct u::uuid from jsonb_array_elements_text(coalesce(d -> 'approvers', '[]')) u where public.project_takes(p, u::uuid)) end where x.id = s.id;
end $$;

-- A column that goes takes the ways to it along.
create function public.state_gone() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.projects p where p.id = old.project_id) then return null; end if;
  update public.project_states s set moves = (select coalesce(jsonb_agg(m), '[]') from jsonb_array_elements(s.moves) m where m ->> 'to' <> old.id::text),
    yes_to = case when old.id in (s.yes_to, s.no_to) then null else s.yes_to end, no_to = case when old.id in (s.yes_to, s.no_to) then null else s.no_to end where s.project_id = old.project_id and (s.moves <> '[]' or s.yes_to is not null);
  update public.projects p set close_to = null where p.id = old.project_id and p.close_to = old.id;
  return null;
end $$;
-- What another column leads to can't go first: that column would lead anywhere, or lose its approval.
create function public.state_kept() returns trigger language plpgsql security definer set search_path = '' as $$
declare s text;
begin
  if not exists (select 1 from public.projects p where p.id = old.project_id and 'flow' = any (p.parts)) then return old; end if;
  select x.name into s from public.project_states x where x.project_id = old.project_id and x.id <> old.id and (old.id in (x.yes_to, x.no_to) or jsonb_array_length(x.moves) = 1 and x.moves -> 0 ->> 'to' = old.id::text) order by x.position limit 1;
  if s is not null then raise exception 'Tasks in % go to %. Change that under Moves and approvals first', s, old.name; end if;
  return old;
end $$;
create trigger kept before delete on public.project_states for each row execute function public.state_kept();
create trigger gone after delete on public.project_states for each row execute function public.state_gone();

-- Whether this person may move a task between these columns. It says why not.
create function public.move_check(p public.projects, p_from uuid, p_to uuid) returns void language plpgsql stable security definer set search_path = '' as $$
declare a public.project_states; m jsonb; to_ text;
begin
  if not 'flow' = any (p.parts) or p_from = p_to then return; end if;
  select * into a from public.project_states s where s.id = p_from;
  select s.name into to_ from public.project_states s where s.id = p_to;
  if a.yes_to is not null then raise exception 'Tasks in % wait for an approval', a.name; end if;
  if a.moves = '[]' then return; end if;
  select x into m from jsonb_array_elements(a.moves) x where x ->> 'to' = p_to::text;
  if m is null then raise exception 'Tasks can''t go from % to %', a.name, to_; end if;
  if m -> 'by' <> '[]' and not m -> 'by' ? auth.uid()::text and not public.can_manage_project(p.id) then raise exception 'You can''t move tasks from % to %', a.name, to_; end if;
end $$;

-- The answer an approval column waits for.
create function public.task_decide(p_task uuid, p_yes boolean, p_note text default '', p_state uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks; s public.project_states; p public.projects;
begin
  if not public.can_task(p_task) then raise exception 'Task not found'; end if;
  select * into t from public.tasks x where x.id = p_task for update;
  select * into s from public.project_states x where x.id = t.state_id;
  select * into p from public.projects x where x.id = t.project_id;
  -- An answer to the column someone was looking at, when the task has gone on since.
  if p_state is not null and p_state is distinct from t.state_id then raise exception 'This task has moved since. Look at it again'; end if;
  if p.id is null or s.yes_to is null or not 'flow' = any (p.parts) then raise exception 'This task isn''t waiting for an approval'; end if;
  if t.archived_at is not null or p.archived_at is not null then raise exception 'Restore this task to change it'; end if;
  if not auth.uid() = any (s.approvers) and not public.can_manage_project(p.id) then raise exception 'Only its approvers can answer'; end if;
  insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (t.workspace_id, t.id, auth.uid(), 'decision', to_jsonb(s.name), to_jsonb(p_yes));
  if btrim(coalesce(p_note, '')) <> '' then insert into public.task_comments (workspace_id, task_id, author_id, body) values (t.workspace_id, t.id, auth.uid(), left(btrim(p_note), 5000)); end if;
  perform set_config('flex.move', 'on', true);
  update public.tasks x set state_id = case when p_yes then s.yes_to else s.no_to end where x.id = t.id;
  perform set_config('flex.move', 'off', true);
end $$;

-- Where a task starts in a project.
create function public.state_start(p_project uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select x.id from public.project_states x where x.project_id = p_project and x.kind in ('todo', 'backlog', 'doing') and not x.no_new order by x.kind = 'todo' desc, x.position limit 1;
$$;
-- A task that waits for an answer stays until it has one, and so does what it's inside of. Out of the project and back would be a way around it.
create function public.leave_check(t public.tasks) returns void language plpgsql stable security definer set search_path = '' as $$
declare s text;
begin
  if not exists (select 1 from public.projects p join public.project_states x on x.project_id = p.id where p.id = t.project_id and 'flow' = any (p.parts) and x.yes_to is not null) or public.can_manage_project(t.project_id) then return; end if;
  with recursive all_ (id, state_id) as (select t.id, t.state_id union select c.id, c.state_id from all_ a join public.tasks c on c.parent_id = a.id where c.project_id = t.project_id and c.trashed_at is null)
    select x.name into s from all_ a join public.project_states x on x.id = a.state_id where x.yes_to is not null order by a.id <> t.id limit 1;
  if s is not null then raise exception 'Tasks in % wait for an approval', s; end if;
end $$;

-- What a task's own guard asks as well, once everything else about it is settled.
create function public.task_rules_check(new public.tasks, old public.tasks, p public.projects, inserted boolean, moved boolean, strict boolean, p_state uuid) returns public.tasks language plpgsql security definer set search_path = '' as $$
declare a public.task_types; b public.task_types; f public.task_fields; s public.project_states; typed boolean := 'types' = any (p.parts); copied boolean := coalesce(current_setting('flex.copy', true), '') = 'on';
begin
  if strict and moved and not inserted and old.project_id is not null then perform public.leave_check(old); end if;
  if p.id is null then new.type_id := null; new.fields := '{}'; return new; end if;
  if moved and not inserted then
    new.type_id := (select y.id from public.task_types x join public.task_types y on y.project_id = p.id and lower(y.name) = lower(x.name) where x.id = old.type_id);
    new.fields := case when old.fields = '{}' or old.project_id is null then '{}' else public.fields_moved(old.fields, old.project_id, p) end;
  elsif inserted or new.fields is distinct from old.fields then
    if new.fields <> '{}' then new.fields := public.fields_ready(p, new.fields, case when inserted then '{}' else old.fields end, strict); end if;
  end if;
  if new.type_id is not null and not exists (select 1 from public.task_types x where x.id = new.type_id and x.project_id = p.id) then new.type_id := null; end if;
  if typed then
    if new.type_id is null and (inserted or moved or old.type_id is not null) then select x.id into new.type_id from public.task_types x where x.project_id = p.id and x.is_default; end if;
    if new.parent_id is not null and coalesce(current_setting('flex.still', true), '') <> 'on' and (inserted or new.parent_id is distinct from old.parent_id or new.type_id is distinct from old.type_id) then
      select y.* into b from public.tasks x join public.task_types y on y.project_id = x.project_id and (y.id = x.type_id or x.type_id is null and y.is_default) where x.id = new.parent_id and x.project_id = p.id;
      select * into a from public.task_types x where x.id = new.type_id;
      if b.id is not null and a.id is not null and not (b.level > a.level or a.level = 0 and b.level = 0) then
        if strict then raise exception 'A task of type % can''t be inside one of type %', a.name, b.name; end if;
        new.parent_id := null;
      end if;
    end if;
    if strict and not inserted and not moved and new.type_id is distinct from old.type_id then
      select * into a from public.task_types x where x.id = new.type_id;
      if exists (select 1 from public.tasks x join public.task_types y on y.project_id = x.project_id and (y.id = x.type_id or x.type_id is null and y.is_default) where x.parent_id = new.id and x.project_id = p.id and x.trashed_at is null and not (a.level > y.level or a.level = 0 and y.level = 0)) then
        raise exception 'Its subtasks can''t be inside a task of type %', a.name;
      end if;
    end if;
    if strict and not copied and (inserted or not moved) then
      for f in select * from public.task_fields x where x.project_id = p.id and x.required and not x.is_off and (x.type_ids = '{}' or new.type_id = any (x.type_ids)) and not new.fields ? x.id::text order by x.position loop
        if inserted then raise exception '% is required', f.name; elsif old.fields ? f.id::text then raise exception '% can''t be empty', f.name; end if;
      end loop;
    end if;
  end if;
  if inserted and 'flow' = any (p.parts) and (p_state is null or strict) then
    select * into s from public.project_states x where x.id = new.state_id;
    -- A new task can't start where only an answer leads either.
    if s.no_new and new.done_at is null or strict and not public.can_manage_project(p.id) and exists (select 1 from public.project_states x where x.project_id = p.id and x.yes_to = s.id) then
      if p_state is not null and not copied then raise exception 'Tasks can''t start in %', s.name; end if;
      new.state_id := coalesce(public.state_start(p.id), new.state_id);
      select case when x.kind in ('done', 'cancelled') then new.done_at end into new.done_at from public.project_states x where x.id = new.state_id;
    end if;
  elsif strict and not inserted and not moved and coalesce(current_setting('flex.move', true), '') <> 'on' then
    perform public.move_check(p, old.state_id, new.state_id);
  elsif moved and not inserted and 'flow' = any (p.parts) and auth.uid() is not null and coalesce(current_setting('flex.task', true), '') <> 'on' and not public.can_manage_project(p.id) then
    -- From elsewhere it starts at the beginning, also as a subtask that comes along. A lead or an admin can put it further.
    if exists (select 1 from public.project_states x where x.project_id = p.id and (x.yes_to is not null or x.moves <> '[]' or x.no_new and x.id = new.state_id)) and public.state_start(p.id) is not null then
      new.state_id := public.state_start(p.id); new.done_at := null;
    end if;
  end if;
  return new;
end $$;

-- Older parts that ask the rules above --------------------------------------------------------------------------------------

select public.patch_function('public.guard_task()', $a$  direct boolean := auth.uid() is not null and pg_trigger_depth() = 1;$a$, $b$  direct boolean := auth.uid() is not null and pg_trigger_depth() = 1;
  asked uuid := new.state_id;$b$);
select public.patch_function('public.guard_task()', $a$  -- Only closed tasks are in the archive,$a$, $b$  new := public.task_rules_check(new, case when tg_op = 'UPDATE' then old end, p, tg_op = 'INSERT', moved, direct and not ours, asked);
  -- Only closed tasks are in the archive,$b$);
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'cycle_id' then 'uuid'$a$, $b$when 'type_id' then 'uuid' when 'cycle_id' then 'uuid'$b$);
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$  if not exists (select 1 from public.attributes a$a$, $b$  -- A project's own field.
  if p_type = 'task' and p_key ~ '^[0-9a-f-]{36}$' then
    if not exists (select 1 from public.task_fields f where f.id::text = p_key and f.project_id = (old ->> 'project_id')::uuid) then raise exception 'Unknown field'; end if;
    update public.tasks t set fields = case when p_value is null or p_value in ('null', '""', '[]') then t.fields - p_key else t.fields || jsonb_build_object(p_key, p_value) end where t.id = p_id;
    return old -> 'fields' -> p_key;
  end if;
  if not exists (select 1 from public.attributes a$b$);
select public.patch_function('public.request_answer(uuid, text, jsonb)', $a$    insert into public.tasks (workspace_id, project_id, title, doc,$a$, $b$    -- Its required fields can be filled in later.
    perform set_config('flex.task', 'on', true);
    insert into public.tasks (workspace_id, project_id, title, doc,$b$);
select public.patch_function('public.request_answer(uuid, text, jsonb)', $a$    perform public.request_files_move($a$, $b$    perform set_config('flex.task', 'off', true);
    perform public.request_files_move($b$);
select public.patch_function('public.task_copy(uuid, uuid)', $a$start_on, due_at, estimate)
$a$, $b$start_on, due_at, estimate, type_id, fields)
$b$);
select public.patch_function('public.task_copy(uuid, uuid)', $a$      t.start_on, t.due_at, t.estimate) returning$a$, $b$      t.start_on, t.due_at, t.estimate, case when to_ is not distinct from t.project_id then t.type_id else (select y.id from public.task_types x join public.task_types y on y.project_id = to_ and lower(y.name) = lower(x.name) where x.id = t.type_id) end,
      case when to_ is not distinct from t.project_id then t.fields when p.id is not null and t.project_id is not null then public.fields_moved(t.fields, t.project_id, p) else '{}' end) returning$b$);

-- What changed, for the history. Someone who approves is told that a task waits for them.
create function public.task_rules_after(new public.tasks, old public.tasks) returns void language plpgsql security definer set search_path = '' as $$
declare f public.task_fields; kept text[];
begin
  if new.project_id is not distinct from old.project_id then
    if new.type_id is distinct from old.type_id then insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (new.workspace_id, new.id, auth.uid(), 'type', (select to_jsonb(x.name) from public.task_types x where x.id = old.type_id), (select to_jsonb(x.name) from public.task_types x where x.id = new.type_id)); end if;
    if new.fields is distinct from old.fields then
      for f in select * from public.task_fields x where x.project_id = new.project_id and new.fields -> x.id::text is distinct from old.fields -> x.id::text order by x.position loop
        insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (new.workspace_id, new.id, auth.uid(), 'field', case when old.fields ? f.id::text then public.field_said(f, old.fields -> f.id::text) end, case when new.fields ? f.id::text then public.field_said(f, new.fields -> f.id::text) end);
      end loop;
    end if;
  elsif old.project_id is not null and old.fields <> '{}' then
    -- What found no field in the next project can still be read.
    kept := array(select lower(x.name) from public.task_fields x where x.project_id = new.project_id and new.fields ? x.id::text);
    insert into public.task_events (workspace_id, task_id, actor_id, field, was) select new.workspace_id, new.id, auth.uid(), 'field', public.field_said(x, old.fields -> x.id::text) from public.task_fields x where x.project_id = old.project_id and old.fields ? x.id::text and not lower(x.name) = any (kept) order by x.position;
  end if;
  if new.state_id is distinct from old.state_id then perform public.task_waits(new); end if;
end $$;
create function public.task_waits(t public.tasks) returns void language plpgsql security definer set search_path = '' as $$
declare s public.project_states; who uuid; p public.projects;
begin
  select x.* into s from public.project_states x where x.id = t.state_id and x.yes_to is not null;
  select x.* into p from public.projects x where x.id = t.project_id and 'flow' = any (x.parts);
  if s.id is null or p.id is null then return; end if;
  foreach who in array case when exists (select 1 from unnest(s.approvers) a where public.project_takes(p, a)) then s.approvers else array[p.lead_id] end loop perform public.task_tell(t, who, 'approval', jsonb_build_object('state', s.name)); end loop;
end $$;
select public.patch_function('public.task_after()', $a$      -- Told apart from moving to another project,$a$, $b$      perform public.task_rules_after(new, old);
      -- Told apart from moving to another project,$b$);
-- One that's added right where an answer is waited for, and what a task had when it leaves for no project at all.
select public.patch_function('public.task_after()', $a$auth.uid(), 'created'); end if;$a$, $b$auth.uid(), 'created'); perform public.task_waits(new); end if;$b$);
select public.patch_function('public.task_after()', $a$    if new.project_id is not null and not still then$a$, $b$    if new.project_id is null and old.project_id is not null and not still then perform public.task_rules_after(new, old); end if;
    if new.project_id is not null and not still then$b$);
-- Tasks of a column that's deleted go to another one, whatever the ways between them.
select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', $a$    update public.tasks t set state_id = sid, board_position = null where t.state_id = gone.id;$a$, $b$    perform set_config('flex.move', 'on', true);
    update public.tasks t set state_id = sid, board_position = null where t.state_id = gone.id;
    perform set_config('flex.move', 'off', true);$b$);
do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'notices_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'notices_kind_check has changed: %', d; end if;
  alter table public.notices drop constraint notices_kind_check;
  execute 'alter table public.notices add constraint notices_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''approval''::text, ');
end $$;
select public.patch_function('public.task_event_tell()', $a$when 'estimate' then 'Changed the estimate'$a$, $b$when 'type' then 'Changed the type to ' || (new.now #>> '{}') when 'field' then 'Changed ' || coalesce(new.now ->> 'name', new.was ->> 'name') when 'decision' then case when new.now = 'true' then 'Approved it' else 'Sent it back' end when 'estimate' then 'Changed the estimate'$b$);
select public.patch_function('public.comment_mail()', $a$'by', new.by_name), coalesce(new.by_name || ' (client) c', 'C')$a$, $b$'by', new.by_name), coalesce(new.by_name || ' (client) c', new.by_rule || ' c', 'C')$b$);
-- A notice names the automation it comes from, and never joins one that a person set off.
select public.patch_function('public.task_tell(public.tasks, uuid, text, jsonb, text)', $a$begin
  if who is null$a$, $b$begin
  p_data := p_data || jsonb_strip_nulls(jsonb_build_object('rule', nullif(current_setting('flex.by', true), '')));
  if who is null$b$);
select public.patch_function('public.task_tell(public.tasks, uuid, text, jsonb, text)', $a$n.kind = p_kind and$a$, $b$n.kind = p_kind and n.data ->> 'rule' is not distinct from p_data ->> 'rule' and$b$);
select public.patch_function('public.task_tell(public.tasks, uuid, text, jsonb, text)', $a$when 'change' then jsonb_build_object('fields'$a$, $b$when 'change' then p_data || jsonb_build_object('fields'$b$);

-- Automations: what may be in one ----------------------------------------------------------------------------------------------

create function public.guard_rule() returns trigger language plpgsql security definer set search_path = '' as $$
declare x jsonb; out jsonb; vals jsonb; k text; ours boolean := coalesce(current_setting('flex.task', true), '') = 'on'; hooks_ text[];
  id_ constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if tg_op = 'UPDATE' and (new.project_id, new.workspace_id) is distinct from (old.project_id, old.workspace_id) then raise exception 'This stays in its project'; end if;
  new.name := btrim(new.name);
  if new.name = '' then raise exception 'A name is needed'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.task_rules y where y.project_id = new.project_id) >= 50 then raise exception 'A project can have 50 automations'; end if;
  if new.trigger = 'due' then new.days := coalesce(new.days, 0); else new.days := null; end if;
  if jsonb_array_length(new.conditions) > 20 then raise exception 'An automation can have 20 conditions'; end if;
  out := '[]';
  for x in select * from jsonb_array_elements(new.conditions) loop
    k := x ->> 'field';
    if not (k in ('state', 'type', 'priority', 'assignee', 'label', 'creator') or k ~ id_) then raise exception 'Condition required'; end if;
    select coalesce(jsonb_agg(v), '[]') into vals from (select v from jsonb_array_elements_text(case when jsonb_typeof(x -> 'values') = 'array' then x -> 'values' else '[]' end) v where length(v) <= 100 limit 50) y;
    if vals = '[]' then raise exception 'Pick a value for each condition'; end if;
    out := out || jsonb_build_object('field', k, 'not', coalesce(x -> 'not' = 'true'::jsonb, false), 'values', vals);
  end loop;
  new.conditions := out;
  if jsonb_array_length(new.actions) not between 1 and 20 then raise exception 'Pick what the automation does'; end if;
  out := '[]';
  for x in select * from jsonb_array_elements(new.actions) loop
    k := x ->> 'do';
    out := out || jsonb_build_array(jsonb_strip_nulls(case k
      when 'state' then jsonb_build_object('do', k, 'to', x ->> 'to')
      when 'type' then jsonb_build_object('do', k, 'to', x ->> 'to')
      when 'priority' then jsonb_build_object('do', k, 'to', case when x ->> 'to' in ('none', 'low', 'medium', 'high', 'urgent') then x ->> 'to' end)
      when 'assign' then jsonb_build_object('do', k, 'how', case when x ->> 'how' in ('add', 'only', 'drop') then x ->> 'how' else 'add' end, 'people', (select jsonb_agg(v) from (select v from jsonb_array_elements_text(case when jsonb_typeof(x -> 'people') = 'array' then x -> 'people' else '[]' end) v where v ~ id_ or v in ('lead', 'creator') limit 20) y))
      when 'labels' then jsonb_build_object('do', k, 'how', case when x ->> 'how' in ('add', 'drop') then x ->> 'how' else 'add' end, 'labels', (select jsonb_agg(v) from (select left(btrim(v), 40) v from jsonb_array_elements_text(case when jsonb_typeof(x -> 'labels') = 'array' then x -> 'labels' else '[]' end) v where btrim(v) <> '' limit 20) y))
      when 'due' then jsonb_build_object('do', k, 'in', case when x ->> 'in' ~ '^\d{1,3}$' then (x ->> 'in')::int end, 'clear', case when x ->> 'in' is null then true end)
      when 'cycle' then jsonb_build_object('do', k, 'clear', case when x -> 'clear' = 'true'::jsonb then true end)
      when 'milestone' then jsonb_build_object('do', k, 'to', x ->> 'to')
      when 'module' then jsonb_build_object('do', k, 'to', x ->> 'to')
      when 'shared' then jsonb_build_object('do', k, 'on', coalesce(x -> 'on' = 'true'::jsonb, false))
      when 'field' then jsonb_build_object('do', k, 'field', x ->> 'field', 'value', x -> 'value')
      when 'comment' then jsonb_build_object('do', k, 'text', nullif(left(btrim(x ->> 'text'), 2000), ''))
      when 'archive' then jsonb_build_object('do', k)
      when 'webhook' then jsonb_build_object('do', k, 'hook', x ->> 'hook') end));
    x := out -> -1;
    if x is null or x = 'null' or x ->> 'do' is null then raise exception 'Pick what the automation does'; end if;
    if x ->> 'do' in ('state', 'type', 'milestone', 'module') and coalesce(x ->> 'to', '') !~ id_ or x ->> 'do' = 'field' and coalesce(x ->> 'field', '') !~ id_ or x ->> 'do' = 'webhook' and coalesce(x ->> 'hook', '') !~ id_
      or x ->> 'do' = 'priority' and not x ? 'to' or x ->> 'do' = 'assign' and not x ? 'people' or x ->> 'do' = 'labels' and not x ? 'labels' then raise exception 'Something is still empty in what it does'; end if;
    if x ->> 'do' = 'comment' and not x ? 'text' then raise exception 'Write the comment first'; end if;
  end loop;
  new.actions := out;
  -- What leaves for another app is for owners and admins to say.
  hooks_ := array(select a ->> 'hook' from jsonb_array_elements(new.actions) a where a ->> 'do' = 'webhook' and not (tg_op = 'UPDATE' and old.actions @> jsonb_build_array(a)));
  if cardinality(hooks_) > 0 then
    if not ours and auth.uid() is not null and not public.is_admin(new.workspace_id) then raise exception 'Only owners and admins can send tasks to another app'; end if;
    if exists (select 1 from unnest(hooks_) h where not exists (select 1 from public.hooks y where y.id = h::uuid and y.workspace_id = new.workspace_id and y.kind = 'web')) then raise exception 'This web address was deleted'; end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.task_rules for each row execute function public.guard_rule();

-- Automations: running --------------------------------------------------------------------------------------------------------

create function public.rule_holds(r public.task_rules, t public.tasks) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c jsonb; mine text[]; ok boolean; f jsonb;
begin
  if r.conditions = '[]' then return true; end if;
  for c in select * from jsonb_array_elements(r.conditions) loop
    f := t.fields -> (c ->> 'field');
    mine := case c ->> 'field' when 'state' then array[t.state_id::text] when 'type' then array[coalesce(t.type_id, (select x.id from public.task_types x where x.project_id = t.project_id and x.is_default))::text] when 'priority' then array[t.priority] when 'assignee' then t.assignees::text[] when 'label' then t.labels when 'creator' then array[t.owner_id::text]
      else case when f is null then '{}' when jsonb_typeof(f) = 'array' then array(select jsonb_array_elements_text(f)) else array[f #>> '{}'] end end;
    mine := array_remove(mine, null);
    -- Nothing in it is a value too.
    if cardinality(mine) = 0 then mine := array['']; end if;
    ok := (mine && array(select jsonb_array_elements_text(c -> 'values'))) <> (c -> 'not' = 'true');
    if ok and r.any_of then return true; end if;
    if not ok and not r.any_of then return false; end if;
  end loop;
  return not r.any_of;
end $$;

create function public.rule_do(r public.task_rules, p_task uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks; was public.tasks; p public.projects; a jsonb; who uuid[]; today date := public.agency_today(r.workspace_id); f public.task_fields; h public.hooks; ev uuid; one jsonb; s text;
begin
  select * into t from public.tasks x where x.id = p_task for update;
  select * into p from public.projects x where x.id = t.project_id;
  was := t;
  for a in select * from jsonb_array_elements(r.actions) loop
    case a ->> 'do'
      when 'state' then
        t.state_id := (a ->> 'to')::uuid;
        if not exists (select 1 from public.project_states s where s.id = t.state_id and s.project_id = p.id) then raise exception 'Its column was deleted'; end if;
      when 'type' then
        t.type_id := (a ->> 'to')::uuid;
        if not exists (select 1 from public.task_types x where x.id = t.type_id and x.project_id = p.id) then raise exception 'Its type was deleted'; end if;
      when 'priority' then t.priority := a ->> 'to';
      when 'assign' then
        who := array(select distinct u from (select case v when 'lead' then p.lead_id when 'creator' then t.owner_id else v::uuid end u from jsonb_array_elements_text(a -> 'people') v) y where u is not null);
        if cardinality(who) = 0 and a ->> 'how' <> 'drop' then raise exception 'There is nobody to assign'; end if;
        if a ->> 'how' = 'drop' then t.assignees := array(select u from unnest(t.assignees) u where not u = any (who));
        else
          -- Whoever left since the automation was made is passed over, unless that leaves nobody.
          if not exists (select 1 from unnest(who) u where public.project_takes(p, u)) then raise exception 'Nobody it assigns can open the project'; end if;
          who := array(select u from unnest(who) u where public.project_takes(p, u));
          t.assignees := case a ->> 'how' when 'only' then who else t.assignees || who end;
        end if;
      when 'labels' then t.labels := case a ->> 'how' when 'drop' then array(select l from unnest(t.labels) l where not lower(l) in (select lower(v) from jsonb_array_elements_text(a -> 'labels') v)) else t.labels || array(select jsonb_array_elements_text(a -> 'labels')) end;
      when 'due' then
        t.due_at := today + (a ->> 'in')::int;
        if t.due_at < t.start_on then t.start_on := t.due_at; end if;
      when 'cycle' then
        t.cycle_id := case when not a ? 'clear' then (select c.id from public.cycles c where c.project_id = p.id and c.ended_at is null and c.start_on <= today and c.end_on >= today order by c.start_on limit 1) end;
        if t.cycle_id is null and not a ? 'clear' then raise exception 'No cycle is running'; end if;
      when 'milestone' then
        t.milestone_id := (a ->> 'to')::uuid;
        if not exists (select 1 from public.milestones m where m.id = t.milestone_id and m.project_id = p.id) then raise exception 'Its milestone was deleted'; end if;
      when 'module' then
        if not exists (select 1 from public.modules m where m.id = (a ->> 'to')::uuid and m.project_id = p.id) then raise exception 'Its module was deleted'; end if;
        t.modules := array(select distinct m from unnest(t.modules || (a ->> 'to')::uuid) m);
      when 'shared' then t.shared := (a ->> 'on')::boolean;
      when 'field' then
        select * into f from public.task_fields x where x.id = (a ->> 'field')::uuid and x.project_id = p.id;
        if f.id is null then raise exception 'Its field was deleted'; end if;
        one := public.field_ready(f, a -> 'value', p, true);
        t.fields := case when one is null then t.fields - f.id::text else t.fields || jsonb_build_object(f.id, one) end;
      else null;
    end case;
  end loop;
  if t is distinct from was then
    update public.tasks x set state_id = t.state_id, type_id = t.type_id, priority = t.priority, assignees = t.assignees, labels = t.labels, start_on = t.start_on, due_at = t.due_at, cycle_id = t.cycle_id, milestone_id = t.milestone_id, modules = t.modules, shared = t.shared, fields = t.fields where x.id = t.id;
  end if;
  select * into t from public.tasks x where x.id = p_task;
  for a in select * from jsonb_array_elements(r.actions) loop
    case a ->> 'do'
      when 'comment' then
        s := a ->> 'text';
        s := replace(replace(replace(replace(s, '{task}', t.title), '{code}', p.key || '-' || t.number), '{project}', p.name), '{status}', (select x.name from public.project_states x where x.id = t.state_id));
        s := replace(s, '{due}', coalesce(to_char(t.due_at, 'FMMon FMDD, YYYY'), 'no due date'));
        insert into public.task_comments (workspace_id, task_id, author_id, body) values (t.workspace_id, t.id, null, left(s, 10000));
      when 'archive' then
        if t.done_at is null then raise exception 'Only done and cancelled tasks can be archived'; end if;
        if t.archived_at is null then
          perform set_config('flex.task', 'on', true);
          update public.tasks x set archived_at = now() where x.id = t.id;
          perform set_config('flex.task', 'off', true);
          insert into public.task_events (workspace_id, task_id, field) values (t.workspace_id, t.id, 'archived');
        end if;
      when 'webhook' then
        select * into h from public.hooks x where x.id = (a ->> 'hook')::uuid and x.workspace_id = p.workspace_id and x.kind = 'web';
        if h.id is null then raise exception 'Its web address was deleted'; end if;
        if not h.active then raise exception 'Its web address is turned off'; end if;
        insert into public.events (workspace_id, type, once, path, data) values (p.workspace_id, 'task.rule', 'rule:' || r.id || ':' || t.id || ':' || pg_current_xact_id() || ':' || h.id, '/tasks/' || t.id, jsonb_build_object('automation', jsonb_build_object('id', r.id, 'name', r.name)) || public.task_said(t, p))
          on conflict on constraint events_once do nothing returning id into ev;
        if ev is not null then insert into public.deliveries (workspace_id, hook_id, event_id) values (p.workspace_id, h.id, ev); end if;
      else null;
    end case;
  end loop;
end $$;

-- A task in words, for another app.
create function public.task_said(t public.tasks, p public.projects) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('project', jsonb_build_object('id', p.id, 'name', p.name), 'task', jsonb_build_object('id', t.id, 'code', p.key || '-' || t.number, 'title', t.title, 'status', s.name, 'priority', t.priority, 'type', (select x.name from public.task_types x where x.id = t.type_id and 'types' = any (p.parts)),
    'start_on', t.start_on, 'due_on', t.due_at, 'done_at', t.done_at, 'labels', to_jsonb(t.labels), 'assignees', (select coalesce(jsonb_agg(u.email::text order by u.email), '[]') from auth.users u where u.id = any (t.assignees)),
    'fields', (select coalesce(jsonb_object_agg(f.name, public.field_said(f, t.fields -> f.id::text) -> 'value'), '{}') from public.task_fields f where f.project_id = p.id and t.fields ? f.id::text)))
    from public.project_states s where s.id = t.state_id;
$$;

-- Runs a project's automations for one task. A broken one says so in its log, and the change that set it off stands.
create function public.rules_run(p_task uuid, p_on text[], p_rule uuid default null, p_due date default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.task_rules; t public.tasks; p public.projects; why text; k text; was jsonb := '{}';
begin
  select * into t from public.tasks x where x.id = p_task;
  if t.id is null or t.project_id is null or t.trashed_at is not null or t.archived_at is not null then return; end if;
  select * into p from public.projects x where x.id = t.project_id;
  if not 'rules' = any (p.parts) or p.archived_at is not null then return; end if;
  if not exists (select 1 from public.task_rules x where x.project_id = p.id and x.is_on and x.trigger = any (p_on)) then return; end if;
  -- Nobody does this, so everyone who should hears about it, the person who set it off too.
  foreach k in array array['request.jwt.claims', 'request.jwt.claim.sub', 'flex.task', 'flex.still', 'flex.copy', 'flex.move'] loop
    was := was || jsonb_build_object(k, coalesce(current_setting(k, true), ''));
    perform set_config(k, '', true);
  end loop;
  for r in select * from public.task_rules x where x.project_id = p.id and x.is_on and x.trigger = any (p_on) and (p_rule is null or x.id = p_rule) order by x.position, x.created_at loop
    -- As the one before it left it.
    select * into t from public.tasks x where x.id = p_task;
    exit when t.id is null or t.archived_at is not null;
    why := null;
    begin
      continue when not public.rule_holds(r, t);
      perform set_config('flex.by', r.name, true);
      perform public.rule_do(r, t.id);
    exception when others then why := left(sqlerrm, 300);
    end;
    perform set_config('flex.by', '', true), set_config('flex.task', '', true);
    insert into public.rule_runs (rule_id, task_id, problem, due_on) values (r.id, t.id, why, p_due);
  end loop;
  for k in select jsonb_object_keys(was) loop perform set_config(k, was ->> k, true); end loop;
end $$;

-- Automations run within the change that sets them off, for a second at most. A change to hundreds of tasks leaves the rest to the server, so it never waits or fails for them.
create table public.rule_queue (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks (id) on delete cascade,
  triggers text[] not null,
  created_at timestamptz not null default now()
);
create index on public.rule_queue (task_id);
alter table public.rule_queue enable row level security;
revoke all on public.rule_queue from anon, authenticated;
grant all on public.rule_queue to service_role;
create function public.rules_soon(p_task uuid, p_on text[]) returns void language plpgsql security definer set search_path = '' as $$
declare spent numeric := coalesce(nullif(current_setting('flex.spent', true), '')::numeric, 0); at timestamptz := clock_timestamp();
begin
  if not exists (select 1 from public.tasks t join public.projects p on p.id = t.project_id join public.task_rules r on r.project_id = p.id where t.id = p_task and 'rules' = any (p.parts) and r.is_on and r.trigger = any (p_on)) then return; end if;
  if spent > 1 then insert into public.rule_queue (task_id, triggers) values (p_task, p_on); return; end if;
  perform public.rules_run(p_task, p_on);
  perform set_config('flex.spent', (spent + extract(epoch from clock_timestamp() - at))::text, true);
end $$;
/* Goes on with what was left, for a few seconds. Whether there's more. */
create function public.rules_rest() returns boolean language plpgsql security definer set search_path = '' as $$
declare q public.rule_queue; at timestamptz := clock_timestamp();
begin
  if not pg_try_advisory_xact_lock(hashtextextended('rules-rest', 0)) then return false; end if;
  loop
    delete from public.rule_queue x where x.id = (select y.id from public.rule_queue y order by y.id limit 1) returning * into q;
    exit when q.id is null;
    begin perform public.rules_run(q.task_id, q.triggers); exception when others then raise warning 'automations of %: %', q.task_id, sqlerrm; end;
    exit when clock_timestamp() - at > interval '3 seconds';
  end loop;
  return exists (select 1 from public.rule_queue);
end $$;

-- At the end of a change, once for each task, however much of it changed.
create function public.rules_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare on_ text[] := '{}'; f text[];
begin
  if new.field = 'time' then return null; end if;
  if exists (select 1 from public.task_events e where e.task_id = new.task_id and e.id < new.id and e.created_at = new.created_at and e.by_rule is null and e.field <> 'time') then return null; end if;
  f := array(select distinct e.field from public.task_events e where e.task_id = new.task_id and e.created_at = new.created_at and e.by_rule is null and e.field <> 'time');
  -- It moves in with everything it has, which is new to this project.
  if f && array['created', 'project'] then on_ := array['created'];
  else
    on_ := array['changed'];
    if 'state' = any (f) then on_ := on_ || 'state'::text; end if;
    if 'assignees' = any (f) then on_ := on_ || 'assigned'::text; end if;
  end if;
  perform public.rules_soon(new.task_id, on_);
  return null;
exception when others then raise warning 'automations of %: %', new.task_id, sqlerrm; return null;
end $$;
-- What comes with a new project from a copy or a template is there already, so nothing was added.
create constraint trigger rules after insert on public.task_events deferrable initially deferred for each row when (new.by_rule is null and not (coalesce(current_setting('flex.copy', true), '') = 'on' and coalesce(current_setting('flex.still', true), '') = 'on')) execute function public.rules_changed();
create function public.rules_commented() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.rules_soon(new.task_id, array['comment']);
  return null;
exception when others then raise warning 'automations of %: %', new.task_id, sqlerrm; return null;
end $$;
create constraint trigger rules after insert on public.task_comments deferrable initially deferred for each row when (new.by_rule is null) execute function public.rules_commented();

-- Due dates, and tasks nobody needs any more. Looked at with the other jobs of the server.
create function public.rules_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare q record; to_ uuid;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('rules-tick', 0)) then return; end if;
  for q in select r.id rule, t.id task, t.due_at from public.task_rules r join public.projects p on p.id = r.project_id join public.workspaces w on w.id = p.workspace_id join public.tasks t on t.project_id = p.id
    where r.is_on and r.trigger = 'due' and 'rules' = any (p.parts) and p.archived_at is null and p.status not in ('hold', 'done') and extract(hour from p_now at time zone w.timezone) >= 8
      and t.done_at is null and t.trashed_at is null and t.due_at is not null and t.due_at - r.days between greatest((p_now at time zone w.timezone)::date - 2, (r.created_at at time zone w.timezone)::date) and (p_now at time zone w.timezone)::date
      and not exists (select 1 from public.rule_runs x where x.rule_id = r.id and x.task_id = t.id and x.due_on = t.due_at) and public.rule_holds(r, t) order by t.due_at, r.position limit 2000 loop
    begin perform public.rules_run(q.task, array['due'], q.rule, q.due_at); exception when others then raise warning 'automation %: %', q.rule, sqlerrm; end;
  end loop;
  perform set_config('flex.by', 'Old tasks', true);
  for q in select t.id, p.workspace_id ws from public.tasks t join public.projects p on p.id = t.project_id
    where p.archive_after is not null and 'rules' = any (p.parts) and p.archived_at is null and t.archived_at is null and t.trashed_at is null and t.done_at < p_now - make_interval(months => p.archive_after)
      and not exists (select 1 from public.cycles c where c.id = t.cycle_id and c.ended_at is null)
      -- Someone took it out of the archive, so it stays that long again.
      and not exists (select 1 from public.task_events e where e.task_id = t.id and e.field in ('unarchived', 'restored') and e.created_at >= p_now - make_interval(months => p.archive_after))
      -- An open subtask would be left without the task it's in.
      and not exists (select 1 from public.tasks s where s.parent_id = t.id and s.done_at is null and s.trashed_at is null) order by t.done_at limit 500 loop
    perform set_config('flex.task', 'on', true);
    update public.tasks x set archived_at = now() where x.id = q.id;
    perform set_config('flex.task', 'off', true);
    insert into public.task_events (workspace_id, task_id, field) values (q.ws, q.id, 'archived');
  end loop;
  for q in select t.id, p.id project, p.close_to from public.tasks t join public.projects p on p.id = t.project_id
    where p.close_after is not null and 'rules' = any (p.parts) and p.archived_at is null and p.status not in ('hold', 'done') and t.done_at is null and t.archived_at is null and t.trashed_at is null and t.created_at < p_now - make_interval(months => p.close_after)
      and coalesce(t.due_at < p_now::date, true) and not exists (select 1 from public.cycles c where c.id = t.cycle_id and c.ended_at is null)
      and not exists (select 1 from public.task_events e where e.task_id = t.id and e.created_at >= p_now - make_interval(months => p.close_after)) and not exists (select 1 from public.task_comments c where c.task_id = t.id and c.created_at >= p_now - make_interval(months => p.close_after))
      and not exists (select 1 from public.tasks s where s.parent_id = t.id and s.done_at is null and s.trashed_at is null) order by t.created_at limit 500 loop
    to_ := coalesce(q.close_to, public.project_state(q.project, array['cancelled', 'done']));
    begin update public.tasks x set state_id = to_ where x.id = q.id; exception when others then raise warning 'old task %: %', q.id, sqlerrm; end;
  end loop;
  perform set_config('flex.by', '', true);
end $$;
select public.patch_function('public.task_tidy(timestamp with time zone)', $a$  -- Every text is read once,$a$, $b$  -- A due date's run is what keeps it from running twice.
  delete from public.rule_runs r where r.created_at < p_now - interval '60 days' and (r.due_on is null or r.due_on < p_now::date - 400);
  -- Every text is read once,$b$);

-- Slack: a project's own channel --------------------------------------------------------------------------------------------------

create function public.project_slack_put(p_project uuid, p_type text, p_once text, p_path text, p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare s public.project_slack; h public.hooks; p public.projects; ev uuid;
begin
  select * into s from public.project_slack x where x.project_id = p_project and x.problem is null and p_type = any (x.types);
  if s.project_id is null then return; end if;
  select * into h from public.hooks x where x.workspace_id = s.workspace_id and x.kind = 'slack' and x.account is not null;
  if h.id is null then return; end if;
  select * into p from public.projects x where x.id = p_project;
  insert into public.events (workspace_id, type, once, path, data) values (s.workspace_id, p_type, p_once, p_path, jsonb_strip_nulls(p_data) || jsonb_build_object('project', jsonb_build_object('id', p.id, 'name', p.name))) on conflict on constraint events_once do nothing returning id into ev;
  if ev is not null then insert into public.deliveries (workspace_id, hook_id, event_id, channel_id) values (s.workspace_id, h.id, ev, s.channel_id); end if;
exception when others then raise warning 'slack of project %: %', p_project, sqlerrm;
end $$;
create function public.task_slack() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; type_ text; more jsonb := '{}'; by_ text;
begin
  if tg_table_name = 'requests' then
    perform public.project_slack_put(new.project_id, 'task.request', 'request:' || new.id, '/projects/' || new.project_id, jsonb_build_object('request', jsonb_build_object('id', new.id, 'title', new.title), 'by', coalesce(nullif(new.name, ''), new.email)));
    return null;
  end if;
  select * into t from public.tasks x where x.id = new.task_id;
  if t.project_id is null or t.trashed_at is not null or not exists (select 1 from public.project_slack s where s.project_id = t.project_id) then return null; end if;
  if tg_table_name = 'task_comments' then
    type_ := 'task.commented'; more := jsonb_build_object('text', left(new.body, 300)); by_ := coalesce(new.by_name, new.by_rule);
    if by_ is null then by_ := (select split_part(u.email, '@', 1) from auth.users u where u.id = new.author_id); end if;
  else
    type_ := case when new.field = 'created' then 'task.created' when exists (select 1 from public.project_states s where s.id = t.state_id and s.kind = 'done') then 'task.done' else 'task.moved' end;
    more := jsonb_build_object('was', new.was, 'now', coalesce(new.now, (select to_jsonb(s.name) from public.project_states s where s.id = t.state_id)));
    by_ := coalesce(new.by_rule, (select split_part(u.email, '@', 1) from auth.users u where u.id = new.actor_id));
  end if;
  perform public.project_slack_put(t.project_id, type_, tg_table_name || ':' || new.id, '/tasks/' || t.id, more || jsonb_build_object('task', jsonb_build_object('id', t.id, 'code', public.task_code(t), 'title', t.title), 'by', by_));
  return null;
exception when others then raise warning 'slack: %', sqlerrm; return null;
end $$;
create trigger slack after insert on public.task_events for each row when (new.field in ('created', 'state')) execute function public.task_slack();
create trigger slack after insert on public.task_comments for each row execute function public.task_slack();
-- A project that turns private stops telling a channel others can read, until an admin picks it again.
create function public.slack_private() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.project_slack s set problem = 'private' where s.project_id = new.id and s.problem is null; return null; end $$;
create trigger slack_private after update of private on public.projects for each row when (new.private and not old.private) execute function public.slack_private();
create trigger slack after insert on public.requests for each row execute function public.task_slack();

select public.patch_function('public.deliveries_next(uuid)', $a$(h.active and h.problem is null and (h.kind = 'web' or h.channel_id is not null) or p_only is not null)$a$, $b$(h.active and h.problem is null and (h.kind = 'web' or h.channel_id is not null) or p_only is not null
      -- A project's channel works also when the agency's own is off or gone, as long as someone is signed in to Slack.
      or h.kind = 'slack' and h.problem is distinct from 'signed_out')$b$);
select public.patch_function('public.deliveries_next(uuid)', $a$where x.hook_id = f.id and x.state = 'waiting'$a$, $b$where x.hook_id = f.id and x.state = 'waiting' and (x.channel_id is not null or f.whole)$b$);
select public.patch_function('public.deliveries_next(uuid)', $a$select h.id, h.kind from public.hooks h$a$, $b$select h.id, h.kind, h.active and h.problem is null and (h.kind = 'web' or h.channel_id is not null) or p_only is not null whole from public.hooks h$b$);
select public.patch_function('public.deliveries_next(uuid)', $a$'channel', h.channel_id,$a$, $b$'channel', coalesce(d.channel_id, h.channel_id), 'own', d.channel_id is not null,$b$);
-- A project's channel that's gone is that project's problem, and the agency's own goes on.
select public.patch_function('public.delivery_failed(uuid[], text, integer, text, integer)', $a$  update public.deliveries d set answer = p_answer,$a$, $b$  if p_how = 'channel' and exists (select 1 from public.deliveries d where d.id = p_ids[1] and d.channel_id is not null) then
    update public.project_slack s set problem = 'channel' where s.workspace_id = h.workspace_id and s.channel_id = (select d.channel_id from public.deliveries d where d.id = p_ids[1]);
    update public.deliveries d set state = 'failed', note = left(p_note, 300), leased_until = null where d.id = any (p_ids);
    return;
  end if;
  update public.deliveries d set answer = p_answer,$b$);

-- Templates and copies ----------------------------------------------------------------------------------------------------------------

select public.patch_function('public.project_picture(uuid, boolean, boolean)', $a$'doc', case when p_pictures$a$, $b$'type', t.type_id, 'fields', nullif(t.fields, '{}'), 'doc', case when p_pictures$b$);
select public.patch_function('public.project_picture(uuid, boolean, boolean)', $a$jsonb_build_object('key', s.id, 'name', s.name, 'kind', s.kind) order$a$, $b$jsonb_build_object('key', s.id, 'name', s.name, 'kind', s.kind, 'no_new', s.no_new, 'moves', s.moves, 'yes_to', s.yes_to, 'no_to', s.no_to, 'approvers', s.approvers) order$b$);
select public.patch_function('public.project_picture(uuid, boolean, boolean)', $a$    'labels', (select$a$, $b$    'types', (select coalesce(jsonb_agg(jsonb_build_object('key', x.id, 'name', x.name, 'color', x.color, 'about', x.about, 'level', x.level, 'is_default', x.is_default, 'is_off', x.is_off) order by x.position, x.created_at), '[]') from public.task_types x where x.project_id = p.id),
    'fields', (select coalesce(jsonb_agg(jsonb_build_object('key', x.id, 'name', x.name, 'kind', x.kind, 'options', x.options, 'formula', x.formula, 'about', x.about, 'types', x.type_ids, 'required', x.required, 'is_off', x.is_off) order by x.position, x.created_at), '[]') from public.task_fields x where x.project_id = p.id),
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'is_on', x.is_on, 'trigger', x.trigger, 'days', x.days, 'any_of', x.any_of, 'conditions', x.conditions, 'actions', x.actions) order by x.position, x.created_at), '[]') from public.task_rules x where x.project_id = p.id),
    'archive_after', p.archive_after, 'close_after', p.close_after, 'close_to', p.close_to,
    'labels', (select$b$);
-- The same thing with the new project's ids in place of the old ones.
create function public.ids_moved(v jsonb, p_map jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare s text := v::text; k text; to_ text;
begin
  for k, to_ in select * from jsonb_each_text(p_map) loop if length(k) = 36 then s := replace(s, k, to_); end if; end loop;
  return s::jsonb;
end $$;
select public.patch_function('public.project_fill(uuid, jsonb, date)', $a$  insert into public.task_labels (workspace_id, project_id, name, color, grp, position)$a$, $b$  for x in select * from jsonb_array_elements(d -> 'states') loop
    -- Columns that name each other, now that all of them are there.
    update public.project_states y set no_new = coalesce((x ->> 'no_new')::boolean, false), yes_to = (map ->> (x ->> 'yes_to'))::uuid, no_to = (map ->> (x ->> 'no_to'))::uuid,
      moves = (select coalesce(jsonb_agg(jsonb_build_object('to', map ->> (m ->> 'to'), 'by', case when m -> 'by' = '[]' then '[]' else
        -- For some people only, and none of them is here: for the lead then, never for everyone.
        coalesce((select jsonb_agg(u) from jsonb_array_elements_text(m -> 'by') u where public.project_takes(p, u::uuid)), jsonb_build_array(coalesce(p.lead_id, auth.uid(), p.id))) end)), '[]') from jsonb_array_elements(coalesce(x -> 'moves', '[]')) m where map ? (m ->> 'to')),
      approvers = array(select u::uuid from jsonb_array_elements_text(coalesce(x -> 'approvers', '[]')) u where public.project_takes(p, u::uuid)) where y.id = (map ->> (x ->> 'key'))::uuid;
  end loop;
  i := 0;
  for x in select * from jsonb_array_elements(coalesce(d -> 'types', '[]')) loop
    i := i + 1;
    insert into public.task_types (workspace_id, project_id, name, color, about, level, position, is_default, is_off) values (p.workspace_id, p.id, x ->> 'name', x ->> 'color', x ->> 'about', (x ->> 'level')::int, i, (x ->> 'is_default')::boolean, (x ->> 'is_off')::boolean) returning id into made;
    map := map || jsonb_build_object(x ->> 'key', made);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(d -> 'fields', '[]')) loop map := map || jsonb_build_object(x ->> 'key', gen_random_uuid()); end loop;
  insert into public.task_fields (id, workspace_id, project_id, name, kind, options, formula, about, type_ids, required, is_off, position)
    select (map ->> (y ->> 'key'))::uuid, p.workspace_id, p.id, y ->> 'name', y ->> 'kind', y -> 'options', public.ids_moved(y -> 'formula', map) #>> '{}', y ->> 'about', array(select (map ->> z)::uuid from jsonb_array_elements_text(y -> 'types') z where map ? z), (y ->> 'required')::boolean, (y ->> 'is_off')::boolean, n
      from jsonb_array_elements(coalesce(d -> 'fields', '[]')) with ordinality q (y, n);
  insert into public.task_labels (workspace_id, project_id, name, color, grp, position)$b$);
select public.patch_function('public.project_fill(uuid, jsonb, date)', $a$modules, milestone_id, start_on, due_at)
      values$a$, $b$modules, milestone_id, start_on, due_at, type_id, fields)
      values$b$);
select public.patch_function('public.project_fill(uuid, jsonb, date)', $a$p_start + (x ->> 'start_in')::int, p_start + (x ->> 'due_in')::int) returning id into made;
    -- A new task$a$, $b$p_start + (x ->> 'start_in')::int, p_start + (x ->> 'due_in')::int, (map ->> (x ->> 'type'))::uuid, public.ids_moved(coalesce(x -> 'fields', '{}'), map)) returning id into made;
    -- A new task$b$);
select public.patch_function('public.project_fill(uuid, jsonb, date)', $a$  perform set_config('flex.task', 'off', true);
  perform set_config('flex.copy', 'off', true);$a$, $b$  -- Only an admin can let another app hear of a new project's tasks.
  insert into public.task_rules (workspace_id, project_id, name, is_on, trigger, days, any_of, conditions, actions, position)
    select p.workspace_id, p.id, z.r ->> 'name', (z.r ->> 'is_on')::boolean, z.r ->> 'trigger', (z.r ->> 'days')::int, (z.r ->> 'any_of')::boolean, z.r -> 'conditions', z.a, z.n from (
      select r, n, (select jsonb_agg(y) from jsonb_array_elements(r -> 'actions') y where y ->> 'do' <> 'webhook' or public.is_admin(p.workspace_id) and exists (select 1 from public.hooks h where h.id::text = y ->> 'hook')) a
        from (select public.ids_moved(r, map) r, n from jsonb_array_elements(coalesce(d -> 'rules', '[]')) with ordinality q (r, n)) w) z where z.a is not null;
  update public.projects y set archive_after = (d ->> 'archive_after')::int, close_after = (d ->> 'close_after')::int, close_to = (map ->> (d ->> 'close_to'))::uuid where y.id = p.id;
  perform set_config('flex.task', 'off', true);
  perform set_config('flex.copy', 'off', true);$b$);
-- One task's template.
select public.patch_function('public.seed_ready(jsonb, integer)', $a$  if s ->> 'milestone' ~ id_$a$, $b$  if s ->> 'type' ~ id_ then out := out || jsonb_build_object('type', s ->> 'type'); end if;
  if jsonb_typeof(s -> 'fields') = 'object' and s -> 'fields' <> '{}' and length(s ->> 'fields') <= 40000 then out := out || jsonb_build_object('fields', s -> 'fields'); end if;
  if s ->> 'milestone' ~ id_$b$);
select public.patch_function('public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb)', $a$repeat_on, shared, service_id, owner_id)$a$, $b$repeat_on, shared, service_id, type_id, fields, owner_id)$b$);
select public.patch_function('public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb)', $a$v.workspace_id = p.workspace_id), case$a$, $b$v.workspace_id = p.workspace_id), (select x.id from public.task_types x where x.project_id = p.id and x.id = (s ->> 'type')::uuid), coalesce(s -> 'fields', '{}'), case$b$);
create or replace function public.seed_moved(s jsonb, p_map jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select (s - 'modules' - 'milestone' - 'type' - 'fields') || jsonb_strip_nulls(jsonb_build_object('modules', (select jsonb_agg(p_map ->> m) filter (where p_map ? m) from jsonb_array_elements_text(coalesce(s -> 'modules', '[]')) m), 'milestone', p_map ->> (s ->> 'milestone'),
    'type', p_map ->> (s ->> 'type'), 'fields', public.ids_moved(s -> 'fields', p_map), 'subs', (select jsonb_agg(public.seed_moved(x, p_map) order by i) from jsonb_array_elements(s -> 'subs') with ordinality y (x, i))));
$$;
drop function public.patch_function(text, text, text);

revoke execute on function public.project_takes(public.projects, uuid), public.field_ready(public.task_fields, jsonb, public.projects, boolean), public.fields_ready(public.projects, jsonb, jsonb, boolean), public.fields_moved(jsonb, uuid, public.projects), public.field_said(public.task_fields, jsonb),
  public.guard_type(), public.type_gone(), public.types_given(uuid), public.state_kept(), public.state_start(uuid), public.leave_check(public.tasks), public.task_waits(public.tasks), public.rules_soon(uuid, text[]), public.rules_rest(), public.slack_private(), public.type_default(uuid), public.guard_field(), public.field_gone(), public.types_start(), public.state_rules_save(uuid, jsonb), public.state_gone(), public.move_check(public.projects, uuid, uuid), public.task_decide(uuid, boolean, text, uuid),
  public.task_rules_check(public.tasks, public.tasks, public.projects, boolean, boolean, boolean, uuid), public.task_rules_after(public.tasks, public.tasks), public.guard_rule(), public.rule_holds(public.task_rules, public.tasks), public.rule_do(public.task_rules, uuid), public.task_said(public.tasks, public.projects),
  public.rules_run(uuid, text[], uuid, date), public.rules_changed(), public.rules_commented(), public.rules_tick(timestamptz), public.project_slack_put(uuid, text, text, text, jsonb), public.task_slack(), public.ids_moved(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.type_default(uuid), public.state_rules_save(uuid, jsonb), public.task_decide(uuid, boolean, text, uuid) to authenticated;
grant execute on function public.rules_tick(timestamptz), public.rules_rest() to service_role;
