-- Projects and their tasks (docs/logic.md, section 35). A project may have a client or none, and a client any number of them.
-- A task without a project is a client task, as before.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  -- What its task numbers start with: WEB in WEB-12.
  key text not null check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  description text not null default '' check (length(description) <= 4000),
  company_id uuid,
  lead_id uuid,
  color text not null default 'sky' check (color in ('gray', 'brand', 'violet', 'green', 'amber', 'red', 'turquoise', 'sky', 'pink', 'yellow')),
  status text not null default 'active' check (status in ('planned', 'active', 'hold', 'done')),
  -- Open to the whole team, or to its members, its lead, owners and admins.
  private boolean not null default false,
  start_on date,
  due_on date,
  archived_at timestamptz,
  last_number int not null default 0,
  board_position double precision,
  created_at timestamptz not null default now(),
  check (due_on is null or start_on is null or due_on >= start_on),
  unique (workspace_id, id),
  unique (workspace_id, key),
  -- Deleting a client keeps its projects.
  constraint projects_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete set null (company_id),
  constraint projects_lead_fkey foreign key (workspace_id, lead_id) references public.workspace_members (workspace_id, user_id) on delete set null (lead_id)
);
create index projects_company on public.projects (company_id) where company_id is not null;

create table public.project_members (
  project_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index project_members_user on public.project_members (workspace_id, user_id);

-- A project's own columns. The kind says what a column means, whatever it's called.
create table public.project_states (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('backlog', 'todo', 'doing', 'done', 'cancelled')),
  position int not null default 0,
  unique (project_id, id)
);

alter table public.tasks
  add column project_id uuid,
  add column state_id uuid,
  add column number int,
  add column parent_id uuid references public.tasks (id) on delete cascade,
  add column description text not null default '' check (length(description) <= 20000),
  add column priority text not null default 'none' check (priority in ('none', 'low', 'medium', 'high', 'urgent')),
  add column assignees uuid[] not null default '{}' check (cardinality(assignees) <= 20),
  add column labels text[] not null default '{}' check (cardinality(labels) <= 20 and length(array_to_string(labels, '')) <= 800),
  add column start_on date,
  add column estimate numeric(7, 2) check (estimate > 0),
  add column board_position double precision,
  add constraint tasks_dates check (due_at is null or start_on is null or due_at >= start_on),
  add constraint tasks_ws unique (workspace_id, id),
  add constraint tasks_project_fkey foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  -- Checked at the end, because a project's columns and tasks are deleted together.
  add constraint tasks_state_fkey foreign key (project_id, state_id) references public.project_states (project_id, id) deferrable initially deferred,
  add constraint tasks_place check ((project_id is null) = (state_id is null) and (project_id is null) = (number is null) and (project_id is null or company_id is null));
create unique index tasks_number on public.tasks (project_id, number) where project_id is not null;
create index tasks_state on public.tasks (state_id) where state_id is not null;
create index tasks_parent on public.tasks (parent_id) where parent_id is not null;
create index tasks_assignees on public.tasks using gin (assignees);
-- Whoever a client task belongs to is who it's assigned to.
update public.tasks t set assignees = array[t.owner_id] where t.owner_id is not null and public.on_team(t.workspace_id, t.owner_id);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 10000),
  mentions uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);
create index task_comments_task on public.task_comments (task_id, created_at);

create table public.task_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  data text not null check (data ~ '^[A-Za-z0-9+/]+={0,2}$' and length(data) <= 14000000),
  size int generated always as (length(data) / 4 * 3) stored,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);
alter table public.task_files alter column data set storage external;
create index task_files_task on public.task_files (task_id, created_at);
create index task_files_ws on public.task_files (workspace_id);

-- What happened to a task in a project. The database writes it, so nobody can leave something out.
create table public.task_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  task_id uuid not null,
  actor_id uuid references auth.users (id) on delete set null,
  field text not null,
  was jsonb,
  now jsonb,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);
create index task_events_task on public.task_events (task_id, id);

-- Who doesn't want which task email. No row means both are on.
create table public.task_mail (
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  assigned boolean not null default true,
  mentioned boolean not null default true,
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

-- Who sees what -------------------------------------------------------------------------------------------------------

create function public.project_sees(p public.projects, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = p.workspace_id and m.user_id = who
    and (not p.private or m.role in ('owner', 'admin') or p.lead_id = who or exists (select 1 from public.project_members x where x.project_id = p.id and x.user_id = who)));
$$;
create function public.can_project(p_project uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p where p.id = p_project and public.project_sees(p, auth.uid()));
$$;
create function public.can_manage_project(p_project uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects p join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = auth.uid()
    where p.id = p_project and (m.role in ('owner', 'admin') or p.lead_id = auth.uid()));
$$;

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_states enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_files enable row level security;
alter table public.task_events enable row level security;
alter table public.task_mail enable row level security;

create policy "who sees it" on public.projects for select to authenticated using (public.can_project(id));
create policy "who sees it edits" on public.projects for update to authenticated using (public.can_project(id)) with check (public.is_member(workspace_id));
create policy "lead or admin delete" on public.projects for delete to authenticated using (public.can_manage_project(id));
create policy "who sees it" on public.project_members for select to authenticated using (public.can_project(project_id));
create policy "lead or admin add" on public.project_members for insert to authenticated with check (public.can_manage_project(project_id));
create policy "lead or admin delete" on public.project_members for delete to authenticated using (public.can_manage_project(project_id));
create policy "who sees it" on public.project_states for select to authenticated using (public.can_project(project_id));

drop policy "members all" on public.tasks;
create policy "who sees the project" on public.tasks for all to authenticated
  using (public.is_member(workspace_id) and (project_id is null or public.can_project(project_id)))
  with check (public.is_member(workspace_id) and (project_id is null or public.can_project(project_id)));

-- The task's own policy answers inside each of these.
create policy "who sees the task" on public.task_comments for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));
create policy "who sees the task adds" on public.task_comments for insert to authenticated with check (author_id = auth.uid() and exists (select 1 from public.tasks t where t.id = task_id));
create policy "authors edit" on public.task_comments for update to authenticated using (author_id = auth.uid() and exists (select 1 from public.tasks t where t.id = task_id)) with check (author_id = auth.uid());
create policy "authors or admins delete" on public.task_comments for delete to authenticated using ((author_id = auth.uid() or public.is_admin(workspace_id)) and exists (select 1 from public.tasks t where t.id = task_id));
create policy "who sees the task" on public.task_files for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));
create policy "who sees the task adds" on public.task_files for insert to authenticated with check (author_id = auth.uid() and exists (select 1 from public.tasks t where t.id = task_id));
create policy "who sees the task deletes" on public.task_files for delete to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));
create policy "who sees the task" on public.task_events for select to authenticated using (exists (select 1 from public.tasks t where t.id = task_id));
create policy "your own" on public.task_mail for all to authenticated using (user_id = auth.uid() and public.is_member(workspace_id)) with check (user_id = auth.uid() and public.is_member(workspace_id));

grant select, delete on public.projects to authenticated;
grant update (name, key, description, company_id, lead_id, color, status, private, start_on, due_on, archived_at, board_position) on public.projects to authenticated;
grant select, delete on public.project_members to authenticated;
grant insert (project_id, workspace_id, user_id) on public.project_members to authenticated;
grant select on public.project_states, public.task_events to authenticated;
grant select, delete on public.task_comments, public.task_files to authenticated;
grant insert (workspace_id, task_id, body, mentions), update (body, mentions) on public.task_comments to authenticated;
grant insert (workspace_id, task_id, name, data) on public.task_files to authenticated;
grant select, insert, update on public.task_mail to authenticated;
grant all on public.projects, public.project_members, public.project_states, public.task_comments, public.task_files, public.task_events, public.task_mail to service_role;

-- A project's saved views are its own, and as private as it is.
alter table public.views add column project_id uuid references public.projects (id) on delete cascade;
create policy "a project's views" on public.views as restrictive for all to authenticated
  using (project_id is null or public.can_project(project_id)) with check (project_id is null or public.can_project(project_id));

-- Guards --------------------------------------------------------------------------------------------------------------

-- Only the lead, owners and admins change a project itself. What follows from something else, like a deleted client, always goes through.
create function public.guard_project() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  if auth.uid() is not null and not public.can_manage_project(old.id) then raise exception 'Only the project lead and admins can change this'; end if;
  return new;
end $$;
create trigger guard before update on public.projects for each row execute function public.guard_project();

-- Made private, it keeps the people who work in it.
create function public.project_closed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_members (project_id, workspace_id, user_id)
    select distinct new.id, new.workspace_id, a from public.tasks t cross join unnest(t.assignees) a where t.project_id = new.id and public.on_team(new.workspace_id, a) on conflict do nothing;
  return null;
end $$;
create trigger closed after update on public.projects for each row when (new.private and not old.private) execute function public.project_closed();

-- Someone who left the team, or a private project, is taken off its tasks. Not while the agency or project itself is being deleted.
create function public.task_people_left() returns trigger language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if tg_table_name = 'workspace_members' then
    if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      update public.tasks t set assignees = array_remove(t.assignees, old.user_id) where t.workspace_id = old.workspace_id and t.assignees @> array[old.user_id];
    end if;
  else
    select * into p from public.projects x where x.id = old.project_id;
    if p.private and not public.project_sees(p, old.user_id) then
      update public.tasks t set assignees = array_remove(t.assignees, old.user_id) where t.project_id = p.id and t.assignees @> array[old.user_id];
    end if;
  end if;
  return null;
end $$;
create trigger left_ after delete on public.workspace_members for each row execute function public.task_people_left();
create trigger left_ after delete on public.project_members for each row execute function public.task_people_left();

-- The first column of the first of these kinds that the project has.
create function public.project_state(p_project uuid, p_kinds text[]) returns uuid language sql stable security definer set search_path = '' as $$
  select s.id from public.project_states s where s.project_id = p_project and s.kind = any (p_kinds) order by array_position(p_kinds, s.kind), s.position limit 1;
$$;

create function public.guard_task() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  p public.projects; up public.tasks; k text; closed boolean; who uuid;
  moved boolean := tg_op = 'INSERT' or new.project_id is distinct from old.project_id;
  had uuid[] := case when tg_op = 'UPDATE' then old.assignees else '{}' end;
begin
  if tg_op = 'UPDATE' and new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  new.assignees := array(select a from unnest(new.assignees) with ordinality x (a, n) group by a order by min(n));
  new.labels := array(select btrim(l) from unnest(new.labels) with ordinality x (l, n) where btrim(l) <> '' group by btrim(l) order by min(n));

  if new.project_id is null then
    if tg_op = 'INSERT' and cardinality(new.assignees) = 0 and new.owner_id is not null then new.assignees := array[new.owner_id]; end if;
    -- Taken out of a project, it goes to the project's client.
    if moved and tg_op = 'UPDATE' and new.company_id is null then select x.company_id into new.company_id from public.projects x where x.id = old.project_id; end if;
    new.state_id := null; new.number := null; new.parent_id := null; new.board_position := null;
  else
    select * into p from public.projects x where x.id = new.project_id and x.workspace_id = new.workspace_id;
    if p.id is null then raise exception 'Project not found'; end if;
    new.company_id := null;
    if new.parent_id is not null then
      select * into up from public.tasks x where x.id = new.parent_id;
      if up.project_id is distinct from new.project_id then
        if tg_op = 'UPDATE' and moved then new.parent_id := null; else raise exception 'A subtask stays in its task''s project'; end if;
      elsif up.id = new.id or up.parent_id is not null or exists (select 1 from public.tasks x where x.parent_id = new.id) then
        raise exception 'A subtask can''t have subtasks';
      end if;
    end if;
    if moved then
      update public.projects x set last_number = x.last_number + 1 where x.id = p.id returning x.last_number into new.number;
      new.board_position := null;
      if not exists (select 1 from public.project_states s where s.id = new.state_id and s.project_id = p.id) then
        select s.kind into k from public.project_states s where s.id = new.state_id;
        new.state_id := coalesce(public.project_state(p.id, array[coalesce(k, case when new.done_at is not null then 'done' else 'todo' end)]),
          public.project_state(p.id, case when new.done_at is null then array['todo', 'backlog', 'doing'] else array['done', 'cancelled'] end));
      end if;
    else
      new.number := old.number;
      if new.state_id is null then new.state_id := old.state_id; end if;
    end if;
    -- Done follows the column, and ticking a task done moves it to the right one.
    select s.kind in ('done', 'cancelled') into closed from public.project_states s where s.id = new.state_id and s.project_id = p.id;
    if closed is null then raise exception 'Column not found'; end if;
    if moved or new.state_id <> old.state_id then
      new.done_at := case when closed then coalesce(new.done_at, now()) end;
    elsif closed and new.done_at is null then
      new.state_id := public.project_state(p.id, array['todo', 'doing', 'backlog']);
    elsif not closed and new.done_at is not null then
      new.state_id := public.project_state(p.id, array['done']);
    end if;
  end if;

  foreach who in array new.assignees loop
    if who = any (had) and not (moved and p.private) then continue; end if;
    if not public.on_team(new.workspace_id, who) then raise exception 'Pick someone on your team'; end if;
    if p.private and not public.project_sees(p, who) then
      if tg_op = 'UPDATE' and moved then new.assignees := array_remove(new.assignees, who); else raise exception 'Add this person to the project first'; end if;
    end if;
  end loop;
  return new;
end $$;
create trigger guard before insert or update on public.tasks for each row execute function public.guard_task();

-- Emails --------------------------------------------------------------------------------------------------------------

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'The emails are named another way: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''team_task''::text, ''team_mention''::text, ');
end $$;
do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'views_object_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'The lists with views are named another way: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''project''::text, ''task''::text, ''my_task''::text, ');
end $$;

-- Several tasks given to one person within 5 minutes are one email. A task email that can't be listed never stops the save.
create function public.task_assigned_mail(t public.tasks, who uuid) returns void language plpgsql security definer set search_path = '' as $$
declare addr text; p public.projects; one jsonb; open uuid;
begin
  if who = auth.uid() or t.project_id is null or exists (select 1 from public.task_mail m where m.workspace_id = t.workspace_id and m.user_id = who and not m.assigned) then return; end if;
  select u.email::text into addr from auth.users u where u.id = who;
  select * into p from public.projects x where x.id = t.project_id;
  one := jsonb_build_object('id', t.id, 'name', p.key || '-' || t.number, 'title', t.title);
  select e.id into open from public.emails e where e.workspace_id = t.workspace_id and e.kind = 'team_task' and e.to_email = addr and e.state = 'waiting' and e.due_at > now() and e.data ->> 'project_id' = p.id::text for update skip locked limit 1;
  if open is not null then
    update public.emails e set data = e.data || jsonb_build_object('count', (e.data ->> 'count')::int + 1)
      || case when jsonb_array_length(e.data -> 'tasks') < 10 then jsonb_build_object('tasks', (e.data -> 'tasks') || one) else '{}' end where e.id = open;
  else
    perform public.mail_put(t.workspace_id, 'team_task', 'task:' || gen_random_uuid(), addr, null, null, null, null, null,
      jsonb_build_object('project_id', p.id, 'project', p.name, 'by', (select u.email::text from auth.users u where u.id = auth.uid()), 'count', 1, 'tasks', jsonb_build_array(one)), now(), '5 minutes');
  end if;
exception when others then raise warning 'task email: %', sqlerrm;
end $$;

-- History, subtasks that follow, and who hears about it.
create function public.task_after() returns trigger language plpgsql security definer set search_path = '' as $$
declare who uuid; f text; o jsonb; n jsonb;
begin
  if tg_op = 'INSERT' then
    if new.project_id is not null then insert into public.task_events (workspace_id, task_id, actor_id, field) values (new.workspace_id, new.id, auth.uid(), 'created'); end if;
  else
    if new.project_id is distinct from old.project_id then update public.tasks c set project_id = new.project_id where c.parent_id = new.id; end if;
    if new.project_id is not null then
      o := to_jsonb(old); n := to_jsonb(new);
      foreach f in array array['title', 'description', 'priority', 'assignees', 'labels', 'start_on', 'due_at', 'estimate'] loop
        if o -> f is distinct from n -> f then
          insert into public.task_events (workspace_id, task_id, actor_id, field, was, now)
            values (new.workspace_id, new.id, auth.uid(), f, case when f <> 'description' then o -> f end, case when f <> 'description' then n -> f end);
        end if;
      end loop;
      if new.project_id is distinct from old.project_id then
        insert into public.task_events (workspace_id, task_id, actor_id, field, now) values (new.workspace_id, new.id, auth.uid(), 'project', (select to_jsonb(p.name) from public.projects p where p.id = new.project_id));
      elsif new.state_id <> old.state_id then
        insert into public.task_events (workspace_id, task_id, actor_id, field, was, now)
          values (new.workspace_id, new.id, auth.uid(), 'state', (select to_jsonb(s.name) from public.project_states s where s.id = old.state_id), (select to_jsonb(s.name) from public.project_states s where s.id = new.state_id));
      end if;
    end if;
  end if;
  foreach who in array new.assignees loop
    if tg_op = 'INSERT' or not who = any (old.assignees) then perform public.task_assigned_mail(new, who); end if;
  end loop;
  return null;
end $$;
create trigger after_ after insert or update on public.tasks for each row execute function public.task_after();

create function public.guard_comment() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; p public.projects;
begin
  if tg_op = 'UPDATE' and new.body is distinct from old.body then new.edited_at := now(); end if;
  select * into t from public.tasks x where x.id = new.task_id;
  select * into p from public.projects x where x.id = t.project_id;
  -- Someone who can't open the task can't be told about it.
  new.mentions := array(select distinct a from unnest(new.mentions) a where public.on_team(new.workspace_id, a) and (p.id is null or public.project_sees(p, a)));
  return new;
end $$;
create trigger guard before insert or update on public.task_comments for each row execute function public.guard_comment();

create function public.comment_mail() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; p public.projects; who uuid;
begin
  select * into t from public.tasks x where x.id = new.task_id;
  select * into p from public.projects x where x.id = t.project_id;
  foreach who in array new.mentions loop
    continue when who = auth.uid() or (tg_op = 'UPDATE' and who = any (old.mentions)) or exists (select 1 from public.task_mail m where m.workspace_id = new.workspace_id and m.user_id = who and not m.mentioned);
    perform public.mail_put(new.workspace_id, 'team_mention', 'mention:' || new.id || ':' || who, (select u.email::text from auth.users u where u.id = who), null, null, null, null, null,
      jsonb_build_object('id', t.id, 'name', p.key || '-' || t.number, 'title', t.title, 'project', p.name, 'by', (select u.email::text from auth.users u where u.id = auth.uid()), 'text', left(new.body, 600)));
  end loop;
  return null;
exception when others then raise warning 'mention email: %', sqlerrm; return null;
end $$;
create trigger mail after insert or update of mentions on public.task_comments for each row execute function public.comment_mail();

-- Files on tasks share the agency's 300 MB with its other files.
create function public.guard_task_file() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('files:' || new.workspace_id::text, 0));
  if (select coalesce(sum(x.size), 0) from public.task_files x where x.workspace_id = new.workspace_id) + (select coalesce(sum(x.size), 0) from public.files x where x.workspace_id = new.workspace_id)
    + (select coalesce(sum(x.size), 0) from public.form_files x where x.workspace_id = new.workspace_id) + length(new.data) / 4 * 3 > 300000000 then raise exception 'File storage is full'; end if;
  return new;
end $$;
create trigger guard before insert on public.task_files for each row execute function public.guard_task_file();

-- What the app calls --------------------------------------------------------------------------------------------------

-- Whoever makes a project leads it.
create function public.project_create(p_ws uuid, p_name text, p_company uuid default null, p_private boolean default false) returns uuid language plpgsql security definer set search_path = '' as $$
declare pid uuid; words text[]; base text; k text; n int := 1;
begin
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'A name is needed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('projects:' || p_ws::text, 0));
  -- "Website rebuild" is WR, "Website" is WEB.
  words := regexp_split_to_array(btrim(regexp_replace(upper(p_name), '[^A-Z0-9]+', ' ', 'g')), ' +');
  base := case when cardinality(words) > 1 then left(array_to_string(array(select left(w, 1) from unnest(words) w), ''), 4) else left(words[1], 3) end;
  if base !~ '^[A-Z][A-Z0-9]+$' then base := 'PRJ'; end if;
  k := base;
  while exists (select 1 from public.projects x where x.workspace_id = p_ws and x.key = k) loop n := n + 1; k := base || n; end loop;
  insert into public.projects (workspace_id, name, key, company_id, lead_id, private, color)
    values (p_ws, btrim(p_name), k, p_company, auth.uid(), p_private, (array['sky', 'violet', 'green', 'amber', 'pink', 'turquoise'])[1 + (select count(*) from public.projects x where x.workspace_id = p_ws)::int % 6]) returning id into pid;
  insert into public.project_members (project_id, workspace_id, user_id) values (pid, p_ws, auth.uid());
  insert into public.project_states (project_id, name, kind, position) values
    (pid, 'Backlog', 'backlog', 0), (pid, 'To do', 'todo', 1), (pid, 'In progress', 'doing', 2), (pid, 'Review', 'doing', 3), (pid, 'Done', 'done', 4);
  return pid;
end $$;

-- All the columns at once: [{id, name, kind}] in order. One without an id is new. The tasks of one that's gone move to the first of the
-- same kind, else to the first that's equally open or done.
create function public.project_states_save(p_project uuid, p_states jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare s record; keep uuid[] := '{}'; sid uuid; gone public.project_states;
begin
  if not public.can_manage_project(p_project) then raise exception 'Only the project lead and admins can change this'; end if;
  perform 1 from public.projects p where p.id = p_project for update;
  if jsonb_typeof(p_states) <> 'array' or jsonb_array_length(p_states) not between 2 and 20 then raise exception 'A project has 2 to 20 columns'; end if;
  if not exists (select 1 from jsonb_array_elements(p_states) x where x ->> 'kind' in ('backlog', 'todo', 'doing')) then raise exception 'Keep a column for open tasks'; end if;
  if not exists (select 1 from jsonb_array_elements(p_states) x where x ->> 'kind' = 'done') then raise exception 'Keep a column for done tasks'; end if;
  if (select count(distinct lower(btrim(x ->> 'name'))) from jsonb_array_elements(p_states) x) < jsonb_array_length(p_states) then raise exception 'Give each column its own name'; end if;
  for s in select x.value v, x.ordinality::int i from jsonb_array_elements(p_states) with ordinality x loop
    if s.v ->> 'id' is null then
      insert into public.project_states (project_id, name, kind, position) values (p_project, btrim(s.v ->> 'name'), s.v ->> 'kind', s.i) returning id into sid;
    else
      update public.project_states x set name = btrim(s.v ->> 'name'), kind = s.v ->> 'kind', position = s.i where x.id = (s.v ->> 'id')::uuid and x.project_id = p_project returning x.id into sid;
      if sid is null then raise exception 'Column not found'; end if;
    end if;
    keep := keep || sid;
  end loop;
  for gone in select * from public.project_states x where x.project_id = p_project and not x.id = any (keep) loop
    select x.id into sid from public.project_states x where x.id = any (keep)
      order by x.kind = gone.kind desc, (x.kind in ('done', 'cancelled')) = (gone.kind in ('done', 'cancelled')) desc, x.position limit 1;
    update public.tasks t set state_id = sid, board_position = null where t.state_id = gone.id;
    delete from public.project_states x where x.id = gone.id;
  end loop;
  -- A column that changed kind takes its tasks along.
  update public.tasks t set done_at = case when x.kind in ('done', 'cancelled') then now() end from public.project_states x
    where t.project_id = p_project and x.id = t.state_id and (x.kind in ('done', 'cancelled')) <> (t.done_at is not null);
end $$;

-- How far each project is. Subtasks and cancelled tasks don't count.
create function public.project_progress(p_ws uuid, p_today date default current_date) returns table (project_id uuid, total int, done int, late int) language sql stable set search_path = '' as $$
  select t.project_id, count(*)::int, count(t.done_at)::int, count(*) filter (where t.done_at is null and t.due_at < p_today)::int
    from public.tasks t join public.project_states s on s.id = t.state_id
    where t.workspace_id = p_ws and t.project_id is not null and t.parent_id is null and s.kind <> 'cancelled' group by t.project_id;
$$;

create or replace function public.record_table(p_type text) returns text language sql immutable set search_path = '' as $$
  select case p_type when 'company' then 'companies' when 'person' then 'contacts' when 'deal' then 'deals' when 'project' then 'projects' when 'task' then 'tasks' end;
$$;

-- As in db/001_crm.sql, with projects and tasks.
create or replace function public.set_cell(p_type text, p_id uuid, p_key text, p_value jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  t text := public.record_table(p_type);
  cast_to text;
  old jsonb;
  ws uuid;
  v text := nullif(btrim(p_value #>> '{}'), '');
begin
  if t is null then raise exception 'Unknown record type'; end if;
  cast_to := case p_type
    when 'company' then case p_key when 'name' then 'text' when 'domain' then 'text' when 'status' then 'text' when 'owner_id' then 'uuid' end
    when 'person' then case p_key when 'name' then 'text' when 'email' then 'text' when 'phone' then 'text' when 'title' then 'text' when 'company_id' then 'uuid' when 'owner_id' then 'uuid' end
    when 'deal' then case p_key when 'name' then 'text' when 'stage' then 'text' when 'amount' then 'numeric' when 'monthly' then 'numeric' when 'probability' then 'int' when 'close_date' then 'date' when 'next_step' then 'text' when 'company_id' then 'uuid' when 'contact_id' then 'uuid' when 'owner_id' then 'uuid' end
    when 'project' then case p_key when 'name' then 'text' when 'key' then 'text' when 'description' then 'text' when 'color' then 'text' when 'status' then 'text' when 'private' then 'boolean' when 'start_on' then 'date' when 'due_on' then 'date' when 'archived_at' then 'timestamptz' when 'company_id' then 'uuid' when 'lead_id' then 'uuid' end
    when 'task' then case p_key when 'title' then 'text' when 'description' then 'text' when 'priority' then 'text' when 'start_on' then 'date' when 'due_at' then 'date' when 'done_at' then 'timestamptz' when 'estimate' then 'numeric' when 'state_id' then 'uuid' when 'parent_id' then 'uuid' when 'project_id' then 'uuid' when 'assignees' then 'uuid[]' when 'labels' then 'text[]' end
  end;
  execute format('select to_jsonb(r), r.workspace_id from public.%I r where r.id = $1 for update', t) into old, ws using p_id;
  if ws is null then raise exception 'Record not found'; end if;
  if cast_to is not null then
    if p_key = 'description' and v is null then v := ''; end if;
    if cast_to in ('uuid[]', 'text[]') then v := array(select jsonb_array_elements_text(case when jsonb_typeof(p_value) = 'array' then p_value else '[]' end))::text; end if;
    if p_key in ('name', 'title') and v is null then raise exception 'A name is needed'; end if;
    execute format('update public.%I set %I = $1::%s where id = $2', t, p_key, cast_to) using v, p_id;
    return old -> p_key;
  end if;
  if not exists (select 1 from public.attributes a where a.workspace_id = ws and a.object = p_type and a.key = p_key) then raise exception 'Unknown field'; end if;
  if p_value is null or p_value = 'null'::jsonb or p_value = '""'::jsonb then
    execute format('update public.%I set fields = fields - $1 where id = $2', t) using p_key, p_id;
  else
    execute format('update public.%I set fields = fields || jsonb_build_object($1, $2) where id = $3', t) using p_key, p_value, p_id;
  end if;
  return old -> 'fields' -> p_key;
end $$;
create or replace function public.record_new(p_ws uuid, p_type text, p_values jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  t text := public.record_table(p_type);
  new_id uuid;
  k text;
  v jsonb := coalesce(p_values, '{}');
  cid uuid := nullif(v ->> 'company_id', '')::uuid;
  pid uuid;
  label text := coalesce(nullif(btrim(v ->> 'name'), ''), nullif(btrim(v ->> 'domain'), ''), nullif(btrim(v ->> 'email'), ''));
begin
  if t is null or p_type not in ('company', 'person', 'deal') then raise exception 'Unknown record type'; end if;
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if label is null then raise exception 'A name is needed'; end if;
  if p_type <> 'company' and cid is null and nullif(btrim(v ->> 'company'), '') is not null then
    select c.id into cid from public.companies c where c.workspace_id = p_ws and lower(c.name) = lower(btrim(v ->> 'company')) order by c.created_at limit 1;
    if cid is null then insert into public.companies (workspace_id, name) values (p_ws, btrim(v ->> 'company')) returning companies.id into cid; end if;
  end if;
  if p_type = 'company' then
    insert into public.companies (workspace_id, name) values (p_ws, label) returning companies.id into new_id;
  elsif p_type = 'person' then
    insert into public.contacts (workspace_id, name, company_id) values (p_ws, label, cid) returning contacts.id into new_id;
  else
    pid := coalesce(nullif(v ->> 'pipeline_id', '')::uuid, public.ensure_default_pipeline(p_ws));
    insert into public.deals (workspace_id, name, company_id, pipeline_id, stage)
      values (p_ws, label, cid, pid, coalesce(nullif(v ->> 'stage', ''), (select s.key from public.pipeline_stages s where s.pipeline_id = pid order by s.position limit 1))) returning deals.id into new_id;
  end if;
  for k in select x from jsonb_object_keys(v) x where x not in ('name', 'company', 'company_id', 'pipeline_id', 'stage') loop
    perform public.set_cell(p_type, new_id, k, v -> k);
  end loop;
  return jsonb_build_object('id', new_id);
end $$;

revoke execute on function public.project_sees(public.projects, uuid), public.can_project(uuid), public.can_manage_project(uuid), public.guard_project(), public.project_closed(), public.task_people_left(), public.project_state(uuid, text[]), public.guard_task(),
  public.task_assigned_mail(public.tasks, uuid), public.task_after(), public.guard_comment(), public.comment_mail(), public.guard_task_file(), public.project_create(uuid, text, uuid, boolean), public.project_states_save(uuid, jsonb), public.project_progress(uuid, date) from public, anon, authenticated;
grant execute on function public.can_project(uuid), public.can_manage_project(uuid), public.project_create(uuid, text, uuid, boolean), public.project_states_save(uuid, jsonb), public.project_progress(uuid, date) to authenticated, service_role;
