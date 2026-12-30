-- Clients: the page of a project, requests, guests, and tasks that come from a paid quote.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure);
begin
  if position(p_from in was) = 0 then raise exception '% has changed: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

alter table public.projects drop constraint projects_parts, add constraint projects_parts check (parts <@ array['cycles', 'modules', 'milestones', 'time', 'requests']);

create function public.long_key() returns text language sql volatile set search_path = '' as $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); $$;

-- The client page of a project. The row is made the first time something in it is turned on.
create table public.project_shares (
  project_id uuid primary key,
  workspace_id uuid not null,
  token text not null unique default public.long_key(),
  is_on boolean not null default false,
  comments boolean not null default false,
  -- The first part of the project's own email address.
  mail_key text unique check (mail_key ~ '^[a-z0-9]{16}$'),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);

-- People outside the agency, one row for each project they may see.
create table public.project_guests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  email text not null,
  role text not null default 'commenter' check (role in ('commenter', 'guest')),
  -- Empty until the invitation is accepted.
  user_id uuid references auth.users (id) on delete cascade,
  token_hash bytea unique,
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now(),
  unique (project_id, email),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index project_guests_user on public.project_guests (user_id);

alter table public.services add column tasks jsonb not null default '[]' check (jsonb_typeof(tasks) = 'array');
alter table public.tasks
  add column shared boolean not null default false,
  add column service_id uuid references public.services (id) on delete set null;
create index tasks_service on public.tasks (service_id) where service_id is not null;
alter table public.task_comments
  add column shared boolean not null default false,
  -- Written by someone outside the agency, who is known by this.
  add column by_name text check (length(by_name) <= 120);
alter table public.task_repeats
  add column quote_id uuid references public.quotes (id) on delete set null,
  add column service_id uuid references public.services (id) on delete set null;
create index task_repeats_quote on public.task_repeats (quote_id) where quote_id is not null;
alter table public.quotes
  add column project_to text not null default 'none' check (project_to in ('none', 'new', 'old')),
  add column project_id uuid,
  add column tasks_at timestamptz,
  add column tasks_problem text,
  add constraint quotes_project_fkey foreign key (project_id) references public.projects (id) on delete set null;
create index quotes_project on public.quotes (project_id) where project_id is not null;
alter table public.forms add column project_id uuid references public.projects (id) on delete set null;
create index forms_project on public.forms (project_id) where project_id is not null;

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 300),
  body text not null default '' check (length(body) <= 20000),
  name text not null default '' check (length(name) <= 120),
  email text check (length(email) <= 320),
  source text not null check (source in ('page', 'form', 'email', 'guest', 'team')),
  -- Who sent it, when they were signed in.
  by_id uuid references auth.users (id) on delete set null,
  submission_id uuid references public.form_submissions (id) on delete set null,
  state text not null default 'waiting' check (state in ('waiting', 'accepted', 'quoted', 'declined', 'duplicate')),
  -- Put off to this day. It still waits.
  later_on date,
  reason text not null default '' check (length(reason) <= 2000),
  task_id uuid references public.tasks (id) on delete set null,
  quote_id uuid references public.quotes (id) on delete set null,
  once text unique,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  answered_by uuid references auth.users (id) on delete set null,
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index requests_project on public.requests (project_id, created_at desc);
create index requests_task on public.requests (task_id) where task_id is not null;
create index requests_quote on public.requests (quote_id) where quote_id is not null;
create index requests_by on public.requests (by_id) where by_id is not null;

create table public.request_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  project_id uuid not null,
  -- Empty while the request is being written.
  request_id uuid references public.requests (id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  data text not null check (length(data) <= 13981016),
  size int generated always as (length(data) / 4 * 3) stored,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index request_files_request on public.request_files (request_id);
create index request_files_project on public.request_files (project_id);

alter table public.project_shares enable row level security;
alter table public.project_guests enable row level security;
alter table public.requests enable row level security;
alter table public.request_files enable row level security;
create policy "who opens the project" on public.project_shares for select to authenticated using (public.can_project(project_id));
create policy "who opens the project" on public.project_guests for select to authenticated using (public.can_project(project_id));
create policy "who opens the project" on public.requests for select to authenticated using (public.can_project(project_id));
-- Junk goes without an answer. One that was accepted or quoted is part of the work.
create policy "who opens the project deletes" on public.requests for delete to authenticated using (public.can_project(project_id) and state in ('waiting', 'declined', 'duplicate') and quote_id is null);
create policy "who opens the project" on public.request_files for select to authenticated using (public.can_project(project_id));
grant select on public.project_shares, public.requests, public.request_files to authenticated;
grant delete on public.requests to authenticated;
grant select (id, workspace_id, project_id, email, role, user_id, expires_at, created_at) on public.project_guests to authenticated;
grant all on public.project_shares, public.project_guests, public.requests, public.request_files to service_role;
grant insert (shared), update (shared) on public.tasks to authenticated;
grant insert (shared), update (shared) on public.task_comments to authenticated;
grant select (project_to, project_id, tasks_at, tasks_problem), insert (project_to, project_id), update (project_to, project_id) on public.quotes to authenticated;
grant insert (project_id), update (project_id) on public.forms to authenticated;

-- Guards -----------------------------------------------------------------------------------------------------------------

-- A quote or a form points at a project of its agency that whoever picks it can open.
create function public.guard_points() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is null or (tg_op = 'UPDATE' and new.project_id is not distinct from old.project_id) then return new; end if;
  if not exists (select 1 from public.projects p where p.id = new.project_id and p.workspace_id = new.workspace_id) or (auth.uid() is not null and pg_trigger_depth() = 1 and not public.can_project(new.project_id)) then raise exception 'Project not found'; end if;
  return new;
end $$;
create trigger points before insert or update of project_id on public.quotes for each row execute function public.guard_points();
create trigger points before insert or update of project_id on public.forms for each row execute function public.guard_points();

create function public.guard_request_file() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('form-files:' || new.workspace_id::text, 0));
  if public.storage_used(new.workspace_id) + length(new.data) / 4 * 3 > 300000000 then raise exception 'File storage is full'; end if;
  return new;
end $$;
create trigger room before insert on public.request_files for each row execute function public.guard_request_file();

-- The tasks a service brings: as in a template, without what belongs to one project, and with how often each comes again.
create function public.guard_service_tasks() returns trigger language plpgsql security definer set search_path = '' as $$
declare s jsonb; one jsonb; made jsonb := '[]';
begin
  if tg_op = 'UPDATE' and new.tasks is not distinct from old.tasks then return new; end if;
  if jsonb_array_length(new.tasks) > 100 then raise exception 'A service can have 100 tasks'; end if;
  for s in select * from jsonb_array_elements(new.tasks) loop
    one := public.seed_ready(s) - 'modules' - 'milestone';
    if s #>> '{repeat,every}' in ('week', 'month') then
      one := one || jsonb_build_object('repeat', jsonb_build_object('every', s #>> '{repeat,every}', 'step', case when s #>> '{repeat,step}' ~ '^([1-9]|1[0-2])$' then (s #>> '{repeat,step}')::int else 1 end));
    end if;
    made := made || jsonb_build_array(one);
  end loop;
  new.tasks := made;
  return new;
end $$;
create trigger tasks before insert or update on public.services for each row execute function public.guard_service_tasks();

-- Tasks and comments a client can see ---------------------------------------------------------------------------------------

select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'cycle_id' then 'uuid'$a$, $b$when 'cycle_id' then 'uuid' when 'shared' then 'boolean'$b$);
select public.patch_function('public.guard_task()', $a$  if new.project_id is null then new.cycle_id := null;$a$, $b$  -- The next project can have another client.
  if new.project_id is null or (tg_op = 'UPDATE' and moved) then new.shared := false; end if;
  if not ours then
    if tg_op = 'INSERT' then new.service_id := null; elsif new.service_id is not null then new.service_id := old.service_id; end if;
  end if;
  if new.project_id is null then new.cycle_id := null;$b$);
select public.patch_function('public.task_after()', $a$    if new.doc_rev <> old.doc_rev then$a$, $b$    if new.project_id is distinct from old.project_id then update public.task_comments c set shared = false where c.task_id = new.id and c.shared; end if;
    if new.doc_rev <> old.doc_rev then$b$);
select public.patch_function('public.task_after()', $a$'due_at', 'estimate'] loop$a$, $b$'due_at', 'estimate', 'shared'] loop$b$);
select public.patch_function('public.task_event_tell()', $a$when 'estimate' then 'Changed the estimate'$a$, $b$when 'estimate' then 'Changed the estimate' when 'shared' then case when new.now = 'true' then 'Made it visible to the client' else 'Hid it from the client' end$b$);
select public.patch_function('public.comment_mail()', $a$jsonb_build_object('text', left(new.body, 300), 'comment', new.id), 'Commented: ' || new.body)$a$,
  $b$jsonb_build_object('text', left(new.body, 300), 'comment', new.id, 'by', new.by_name), coalesce(new.by_name || ' (client) c', 'C') || 'ommented: ' || new.body)$b$);
select public.patch_function('public.seed_ready(jsonb, integer)', $a$  if s ->> 'milestone' ~ id_$a$, $b$  if s -> 'shared' = 'true'::jsonb then out := out || '{"shared": true}'; end if;
  if s ->> 'milestone' ~ id_$b$);
select public.patch_function('public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb)', $a$repeat_id, repeat_on, owner_id)$a$, $b$repeat_id, repeat_on, shared, service_id, owner_id)$b$);
select public.patch_function('public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb)', $a$(more ->> 'on')::date, case$a$, $b$(more ->> 'on')::date, coalesce((s ->> 'shared')::boolean, false), (select v.id from public.services v where v.id = (more ->> 'service')::uuid and v.workspace_id = p.workspace_id), case$b$);
select public.patch_function('public.seed_task(uuid, jsonb, date, uuid, uuid, jsonb)', $a$public.seed_task(p_project, sub, p_day, p_by, made)$a$, $b$public.seed_task(p_project, sub, p_day, p_by, made, jsonb_strip_nulls(jsonb_build_object('service', more ->> 'service')))$b$);

-- What a client sees. Everything here is picked by name: a field that's new elsewhere stays inside. -----------------------------------

create function public.client_view(p public.projects, p_tasks boolean, p_talk boolean, p_who uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'today', public.agency_today(w.id), 'project', p.name, 'closed', p.archived_at is not null,
    'asks', 'requests' = any (p.parts) and p.archived_at is null, 'talks', p_talk and p.archived_at is null, 'sees', p_tasks,
    'progress', case when p_tasks then (select jsonb_build_object('done', count(*) filter (where s.kind = 'done'), 'total', count(*)) from public.tasks t join public.project_states s on s.id = t.state_id
      where t.project_id = p.id and t.shared and t.trashed_at is null and s.kind <> 'cancelled') end,
    'tasks', case when p_tasks then (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'kind', case s.kind when 'backlog' then 'todo' else s.kind end, 'due', t.due_at, 'done', (t.done_at at time zone w.timezone)::date,
        'comments', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'body', regexp_replace(c.body, '@([^\s@]+)@[^\s@]+\.[^\s@]+', '@\1', 'g'), 'by', c.by_name, 'at', c.created_at) order by c.created_at), '[]') from public.task_comments c where c.task_id = t.id and c.shared))
        order by t.done_at desc nulls first, t.due_at nulls last, t.number), '[]')
      from public.tasks t join public.project_states s on s.id = t.state_id where t.project_id = p.id and t.shared and t.trashed_at is null and t.archived_at is null) end,
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'body', r.body, 'at', r.created_at, 'state', case r.state when 'duplicate' then 'accepted' else r.state end, 'reason', case when r.state = 'declined' then r.reason else '' end) order by r.created_at desc), '[]')
      from public.requests r where r.project_id = p.id and case when p_who is null then r.source = 'page' else r.by_id = p_who end))
  from public.workspaces w where w.id = p.workspace_id;
$$;
create function public.client_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.client_view(p, true, x.comments, null) from public.project_shares x join public.projects p on p.id = x.project_id where x.token = p_token and x.is_on;
$$;

-- Requests ---------------------------------------------------------------------------------------------------------------

-- The team hears of a new one in the Inbox. Whoever new tasks go to, else the lead, else an owner, also gets an email.
create function public.request_tell(r public.requests) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects; who uuid; first_ uuid;
begin
  select * into p from public.projects x where x.id = r.project_id;
  first_ := (select m.user_id from public.workspace_members m where m.workspace_id = p.workspace_id and (m.user_id in (p.default_assignee, p.lead_id) or m.role = 'owner') order by (m.user_id = p.default_assignee) desc nulls last, (m.user_id = p.lead_id) desc nulls last, m.created_at limit 1);
  for who in select first_ union select p.lead_id union select f.user_id from public.project_followers f where f.project_id = p.id loop
    continue when who is null or who = auth.uid() or not public.project_sees(p, who);
    insert into public.notices (workspace_id, user_id, project_id, kind, data) values (p.workspace_id, who, p.id, 'request', jsonb_build_object('request', r.id, 'text', left(r.title, 300), 'by', coalesce(nullif(r.name, ''), r.email)));
  end loop;
  -- A form already sends its own.
  if r.source not in ('form', 'team') then
    perform public.mail_put(p.workspace_id, 'team_request', 'team-request:' || r.id, (select u.email::text from auth.users u where u.id = first_), null, r.email, p.company_id, null, null,
      jsonb_build_object('project_id', p.id, 'project', p.name, 'id', r.id, 'title', r.title, 'text', left(r.body, 600), 'by', coalesce(nullif(r.name, ''), r.email)));
  end if;
exception when others then raise warning 'request news: %', sqlerrm;
end $$;

-- A request's files move to its task one by one, so they never take up room twice.
create function public.request_files_move(p_request uuid, p_task uuid, p_by uuid) returns void language plpgsql security definer set search_path = '' as $$
declare f public.request_files;
begin
  for f in select * from public.request_files x where x.request_id = p_request order by x.created_at, x.id loop
    delete from public.request_files x where x.id = f.id;
    insert into public.task_files (workspace_id, task_id, name, data, author_id) values (f.workspace_id, p_task, f.name, f.data, p_by);
  end loop;
end $$;

-- Every request is made here, whichever way it comes in.
create function public.request_put(p public.projects, p_source text, d jsonb, p_by uuid) returns public.requests language plpgsql security definer set search_path = '' as $$
declare r public.requests; addr text := nullif(lower(btrim(coalesce(d ->> 'email', ''))), '');
begin
  if not 'requests' = any (p.parts) or p.archived_at is not null then raise exception 'This project takes no requests'; end if;
  if btrim(coalesce(d ->> 'title', '')) = '' then raise exception 'Title required'; end if;
  if addr is not null and (addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(addr) > 320) then raise exception 'Enter a full email address'; end if;
  if (select count(*) from public.requests x where x.project_id = p.id and x.source = p_source and x.created_at > now() - interval '1 day') >= 200 then raise exception 'Daily limit reached. Please try again tomorrow'; end if;
  insert into public.requests (workspace_id, project_id, title, body, name, email, source, by_id, submission_id, once)
    values (p.workspace_id, p.id, left(btrim(d ->> 'title'), 300), left(btrim(coalesce(d ->> 'body', '')), 20000), left(btrim(coalesce(d ->> 'name', '')), 120), addr, p_source, p_by, (d ->> 'submission')::uuid, p_source || ':' || p.id || ':' || (d ->> 'once'))
    on conflict (once) do nothing returning * into r;
  if r.id is null then return r; end if;
  update public.request_files f set request_id = r.id where f.project_id = p.id and f.request_id is null and jsonb_typeof(d -> 'files') = 'array' and f.id::text in (select jsonb_array_elements_text(d -> 'files'));
  perform public.request_tell(r);
  return r;
end $$;

create function public.request_store(p public.projects, p_name text, p_data text) returns uuid language plpgsql security definer set search_path = '' as $$
declare made uuid;
begin
  if not 'requests' = any (p.parts) or p.archived_at is not null then raise exception 'This project takes no requests'; end if;
  if p_data !~ '^[A-Za-z0-9+/]+={0,2}$' or length(p_data) % 4 <> 0 then raise exception 'File required'; end if;
  -- What was picked for a request that was never sent goes after a day, and can't take up the agency's room before that.
  delete from public.request_files x where x.workspace_id = p.workspace_id and x.request_id is null and x.created_at < now() - interval '1 day';
  if (select coalesce(sum(x.size), 0) from public.request_files x where x.project_id = p.id and x.request_id is null) + length(p_data) / 4 * 3 > 50000000 then raise exception 'Too many files are waiting here. Please try again tomorrow'; end if;
  insert into public.request_files (workspace_id, project_id, name, data) values (p.workspace_id, p.id, left(p_name, 200), p_data) returning id into made;
  return made;
end $$;

create function public.client_say(p public.projects, p_task uuid, p_name text, p_body text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p.archived_at is not null or not exists (select 1 from public.tasks t where t.id = p_task and t.project_id = p.id and t.shared and t.trashed_at is null and t.archived_at is null) then raise exception 'This task is no longer shared'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Name required'; end if;
  if length(p_body) > 5000 then raise exception 'This is too long'; end if;
  -- From here on nobody of the team is doing this, also when a guest is signed in.
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  insert into public.task_comments (workspace_id, task_id, author_id, body, shared, by_name) values (p.workspace_id, p_task, null, p_body, true, left(btrim(p_name), 120));
end $$;

-- The three things a visitor of the page can do. Our server calls these, since only it knows where someone is calling from.
create function public.client_shared(p_token text) returns public.projects language sql stable security definer set search_path = '' as $$
  select p from public.project_shares x join public.projects p on p.id = x.project_id where x.token = p_token and x.is_on;
$$;
create function public.client_ask(p_token text, d jsonb, p_ip text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects := public.client_shared(p_token);
begin
  if p.id is null then raise exception 'This page is closed'; end if;
  perform public.form_limit(p_ip, 'request', 20);
  perform public.request_put(p, 'page', d, null);
end $$;
create function public.client_comment(p_token text, p_task uuid, p_name text, p_body text, p_ip text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects := public.client_shared(p_token);
begin
  if p.id is null or not exists (select 1 from public.project_shares x where x.project_id = p.id and x.comments) then raise exception 'Comments are closed'; end if;
  perform public.form_limit(p_ip, 'comment', 100);
  perform public.client_say(p, p_task, p_name, p_body);
end $$;
create function public.client_file(p_token text, p_name text, p_data text, p_ip text) returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects := public.client_shared(p_token);
begin
  if p.id is null then raise exception 'This page is closed'; end if;
  perform public.form_limit(p_ip, 'file', 40);
  return public.request_store(p, p_name, p_data);
end $$;

-- An email to a project's address. Nothing comes back for one that's here already, or for an address nobody has.
create function public.request_mail(p_key text, d jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects; r public.requests;
begin
  select x.* into p from public.project_shares s join public.projects x on x.id = s.project_id where s.mail_key = p_key;
  if p.id is null or not 'requests' = any (p.parts) or p.archived_at is not null then return null; end if;
  r := public.request_put(p, 'email', d, null);
  return r.id;
end $$;
create function public.request_attach(p_request uuid, p_name text, p_data text) returns void language sql security definer set search_path = '' as $$
  insert into public.request_files (workspace_id, project_id, request_id, name, data) select r.workspace_id, r.project_id, r.id, left(p_name, 200), p_data from public.requests r where r.id = p_request;
$$;

-- One the team writes down itself, after a call for example.
create function public.request_add(p_project uuid, d jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects; r public.requests;
begin
  if not public.can_project(p_project) then raise exception 'Project not found'; end if;
  select * into p from public.projects x where x.id = p_project;
  r := public.request_put(p, 'team', d, null);
  return r.id;
end $$;

-- The answer. A request can be answered again until it has become a task.
create function public.request_answer(p_id uuid, p_state text, d jsonb default '{}') returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.requests; p public.projects; made uuid; what text;
begin
  select * into r from public.requests x where x.id = p_id for update;
  if r.id is null or not public.can_project(r.project_id) then raise exception 'Request not found'; end if;
  select * into p from public.projects x where x.id = r.project_id;
  if p.archived_at is not null then raise exception 'This project is archived'; end if;
  if r.state = 'accepted' then raise exception 'This request was already accepted'; end if;
  if p_state = 'waiting' then
    update public.requests x set state = 'waiting', later_on = nullif(d ->> 'later_on', '')::date, reason = '', task_id = null, answered_at = null, answered_by = null where x.id = r.id;
    return null;
  elsif p_state = 'accepted' then
    insert into public.tasks (workspace_id, project_id, title, doc, description, state_id, priority, assignees, due_at, shared, owner_id)
      values (r.workspace_id, r.project_id, coalesce(nullif(btrim(d ->> 'title'), ''), r.title), case when jsonb_typeof(d -> 'doc') = 'object' then d -> 'doc' end, case when d ? 'doc' then '' else r.body end, (d ->> 'state')::uuid,
        coalesce(d ->> 'priority', 'none'), array(select jsonb_array_elements_text(coalesce(d -> 'assignees', '[]'))::uuid), nullif(d ->> 'due_at', '')::date, coalesce((d ->> 'shared')::boolean, false), auth.uid()) returning id into made;
    perform public.request_files_move(r.id, made, auth.uid());
    what := 'accepted';
  elsif p_state = 'declined' then
    if btrim(coalesce(d ->> 'reason', '')) = '' then raise exception 'Reason required'; end if;
    what := 'declined';
  elsif p_state = 'duplicate' then
    made := (d ->> 'task')::uuid;
    if not exists (select 1 from public.tasks t where t.id = made and t.workspace_id = r.workspace_id) or not public.can_task(made) then raise exception 'Task not found'; end if;
    what := 'duplicate';
  else raise exception 'Unknown answer';
  end if;
  update public.requests x set state = p_state, task_id = made, reason = case when p_state = 'declined' then left(btrim(d ->> 'reason'), 2000) else '' end, later_on = null, answered_at = now(), answered_by = auth.uid() where x.id = r.id;
  if r.source <> 'team' then
    perform public.mail_put(r.workspace_id, 'request_answered', 'request:' || r.id || ':' || gen_random_uuid(), r.email, r.name, public.mail_teammate(r.workspace_id, auth.uid()), p.company_id, null, null,
      jsonb_build_object('project', p.name, 'title', r.title, 'answer', what, 'reason', case when p_state = 'declined' then btrim(d ->> 'reason') end, 'token', case when r.source = 'page' then (select s.token from public.project_shares s where s.project_id = p.id and s.is_on) end, 'guest', case when r.source = 'guest' then p.id end));
  end if;
  return made;
end $$;

-- A quote for extra work. Once it's paid, the request becomes a task.
create function public.request_quote(p_id uuid, p_title text, p_description text, p_price bigint, p_every text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.requests; p public.projects; made jsonb;
begin
  select * into r from public.requests x where x.id = p_id for update;
  if r.id is null or not public.can_project(r.project_id) then raise exception 'Request not found'; end if;
  if r.state in ('accepted', 'quoted') then raise exception 'This request was already answered'; end if;
  -- Two open quotes for the same work could both be paid.
  if exists (select 1 from public.quotes q where q.id = r.quote_id and q.paid_at is null and (q.status = 'signed' or q.status in ('sent', 'viewed') and q.expires_on >= public.agency_today(q.workspace_id))) then raise exception 'Its last quote can still be paid. Delete that one first'; end if;
  select * into p from public.projects x where x.id = r.project_id;
  if p.company_id is null then raise exception 'Pick a client in the project''s settings first'; end if;
  made := public.quote_extra(p.company_id, p_title, p_description, p_price, p_every);
  update public.quotes q set project_to = 'old', project_id = p.id where q.id = (made ->> 'id')::uuid;
  update public.requests x set state = 'quoted', quote_id = (made ->> 'id')::uuid, reason = '', task_id = null, later_on = null, answered_at = now(), answered_by = auth.uid() where x.id = r.id;
  return made;
end $$;

-- What a form gets, for a project that takes requests. A problem here never loses the submission.
create function public.form_to_request(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.form_submissions; p public.projects; r public.requests; said text;
begin
  select * into s from public.form_submissions x where x.id = p_id;
  select x.* into p from public.forms f join public.projects x on x.id = f.project_id where f.id = s.form_id;
  if p.id is null or not 'requests' = any (p.parts) or p.archived_at is not null then return; end if;
  select string_agg((a ->> 'label') || E'\n' || v.t, E'\n\n' order by n) into said from jsonb_array_elements(case when jsonb_typeof(s.answers) = 'array' then s.answers else '[]' end) with ordinality x (a, n),
    lateral (select case when jsonb_typeof(a -> 'value') = 'array' then (select string_agg(i, ', ') from jsonb_array_elements_text(a -> 'value') i) else a ->> 'value' end t) v where nullif(v.t, '') is not null;
  r := public.request_put(p, 'form', jsonb_build_object('title', s.form_name || coalesce(': ' || coalesce(s.company, s.name, s.email), ''), 'body', said, 'name', s.name, 'email', s.email, 'submission', s.id, 'once', s.id), null);
  if r.id is null then return; end if;
  -- Without room for its files the request still comes. They stay with the submission.
  begin insert into public.request_files (workspace_id, project_id, request_id, name, data) select r.workspace_id, r.project_id, r.id, left(f.name, 200), f.data from public.form_files f where f.submission_id = s.id;
  exception when others then update public.requests x set body = left(x.body || E'\n\nIts files didn''t fit here. They''re with the form''s submission.', 20000) where x.id = r.id;
  end;
exception when others then raise warning 'Request from submission % not made: %', p_id, sqlerrm;
end $$;
select public.patch_function('public.form_submit(uuid, text, jsonb, text)', $a$  perform public.form_tell(made);$a$, $b$  perform public.form_to_request(made);
  perform public.form_tell(made);$b$);
select public.patch_function('public.form_unspam(uuid)', $a$perform public.form_record(p_id);$a$, $b$perform public.form_record(p_id); perform public.form_to_request(p_id);$b$);

-- Sharing ----------------------------------------------------------------------------------------------------------------

create function public.project_share_set(p_project uuid, d jsonb) returns public.project_shares language plpgsql security definer set search_path = '' as $$
declare s public.project_shares;
begin
  if not public.can_manage_project(p_project) then raise exception 'Only the project lead and admins can change this'; end if;
  insert into public.project_shares (project_id, workspace_id) select p.id, p.workspace_id from public.projects p where p.id = p_project on conflict do nothing;
  update public.project_shares x set is_on = coalesce((d ->> 'on')::boolean, x.is_on), comments = coalesce((d ->> 'comments')::boolean, x.comments),
      token = case when d -> 'renew' = 'true'::jsonb then public.long_key() else x.token end,
      mail_key = case d ->> 'mail' when 'new' then left(public.long_key(), 16) when 'off' then null else x.mail_key end
    where x.project_id = p_project returning * into s;
  return s;
end $$;

create function public.guest_invite(p_project uuid, p_email text, p_role text) returns text language plpgsql security definer set search_path = '' as $$
declare p public.projects; addr text := lower(btrim(p_email)); key text := public.long_key(); g public.project_guests;
begin
  if not public.can_manage_project(p_project) then raise exception 'Only the project lead and admins can change this'; end if;
  if addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a full email address'; end if;
  select * into p from public.projects x where x.id = p_project;
  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p.workspace_id and lower(u.email) = addr) then raise exception 'Already a team member'; end if;
  if (select count(*) from public.project_guests x where x.project_id = p.id) >= 100 then raise exception 'A project can have 100 guests'; end if;
  insert into public.project_guests (workspace_id, project_id, email, role, token_hash) values (p.workspace_id, p.id, addr, p_role, sha256(convert_to(key, 'UTF8')))
    on conflict (project_id, email) do update set role = excluded.role, token_hash = case when project_guests.user_id is null then excluded.token_hash else project_guests.token_hash end, expires_at = now() + interval '14 days' returning * into g;
  if g.user_id is not null then return null; end if;
  perform public.mail_put(p.workspace_id, 'guest_invite', 'guest:' || gen_random_uuid(), addr, null, (select u.email::text from auth.users u where u.id = auth.uid()), null, null, null, jsonb_build_object('token', key, 'project', p.name));
  return key;
end $$;
create function public.guest_set(p_id uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.project_guests g where g.id = p_id and public.can_manage_project(g.project_id)) then raise exception 'Only the project lead and admins can change this'; end if;
  if p_role is null then delete from public.project_guests g where g.id = p_id; else update public.project_guests g set role = p_role where g.id = p_id; end if;
end $$;
-- The link works for the address it was sent to. After it's accepted it still opens the project, since that's the email people go back to.
create function public.guest_accept(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare g public.project_guests;
begin
  select * into g from public.project_guests x where x.token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if g.user_id = auth.uid() then return g.project_id; end if;
  if g.id is null or g.user_id is not null or g.expires_at < now() then raise exception 'This invitation has expired'; end if;
  if not exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = g.email and u.email_confirmed_at is not null) then raise exception 'This invitation is for a different email address'; end if;
  update public.project_guests x set user_id = auth.uid() where x.id = g.id;
  return g.project_id;
end $$;

create function public.guest_projects() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'agency', w.name, 'workspace', w.id) order by p.archived_at nulls first, w.name, p.name), '[]')
    from public.project_guests g join public.projects p on p.id = g.project_id join public.workspaces w on w.id = p.workspace_id where g.user_id = auth.uid();
$$;
create function public.guest_open(p_project uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.client_view(p, g.role = 'commenter', g.role = 'commenter', auth.uid()) from public.project_guests g join public.projects p on p.id = g.project_id where g.project_id = p_project and g.user_id = auth.uid();
$$;
create function public.guest_ask(p_project uuid, d jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects; me auth.users;
begin
  select x.* into p from public.project_guests g join public.projects x on x.id = g.project_id where g.project_id = p_project and g.user_id = auth.uid();
  if p.id is null then raise exception 'This project is no longer shared with you'; end if;
  select * into me from auth.users u where u.id = auth.uid();
  perform public.form_limit(me.id::text, 'request', 20);
  perform public.request_put(p, 'guest', d || jsonb_build_object('email', me.email, 'name', split_part(me.email, '@', 1)), me.id);
end $$;
create function public.guest_comment(p_project uuid, p_task uuid, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects; addr text;
begin
  select x.* into p from public.project_guests g join public.projects x on x.id = g.project_id where g.project_id = p_project and g.user_id = auth.uid() and g.role = 'commenter';
  if p.id is null then raise exception 'This project is no longer shared with you'; end if;
  select u.email into addr from auth.users u where u.id = auth.uid();
  perform public.form_limit(auth.uid()::text, 'comment', 100);
  perform public.client_say(p, p_task, split_part(addr, '@', 1), p_body);
end $$;
create function public.guest_file(p_project uuid, p_name text, p_data text) returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  select x.* into p from public.project_guests g join public.projects x on x.id = g.project_id where g.project_id = p_project and g.user_id = auth.uid();
  if p.id is null then raise exception 'This project is no longer shared with you'; end if;
  perform public.form_limit(auth.uid()::text, 'file', 40);
  return public.request_store(p, p_name, p_data);
end $$;

-- Tasks from a quote -------------------------------------------------------------------------------------------------------

-- Making a project without a person asking, for a quote that was paid.
select public.patch_function('public.project_create(uuid, text, uuid, boolean)', $a$FUNCTION public.project_create(p_ws uuid, p_name text, p_company uuid DEFAULT NULL::uuid, p_private boolean DEFAULT false)$a$, $b$FUNCTION public.project_new(p_ws uuid, p_name text, p_company uuid, p_private boolean, p_by uuid)$b$);
select public.patch_function('public.project_new(uuid, text, uuid, boolean, uuid)', $a$  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
$a$, '');
select public.patch_function('public.project_new(uuid, text, uuid, boolean, uuid)', $a$auth.uid()$a$, 'p_by');
create or replace function public.project_create(p_ws uuid, p_name text, p_company uuid default null, p_private boolean default false) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  return public.project_new(p_ws, p_name, p_company, p_private, auth.uid());
end $$;

select public.patch_function('public.guard_quote()', $a$to_jsonb(old) - 'contract_id'$a$, $b$to_jsonb(old) - 'project_to' - 'project_id' - 'tasks_at' - 'tasks_problem' - 'contract_id'$b$);
select public.patch_function('public.guard_quote()', $a$to_jsonb(new) - 'contract_id'$a$, $b$to_jsonb(new) - 'project_to' - 'project_id' - 'tasks_at' - 'tasks_problem' - 'contract_id'$b$);
select public.patch_function('public.guard_repeat()', $a$  if ours then return new; end if;$a$, $b$  if ours then return new; end if;
  if tg_op = 'INSERT' then new.quote_id := null; new.service_id := null;
  else
    if new.quote_id is not null then new.quote_id := old.quote_id; end if;
    if new.service_id is not null then new.service_id := old.service_id; end if;
  end if;$b$);

-- Adds what the quote's services bring, once. Taking the turn first means a second message from Stripe finds it taken.
create function public.quote_fill(p_quote uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; p public.projects; pid uuid; l jsonb; s jsonb; v public.services; r public.requests; rep uuid; made uuid; boss uuid; today date;
begin
  -- The requests it was the answer to. They were paid for, also when someone reopened one or sends the other tasks nowhere.
  for r in select x.* from public.requests x join public.quotes y on y.id = x.quote_id where x.quote_id = p_quote and x.state <> 'accepted' and y.paid_at is not null for update of x loop
    boss := coalesce(boss, (select m.user_id from public.workspace_members m left join public.quotes y on y.id = p_quote where m.workspace_id = r.workspace_id and (m.user_id = y.created_by or m.role = 'owner') order by (m.user_id = y.created_by) desc nulls last, m.created_at limit 1));
    insert into public.tasks (workspace_id, project_id, title, description, owner_id) values (r.workspace_id, r.project_id, r.title, r.body, boss) returning id into made;
    perform public.request_files_move(r.id, made, boss);
    update public.requests x set state = 'accepted', task_id = made, reason = '', later_on = null, answered_at = coalesce(x.answered_at, now()) where x.id = r.id;
  end loop;
  update public.quotes x set tasks_at = now(), tasks_problem = null where x.id = p_quote and x.tasks_at is null and x.paid_at is not null and x.project_to <> 'none' returning * into q;
  if q.id is null then return; end if;
  if q.project_to = 'old' and q.project_id is null then raise exception 'Its project was deleted. Pick another one.'; end if;
  boss := (select m.user_id from public.workspace_members m where m.workspace_id = q.workspace_id and (m.user_id = q.created_by or m.role = 'owner') order by (m.user_id = q.created_by) desc nulls last, m.created_at limit 1);
  if q.project_to = 'new' and q.project_id is null then
    pid := public.project_new(q.workspace_id, coalesce(nullif(btrim(q.title), ''), (select c.name from public.companies c where c.id = q.company_id)), q.company_id, false, boss);
    update public.quotes x set project_id = pid where x.id = q.id;
  else pid := q.project_id; end if;
  select * into p from public.projects x where x.id = pid;
  if p.archived_at is not null then raise exception 'Its project is archived. Restore it, or pick another one.'; end if;
  today := public.agency_today(q.workspace_id);
  for l in select * from jsonb_array_elements(q.lines) loop
    continue when (l ->> 'optional')::boolean and not (l ->> 'picked')::boolean;
    select * into v from public.services x where x.id::text = l ->> 'service' and x.workspace_id = q.workspace_id;
    continue when v.id is null;
    for s in select * from jsonb_array_elements(v.tasks) loop
      if s ? 'repeat' then
        insert into public.task_repeats (workspace_id, project_id, every, step, start_on, data, created_by) values (q.workspace_id, pid, s #>> '{repeat,every}', (s #>> '{repeat,step}')::int, today, s - 'repeat', boss) returning id into rep;
        perform set_config('flex.task', 'on', true);
        update public.task_repeats x set quote_id = q.id, service_id = v.id where x.id = rep;
        perform set_config('flex.task', 'off', true);
      else
        perform public.seed_task(pid, s, today, boss, null, jsonb_build_object('service', v.id));
      end if;
    end loop;
  end loop;
end $$;
-- Whatever goes wrong is written on the quote. Paying goes on.
create function public.quote_paid_tasks() returns trigger language plpgsql security definer set search_path = '' as $$
declare why text;
begin
  begin perform public.quote_fill(new.id);
  exception when others then
    why := left(sqlerrm, 300);
    begin update public.quotes x set tasks_problem = why where x.id = new.id; exception when others then raise warning 'tasks of quote %: %', new.id, why; end;
  end;
  return null;
end $$;
create trigger tasks after update of paid_at on public.quotes for each row when (new.paid_at is not null and old.paid_at is null and new.starts <> 'day') execute function public.quote_paid_tasks();
-- The same by hand: where the tasks go can still be picked after signing, and once it's paid they're added right away.
create function public.quote_tasks(p_quote uuid, p_to text, p_project uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes x where x.id = p_quote for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.tasks_at is not null then raise exception 'Its tasks were already added'; end if;
  if p_to not in ('none', 'new', 'old') then raise exception 'Project required'; end if;
  if p_to = 'old' and (p_project is null or not public.can_project(p_project)) then raise exception 'Project not found'; end if;
  update public.quotes x set project_to = p_to, project_id = case when p_to = 'old' then p_project end, tasks_problem = null where x.id = q.id;
  if q.paid_at is not null then perform public.quote_fill(q.id); end if;
  return (select x.project_id from public.quotes x where x.id = q.id);
end $$;

-- Whether what a quote sold is no longer being paid for: its payment failed after all, billing is paused or ended, or the service was taken off. A renewal goes on for it.
create function public.quote_stopped(p_quote uuid, p_service uuid, p_day date) returns boolean language sql stable security definer set search_path = '' as $$
  with recursive chain (id, n) as (select p_quote, 0 union select b.replaced_by, c.n + 1 from chain c join public.billing_parts b on b.quote_id = c.id where b.replaced_by is not null and c.n < 50),
  last_ as (select b.* from chain c join public.billing_parts b on b.quote_id = c.id order by c.n desc limit 1)
  select p_quote is not null and (exists (select 1 from public.quotes q where q.id = p_quote and q.paid_at is null)
    or coalesce((select l.ended_on <= p_day or b.status in ('paused', 'ended') or exists (select 1 from public.quotes q, jsonb_array_elements(q.lines) x where q.id = p_quote and x ->> 'service' = p_service::text and x ->> 'every' <> 'once'
        and not exists (select 1 from jsonb_array_elements(l.lines) y where y ->> 'service' = p_service::text or y ->> 'id' = x ->> 'id' and y ->> 'name' = x ->> 'name'))
      from last_ l join public.billing b on b.company_id = l.company_id), false));
$$;
select public.patch_function('public.plan_tick(timestamp with time zone)', $a$      if p.archived_at is null and p.status not in ('hold', 'done') then
        begin$a$, $b$      if p.archived_at is null and p.status not in ('hold', 'done') and not public.quote_stopped(r.quote_id, r.service_id, today) then
        begin$b$);
select public.patch_function('public.plan_tick(timestamp with time zone)', $a$'repeat', r.id, 'on', d,$a$, $b$'repeat', r.id, 'on', d, 'service', r.service_id,$b$);
create function public.repeats_stopped(p_project uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select r.id from public.task_repeats r where r.project_id = p_project and r.quote_id is not null and public.can_project(p_project) and public.quote_stopped(r.quote_id, r.service_id, public.agency_today(r.workspace_id));
$$;

-- A project's time by the service its tasks came from, next to what was planned.
create function public.time_by_service(p_project uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.name), '[]') from (
    select v.id, v.name, (select coalesce(sum(e.minutes), 0)::int from public.time_entries e join public.tasks t on t.id = e.task_id where e.project_id = p_project and t.service_id = v.id) minutes,
      (select coalesce(sum(t.estimate), 0) from public.tasks t left join public.project_states s on s.id = t.state_id where t.project_id = p_project and t.service_id = v.id and t.trashed_at is null and s.kind <> 'cancelled') estimate
    from public.services v where v.id in (select t.service_id from public.tasks t where t.project_id = p_project)) x;
$$;

-- Older parts that learn about it ------------------------------------------------------------------------------------------

select public.patch_function('public.storage_used(uuid)', $a$from public.project_files x where x.workspace_id = p_ws), 0)$a$, $b$from public.project_files x where x.workspace_id = p_ws), 0) + coalesce((select sum(x.size) from public.request_files x where x.workspace_id = p_ws), 0)$b$);
select public.patch_function('public.form_upload(uuid, text, text, text, text, text)', $a$from public.project_files x where x.workspace_id = f.workspace_id)$a$, $b$from public.project_files x where x.workspace_id = f.workspace_id) + (select coalesce(sum(x.size), 0) from public.request_files x where x.workspace_id = f.workspace_id)$b$);
select public.patch_function('public.brand_of(text, text)', $a$      when 'workspace' then$a$, $b$      when 'client' then (select x.workspace_id from public.project_shares x where x.token = p_key and x.is_on)
      when 'workspace' then$b$);
alter table public.notices drop constraint notices_kind_check, add constraint notices_kind_check check (kind in ('assigned', 'mentioned', 'comment', 'state', 'change', 'created', 'due', 'update', 'request'));
do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''team_request''::text, ''request_answered''::text, ''guest_invite''::text, ');
end $$;
select public.patch_function('public.task_tidy(timestamp with time zone)', $a$  -- Every text is read once,$a$, $b$  delete from public.request_files f where f.request_id is null and f.created_at < p_now - interval '1 day';
  -- Every text is read once,$b$);
drop function public.patch_function(text, text, text);

revoke execute on function public.long_key(), public.guard_points(), public.guard_request_file(), public.guard_service_tasks(), public.client_view(public.projects, boolean, boolean, uuid), public.client_open(text), public.request_tell(public.requests), public.request_files_move(uuid, uuid, uuid),
  public.request_put(public.projects, text, jsonb, uuid), public.request_store(public.projects, text, text), public.client_say(public.projects, uuid, text, text), public.client_shared(text), public.client_ask(text, jsonb, text), public.client_comment(text, uuid, text, text, text),
  public.client_file(text, text, text, text), public.request_mail(text, jsonb), public.request_attach(uuid, text, text), public.request_add(uuid, jsonb), public.request_answer(uuid, text, jsonb), public.request_quote(uuid, text, text, bigint, text), public.form_to_request(uuid),
  public.project_share_set(uuid, jsonb), public.guest_invite(uuid, text, text), public.guest_set(uuid, text), public.guest_accept(text), public.guest_projects(), public.guest_open(uuid), public.guest_ask(uuid, jsonb), public.guest_comment(uuid, uuid, text), public.guest_file(uuid, text, text),
  public.project_new(uuid, text, uuid, boolean, uuid), public.quote_fill(uuid), public.quote_paid_tasks(), public.quote_tasks(uuid, text, uuid), public.quote_stopped(uuid, uuid, date), public.repeats_stopped(uuid), public.time_by_service(uuid) from public, anon, authenticated;
grant execute on function public.client_open(text) to anon, authenticated;
grant execute on function public.request_add(uuid, jsonb), public.request_answer(uuid, text, jsonb), public.request_quote(uuid, text, text, bigint, text), public.project_share_set(uuid, jsonb), public.guest_invite(uuid, text, text), public.guest_set(uuid, text), public.guest_accept(text),
  public.guest_projects(), public.guest_open(uuid), public.guest_ask(uuid, jsonb), public.guest_comment(uuid, uuid, text), public.guest_file(uuid, text, text), public.quote_tasks(uuid, text, uuid), public.repeats_stopped(uuid), public.time_by_service(uuid) to authenticated;
grant execute on function public.long_key(), public.client_open(text), public.client_ask(text, jsonb, text), public.client_comment(text, uuid, text, text, text), public.client_file(text, text, text, text), public.request_mail(text, jsonb), public.request_attach(uuid, text, text) to service_role;
