-- For owners who want more grip: own scripts in automations, a log of changes, and rules for the whole agency.
-- All of it is off until an owner turns it on (docs/logic.md, section 50).

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

create table public.controls (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  scripts boolean not null default false,
  log boolean not null default false,
  -- What only owners and admins can do.
  admins_only text[] not null default '{}' check (admins_only <@ array['projects', 'share', 'delete', 'private'])
);
alter table public.controls enable row level security;
revoke all on public.controls from anon, authenticated;
create policy "the team reads" on public.controls for select to authenticated using (public.is_member(workspace_id));
grant select on public.controls to authenticated;
grant all on public.controls to service_role;
create function public.controls_set(p_ws uuid, p_scripts boolean default null, p_log boolean default null, p_admins_only text[] default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_ws) then raise exception 'Only an owner can change this'; end if;
  insert into public.controls (workspace_id) values (p_ws) on conflict do nothing;
  update public.controls c set scripts = coalesce(p_scripts, c.scripts), log = coalesce(p_log, c.log), admins_only = coalesce((select array_agg(distinct x order by x) from unnest(p_admins_only) x), case when p_admins_only is null then c.admins_only else '{}' end) where c.workspace_id = p_ws;
end $$;

-- ---- Rules for the whole agency ----

create function public.central_rule() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; r jsonb := coalesce(n, o); ws uuid := (r ->> 'workspace_id')::uuid; what text := tg_argv[0]; starts boolean;
begin
  if auth.uid() is null or pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  starts := case what
    when 'projects' then true
    when 'share' then case tg_table_name when 'project_guests' then true else (n ->> 'is_on')::boolean and not coalesce((o ->> 'is_on')::boolean, false) end
    when 'private' then (n ->> 'private')::boolean and not coalesce((o ->> 'private')::boolean, false)
    -- People's own to-dos and private pages stay theirs.
    else (tg_op = 'DELETE' or n ->> 'trashed_at' is not null and o ->> 'trashed_at' is null) and not (coalesce(o, n) ->> 'owner_id' is not distinct from auth.uid()::text
      and (tg_table_name = 'tasks' and r ->> 'project_id' is null or tg_table_name = 'pages' and (r ->> 'private')::boolean)) end;
  -- What they'd first make their own, to delete it after.
  if what = 'delete' and tg_op = 'UPDATE' and (tg_table_name = 'tasks' and o ->> 'project_id' is not null and n ->> 'project_id' is null or tg_table_name = 'pages' and (n ->> 'private')::boolean and not (o ->> 'private')::boolean)
    and exists (select 1 from public.controls c where c.workspace_id = ws and what = any (c.admins_only)) and not public.is_admin(ws) then
    raise exception 'In this agency, only owners and admins can %', case tg_table_name when 'tasks' then 'take tasks out of a project' else 'make a shared page private' end using errcode = '42501';
  end if;
  if starts and exists (select 1 from public.controls c where c.workspace_id = ws and what = any (c.admins_only)) and not public.is_admin(ws) then
    raise exception 'In this agency, only owners and admins can %', case what when 'projects' then 'start projects' when 'share' then 'share outside the team' when 'private' then 'hide projects and tasks' else 'delete' end using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger b_central before insert on public.projects for each row execute function public.central_rule('projects');
create trigger b_central before insert or update of is_on on public.project_shares for each row execute function public.central_rule('share');
create trigger b_central before insert on public.project_guests for each row execute function public.central_rule('share');
create trigger b_central before insert or update of is_on on public.pages for each row execute function public.central_rule('share');
create trigger b_central before insert or update of is_on on public.dashboards for each row execute function public.central_rule('share');
create trigger b_private before insert or update of private on public.projects for each row execute function public.central_rule('private');
create trigger b_private before insert or update of private on public.tasks for each row execute function public.central_rule('private');
create trigger b_delete before delete or update of trashed_at, project_id on public.tasks for each row execute function public.central_rule('delete');
create trigger b_delete before delete or update of trashed_at, private on public.pages for each row execute function public.central_rule('delete');
create trigger b_delete before delete on public.projects for each row execute function public.central_rule('delete');
create trigger b_delete before delete on public.companies for each row execute function public.central_rule('delete');
create trigger b_delete before delete on public.contacts for each row execute function public.central_rule('delete');
create trigger b_delete before delete on public.deals for each row execute function public.central_rule('delete');
create trigger b_delete before delete on public.quotes for each row execute function public.central_rule('delete');

-- ---- The log of changes ----

create table public.changes (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  at timestamptz not null default now(),
  -- Their address as it was, so the line still says who after they left. Empty when nobody of the team did it.
  actor text,
  what text not null,
  did text not null check (did in ('added', 'changed', 'deleted')),
  item text,
  place text,
  was jsonb,
  now jsonb
);
create index changes_ws on public.changes (workspace_id, id desc);
alter table public.changes enable row level security;
revoke all on public.changes from anon, authenticated;
-- Nobody can write or delete a line, an owner included.
create policy "admins read" on public.changes for select to authenticated using (public.is_admin(workspace_id));
grant select on public.changes to authenticated;
grant all on public.changes to service_role;

-- Only the columns named for a table are ever kept, so no key, secret or link gets in.
create function public.log_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; r jsonb := coalesce(n, o); ws uuid; cols text[] := string_to_array(tg_argv[1], ','); a jsonb; b jsonb; item text;
begin
  ws := (case when tg_table_name = 'workspaces' then r ->> 'id' else r ->> 'workspace_id' end)::uuid;
  if not exists (select 1 from public.workspaces w where w.id = ws) then return null; end if;
  if not exists (select 1 from public.controls c where c.workspace_id = ws and c.log) and not (tg_table_name = 'controls' and coalesce((o ->> 'log')::boolean, false)) then return null; end if;
  -- What went along with something else that was deleted.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return null; end if;
  select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into a, b from unnest(cols) k where tg_op <> 'UPDATE' or o -> k is distinct from n -> k;
  -- A new link or address is said, without the link.
  if tg_op = 'UPDATE' then
    if o ->> 'token' is distinct from n ->> 'token' and o ->> 'token' is not null then b := coalesce(b, '{}') || '{"link": "new"}'; end if;
    if o ->> 'mail_key' is distinct from n ->> 'mail_key' then b := coalesce(b, '{}') || jsonb_build_object('mail_address', case when n ->> 'mail_key' is null then 'removed' else 'new' end); end if;
    if b is null then return null; end if;
  end if;
  a := case when o is not null then public.change_names(a) end;
  b := case when n is not null then public.change_names(b) end;
  item := case tg_table_name when 'hooks' then coalesce(substring(r ->> 'url' from '^[a-z]+://([^/?#]+)'), 'Slack') when 'accounting_connections' then r ->> 'provider' when 'connections' then r ->> 'client' when 'stripe_accounts' then 'Stripe' when 'github' then 'GitHub' when 'controls' then null
    else coalesce(r ->> 'name', r ->> 'title', r ->> 'label', r ->> 'email', (select u.email::text from auth.users u where u.id = (r ->> 'user_id')::uuid)) end;
  -- A page only its owner can open keeps its title to itself.
  if tg_table_name = 'pages' and coalesce((o ->> 'private')::boolean, true) and coalesce((n ->> 'private')::boolean, true) then item := null; end if;
  insert into public.changes (workspace_id, actor, what, did, item, place, was, now)
    values (ws, (select u.email::text from auth.users u where u.id = auth.uid()), tg_argv[0], case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'deleted' end, left(item, 300),
      case when tg_table_name <> 'projects' and r ->> 'project_id' is not null then (select p.name from public.projects p where p.id = (r ->> 'project_id')::uuid) end, a, b);
  return null;
end $$;
-- People and roles by name, because an id says nothing a year later.
create function public.change_names(p jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(k, case when v = 'null' then v
    when k in ('user_id', 'lead_id') then coalesce((select to_jsonb(u.email::text) from auth.users u where u.id = (v #>> '{}')::uuid), v)
    when k = 'role_id' then coalesce((select to_jsonb(r.name) from public.roles r where r.id = (v #>> '{}')::uuid), v) else v end) from jsonb_each(p) e (k, v);
$$;
do $$
declare x record;
begin
  for x in select * from (values
    ('controls', 'control', 'scripts,log,admins_only'), ('workspaces', 'agency', 'name,currency,timezone,country,pay_bank,pay_card,bill_name,bill_address,bill_tax'),
    ('workspace_members', 'member', 'role,role_id'), ('invites', 'invitation', 'email,role,role_id,accepted_at'), ('roles', 'role', 'name,can'),
    ('projects', 'project', 'name,lead_id,private,status,archived_at'), ('project_members', 'project person', 'user_id'), ('project_guests', 'project guest', 'email,role'), ('project_shares', 'project link', 'is_on,comments'),
    ('task_rules', 'automation', 'name,is_on'), ('hooks', 'connected app', 'kind,active,types'), ('connections', 'ChatGPT connection', 'client'), ('github', 'connected app', 'created_at'), ('accounting_connections', 'connected app', 'provider,status,company_name'), ('stripe_accounts', 'connected app', 'charges_enabled'),
    ('services', 'service', 'name,price,every'), ('attributes', 'custom field', 'label,type,active,required')) v (t, what, cols)
  loop
    execute format('create trigger z_log after insert or update or delete on public.%I for each row execute function public.log_change(%L, %L)', x.t, x.what, x.cols);
  end loop;
end $$;
create trigger z_log after update on public.tasks for each row when (old.trashed_at is distinct from new.trashed_at or old.private is distinct from new.private or old.shared is distinct from new.shared) execute function public.log_change('task', 'trashed_at,private,shared');
create trigger z_log_gone after delete on public.tasks for each row execute function public.log_change('task', 'title');
create trigger z_log after update on public.pages for each row when (old.trashed_at is distinct from new.trashed_at or old.is_on is distinct from new.is_on or old.private is distinct from new.private or old.token is distinct from new.token) execute function public.log_change('page', 'trashed_at,is_on,private');
create trigger z_log_gone after delete on public.pages for each row execute function public.log_change('page', 'title');
create trigger z_log after update on public.dashboards for each row when (old.is_on is distinct from new.is_on or old.token is distinct from new.token) execute function public.log_change('dashboard', 'is_on');
create trigger z_log after delete on public.companies for each row execute function public.log_change('client', 'name');
create trigger z_log after delete on public.contacts for each row execute function public.log_change('person', 'name,email');
create trigger z_log after delete on public.deals for each row execute function public.log_change('deal', 'name');
create trigger z_log after delete on public.quotes for each row execute function public.log_change('quote', 'title,number');

-- ---- Own scripts ----

create table public.scripts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  code text not null check (length(code) between 1 and 20000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz not null default now()
);
create index scripts_ws on public.scripts (workspace_id);
create table public.script_runs (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Kept when any of these goes, because the day's limit counts them.
  script_id uuid references public.scripts (id) on delete set null,
  rule_id uuid references public.task_rules (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  day date,
  state text not null default 'waiting' check (state in ('waiting', 'running', 'done', 'failed')),
  tries int not null default 0,
  problem text,
  log text,
  created_at timestamptz not null default now(),
  started_at timestamptz
);
create index script_runs_open on public.script_runs (id) where state in ('waiting', 'running');
create index script_runs_turn on public.script_runs (workspace_id, started_at desc) where started_at is not null;
create index script_runs_script on public.script_runs (script_id, id desc);
create index script_runs_day on public.script_runs (workspace_id, created_at);
create index script_runs_rule on public.script_runs (rule_id);
create index script_runs_task on public.script_runs (task_id);
alter table public.scripts enable row level security;
alter table public.script_runs enable row level security;
revoke all on public.scripts, public.script_runs from anon, authenticated;
create policy "the team reads" on public.scripts for select to authenticated using (public.is_member(workspace_id));
create policy "admins write" on public.scripts for all to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));
create policy "admins read" on public.script_runs for select to authenticated using (public.is_admin(workspace_id));
-- The code only through a function, for owners and admins.
grant select (id, workspace_id, name, created_at, edited_at), delete on public.scripts to authenticated;
grant insert (workspace_id, name, code), update (name, code) on public.scripts to authenticated;
grant select on public.script_runs to authenticated;
grant all on public.scripts, public.script_runs to service_role;

create function public.scripts_on(p_ws uuid) returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.controls c where c.workspace_id = p_ws and c.scripts) $$;
create function public.guard_script() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.workspaces w where w.id = old.workspace_id) and exists (select 1 from public.task_rules r where r.workspace_id = old.workspace_id and r.actions @> jsonb_build_array(jsonb_build_object('do', 'script', 'script', old.id))) then raise exception 'An automation runs this script. Take it out of there first.'; end if;
    return old;
  end if;
  -- Whoever wrote it left.
  if tg_op = 'UPDATE' and (new.name, new.code) is not distinct from (old.name, old.code) then new.workspace_id := old.workspace_id; return new; end if;
  if not public.scripts_on(new.workspace_id) then raise exception 'An owner has to turn scripts on first'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.scripts s where s.workspace_id = new.workspace_id) >= 50 then raise exception 'An agency can have 50 scripts'; end if;
  if tg_op = 'UPDATE' then new.workspace_id := old.workspace_id; end if;
  new.name := btrim(new.name); new.edited_at := now();
  return new;
end $$;
create trigger guard before insert or update or delete on public.scripts for each row execute function public.guard_script();
-- The code itself, so the log says what ran when.
create trigger z_log after insert or update or delete on public.scripts for each row execute function public.log_change('script', 'name,code');
create function public.script_code(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select s.code from public.scripts s where s.id = p_id and public.is_admin(s.workspace_id) $$;

-- What a script is told about its task, and what its words can mean in this project.
create function public.script_facts(p_task uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.task_said(t, p) || jsonb_build_object('today', public.agency_today(t.workspace_id),
    'more', jsonb_build_object('description', left(t.description, 20000), 'estimate', t.estimate, 'created_on', t.created_at::date, 'milestone', (select m.name from public.milestones m where m.id = t.milestone_id), 'client', t.shared, 'subtasks', (select count(*) from public.tasks c where c.parent_id = t.id and c.trashed_at is null), 'open_subtasks', (select count(*) from public.tasks c where c.parent_id = t.id and c.trashed_at is null and c.done_at is null)),
    'around', jsonb_build_object('assignees', to_jsonb(t.assignees),
      'states', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.position), '[]') from public.project_states s where s.project_id = p.id),
      'types', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name)), '[]') from public.task_types x where x.project_id = p.id and not x.is_off and 'types' = any (p.parts)),
      'milestones', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name)), '[]') from public.milestones m where m.project_id = p.id),
      'fields', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'kind', f.kind, 'options', f.options)), '[]') from public.task_fields f where f.project_id = p.id and not f.is_off),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email::text)), '[]') from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p.workspace_id and public.project_sees(p, m.user_id))))
  from public.tasks t join public.projects p on p.id = t.project_id where t.id = p_task;
$$;
create function public.script_try(p_ws uuid, p_task uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_ws) then raise exception 'Owner or admin access required'; end if;
  if not public.scripts_on(p_ws) then raise exception 'An owner has to turn scripts on first'; end if;
  if not public.can_task(p_task) or not exists (select 1 from public.tasks t where t.id = p_task and t.workspace_id = p_ws and t.project_id is not null) then raise exception 'Pick a task in a project'; end if;
  return public.script_facts(p_task);
end $$;

-- One at a time, and again once when the server stopped halfway.
create function public.scripts_take() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.script_runs; code_ text;
begin
  with gone as (update public.script_runs x set state = 'failed', problem = 'It didn''t finish' where x.state = 'running' and x.tries >= 2 and x.started_at < now() - interval '1 minute' returning x.*)
    insert into public.rule_runs (rule_id, task_id, problem) select g.rule_id, g.task_id, 'Script: It didn''t finish' from gone g where g.rule_id is not null and g.task_id is not null;
  update public.script_runs x set state = 'failed', problem = 'Its task, script or automation was deleted' where x.state = 'waiting' and (x.task_id is null or x.script_id is null or x.rule_id is null);
  -- Agencies take turns, so a long line of one holds up nobody else.
  select x.* into r from (select w.workspace_id, min(w.id) as id from public.script_runs w where w.state = 'waiting' or (w.state = 'running' and w.started_at < now() - interval '1 minute') group by w.workspace_id) f
    join public.script_runs x on x.id = f.id order by (select max(y.started_at) from public.script_runs y where y.workspace_id = f.workspace_id) nulls first, x.id limit 1 for update of x skip locked;
  if r.id is null then return null; end if;
  update public.script_runs x set state = 'running', started_at = clock_timestamp(), tries = x.tries + 1, day = public.agency_today(x.workspace_id) where x.id = r.id returning * into r;
  select s.code into code_ from public.scripts s where s.id = r.script_id and public.scripts_on(s.workspace_id);
  return jsonb_build_object('run', r.id, 'try', r.tries, 'code', code_, 'facts', public.script_facts(r.task_id));
end $$;
-- What it asked for is made the way an automation makes it, all of it or nothing.
create function public.script_done(p_run bigint, p_try int, p_actions jsonb, p_log text, p_problem text default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.script_runs; rule public.task_rules; t public.tasks; why text := p_problem; late int;
begin
  -- The task first, like everything else that changes one.
  perform 1 from public.tasks x where x.id = (select y.task_id from public.script_runs y where y.id = p_run) for update;
  select * into r from public.script_runs x where x.id = p_run and x.state = 'running' and x.tries = p_try for update;
  if r.id is null then return; end if;
  select * into rule from public.task_rules x where x.id = r.rule_id;
  select * into t from public.tasks x where x.id = r.task_id;
  if why is null and not public.scripts_on(r.workspace_id) then why := 'Scripts are turned off'; end if;
  if why is null and (rule.id is null or not rule.is_on or not exists (select 1 from public.projects p where p.id = rule.project_id and p.archived_at is null and 'rules' = any (p.parts))) then why := 'The automation was turned off before it ran'; end if;
  if why is null and jsonb_array_length(coalesce(p_actions, '[]')) > 0 and t.trashed_at is null and t.archived_at is null and t.project_id = rule.project_id then
    if exists (select 1 from jsonb_array_elements(p_actions) a where a ->> 'do' not in ('state', 'type', 'priority', 'assign', 'labels', 'due', 'milestone', 'shared', 'field', 'comment', 'archive')) then raise exception 'Unknown action'; end if;
    -- A due date is so many days from today, and midnight may have passed since.
    late := public.agency_today(r.workspace_id) - r.day;
    rule.actions := (select jsonb_agg(case when a ->> 'do' = 'due' and a ? 'in' then a || jsonb_build_object('in', (a ->> 'in')::int - late) else a end order by n) from jsonb_array_elements(p_actions) with ordinality q (a, n));
    begin
      perform set_config('flex.by', rule.name, true);
      perform public.rule_do(rule, t.id);
    exception when others then why := left(sqlerrm, 300);
    end;
    perform set_config('flex.by', '', true), set_config('flex.task', '', true);
  end if;
  update public.script_runs x set state = case when why is null then 'done' else 'failed' end, problem = left(why, 300), log = nullif(left(p_log, 5000), '') where x.id = r.id;
  if why is not null and r.rule_id is not null and r.task_id is not null then insert into public.rule_runs (rule_id, task_id, problem) values (r.rule_id, r.task_id, left('Script: ' || why, 300)); end if;
end $$;
create function public.control_tidy(p_now timestamptz) returns void language sql security definer set search_path = '' as $$
  delete from public.script_runs x where x.created_at < p_now - interval '30 days';
  delete from public.changes c where c.at < p_now - interval '1 year';
$$;

select public.patch_function('public.guard_rule()', $a$      when 'webhook' then jsonb_build_object('do', k, 'hook', x ->> 'hook') end));$a$, $b$      when 'script' then jsonb_build_object('do', k, 'script', x ->> 'script')
      when 'webhook' then jsonb_build_object('do', k, 'hook', x ->> 'hook') end));$b$);
select public.patch_function('public.guard_rule()', $a$or x ->> 'do' = 'webhook' and coalesce(x ->> 'hook', '') !~ id_$a$, $b$or x ->> 'do' = 'webhook' and coalesce(x ->> 'hook', '') !~ id_ or x ->> 'do' = 'script' and coalesce(x ->> 'script', '') !~ id_$b$);
select public.patch_function('public.guard_rule()', $a$  -- What leaves for another app is for owners and admins to say.$a$, $b$  -- So is code that runs by itself.
  hooks_ := array(select a ->> 'script' from jsonb_array_elements(new.actions) a where a ->> 'do' = 'script' and not (tg_op = 'UPDATE' and old.actions @> jsonb_build_array(a)));
  if cardinality(hooks_) > 0 then
    if not ours and auth.uid() is not null and not public.is_admin(new.workspace_id) then raise exception 'Only owners and admins can add a script'; end if;
    if exists (select 1 from unnest(hooks_) h where not exists (select 1 from public.scripts y where y.id = h::uuid and y.workspace_id = new.workspace_id)) then raise exception 'This script was deleted'; end if;
  end if;
  -- What leaves for another app is for owners and admins to say.$b$);
select public.patch_function('public.rule_do(public.task_rules, uuid)', $a$      when 'webhook' then
        select * into h$a$, $b$      when 'script' then
        if not public.scripts_on(p.workspace_id) then raise exception 'Scripts are turned off'; end if;
        if (select count(*) from public.script_runs x where x.workspace_id = p.workspace_id and x.created_at > now() - interval '1 day') >= 2000 then raise exception 'Scripts ran 2,000 times in a day, which is the most'; end if;
        insert into public.script_runs (workspace_id, script_id, rule_id, task_id) select p.workspace_id, x.id, r.id, t.id from public.scripts x where x.id = (a ->> 'script')::uuid and x.workspace_id = p.workspace_id;
        if not found then raise exception 'Its script was deleted'; end if;
      when 'webhook' then
        select * into h$b$);

-- A copy takes a script along the way it takes a web address: made by an admin, and while there is one.
select public.patch_function('public.project_fill(uuid, jsonb, date)', $a$where y ->> 'do' <> 'webhook' or public.is_admin(p.workspace_id) and exists (select 1 from public.hooks h where h.id::text = y ->> 'hook'))$a$,
  $b$where y ->> 'do' not in ('webhook', 'script') or public.is_admin(p.workspace_id) and (exists (select 1 from public.hooks h where h.id::text = y ->> 'hook') or exists (select 1 from public.scripts c where c.id::text = y ->> 'script' and c.workspace_id = p.workspace_id)))$b$);

drop function public.patch_function(text, text, text);
revoke execute on function public.controls_set(uuid, boolean, boolean, text[]), public.central_rule(), public.log_change(), public.change_names(jsonb), public.scripts_on(uuid), public.guard_script(), public.script_code(uuid), public.script_facts(uuid), public.script_try(uuid, uuid),
  public.scripts_take(), public.script_done(bigint, int, jsonb, text, text), public.control_tidy(timestamptz) from public, anon, authenticated;
grant execute on function public.controls_set(uuid, boolean, boolean, text[]), public.script_code(uuid), public.script_try(uuid, uuid) to authenticated;
grant execute on function public.scripts_take(), public.script_done(bigint, int, jsonb, text, text), public.control_tidy(timestamptz) to service_role;
