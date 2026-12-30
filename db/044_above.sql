-- Above projects (docs/logic.md, section 43): an agency's own stages, priority and labels for projects, goals, releases, and teams
-- with their own work, views and pages.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure);
begin
  if position(p_from in was) = 0 then raise exception '% has changed: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

-- Which of these an agency uses. Without them, nothing of it shows.
alter table public.workspaces add column above text[] not null default '{}' check (above <@ array['goals', 'releases', 'teams']);
grant update (above) on public.workspaces to authenticated;

-- Stages, priority and labels of projects -----------------------------------------------------------------------------

-- Without rows, projects have the four statuses themselves.
create table public.project_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('planned', 'active', 'hold', 'done')),
  position int not null default 0,
  unique (workspace_id, id)
);
create table public.project_labels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  color text not null default 'sky' check (color in ('gray', 'brand', 'violet', 'green', 'amber', 'red', 'turquoise', 'sky', 'pink', 'yellow')),
  position int not null default 0,
  unique (workspace_id, id)
);
create unique index project_labels_name on public.project_labels (workspace_id, lower(name));
alter table public.projects
  add column stage_id uuid,
  add column priority text not null default 'none' check (priority in ('none', 'low', 'medium', 'high', 'urgent')),
  add column labels text[] not null default '{}' check (cardinality(labels) <= 20),
  add constraint projects_stage_fkey foreign key (workspace_id, stage_id) references public.project_stages (workspace_id, id) on delete set null (stage_id);
create index projects_stage on public.projects (stage_id) where stage_id is not null;

-- The status is the type of the stage. Whichever of the two someone changes, the other follows.
create function public.project_above() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text; one text; name_ text; names text[] := '{}'; n int;
begin
  -- One made while the stages are being saved waits for them.
  if tg_op = 'INSERT' then perform pg_advisory_xact_lock_shared(hashtextextended('stages:' || new.workspace_id::text, 0)); end if;
  select s.kind into k from public.project_stages s where s.id = new.stage_id and s.workspace_id = new.workspace_id;
  if new.stage_id is not null and k is null then raise exception 'Stage not found'; end if;
  if k is not null and (tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id) then new.status := k;
  elsif k is distinct from new.status then
    new.stage_id := (select s.id from public.project_stages s where s.workspace_id = new.workspace_id and s.kind = new.status order by s.position limit 1);
  end if;
  if tg_op = 'INSERT' or new.labels is distinct from old.labels then
    for one in select btrim(l) from unnest(new.labels) with ordinality x (l, i) where btrim(l) <> '' order by i loop
      select l.name into name_ from public.project_labels l where l.workspace_id = new.workspace_id and lower(l.name) = lower(one);
      if name_ is null then
        select count(*) into n from public.project_labels l where l.workspace_id = new.workspace_id;
        if n >= 200 then raise exception 'An agency can have 200 project labels'; end if;
        if length(one) > 40 then raise exception 'A label has 40 letters at most'; end if;
        insert into public.project_labels as l (workspace_id, name, color, position) values (new.workspace_id, one, (array['sky', 'violet', 'green', 'amber', 'pink', 'turquoise', 'yellow', 'red'])[1 + n % 8], n + 1)
          on conflict (workspace_id, lower(name)) do update set name = l.name returning l.name into name_;
      end if;
      if not name_ = any (names) then names := names || name_; end if;
    end loop;
    new.labels := names;
  end if;
  return new;
end $$;
-- After "guard", so nobody makes a label on a project they can't change.
create trigger place_above before insert or update on public.projects for each row execute function public.project_above();

create function public.project_stages_save(p_ws uuid, p_stages jsonb, p_was uuid[] default '{}') returns void language plpgsql security definer set search_path = '' as $$
declare s record; keep uuid[] := '{}'; sid uuid; gone public.project_stages;
begin
  if not public.is_admin(p_ws) then raise exception 'Only owners and admins can change this'; end if;
  perform pg_advisory_xact_lock(hashtextextended('stages:' || p_ws::text, 0));
  -- Not "for update", which would also hold up everything that's only added to this agency.
  perform 1 from public.workspaces w where w.id = p_ws for no key update;
  if exists (select 1 from public.project_stages x where x.workspace_id = p_ws and not x.id = any (p_was)) then raise exception 'Someone changed the stages since you opened this. Open the settings again'; end if;
  if jsonb_typeof(p_stages) is distinct from 'array' then raise exception 'These stages can''t be saved'; end if;
  -- None is back to the four statuses.
  if p_stages = '[]' then delete from public.project_stages x where x.workspace_id = p_ws; return; end if;
  if jsonb_array_length(p_stages) not between 2 and 20 then raise exception 'Projects have 2 to 20 stages'; end if;
  if not exists (select 1 from jsonb_array_elements(p_stages) x where x ->> 'kind' = 'active') then raise exception 'Keep a stage for active projects'; end if;
  if not exists (select 1 from jsonb_array_elements(p_stages) x where x ->> 'kind' = 'done') then raise exception 'Keep a stage for completed projects'; end if;
  if exists (select 1 from jsonb_array_elements(p_stages) x where btrim(coalesce(x ->> 'name', '')) = '') then raise exception 'Every stage needs a name'; end if;
  if (select count(distinct lower(btrim(x ->> 'name'))) from jsonb_array_elements(p_stages) x) < jsonb_array_length(p_stages) then raise exception 'Give each stage its own name'; end if;
  for s in select x.value v, x.ordinality::int i from jsonb_array_elements(p_stages) with ordinality x loop
    sid := null;
    if s.v ->> 'id' is null then insert into public.project_stages (workspace_id, name, kind, position) values (p_ws, btrim(s.v ->> 'name'), s.v ->> 'kind', s.i) returning id into sid;
    else
      update public.project_stages x set name = btrim(s.v ->> 'name'), kind = s.v ->> 'kind', position = s.i where x.id = (s.v ->> 'id')::uuid and x.workspace_id = p_ws returning x.id into sid;
      if sid is null then raise exception 'Someone changed the stages since you opened this. Open the settings again'; end if;
    end if;
    keep := keep || sid;
  end loop;
  -- A stage that changed type takes its projects along.
  update public.projects p set status = x.kind from public.project_stages x where p.workspace_id = p_ws and x.id = p.stage_id and x.id = any (keep) and x.kind <> p.status;
  for gone in select * from public.project_stages x where x.workspace_id = p_ws and not x.id = any (keep) loop
    select x.id into sid from public.project_stages x where x.id = any (keep) order by x.kind = gone.kind desc, (x.kind = 'done') = (gone.kind = 'done') desc, x.kind = 'active' desc, x.position limit 1;
    update public.projects p set stage_id = sid where p.stage_id = gone.id;
    delete from public.project_stages x where x.id = gone.id;
  end loop;
  -- The first time, and for a type that had no stage until now.
  update public.projects p set stage_id = null where p.workspace_id = p_ws and p.stage_id is null and exists (select 1 from public.project_stages x where x.workspace_id = p_ws and x.kind = p.status);
end $$;

create function public.project_label_save(p_ws uuid, p_name text, p_color text default null, p_id uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare l public.project_labels; made uuid; n int;
begin
  if not public.is_admin(p_ws) then raise exception 'Only owners and admins can change this'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'A label has 1 to 40 letters'; end if;
  perform 1 from public.workspaces w where w.id = p_ws for no key update;
  if exists (select 1 from public.project_labels x where x.workspace_id = p_ws and lower(x.name) = lower(btrim(p_name)) and x.id is distinct from p_id) then raise exception 'This name is already used'; end if;
  select count(*) into n from public.project_labels x where x.workspace_id = p_ws;
  if p_id is null then
    if n >= 200 then raise exception 'An agency can have 200 project labels'; end if;
    insert into public.project_labels (workspace_id, name, color, position) values (p_ws, btrim(p_name), coalesce(p_color, (array['sky', 'violet', 'green', 'amber', 'pink', 'turquoise', 'yellow', 'red'])[1 + n % 8]), n + 1) returning id into made;
    return made;
  end if;
  select * into l from public.project_labels x where x.id = p_id and x.workspace_id = p_ws for update;
  if l.id is null then raise exception 'Label not found'; end if;
  update public.project_labels x set name = btrim(p_name), color = coalesce(p_color, x.color) where x.id = p_id;
  if l.name <> btrim(p_name) then update public.projects p set labels = array_replace(p.labels, l.name, btrim(p_name)) where p.workspace_id = p_ws and l.name = any (p.labels); end if;
  return p_id;
end $$;
create function public.project_label_remove(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare l public.project_labels;
begin
  select * into l from public.project_labels x where x.id = p_id;
  if l.id is null or not public.is_admin(l.workspace_id) then raise exception 'Only owners and admins can change this'; end if;
  update public.projects p set labels = array_remove(p.labels, l.name) where p.workspace_id = l.workspace_id and l.name = any (p.labels);
  delete from public.project_labels x where x.id = p_id;
end $$;

-- Teams ---------------------------------------------------------------------------------------------------------------

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  about text not null default '' check (length(about) <= 2000),
  color text not null default 'sky' check (color in ('gray', 'brand', 'violet', 'green', 'amber', 'red', 'turquoise', 'sky', 'pink', 'yellow')),
  lead_id uuid,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id) references public.workspace_members (workspace_id, user_id) on delete set null (lead_id)
);
create unique index teams_name on public.teams (workspace_id, lower(btrim(name)));
create table public.team_members (
  team_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id),
  foreign key (workspace_id, team_id) references public.teams (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index team_members_user on public.team_members (user_id, team_id);
create index team_members_ws on public.team_members (workspace_id, user_id);
create table public.team_projects (
  team_id uuid not null,
  project_id uuid not null,
  workspace_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (team_id, project_id),
  foreign key (workspace_id, team_id) references public.teams (workspace_id, id) on delete cascade,
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index team_projects_project on public.team_projects (project_id);

create function public.in_team(p_team uuid, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members x where x.team_id = p_team and x.user_id = who);
$$;
-- What's only for a team: its members, owners and admins.
create function public.can_team(p_team uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teams t where t.id = p_team and (public.is_admin(t.workspace_id) or public.is_member(t.workspace_id) and public.in_team(t.id, auth.uid())));
$$;
create function public.leads_team(p_team uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teams t where t.id = p_team and public.is_member(t.workspace_id) and (public.is_admin(t.workspace_id) or t.lead_id = auth.uid()));
$$;

-- Someone in a team sees the projects linked to it, private ones too.
select public.patch_function('public.project_sees(public.projects, uuid)', $a$exists (select 1 from public.project_members x where x.project_id = p.id and x.user_id = who)$a$,
  $b$exists (select 1 from public.project_members x where x.project_id = p.id and x.user_id = who)
      or exists (select 1 from public.team_projects l join public.team_members x on x.team_id = l.team_id where l.project_id = p.id and x.user_id = who)$b$);

create function public.guard_team() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  new.name := btrim(new.name);
  if exists (select 1 from public.teams x where x.workspace_id = new.workspace_id and x.id <> new.id and lower(x.name) = lower(new.name)) then raise exception 'This name is already used'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.teams x where x.workspace_id = new.workspace_id) >= 100 then raise exception 'An agency can have 100 teams'; end if;
  if new.lead_id is not null and not public.on_team(new.workspace_id, new.lead_id) then raise exception 'Pick someone on your team'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.teams for each row execute function public.guard_team();
-- Whoever leads a team is in it.
create function public.team_lead_in() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.lead_id is not null then insert into public.team_members (team_id, workspace_id, user_id) values (new.id, new.workspace_id, new.lead_id) on conflict do nothing; end if;
  return null;
end $$;
create trigger lead_in after insert or update of lead_id on public.teams for each row execute function public.team_lead_in();

-- Whoever lost a private project along with a team is taken off its tasks, and doesn't lead the team anymore.
create function public.team_left() returns trigger language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if tg_table_name = 'team_members' then update public.teams t set lead_id = null where t.id = old.team_id and t.lead_id = old.user_id; end if;
  for p in select x.* from public.projects x where x.private and (case when tg_table_name = 'team_projects' then x.id = (to_jsonb(old) ->> 'project_id')::uuid else x.id in (select l.project_id from public.team_projects l where l.team_id = old.team_id) end) loop
    update public.tasks t set assignees = array(select a from unnest(t.assignees) with ordinality y (a, n) where public.project_sees(p, a) order by n)
      where t.project_id = p.id and exists (select 1 from unnest(t.assignees) a where not public.project_sees(p, a));
    update public.projects x set default_assignee = null where x.id = p.id and x.default_assignee is not null and not public.project_sees(p, x.default_assignee);
  end loop;
  -- Their own private pages go along with them, or nobody could open those anymore.
  if tg_table_name = 'team_members' then
    update public.pages g set collection_id = null where g.root_id in (select r.id from public.pages r join public.page_collections c on c.id = r.collection_id where c.team_id = old.team_id and r.private and r.owner_id = old.user_id and not public.collection_sees(c.id, old.user_id));
  end if;
  return null;
end $$;
-- A project that becomes private keeps the people of its tasks, but whoever is there through a team isn't made a member of their own.
select public.patch_function('public.project_closed()', $a$and public.on_team(new.workspace_id, a)$a$, $b$and public.on_team(new.workspace_id, a)
      and not exists (select 1 from public.team_projects l join public.team_members x on x.team_id = l.team_id where l.project_id = new.id and x.user_id = a)$b$);
create trigger left_ after delete on public.team_members for each row execute function public.team_left();
create trigger left_ after delete on public.team_projects for each row execute function public.team_left();

-- A team's pages are a collection of the wiki that only the team opens.
alter table public.page_collections add column team_id uuid, add constraint page_collections_team unique (team_id),
  add constraint page_collections_team_fkey foreign key (workspace_id, team_id) references public.teams (workspace_id, id) on delete cascade;
create function public.collection_sees(p_collection uuid, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_collection is null or exists (select 1 from public.page_collections c where c.id = p_collection
    and (c.team_id is null or public.in_team(c.team_id, who) or exists (select 1 from public.workspace_members m where m.workspace_id = c.workspace_id and m.user_id = who and m.role in ('owner', 'admin'))));
$$;
select public.patch_function('public.page_sees(public.pages, uuid)', $a$where r.id = p.root_id and$a$, $b$where r.id = p.root_id and (r.collection_id is null or public.collection_sees(r.collection_id, who)) and$b$);
select public.patch_function('public.can_page(uuid, text)', $a$or r.project_id is not null and public.can_manage_project(r.project_id))$a$, $b$or r.project_id is not null and public.can_manage_project(r.project_id)
        or exists (select 1 from public.page_collections c where c.id = r.collection_id and c.team_id is not null and public.leads_team(c.team_id)))$b$);
select public.patch_function('public.page_add(uuid, uuid, uuid, uuid, text, uuid, boolean, boolean)', $a$c.id = p_collection and c.workspace_id = p_ws)$a$, $b$c.id = p_collection and c.workspace_id = p_ws and public.collection_sees(c.id, auth.uid()))$b$);
-- A copy of a team's page is the team's too, or private.
select public.patch_function('public.page_add(uuid, uuid, uuid, uuid, text, uuid, boolean, boolean)', $a$auth.uid())) or ($a$, $b$auth.uid())) or (src.collection_id is distinct from p_collection and exists (select 1 from public.page_collections c where c.id = src.collection_id and c.team_id is not null)) or ($b$);
select public.patch_function('public.page_move(uuid, uuid, uuid, uuid, double precision)', $a$c.id = p_collection and c.workspace_id = p.workspace_id)$a$, $b$c.id = p_collection and c.workspace_id = p.workspace_id and public.collection_sees(c.id, auth.uid()))$b$);
select public.patch_function('public.page_trash_list(uuid)', $a$coalesce(x.name, 'Wiki')$a$, $b$coalesce(x.name, (select t.name from public.page_collections c join public.teams t on t.id = c.team_id where c.id = p.collection_id), 'Wiki')$b$);
select public.patch_function('public.search_all(uuid, text, int)', $a$coalesce(p.name, 'Wiki')$a$, $b$coalesce(p.name, (select t.name from public.page_collections c join public.teams t on t.id = c.team_id where c.id = g.collection_id), 'Wiki')$b$);
drop policy "the team" on public.page_collections;
drop policy "its maker or an admin edits" on public.page_collections;
drop policy "its maker or an admin deletes" on public.page_collections;
create policy "the team" on public.page_collections for select to authenticated using (public.is_member(workspace_id) and (team_id is null or public.can_team(team_id)));
create policy "its maker or an admin edits" on public.page_collections for update to authenticated using (team_id is null and public.is_member(workspace_id) and (created_by = auth.uid() or public.is_admin(workspace_id))) with check (public.is_member(workspace_id));
create policy "its maker or an admin deletes" on public.page_collections for delete to authenticated using (team_id is null and public.is_member(workspace_id) and (created_by = auth.uid() or public.is_admin(workspace_id)));
grant select (team_id) on public.page_collections to authenticated;
-- Its own place for pages comes with the team, and keeps its name.
create function public.team_pages() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then insert into public.page_collections (workspace_id, name, team_id, created_by) values (new.workspace_id, new.name, new.id, null);
  else update public.page_collections c set name = new.name where c.team_id = new.id; end if;
  return null;
end $$;
create trigger pages after insert or update of name on public.teams for each row execute function public.team_pages();
create function public.team_goes() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then return old; end if;
  -- A page that's being added right now is waited for.
  perform 1 from public.page_collections c where c.team_id = old.id for update;
  if exists (select 1 from public.pages p join public.page_collections c on c.id = p.collection_id where c.team_id = old.id and p.trashed_at is null) then raise exception 'Move or delete the pages of this team first, archived ones too'; end if;
  -- What's still in the trash never comes back for everyone.
  delete from public.pages p using public.page_collections c where c.id = p.collection_id and c.team_id = old.id;
  return old;
end $$;
create trigger goes before delete on public.teams for each row execute function public.team_goes();

-- Views of a team.
alter table public.views add column team_id uuid references public.teams (id) on delete cascade,
  drop constraint views_object_check, add constraint views_object_check check (object in ('report_tasks', 'report_workload', 'time', 'report_time', 'all_task', 'project', 'task', 'my_task', 'team_task', 'goal', 'release', 'report_revenue', 'report_quotes', 'report_forecast', 'report_unpaid', 'report_clients',
    'delivery', 'move', 'book', 'increase', 'company', 'person', 'deal', 'quote', 'payment', 'invoice', 'scheduled', 'proposal', 'contract', 'proposal_template', 'contract_template', 'form', 'form_submission', 'form_template')),
  add constraint views_team check ((team_id is not null) = (object = 'team_task'));
create index views_team on public.views (team_id) where team_id is not null;
create policy "a team's views" on public.views as restrictive for all to authenticated using (team_id is null or public.can_team(team_id)) with check (team_id is null or public.can_team(team_id) and exists (select 1 from public.teams t where t.id = team_id and t.workspace_id = views.workspace_id));

-- Goals ---------------------------------------------------------------------------------------------------------------

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  doc jsonb,
  body text not null default '',
  state text not null default 'planned' check (state in ('idea', 'planned', 'active', 'reached', 'dropped')),
  lead_id uuid,
  start_on date check (start_on between '2000-01-01' and '2200-01-01'),
  due_on date check (due_on between '2000-01-01' and '2200-01-01'),
  closed_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id) references public.workspace_members (workspace_id, user_id) on delete set null (lead_id)
);
create table public.goal_projects (
  goal_id uuid not null,
  project_id uuid not null,
  workspace_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (goal_id, project_id),
  foreign key (workspace_id, goal_id) references public.goals (workspace_id, id) on delete cascade,
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create index goal_projects_project on public.goal_projects (project_id);
create table public.goal_tasks (
  goal_id uuid not null,
  task_id uuid not null,
  workspace_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (goal_id, task_id),
  foreign key (workspace_id, goal_id) references public.goals (workspace_id, id) on delete cascade,
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);
create index goal_tasks_task on public.goal_tasks (task_id);

-- Releases ------------------------------------------------------------------------------------------------------------

create table public.releases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  about text not null default '' check (length(about) <= 4000),
  -- What it brings, for whoever reads it afterwards.
  notes jsonb,
  notes_text text not null default '',
  state text not null default 'open' check (state in ('open', 'out', 'dropped')),
  lead_id uuid,
  due_on date check (due_on between '2000-01-01' and '2200-01-01'),
  out_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id) references public.workspace_members (workspace_id, user_id) on delete set null (lead_id)
);
create unique index releases_name on public.releases (workspace_id, lower(btrim(name)));
alter table public.tasks add column release_id uuid,
  add constraint tasks_release_fkey foreign key (workspace_id, release_id) references public.releases (workspace_id, id) on delete set null (release_id);
create index tasks_release on public.tasks (release_id) where release_id is not null;

create function public.can_goal(p_goal uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.goals g where g.id = p_goal and public.is_member(g.workspace_id) and (public.is_admin(g.workspace_id) or auth.uid() in (g.created_by, g.lead_id)));
$$;
create function public.can_release(p_release uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.releases r where r.id = p_release and public.is_member(r.workspace_id) and (public.is_admin(r.workspace_id) or auth.uid() in (r.created_by, r.lead_id)));
$$;

create function public.guard_goal() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.goals x where x.workspace_id = new.workspace_id) >= 2000 then raise exception 'An agency can have 2,000 goals'; end if;
  new.name := btrim(new.name);
  if tg_op = 'INSERT' or new.doc is distinct from old.doc then
    new.doc := case when new.doc is not null then public.rich_ready(public.rich_drop(new.doc)) end;
    new.body := coalesce(public.rich_text(new.doc), '');
  end if;
  if new.lead_id is not null and not public.on_team(new.workspace_id, new.lead_id) then raise exception 'Pick someone on your team'; end if;
  if new.due_on < new.start_on then raise exception 'The due date is before the start date'; end if;
  new.closed_at := case when new.state in ('reached', 'dropped') then coalesce(case when tg_op = 'UPDATE' and old.state in ('reached', 'dropped') then old.closed_at end, now()) end;
  return new;
end $$;
create trigger guard before insert or update on public.goals for each row execute function public.guard_goal();
create function public.guard_release() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.releases x where x.workspace_id = new.workspace_id) >= 2000 then raise exception 'An agency can have 2,000 releases'; end if;
  new.name := btrim(new.name);
  if exists (select 1 from public.releases x where x.workspace_id = new.workspace_id and x.id <> new.id and lower(x.name) = lower(new.name)) then raise exception 'This name is already used'; end if;
  if tg_op = 'INSERT' or new.notes is distinct from old.notes then
    new.notes := case when new.notes is not null then public.rich_ready(public.rich_drop(new.notes)) end;
    new.notes_text := coalesce(public.rich_text(new.notes), '');
  end if;
  if new.lead_id is not null and not public.on_team(new.workspace_id, new.lead_id) then raise exception 'Pick someone on your team'; end if;
  new.out_at := case when new.state = 'out' then coalesce(case when tg_op = 'UPDATE' and old.state = 'out' then old.out_at end, now()) end;
  return new;
end $$;
create trigger guard before insert or update on public.releases for each row execute function public.guard_release();
-- A goal takes 100 projects and 1,000 tasks.
create function public.guard_goal_link() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.goals g where g.id = new.goal_id for update;
  if tg_table_name = 'goal_projects' and (select count(*) from public.goal_projects x where x.goal_id = new.goal_id) >= 100 then raise exception 'A goal can have 100 projects'; end if;
  if tg_table_name = 'goal_tasks' and (select count(*) from public.goal_tasks x where x.goal_id = new.goal_id) >= 1000 then raise exception 'A goal can have 1,000 tasks'; end if;
  return new;
end $$;
create trigger guard before insert on public.goal_projects for each row execute function public.guard_goal_link();
create trigger guard before insert on public.goal_tasks for each row execute function public.guard_goal_link();
-- The task's history says it, and through it whoever follows the task.
create function public.goal_task_told() returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.goal_tasks := case when tg_op = 'INSERT' then new else old end; g text := (select x.name from public.goals x where x.id = r.goal_id);
begin
  if g is not null and exists (select 1 from public.tasks t where t.id = r.task_id) then
    insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (r.workspace_id, r.task_id, auth.uid(), 'goal', case when tg_op = 'DELETE' then to_jsonb(g) end, case when tg_op = 'INSERT' then to_jsonb(g) end);
  end if;
  return null;
end $$;
create trigger told after insert or delete on public.goal_tasks for each row execute function public.goal_task_told();

select public.patch_function('public.task_after()', $a$      -- Told apart from moving to another project, which takes these off by itself.$a$, $b$      if new.release_id is distinct from old.release_id then insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (new.workspace_id, new.id, auth.uid(), 'release', (select to_jsonb(r.name) from public.releases r where r.id = old.release_id), (select to_jsonb(r.name) from public.releases r where r.id = new.release_id)); end if;
      -- Told apart from moving to another project, which takes these off by itself.$b$);
select public.patch_function('public.task_event_tell()', $a$when 'estimate' then 'Changed the estimate'$a$, $b$when 'estimate' then 'Changed the estimate' when 'goal' then coalesce('Added it to the goal ' || (new.now #>> '{}'), 'Took it out of the goal ' || (new.was #>> '{}'))
    when 'release' then coalesce('Moved it to the release ' || (new.now #>> '{}'), 'Took it out of its release')$b$);
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'milestone_id' then 'uuid'$a$, $b$when 'milestone_id' then 'uuid' when 'release_id' then 'uuid'$b$);
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'status' then 'text' when 'private' then 'boolean'$a$, $b$when 'status' then 'text' when 'stage_id' then 'uuid' when 'priority' then 'text' when 'labels' then 'text[]' when 'private' then 'boolean'$b$);

-- Marks a release as out. Its open tasks go to another one, or stay.
create function public.release_out(p_release uuid, p_to uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.releases; ids uuid[];
begin
  if not public.can_release(p_release) then raise exception 'Only its maker, its lead and admins can change this release'; end if;
  if p_to is not null then
    if p_to = p_release or not exists (select 1 from public.releases x join public.releases y on y.id = p_release and y.workspace_id = x.workspace_id where x.id = p_to and x.state = 'open') then raise exception 'Pick a release that isn''t out yet'; end if;
    -- Tasks first, like everywhere else, so two people at once don't wait for each other.
    ids := array(select t.id from public.tasks t where t.release_id = p_release and t.done_at is null and t.trashed_at is null order by t.id for update);
    update public.tasks t set release_id = p_to where t.id = any (ids);
  end if;
  select * into r from public.releases x where x.id = p_release for update;
  if r.state = 'out' then raise exception 'This release is already out'; end if;
  update public.releases x set state = 'out' where x.id = p_release;
end $$;

-- How far each goal and release is, of what the person asking can open. A cancelled task doesn't count.
create function public.above_progress(p_ws uuid) returns table (kind text, id uuid, total int, done int, late int) language sql stable set search_path = '' as $$
  with g as (
      select x.goal_id, t.id, t.done_at, t.due_at from public.goal_projects x join public.tasks t on t.project_id = x.project_id and t.parent_id is null join public.project_states s on s.id = t.state_id and s.kind <> 'cancelled' where x.workspace_id = p_ws
      union select x.goal_id, t.id, t.done_at, t.due_at from public.goal_tasks x join public.tasks t on t.id = x.task_id left join public.project_states s on s.id = t.state_id where x.workspace_id = p_ws and s.kind is distinct from 'cancelled'),
    one as (select 'goal' kind, g.goal_id id, g.done_at, g.due_at from g
      union all select 'release', t.release_id, t.done_at, t.due_at from public.tasks t left join public.project_states s on s.id = t.state_id where t.workspace_id = p_ws and t.release_id is not null and s.kind is distinct from 'cancelled')
  select o.kind, o.id, count(*)::int, count(o.done_at)::int, count(*) filter (where o.done_at is null and o.due_at < public.agency_today(p_ws))::int from one o group by 1, 2;
$$;
-- How many private projects and tasks in them aren't in those numbers. Never which.
create function public.above_hidden(p_ws uuid) returns table (id uuid, projects int, tasks int) language sql stable security definer set search_path = '' as $$
  with shut as materialized (select p.id from public.projects p where p.workspace_id = p_ws and p.private and public.is_member(p_ws) and not public.project_sees(p, auth.uid()))
  select o.id, sum(o.p)::int, sum(o.t)::int from (
    select x.goal_id id, 1 p, 0 t from public.goal_projects x join shut on shut.id = x.project_id
    union all select x.goal_id, 0, 1 from public.goal_tasks x join public.tasks t on t.id = x.task_id and t.trashed_at is null join shut on shut.id = t.project_id
    union all select t.release_id, 0, 1 from public.tasks t join shut on shut.id = t.project_id where t.release_id is not null and t.trashed_at is null) o group by 1;
$$;

-- Who sees what -------------------------------------------------------------------------------------------------------

alter table public.project_stages enable row level security;
alter table public.project_labels enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_projects enable row level security;
alter table public.goals enable row level security;
alter table public.goal_projects enable row level security;
alter table public.goal_tasks enable row level security;
alter table public.releases enable row level security;

create policy "the agency" on public.project_stages for select to authenticated using (public.is_member(workspace_id));
create policy "the agency" on public.project_labels for select to authenticated using (public.is_member(workspace_id));
create policy "the agency" on public.teams for select to authenticated using (public.is_member(workspace_id));
create policy "admins add" on public.teams for insert to authenticated with check (public.is_admin(workspace_id));
create policy "its lead or an admin edits" on public.teams for update to authenticated using (public.leads_team(id)) with check (public.is_member(workspace_id));
create policy "admins delete" on public.teams for delete to authenticated using (public.is_admin(workspace_id));
create policy "the agency" on public.team_members for select to authenticated using (public.is_member(workspace_id));
create policy "its lead or an admin adds" on public.team_members for insert to authenticated with check (public.leads_team(team_id));
create policy "its lead or an admin removes" on public.team_members for delete to authenticated using (public.leads_team(team_id) or user_id = auth.uid());
create policy "who sees the project" on public.team_projects for select to authenticated using (public.can_project(project_id));
-- A private project is only opened to a team by who manages it.
create policy "who may open it" on public.team_projects for insert to authenticated with check (public.is_member(workspace_id)
  and (public.can_manage_project(project_id) or public.leads_team(team_id) and exists (select 1 from public.projects p where p.id = project_id and not p.private)));
create policy "who manages one of them" on public.team_projects for delete to authenticated using (public.can_project(project_id) and (public.can_manage_project(project_id) or public.leads_team(team_id)));
create policy "the agency" on public.goals for select to authenticated using (public.is_member(workspace_id));
create policy "the agency adds" on public.goals for insert to authenticated with check (public.is_member(workspace_id) and created_by = auth.uid());
create policy "who manages it edits" on public.goals for update to authenticated using (public.can_goal(id)) with check (public.is_member(workspace_id));
create policy "who manages it deletes" on public.goals for delete to authenticated using (public.can_goal(id));
create policy "who sees the project" on public.goal_projects for select to authenticated using (public.can_project(project_id));
create policy "who manages one of them adds" on public.goal_projects for insert to authenticated with check (public.is_member(workspace_id) and public.can_project(project_id) and (public.can_goal(goal_id) or public.can_manage_project(project_id)));
create policy "who manages one of them removes" on public.goal_projects for delete to authenticated using (public.can_project(project_id) and (public.can_goal(goal_id) or public.can_manage_project(project_id)));
create policy "who sees the task" on public.goal_tasks for all to authenticated using (public.can_task(task_id)) with check (public.can_task(task_id) and public.is_member(workspace_id));
create policy "the agency" on public.releases for select to authenticated using (public.is_member(workspace_id));
create policy "the agency adds" on public.releases for insert to authenticated with check (public.is_member(workspace_id) and created_by = auth.uid());
create policy "who manages it edits" on public.releases for update to authenticated using (public.can_release(id)) with check (public.is_member(workspace_id));
create policy "who manages it deletes" on public.releases for delete to authenticated using (public.can_release(id));

revoke all on public.project_stages, public.project_labels, public.teams, public.team_members, public.team_projects, public.goals, public.goal_projects, public.goal_tasks, public.releases from anon, authenticated;
grant select on public.project_stages, public.project_labels to authenticated;
grant select, delete, insert (workspace_id, name, about, color, lead_id), update (name, about, color, lead_id) on public.teams to authenticated;
grant select, delete, insert (team_id, workspace_id, user_id) on public.team_members to authenticated;
grant select, delete, insert (team_id, workspace_id, project_id) on public.team_projects to authenticated;
grant select, delete, insert (workspace_id, name, doc, state, lead_id, start_on, due_on), update (name, doc, state, lead_id, start_on, due_on) on public.goals to authenticated;
grant select, delete, insert (goal_id, workspace_id, project_id) on public.goal_projects to authenticated;
grant select, delete, insert (goal_id, workspace_id, task_id) on public.goal_tasks to authenticated;
grant select, delete, insert (workspace_id, name, about, notes, lead_id, due_on), update (name, about, notes, state, lead_id, due_on) on public.releases to authenticated;
grant update (stage_id, priority, labels) on public.projects to authenticated;
grant all on public.project_stages, public.project_labels, public.teams, public.team_members, public.team_projects, public.goals, public.goal_projects, public.goal_tasks, public.releases to service_role;

-- Search and favorites ------------------------------------------------------------------------------------------------

select public.patch_function('public.search_all(uuid, text, int)', $a$  return query select 'client', c.id$a$, $b$  return query select 'goal', g.id, g.name, 'Goal', case when not public.has_words(g.name, words) then public.words_near(g.body, words) end, null::uuid, g.closed_at is not null from public.goals g
    where g.workspace_id = p_ws and public.has_words(concat_ws(' ', g.name, g.body), words) order by public.has_words(g.name, words) desc, g.closed_at is not null, starts_with(lower(g.name), one) desc, g.created_at desc limit most;
  return query select 'release', r.id, r.name, 'Release', case when not public.has_words(r.name, words) then public.words_near(concat_ws(' ', r.about, r.notes_text), words) end, null::uuid, r.state <> 'open' from public.releases r
    where r.workspace_id = p_ws and public.has_words(concat_ws(' ', r.name, r.about, r.notes_text), words) order by public.has_words(r.name, words) desc, r.state <> 'open', starts_with(lower(r.name), one) desc, r.created_at desc limit most;
  return query select 'team', t.id, t.name, 'Team', null, null::uuid, false from public.teams t where t.workspace_id = p_ws and public.has_words(t.name, words) order by starts_with(lower(t.name), one) desc, t.name limit most;
  return query select 'client', c.id$b$);
select public.patch_function('public.search_all(uuid, text, int)', $a$select 'view', v.id, v.name, p.name, v.object, v.project_id, false$a$, $b$select 'view', v.id, v.name, coalesce(p.name, (select t.name from public.teams t where t.id = v.team_id)), v.object, coalesce(v.project_id, v.team_id), false$b$);
select public.patch_function('public.search_all(uuid, text, int)', $a$and (not v.private or v.owner_id = auth.uid()$a$, $b$and (v.team_id is null or public.can_team(v.team_id)) and (not v.private or v.owner_id = auth.uid()$b$);
alter table public.favorites
  add column team_id uuid references public.teams (id) on delete cascade,
  add constraint favorites_team_once unique (user_id, team_id),
  drop constraint favorites_one,
  add constraint favorites_one check (num_nonnulls(project_id, view_id, page_id, team_id) = 1);
create index favorites_team on public.favorites (team_id) where team_id is not null;

drop function public.patch_function(text, text, text);
revoke execute on function public.project_above(), public.project_stages_save(uuid, jsonb, uuid[]), public.project_label_save(uuid, text, text, uuid), public.project_label_remove(uuid), public.in_team(uuid, uuid), public.can_team(uuid), public.leads_team(uuid),
  public.guard_team(), public.team_lead_in(), public.team_left(), public.collection_sees(uuid, uuid), public.team_pages(), public.team_goes(), public.can_goal(uuid), public.can_release(uuid), public.guard_goal(), public.guard_release(), public.guard_goal_link(), public.goal_task_told(),
  public.release_out(uuid, uuid), public.above_progress(uuid), public.above_hidden(uuid) from public, anon, authenticated;
grant execute on function public.project_stages_save(uuid, jsonb, uuid[]), public.project_label_save(uuid, text, text, uuid), public.project_label_remove(uuid), public.can_team(uuid), public.leads_team(uuid), public.can_goal(uuid), public.can_release(uuid),
  public.release_out(uuid, uuid), public.above_progress(uuid), public.above_hidden(uuid) to authenticated, service_role;
