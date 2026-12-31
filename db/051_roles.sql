-- The agency's own roles, and tasks only some people see (docs/logic.md, section 49).
-- A role narrows what a member may do. Owners and admins always do everything, and a member without one works as before.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- ---- Roles ----

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  -- For each area: none, view or edit.
  can jsonb not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create unique index roles_name on public.roles (workspace_id, lower(btrim(name)));
alter table public.workspace_members add column role_id uuid, add constraint workspace_members_own_role check (role_id is null or role = 'member'),
  add constraint workspace_members_role_id foreign key (workspace_id, role_id) references public.roles (workspace_id, id);
alter table public.invites add column role_id uuid, add constraint invites_own_role check (role_id is null or role = 'member'),
  add constraint invites_role_id foreign key (workspace_id, role_id) references public.roles (workspace_id, id) on delete set null (role_id);
alter table public.roles enable row level security;
revoke all on public.roles from anon, authenticated;
create policy "the team reads" on public.roles for select to authenticated using (public.is_member(workspace_id));
create policy "admins write" on public.roles for all to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));
grant select, delete on public.roles to authenticated;
grant insert (workspace_id, name, can), update (name, can) on public.roles to authenticated;
grant all on public.roles to service_role;
grant select (role_id) on public.workspace_members to authenticated;
grant select (role_id) on public.invites to authenticated;

create function public.guard_role() returns trigger language plpgsql security definer set search_path = '' as $$
declare a text; out jsonb := '{}'; v text;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      if exists (select 1 from public.workspace_members m where m.role_id = old.id) then raise exception 'Give the people with this role another one first'; end if;
      -- Without it, whoever accepts the invitation would see everything.
      if exists (select 1 from public.invites i where i.role_id = old.id and i.accepted_at is null and i.expires_at > now()) then raise exception 'Someone is invited with this role. Cancel the invitation first.'; end if;
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then new.workspace_id := old.workspace_id; end if;
  new.name := btrim(new.name);
  foreach a in array array['clients', 'sales', 'billing', 'projects', 'wiki'] loop
    v := new.can ->> a;
    if v is null or v not in ('none', 'view', 'edit') then raise exception 'Pick what this role can do in every area'; end if;
    out := out || jsonb_build_object(a, v);
  end loop;
  -- A quote and an invoice are a client's, so they can't be read without them.
  if out ->> 'clients' = 'none' and (out ->> 'sales' <> 'none' or out ->> 'billing' <> 'none') then raise exception 'Sales and billing need at least to view clients'; end if;
  new.can := out;
  if tg_op = 'INSERT' and (select count(*) from public.roles r where r.workspace_id = new.workspace_id) >= 50 then raise exception 'An agency can have 50 roles'; end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.roles for each row execute function public.guard_role();
create function public.role_goes() returns trigger language plpgsql set search_path = '' as $$ begin if new.role <> 'member' then new.role_id := null; end if; return new; end $$;
create trigger own_role before insert or update on public.workspace_members for each row execute function public.role_goes();

-- Whether the reader's own role keeps them from an area: 1 to look, 2 to change. Someone who isn't a member has no role here.
create function public.role_blocks(ws uuid, area text, lvl int default 1, who uuid default auth.uid()) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m join public.roles r on r.id = m.role_id where m.workspace_id = ws and m.user_id = who
    and case r.can ->> area when 'edit' then 2 when 'view' then 1 else 0 end < lvl);
$$;
create function public.may(ws uuid, area text, lvl int default 1) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_member(ws) and not public.role_blocks(ws, area, lvl);
$$;
-- For the server, which asks for someone.
create function public.role_can(p_ws uuid, p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select r.can from public.workspace_members m join public.roles r on r.id = m.role_id where m.workspace_id = p_ws and m.user_id = p_user;
$$;

create function public.member_role(p_ws uuid, p_user uuid, p_role uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_ws) then raise exception 'Owner or admin access required'; end if;
  if p_role is not null and not exists (select 1 from public.roles r where r.id = p_role and r.workspace_id = p_ws) then raise exception 'This role is gone'; end if;
  update public.workspace_members m set role_id = p_role where m.workspace_id = p_ws and m.user_id = p_user and m.role = 'member';
  if not found then raise exception 'Make this person a member first'; end if;
end $$;
create function public.invite_as(p_ws uuid, p_email text, p_role uuid) returns text language plpgsql security definer set search_path = '' as $$
declare token text := public.invite_create(p_ws, p_email, 'member');
begin
  if not exists (select 1 from public.roles r where r.id = p_role and r.workspace_id = p_ws) then raise exception 'This role is gone'; end if;
  update public.invites i set role_id = p_role where i.token_hash = sha256(convert_to(token, 'UTF8'));
  return token;
end $$;
select public.patch_function('public.invite_accept(text)', $a$(workspace_id, user_id, role) values (inv.workspace_id, auth.uid(), inv.role)$a$, $b$(workspace_id, user_id, role, role_id) values (inv.workspace_id, auth.uid(), inv.role, inv.role_id)$b$);

-- ---- What a role lets someone read ----

do $$
declare x record;
begin
  for x in select t, 'clients' a from unnest(array['companies', 'contacts', 'deals', 'meetings', 'forms', 'form_files', 'form_requests', 'form_submissions', 'notes']) t
    union all select t, 'sales' from unnest(array['quotes', 'agreements', 'moves', 'contracts', 'proposals', 'proposal_runs']) t
    union all select t, 'billing' from unnest(array['sales', 'invoices', 'payments', 'refunds', 'billing', 'billing_changes', 'billing_parts', 'cards', 'collections', 'pay_attempts', 'revenue_days', 'usages']) t
    union all select t, 'projects' from unnest(array['goals', 'releases', 'teams', 'team_members', 'project_templates', 'task_templates', 'project_labels', 'project_stages', 'task_labels']) t
  loop
    execute format('create policy "what their role reads" on public.%I as restrictive for select to authenticated using (not public.role_blocks(workspace_id, %L))', x.t, x.a);
  end loop;
end $$;
create policy "what their role reads" on public.emails as restrictive for select to authenticated using (not public.role_blocks(workspace_id, 'sales') and not public.role_blocks(workspace_id, 'billing'));
create policy "what their role reads" on public.page_collections as restrictive for select to authenticated using (not public.role_blocks(workspace_id, 'wiki'));
create policy "what their role reads" on public.files as restrictive for select to authenticated using (kind = 'image' or not public.role_blocks(workspace_id, 'sales'));

select public.patch_function('public.project_sees(public.projects, uuid)', $a$where m.workspace_id = p.workspace_id and m.user_id = who$a$, $b$where m.workspace_id = p.workspace_id and m.user_id = who
    and (m.role_id is null or exists (select 1 from public.roles r where r.id = m.role_id and r.can ->> 'projects' <> 'none'))$b$);
select public.patch_function('public.page_sees(public.pages, uuid)', $a$where r.id = p.root_id and$a$, $b$where r.id = p.root_id and (r.project_id is not null or m.role_id is null or not public.role_blocks(r.workspace_id, 'wiki', 1, who)) and$b$);
select public.patch_function('public.can_page(uuid, text)', $a$    and case p_what$a$, $b$    and (p_what = 'see' or not public.role_blocks(p.workspace_id, case when r.project_id is null then 'wiki' else 'projects' end, 2))
    and case p_what$b$);
do $$
declare f text;
begin
  -- What answers with an area's figures and names, past the row rules.
  foreach f in array array['report_revenue(uuid, int)', 'report_clients(uuid)', 'report_unpaid(uuid)'] loop perform public.patch_function('public.' || f, 'public.report_ws(p_ws)', 'public.report_ws(p_ws, ''billing'')'); end loop;
end $$;
create function public.report_ws(p_ws uuid, p_area text) returns public.workspaces language plpgsql stable security definer set search_path = '' as $$
begin
  if public.role_blocks(p_ws, p_area) then raise exception 'Your role doesn''t include this report'; end if;
  return public.report_ws(p_ws);
end $$;
select public.patch_function(p.oid::text, 'public.report_ws(p_ws)', 'public.report_ws(p_ws, ''sales'')') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('report_quotes', 'report_forecast');
select public.patch_function('public.scheduled(uuid)', 'public.is_member(p_ws)', $b$public.may(p_ws, 'billing')$b$);
-- The first screen is about all of the money, or none of it.
select public.patch_function('public.home(uuid)', $a$  return h ||$a$, $b$  if public.role_blocks(p_ws, 'clients') or public.role_blocks(p_ws, 'sales') or public.role_blocks(p_ws, 'billing') then
    return jsonb_build_object('limited', true, 'today', h -> 'today', 'stripe', h -> 'stripe', 'meetings', case when public.may(p_ws, 'clients') then h -> 'meetings' else '[]' end, 'needs', '[]'::jsonb, 'arriving', '[]'::jsonb, 'ending', '[]'::jsonb, 'next', '[]'::jsonb, 'start', null, 'paid', 0,
      'monthly', '{"amount": 0, "clients": 0}'::jsonb, 'expected', '{"amount": 0, "clients": 0}'::jsonb, 'unpaid', '{"amount": 0, "clients": 0}'::jsonb, 'processing', '{"amount": 0, "clients": 0}'::jsonb);
  end if;
  return h ||$b$);
select public.patch_function('public.search_all(uuid, text, int)', x.a, x.b) from (values
  ('where g.workspace_id = p_ws and public.has_words(concat_ws('' '', g.name', 'where g.workspace_id = p_ws and public.may(p_ws, ''projects'') and public.has_words(concat_ws('' '', g.name'),
  ('where r.workspace_id = p_ws and', 'where r.workspace_id = p_ws and public.may(p_ws, ''projects'') and'),
  ('public.teams t where t.workspace_id = p_ws and', 'public.teams t where t.workspace_id = p_ws and public.may(p_ws, ''projects'') and'),
  ('where c.workspace_id = p_ws and', 'where c.workspace_id = p_ws and public.may(p_ws, ''clients'') and'),
  ('where x.workspace_id = p_ws and', 'where x.workspace_id = p_ws and public.may(p_ws, ''clients'') and'),
  ('where d.workspace_id = p_ws and', 'where d.workspace_id = p_ws and public.may(p_ws, ''clients'') and'),
  ('where q.workspace_id = p_ws and', 'where q.workspace_id = p_ws and public.may(p_ws, ''sales'') and'),
  ('where i.workspace_id = p_ws and', 'where i.workspace_id = p_ws and public.may(p_ws, ''billing'') and')) x (a, b);
select public.patch_function('public.recent_list(uuid)', $a$c.id = r.item and c.workspace_id = p_ws$a$, $b$c.id = r.item and c.workspace_id = p_ws and public.may(p_ws, 'clients')$b$);
select public.patch_function('public.recent_list(uuid)', $a$q.id = r.item and q.workspace_id = p_ws$a$, $b$q.id = r.item and q.workspace_id = p_ws and public.may(p_ws, 'sales')$b$);

-- ---- What a role lets someone change ----

-- One guard on every table, so there's no way around it: a list, a button and a function of the app all end here.
-- Runs as whoever writes: a function of ours, or the person at the table itself.
-- Whether a client has something the person's role doesn't let them delete, or even see.
create function public.client_kept(p_company uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.companies c where c.id = p_company and (public.role_blocks(c.workspace_id, 'sales', 2) and exists (select 1 from public.quotes q where q.company_id = c.id) or public.role_blocks(c.workspace_id, 'billing', 2) and exists (select 1 from public.invoices i where i.company_id = c.id)));
$$;
create function public.role_guard() returns trigger language plpgsql set search_path = '' as $$
declare area text := tg_argv[0]; r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end; ws uuid := (r ->> 'workspace_id')::uuid; ours boolean := current_user not in ('authenticated', 'anon');
begin
  -- What follows from another change was allowed there.
  if auth.uid() is null or pg_trigger_depth() > 1 then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'pages' and r ->> 'project_id' is not null then area := 'projects'; end if;
  -- A client takes its quotes and invoices along.
  if tg_table_name = 'companies' and tg_op = 'DELETE' and public.client_kept((r ->> 'id')::uuid) then
    raise exception 'This client has quotes or invoices your role can''t delete. Please ask an admin.' using errcode = '42501';
  end if;
  if not public.role_blocks(ws, area, 2) then return case when tg_op = 'DELETE' then old else new end; end if;
  -- Tasks outside projects are everyone's own to-dos.
  if tg_table_name = 'tasks' and r ->> 'project_id' is null and (tg_op <> 'UPDATE' or to_jsonb(old) ->> 'project_id' is null) then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name in ('task_files', 'task_links') and exists (select 1 from public.tasks t where t.id = (r ->> 'task_id')::uuid and t.project_id is null) then return case when tg_op = 'DELETE' then old else new end; end if;
  -- Sending a quote moves its deal, and a sale makes its own invoices.
  if ours and tg_table_name in ('companies', 'contacts', 'deals') and (not public.role_blocks(ws, 'sales', 2) or not public.role_blocks(ws, 'billing', 2)) then return new; end if;
  if ours and tg_table_name = 'invoices' and not public.role_blocks(ws, 'sales', 2) then return new; end if;
  raise exception 'Your role doesn''t let you change %', case area when 'clients' then 'clients' when 'sales' then 'quotes and contracts' when 'billing' then 'invoices and payments' when 'projects' then 'projects' else 'the wiki' end using errcode = '42501';
end $$;
do $$
declare x record;
begin
  for x in select t, 'clients' a from unnest(array['companies', 'contacts', 'deals', 'meetings', 'meeting_types', 'forms', 'form_requests', 'form_submissions', 'notes']) t
    union all select t, 'sales' from unnest(array['quotes', 'agreements', 'moves', 'contracts', 'proposals', 'proposal_runs', 'folders']) t
    union all select t, 'billing' from unnest(array['sales', 'invoices', 'payments', 'refunds', 'billing', 'billing_changes', 'billing_parts', 'collections', 'usages']) t
    union all select t, 'projects' from unnest(array['projects', 'tasks', 'cycles', 'milestones', 'modules', 'goals', 'goal_projects', 'goal_tasks', 'releases', 'teams', 'team_members', 'team_projects', 'requests', 'time_entries', 'project_files', 'project_guests', 'project_links',
      'project_members', 'project_shares', 'project_slack', 'project_states', 'project_templates', 'project_updates', 'task_fields', 'task_files', 'task_labels', 'task_links', 'task_relations', 'task_repeats', 'task_rules', 'task_templates', 'task_types']) t
    union all select t, 'wiki' from unnest(array['pages', 'page_collections']) t
  loop
    execute format('create trigger a_role before insert or update or delete on public.%I for each row execute function public.role_guard(%L)', x.t, x.a);
  end loop;
end $$;
-- These only send an email.
create function public.may_sell(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$ select public.may(ws, 'sales', 2) $$;
create function public.may_bill(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$ select public.may(ws, 'billing', 2) $$;
select public.patch_function(p.oid::text, 'public.is_member(', 'public.may_sell(') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('agreement_remind', 'quote_remind', 'proposal_start');
select public.patch_function(p.oid::text, 'public.is_member(', 'public.may_bill(') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'sale_remind';
select public.patch_function('public.can_manage_project(uuid)', x.a, x.b) from (select 'select exists' a, 'select not public.role_blocks((select w.workspace_id from public.projects w where w.id = p_project), ''projects'', 2) and exists' b) x;

-- ---- A task for some people only ----

alter table public.tasks add column private boolean not null default false;
create table public.task_people (
  workspace_id uuid not null,
  task_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index task_people_user on public.task_people (user_id);
-- Its maker, whoever it's assigned to, the people picked for it, the project's lead, owners and admins.
-- Volatile, so it sees whom the same change has just added.
create function public.task_open_to(t public.tasks, who uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not t.private then return true; end if;
  if not exists (select 1 from public.workspace_members m where m.workspace_id = t.workspace_id and m.user_id = who) then return false; end if;
  if who = any (t.assignees) or t.owner_id = who or exists (select 1 from public.workspace_members m where m.workspace_id = t.workspace_id and m.user_id = who and m.role in ('owner', 'admin'))
    or exists (select 1 from public.projects p where p.id = t.project_id and p.lead_id = who) or exists (select 1 from public.task_people x where x.task_id = t.id and x.user_id = who) then return true; end if;
  -- Whoever sees a hidden task sees what's inside it.
  return t.parent_id is not null and exists (select 1 from public.tasks x where x.id = t.parent_id and x.private and public.task_open_to(x, who));
end $$;
create function public.task_hidden(p_task uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks t where t.id = p_task and t.private and not public.task_open_to(t, auth.uid()));
$$;
alter table public.task_people enable row level security;
revoke all on public.task_people from anon, authenticated;
create policy "who sees the task" on public.task_people for all to authenticated using (public.can_task(task_id)) with check (public.can_task(task_id));
grant select, delete on public.task_people to authenticated;
grant insert (workspace_id, task_id, user_id) on public.task_people to authenticated;
grant all on public.task_people to service_role;
create trigger a_role before insert or delete on public.task_people for each row execute function public.role_guard('projects');
create policy "only for some" on public.tasks as restrictive for all to authenticated using (not private or public.task_open_to(tasks, auth.uid())) with check (not private or public.task_open_to(tasks, auth.uid()));
create policy "only for some" on public.time_entries as restrictive for select to authenticated using (user_id = auth.uid() or task_id is null or not public.task_hidden(task_id));

select public.patch_function('public.can_task(uuid)', 'public.can_project(t.project_id))', 'public.can_project(t.project_id)) and public.task_open_to(t, auth.uid())');
select public.patch_function('public.task_can_restore(public.tasks)', 'public.is_member(t.workspace_id) and', 'public.is_member(t.workspace_id) and public.task_open_to(t, auth.uid()) and');
select public.patch_function('public.search_all(uuid, text, int)', 't.trashed_at is null and (t.project_id is null or t.project_id = any (seen))', 't.trashed_at is null and (t.project_id is null or t.project_id = any (seen)) and public.task_open_to(t, auth.uid())');
select public.patch_function('public.recent_list(uuid)', 't.workspace_id = p_ws and t.trashed_at is null and', 't.workspace_id = p_ws and t.trashed_at is null and public.task_open_to(t, auth.uid()) and');
select public.patch_function('public.task_counts(uuid, uuid, boolean)', 't.workspace_id = p_ws and t.trashed_at is null and', 't.workspace_id = p_ws and t.trashed_at is null and public.task_open_to(t, auth.uid()) and');
select public.patch_function('public.task_ties(uuid, uuid)', 'x.trashed_at is null and y.trashed_at is null', 'x.trashed_at is null and y.trashed_at is null and public.task_open_to(x, auth.uid()) and public.task_open_to(y, auth.uid())');
select public.patch_function('public.project_activity(uuid, bigint)', 't.trashed_at is null and', 't.trashed_at is null and public.task_open_to(t, auth.uid()) and');
select public.patch_function(p.oid::text, 'where t.trashed_at is null and (x.recent', 'where t.trashed_at is null and not (t.private and coalesce(current_setting(''flex.open'', true), '''') = ''on'') and public.task_open_to((select z from public.tasks z where z.id = t.id), p_who) and (x.recent') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'work_facts';
select public.patch_function(p.oid::text, 'or not public.on_team(t.workspace_id, who) then return', 'or not public.on_team(t.workspace_id, who) or not public.task_open_to(t, who) then return') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'task_tell';
select public.patch_function(p.oid::text, 'or not public.on_team(t.workspace_id, who) or', 'or not public.on_team(t.workspace_id, who) or not public.task_open_to(t, who) or') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'task_mention_mail';
-- A channel has people who can't open it.
select public.patch_function('public.task_slack()', 'if t.project_id is null or t.trashed_at is not null or', 'if t.project_id is null or t.private or t.trashed_at is not null or');
-- A template or a copy of a project is for everyone who uses it.
select public.patch_function(p.oid::text, 'where t.project_id = p.id and t.trashed_at is null and t.archived_at is null and s.kind <> ''cancelled''', 'where t.project_id = p.id and not t.private and t.trashed_at is null and t.archived_at is null and s.kind <> ''cancelled''') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'project_picture';
select public.patch_function('public.task_copy(uuid, uuid)', $a$start_on, due_at, estimate, type_id, fields)$a$, $b$start_on, due_at, estimate, private, type_id, fields)$b$);
select public.patch_function('public.task_copy(uuid, uuid)', $a$t.start_on, t.due_at, t.estimate, case$a$, $b$t.start_on, t.due_at, t.estimate, t.private and to_ is not null, case$b$);
select public.patch_function('public.task_copy(uuid, uuid)', $a$  if to_ is not null and to_ = t.project_id then$a$, $b$  if t.private then insert into public.task_people (workspace_id, task_id, user_id) select x.workspace_id, made, x.user_id from public.task_people x where x.task_id = t.id on conflict do nothing; end if;
  if to_ is not null and to_ = t.project_id then$b$);
select public.patch_function(p.oid::text, 'when ''shared'' then ''boolean''', 'when ''shared'' then ''boolean'' when ''private'' then ''boolean''') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'set_cell';
select public.patch_function('public.guard_task()', $a$  if new.project_id is null or (tg_op = 'UPDATE' and moved) then new.shared := false; end if;$a$, $b$  if new.project_id is null or (tg_op = 'UPDATE' and moved) then new.shared := false; end if;
  if new.parent_id is not null and not new.private and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then new.private := coalesce((select x.private from public.tasks x where x.id = new.parent_id), false); end if;
  if new.private then
    if new.project_id is null then
      if tg_op = 'INSERT' then new.private := false; else raise exception 'Show this task to everyone before you take it out of its project'; end if;
    end if;
    -- What a repeating task is made from can be read by the whole project.
    if new.repeat_id is not null then raise exception 'A task that repeats can''t be hidden. Stop repeating it first.'; end if;
    new.shared := false;
    -- Whoever hides a task goes on seeing it.
    if tg_op = 'UPDATE' and auth.uid() is not null and not old.private and not public.task_open_to(new, auth.uid()) and public.on_team(new.workspace_id, auth.uid()) then
      insert into public.task_people (workspace_id, task_id, user_id) values (new.workspace_id, new.id, auth.uid()) on conflict do nothing;
    end if;
  end if;$b$);
select public.patch_function('public.task_after()', $a$'due_at', 'estimate', 'shared']$a$, $b$'due_at', 'estimate', 'shared', 'private']$b$);
select public.patch_function('public.task_event_tell()', $a$when 'modules' then 'Changed the modules'$a$, $b$when 'private' then case when new.now = 'true' then 'Hid it from the rest of the team' else 'Showed it to the whole project' end when 'modules' then 'Changed the modules'$b$);
-- What's inside a hidden task is hidden with it, for the same people.
create function public.task_private() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.private then
    update public.tasks c set private = true where c.parent_id = new.id and not c.private and c.project_id is not null;
    -- Emails that wait would still tell the others.
    delete from public.emails e where e.workspace_id = new.workspace_id and e.state = 'waiting' and starts_with(e.kind, 'team') and e.data ->> 'id' = new.id::text and not exists (select 1 from auth.users u where u.email = e.to_email and public.task_open_to(new, u.id));
  else
    -- Its subtasks stay hidden, for the people who saw them through it.
    insert into public.task_people (workspace_id, task_id, user_id) select new.workspace_id, c.id, m.user_id from public.tasks c join public.workspace_members m on m.workspace_id = new.workspace_id
      where c.parent_id = new.id and c.private and (m.user_id = old.owner_id or m.user_id = any (old.assignees) or exists (select 1 from public.task_people x where x.task_id = new.id and x.user_id = m.user_id)) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger private_on after update on public.tasks for each row when (new.private is distinct from old.private) execute function public.task_private();
-- The time logged on one stays when it's deleted, without its name.
select public.patch_function('public.time_follows()', 'set title = old.title where', 'set title = case when old.private then ''A hidden task'' else old.title end where');
select public.patch_function('public.time_follows()', 'r.project_id, old.title, r.user_id', 'r.project_id, case when old.private then ''A hidden task'' else old.title end, r.user_id');
-- A hidden subtask stays in the project its parent leaves.
select public.patch_function('public.task_after()', 'and c.project_id is not distinct from old.project_id;', 'and c.project_id is not distinct from old.project_id and (new.project_id is not null or not c.private);');
-- A public dashboard is worked out as its owner sees the work, but never with a hidden task.
select public.patch_function('public.dashboard_open(text)', $a$  return jsonb_build_object('name', d.name$a$, $b$  perform set_config('flex.open', 'on', true);
  return jsonb_build_object('name', d.name$b$);
select public.patch_function(p.oid::text, 'where e.day >= p_since)', 'where e.day >= p_since and not exists (select 1 from public.tasks z where z.id = e.task_id and z.private and (coalesce(current_setting(''flex.open'', true), '''') = ''on'' or e.user_id is distinct from p_who and not public.task_open_to(z, p_who))))') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'work_facts';
select public.patch_function(p.oid::text, 'public.project_sees(p, auth.uid()) and t.trashed_at is null', 'public.project_sees(p, auth.uid()) and public.task_open_to(t, auth.uid()) and t.trashed_at is null') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'work_waits';
-- A timer can go on after its task was closed to the person.
select public.patch_function('public.timer_now(uuid)', 'left join public.projects p on p.id = t.project_id where', 'left join public.projects p on p.id = t.project_id cross join lateral (select public.task_open_to(t, auth.uid()) and (t.project_id is null or public.can_project(t.project_id)) sees) x where');
select public.patch_function('public.timer_now(uuid)', $a$'title', t.title, 'number', t.number, 'key', p.key,$a$, $b$'title', case when x.sees then t.title else 'A hidden task' end, 'number', case when x.sees then t.number end, 'key', case when x.sees then p.key end,$b$);
-- Other apps can be read by anyone the agency lets in there.
select public.patch_function('public.rule_do(public.task_rules, uuid)', $a$        if h.id is null then raise exception 'Its web address was deleted'; end if;$a$, $b$        if h.id is null then raise exception 'Its web address was deleted'; end if;
        if t.private then raise exception 'A hidden task isn''t sent to other apps'; end if;$b$);

-- What older functions still told about an area ----

-- A client's name next to its work is for people who can see clients.
select public.patch_function('public.search_all(uuid, text, int)', E'  one text;\nbegin', E'  one text;\n  names boolean := public.may(p_ws, ''clients'');\nbegin');
select public.patch_function('public.search_all(uuid, text, int)', 'public.companies c on c.id = t.company_id', 'public.companies c on c.id = t.company_id and names');
select public.patch_function('public.search_all(uuid, text, int)', 'public.companies c on c.id = p.company_id', 'public.companies c on c.id = p.company_id and names');
select public.patch_function(p.oid::text, $a$(select c.name from public.companies c where c.id = p.company_id)$a$, $b$(select c.name from public.companies c where c.id = p.company_id and not public.role_blocks(p_ws, 'clients', 1, p_who))$b$) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'work_facts';
select public.patch_function('public.task_trash_list(uuid)', 'on c.id = t.company_id', 'on c.id = t.company_id and public.may(p_ws, ''clients'')');
-- Someone who only looks has no booking page of their own.
select public.patch_function('public.meetings_setup(uuid)', $a$  insert into public.hours$a$, $b$  if public.role_blocks(p_ws, 'clients', 2) then return; end if;
  insert into public.hours$b$);
-- News about a quote or an invoice goes to an owner when the role of whoever made it doesn't include those anymore.
drop function public.mail_teammate(uuid, uuid);
create function public.mail_teammate(p_ws uuid, p_user uuid, p_area text default 'sales') returns text language sql stable security definer set search_path = '' as $$
  select u.email::text from public.workspace_members m join auth.users u on u.id = m.user_id
    where m.workspace_id = p_ws and (m.role = 'owner' or m.user_id = p_user and not public.role_blocks(p_ws, p_area, 1, p_user)) order by (m.user_id = p_user) desc nulls last, m.created_at limit 1;
$$;
select public.patch_function(p.oid::text, 's.created_by)', 's.created_by, ''billing'')') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'sale_mail';
select public.patch_function('public.request_tell(public.requests)', 'where m.workspace_id = p.workspace_id and (m.user_id in', 'where m.workspace_id = p.workspace_id and public.project_sees(p, m.user_id) and (m.user_id in');

-- An assistant answers for one person, and this list doesn't ask who.
select public.patch_function('public.ask_client(uuid, uuid)', 'where x.company_id = c.id and x.done_at is null and x.trashed_at is null', 'where x.company_id = c.id and x.done_at is null and x.trashed_at is null and not x.private and not exists (select 1 from public.projects p where p.id = x.project_id and p.private)');

drop function public.patch_function(text, text, text);
revoke execute on function public.mail_teammate(uuid, uuid, text), public.guard_role(), public.role_goes(), public.role_blocks(uuid, text, int, uuid), public.may(uuid, text, int), public.role_can(uuid, uuid), public.member_role(uuid, uuid, uuid), public.invite_as(uuid, text, uuid), public.report_ws(uuid, text), public.role_guard(),
  public.may_sell(uuid), public.may_bill(uuid), public.client_kept(uuid), public.task_open_to(public.tasks, uuid), public.task_hidden(uuid), public.task_private() from public, anon, authenticated;
grant execute on function public.client_kept(uuid), public.role_blocks(uuid, text, int, uuid), public.may(uuid, text, int), public.member_role(uuid, uuid, uuid), public.invite_as(uuid, text, uuid), public.task_open_to(public.tasks, uuid), public.task_hidden(uuid) to authenticated;
grant execute on function public.role_can(uuid, uuid) to service_role;
