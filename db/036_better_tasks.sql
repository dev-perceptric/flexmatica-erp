-- Better tasks (docs/logic.md, section 35): formatted text, subtasks anywhere, relations, managed labels, drafts, archive, trash,
-- following, the Inbox and due reminders. Everything in 035 stays; what's plain today keeps working as it is.

-- Formatted text ------------------------------------------------------------------------------------------------------
-- The editor's own JSON. It's rebuilt here from what's allowed, so nothing else is ever saved, whoever sends it.

create function public.rich_clean(n jsonb, depth int default 0) returns jsonb language plpgsql immutable set search_path = '' as $$
declare t text := n ->> 'type'; a jsonb := case when jsonb_typeof(n -> 'attrs') = 'object' then n -> 'attrs' else '{}' end; o jsonb; kids jsonb; marks jsonb;
begin
  if jsonb_typeof(n) is distinct from 'object' or t is null or depth > 60 or (t = 'doc') <> (depth = 0) then return null; end if;
  if t = 'text' then
    if jsonb_typeof(n -> 'text') is distinct from 'string' or n ->> 'text' = '' then return null; end if;
    select jsonb_agg(case when m ->> 'type' = 'link' then jsonb_build_object('type', 'link', 'attrs', jsonb_build_object('href', m #>> '{attrs,href}')) else jsonb_build_object('type', m ->> 'type') end order by i) into marks
      from jsonb_array_elements(case when jsonb_typeof(n -> 'marks') = 'array' then n -> 'marks' else '[]' end) with ordinality x (m, i)
      where m ->> 'type' in ('bold', 'italic', 'strike', 'underline', 'code') or (m ->> 'type' = 'link' and m #>> '{attrs,href}' ~* '^(https?://|mailto:)[^\s<>"]+$' and length(m #>> '{attrs,href}') <= 2000);
    return jsonb_strip_nulls(jsonb_build_object('type', 'text', 'text', n ->> 'text', 'marks', marks));
  end if;
  o := case
    when t in ('doc', 'paragraph', 'bulletList', 'listItem', 'taskList', 'blockquote', 'horizontalRule', 'hardBreak', 'table', 'tableRow') then '{}'
    when t = 'heading' then jsonb_build_object('level', case when a ->> 'level' in ('1', '2', '3') then (a ->> 'level')::int else 3 end)
    when t = 'orderedList' then jsonb_build_object('start', case when a ->> 'start' ~ '^\d{1,6}$' then (a ->> 'start')::int else 1 end)
    when t = 'taskItem' then jsonb_build_object('checked', coalesce(a ->> 'checked' = 'true', false))
    when t = 'codeBlock' then case when a ->> 'language' ~ '^[a-z0-9+#-]{1,20}$' then jsonb_build_object('language', a ->> 'language') else '{}' end
    when t in ('tableHeader', 'tableCell') then jsonb_build_object('colspan', case when a ->> 'colspan' ~ '^[1-9]\d?$' then (a ->> 'colspan')::int else 1 end, 'rowspan', case when a ->> 'rowspan' ~ '^[1-9]\d?$' then (a ->> 'rowspan')::int else 1 end)
      || case when jsonb_typeof(a -> 'colwidth') = 'array' and (a -> 'colwidth')::text ~ '^\[\d{1,4}(, \d{1,4}){0,30}\]$' then jsonb_build_object('colwidth', a -> 'colwidth') else '{}' end
    -- A picture is one of the task's files, never an address on another site.
    when t = 'picture' and a ->> 'file' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then jsonb_build_object('file', a ->> 'file', 'alt', left(coalesce(a ->> 'alt', ''), 200))
    when t = 'mention' and a ->> 'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then jsonb_build_object('id', a ->> 'id', 'label', left(coalesce(a ->> 'label', ''), 80))
  end;
  if o is null then return null; end if;
  if jsonb_typeof(n -> 'content') = 'array' then
    -- Materialized, or each level would clean the next one twice, and sixty levels would never end.
    with y as materialized (select public.rich_clean(c, depth + 1) k, i from jsonb_array_elements(n -> 'content') with ordinality x (c, i)) select jsonb_agg(k order by i) into kids from y where k is not null;
  end if;
  return jsonb_build_object('type', t) || case when o = '{}' then '{}' else jsonb_build_object('attrs', o) end || case when kids is null then '{}' else jsonb_build_object('content', kids) end;
end $$;

-- The same text without its formatting, for search, emails and lists.
create function public.rich_text(n jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare t text := n ->> 'type'; out text;
begin
  if t = 'text' then return n ->> 'text'; end if;
  if t = 'hardBreak' then return E'\n'; end if;
  if t = 'mention' then return '@' || (n #>> '{attrs,label}'); end if;
  if t = 'picture' then return '[Picture]'; end if;
  select string_agg(case t when 'bulletList' then '- ' when 'orderedList' then (i + coalesce((n #>> '{attrs,start}')::int, 1) - 1) || '. ' when 'taskList' then case when c #>> '{attrs,checked}' = 'true' then '[x] ' else '[ ] ' end else '' end || public.rich_text(c),
    case when t in ('paragraph', 'heading', 'codeBlock') then '' when t = 'tableRow' then ' | ' else E'\n' end order by i) into out
    from jsonb_array_elements(coalesce(n -> 'content', '[]')) with ordinality x (c, i);
  out := coalesce(out, '');
  return case when t = 'doc' then btrim(out, E' \n\t') else out end;
end $$;
create function public.rich_mentions(n jsonb) returns uuid[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct (x #>> '{}')::uuid), '{}') from jsonb_path_query(coalesce(n, '{}'), 'strict $.** ? (@.type == "mention").attrs.id') x;
$$;
create function public.rich_ready(n jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare d jsonb;
begin
  if length(n::text) > 400000 then raise exception 'This text is too long'; end if;
  d := public.rich_clean(n);
  if d is null then raise exception 'This text can''t be saved'; end if;
  return case when public.rich_text(d) <> '' then d end;
end $$;

-- Tables --------------------------------------------------------------------------------------------------------------

alter table public.tasks
  add column doc jsonb,
  -- Goes up with every change of the description, so nobody saves over what they haven't read.
  add column doc_rev int not null default 0,
  add column archived_at timestamptz,
  add column trashed_at timestamptz,
  add column trashed_by uuid references auth.users (id) on delete set null,
  -- The task that was deleted, on it and on each subtask that went with it.
  add column trash_id uuid,
  add constraint tasks_trash check ((trashed_at is null) = (trash_id is null)),
  drop constraint tasks_parent_id_fkey,
  -- Subtasks can be in other projects, so a task that's gone for good leaves them where they are.
  add constraint tasks_parent_id_fkey foreign key (parent_id) references public.tasks (id) on delete set null;
create index tasks_trashed on public.tasks (trashed_at) where trashed_at is not null;
create index tasks_trash_id on public.tasks (trash_id) where trash_id is not null;
create index tasks_due on public.tasks (due_at) where done_at is null and trashed_at is null and due_at is not null;

alter table public.projects
  add column default_assignee uuid,
  add constraint projects_default_assignee_fkey foreign key (workspace_id, default_assignee) references public.workspace_members (workspace_id, user_id) on delete set null (default_assignee);

-- Without a project, a label belongs to the tasks on clients. Tasks keep the names, so views and filters stay as they are.
create table public.task_labels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid,
  name text not null check (length(btrim(name)) between 1 and 800),
  color text not null default 'gray' check (color in ('gray', 'brand', 'violet', 'green', 'amber', 'red', 'turquoise', 'sky', 'pink', 'yellow')),
  grp text not null default '' check (length(grp) <= 60),
  position int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade
);
create unique index task_labels_name on public.task_labels (workspace_id, project_id, lower(name)) nulls not distinct;

create table public.task_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  url text not null check (url ~* '^https?://[^\s<>"]+$' and length(url) <= 2000),
  title text not null default '' check (length(title) <= 200),
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);
create index task_links_task on public.task_links (task_id, created_at);

-- a blocks b, a is a duplicate of b, or the two are related. One per pair.
create table public.task_relations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  a uuid not null,
  b uuid not null,
  kind text not null check (kind in ('related', 'duplicate', 'blocks')),
  created_at timestamptz not null default now(),
  check (a <> b),
  foreign key (workspace_id, a) references public.tasks (workspace_id, id) on delete cascade,
  foreign key (workspace_id, b) references public.tasks (workspace_id, id) on delete cascade
);
create unique index task_relations_pair on public.task_relations (least(a, b), greatest(a, b));
create index task_relations_a on public.task_relations (a);
create index task_relations_b on public.task_relations (b);

create table public.task_versions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  task_id uuid not null,
  author_id uuid references auth.users (id) on delete set null,
  doc jsonb,
  description text not null,
  created_at timestamptz not null default now(),
  saved_at timestamptz not null default now(),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);
create index task_versions_task on public.task_versions (task_id, id);

alter table public.task_comments
  add column doc jsonb,
  add column parent_id uuid references public.task_comments (id) on delete set null,
  add constraint task_comments_place unique (task_id, id);
create index task_comments_parent on public.task_comments (parent_id) where parent_id is not null;
-- A picture inside a text, which the list of files leaves out.
alter table public.task_files add column inline boolean not null default false;

create table public.task_reactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  task_id uuid not null,
  comment_id uuid,
  user_id uuid not null default auth.uid(),
  emoji text not null check (emoji in ('👍', '👎', '🎉', '❤️', '😄', '👀', '🚀', '✅')),
  created_at timestamptz not null default now(),
  unique nulls not distinct (task_id, comment_id, user_id, emoji),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade,
  foreign key (task_id, comment_id) references public.task_comments (task_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

-- Whoever stopped following keeps a row that says so, and isn't added again by a comment or a mention.
create table public.task_followers (
  task_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  following boolean not null default true,
  primary key (task_id, user_id),
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create table public.project_followers (
  project_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  primary key (project_id, user_id),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

-- A task being written. Only its author sees it, and it has no number yet.
create table public.task_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  project_id uuid,
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and length(data::text) <= 450000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index task_drafts_user on public.task_drafts (workspace_id, user_id);

-- The Inbox. One line per task and kind of news while it's unread, which collects what follows.
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null,
  task_id uuid not null,
  kind text not null check (kind in ('assigned', 'mentioned', 'comment', 'state', 'change', 'created', 'due')),
  actor_id uuid references auth.users (id) on delete set null,
  data jsonb not null default '{}',
  count int not null default 1,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  archived_at timestamptz,
  snoozed_until timestamptz,
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index notices_user on public.notices (user_id, workspace_id, created_at desc);
create index notices_task on public.notices (task_id);

alter table public.task_mail
  add column comments boolean not null default false,
  add column states boolean not null default false,
  add column changes boolean not null default false,
  add column due boolean not null default true,
  -- How many days before the due date the reminder comes. Below zero is never.
  add column due_days int not null default 1 check (due_days between -1 and 14);
create table public.task_reminded (
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  due_on date not null,
  primary key (task_id, user_id, due_on)
);
-- The day the once-a-day jobs last ran.
create table public.task_chores (one boolean primary key default true check (one), ran_on date);
insert into public.task_chores default values;

-- Who sees what -------------------------------------------------------------------------------------------------------

-- A deleted task is gone for every list, count and link. Only the trash's own functions still see it.
drop policy "who sees the project" on public.tasks;
create policy "who sees the project" on public.tasks for all to authenticated
  using (trashed_at is null and public.is_member(workspace_id) and (project_id is null or public.can_project(project_id)))
  with check (trashed_at is null and public.is_member(workspace_id) and (project_id is null or public.can_project(project_id)));
revoke delete on public.tasks from authenticated;

create function public.can_task(p_task uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks t where t.id = p_task and t.trashed_at is null and public.is_member(t.workspace_id) and (t.project_id is null or public.can_project(t.project_id)));
$$;

alter table public.task_labels enable row level security;
alter table public.task_links enable row level security;
alter table public.task_relations enable row level security;
alter table public.task_versions enable row level security;
alter table public.task_reactions enable row level security;
alter table public.task_followers enable row level security;
alter table public.project_followers enable row level security;
alter table public.task_drafts enable row level security;
alter table public.notices enable row level security;
alter table public.task_reminded enable row level security;
alter table public.task_chores enable row level security;

create policy "who sees the project" on public.task_labels for select to authenticated using (public.is_member(workspace_id) and (project_id is null or public.can_project(project_id)));
create policy "who sees the task" on public.task_links for all to authenticated using (public.can_task(task_id)) with check (public.can_task(task_id));
create policy "who sees the task" on public.task_versions for select to authenticated using (public.can_task(task_id));
create policy "who sees the task" on public.task_reactions for select to authenticated using (public.can_task(task_id));
create policy "your own" on public.task_reactions for insert to authenticated with check (user_id = auth.uid() and public.can_task(task_id));
create policy "your own goes" on public.task_reactions for delete to authenticated using (user_id = auth.uid() and public.can_task(task_id));
create policy "who sees the task" on public.task_followers for select to authenticated using (public.can_task(task_id));
create policy "your own" on public.task_followers for insert to authenticated with check (user_id = auth.uid() and public.can_task(task_id));
create policy "your own changes" on public.task_followers for update to authenticated using (user_id = auth.uid() and public.can_task(task_id)) with check (user_id = auth.uid() and public.can_task(task_id));
create policy "your own" on public.project_followers for all to authenticated using (user_id = auth.uid() and public.can_project(project_id)) with check (user_id = auth.uid() and public.can_project(project_id));
create policy "your own" on public.task_drafts for all to authenticated using (user_id = auth.uid() and public.is_member(workspace_id)) with check (user_id = auth.uid() and public.is_member(workspace_id) and (project_id is null or public.can_project(project_id)));
create policy "your own" on public.notices for select to authenticated using (user_id = auth.uid() and public.can_task(task_id));
create policy "your own changes" on public.notices for update to authenticated using (user_id = auth.uid() and public.can_task(task_id)) with check (user_id = auth.uid());

grant select on public.task_labels, public.task_versions, public.task_reactions, public.task_followers, public.project_followers, public.notices to authenticated;
grant select, delete on public.task_links to authenticated;
grant insert (workspace_id, task_id, url, title), update (url, title) on public.task_links to authenticated;
grant insert (workspace_id, task_id, comment_id, emoji), delete on public.task_reactions to authenticated;
-- Following again and again is one upsert, which writes every column it's given.
grant insert (workspace_id, task_id, user_id, following), update (workspace_id, task_id, user_id, following) on public.task_followers to authenticated;
grant insert (workspace_id, project_id), delete on public.project_followers to authenticated;
grant select, delete, insert (id, workspace_id, project_id, data), update (project_id, data) on public.task_drafts to authenticated;
grant update (read_at, archived_at, snoozed_until) on public.notices to authenticated;
grant insert (doc, parent_id), update (doc) on public.task_comments to authenticated;
grant insert (id, inline) on public.task_files to authenticated;
grant update (default_assignee) on public.projects to authenticated;
-- The relations themselves say which tasks exist, so they're read through task_around.
grant all on public.task_labels, public.task_links, public.task_relations, public.task_versions, public.task_reactions, public.task_followers, public.project_followers, public.task_drafts, public.notices, public.task_reminded, public.task_chores to service_role;

-- Guards --------------------------------------------------------------------------------------------------------------
-- flex.task says a function here is at work, which may archive and delete. flex.still leaves no history and tells nobody.

create or replace function public.guard_task() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  p public.projects; up public.tasks; k text; closed boolean; who uuid; one text; name_ text; names text[] := '{}'; deep int; n_ int;
  moved boolean := tg_op = 'INSERT' or new.project_id is distinct from old.project_id;
  had uuid[] := case when tg_op = 'UPDATE' then old.assignees else '{}' end;
  ours boolean := coalesce(current_setting('flex.task', true), '') = 'on';
  -- By a person, and not something that follows from another change.
  direct boolean := auth.uid() is not null and pg_trigger_depth() = 1;
begin
  if tg_op = 'UPDATE' and new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  if not ours then
    if tg_op = 'INSERT' then
      new.archived_at := null; new.trashed_at := null; new.trashed_by := null; new.trash_id := null;
    else
      new.archived_at := old.archived_at; new.trashed_at := old.trashed_at; new.trash_id := old.trash_id;
      if new.trashed_by is not null then new.trashed_by := old.trashed_by; end if;
      if direct and old.archived_at is not null then raise exception 'Restore this task to change it'; end if;
    end if;
  end if;
  if new.due_at < new.start_on then raise exception 'The due date is before the start date'; end if;
  new.estimate := round(new.estimate, 2);
  if new.estimate <= 0 or new.estimate >= 100000 then raise exception 'An estimate is between 0.01 and 99,999 hours'; end if;
  new.assignees := array(select a from unnest(new.assignees) with ordinality x (a, n) group by a order by min(n));

  -- The plain description always says what the formatted one does.
  if new.doc is not null and (tg_op = 'INSERT' or new.doc is distinct from old.doc) then
    new.doc := public.rich_ready(new.doc);
    new.description := coalesce(left(public.rich_text(new.doc), 20000), '');
  elsif tg_op = 'UPDATE' and new.description is distinct from old.description then
    new.doc := null;
  end if;
  new.doc_rev := case when tg_op = 'INSERT' then 0 when new.doc is distinct from old.doc or new.description is distinct from old.description then old.doc_rev + 1 else old.doc_rev end;

  if new.project_id is null then
    if tg_op = 'INSERT' and cardinality(new.assignees) = 0 and new.owner_id is not null then new.assignees := array[new.owner_id]; end if;
    -- Taken out of a project, it goes to the project's client.
    if moved and tg_op = 'UPDATE' and new.company_id is null then select x.company_id into new.company_id from public.projects x where x.id = old.project_id; end if;
    new.state_id := null; new.number := null; new.parent_id := null; new.board_position := null;
  else
    select * into p from public.projects x where x.id = new.project_id and x.workspace_id = new.workspace_id;
    -- Its project is being deleted along with the one its parent task is in, and it's next.
    if p.id is null and tg_op = 'UPDATE' and not direct and not moved then return new; end if;
    if p.id is null then raise exception 'Project not found'; end if;
    new.company_id := null;
    if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
      -- Two people moving tasks into each other at once would otherwise both pass.
      perform pg_advisory_xact_lock(hashtextextended('task-tree:' || new.workspace_id::text, 0));
      select * into up from public.tasks x where x.id = new.parent_id and x.workspace_id = new.workspace_id and x.project_id is not null and x.trashed_at is null;
      if up.id is null or (direct and not public.can_project(up.project_id)) then raise exception 'Parent task not found'; end if;
      if up.archived_at is not null then raise exception 'Restore the parent task first'; end if;
      with recursive above (id, up_id) as (select up.id, up.parent_id union select x.id, x.parent_id from above a join public.tasks x on x.id = a.up_id)
        select count(*), count(*) filter (where a.id = new.id) into deep, n_ from above a;
      if n_ > 0 then raise exception 'A task can''t be inside itself'; end if;
      if tg_op = 'UPDATE' then
        with recursive below (id, lvl) as (select new.id, 0 union select x.id, b.lvl + 1 from below b join public.tasks x on x.parent_id = b.id where b.lvl < 30) select deep + max(b.lvl) into deep from below b;
      end if;
      if deep > 20 then raise exception 'Subtasks can go 20 levels deep'; end if;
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
  -- Only closed tasks are in the archive, also when a column changes its type.
  if new.done_at is null then new.archived_at := null; end if;

  -- A label is written the way it was first. A new one is made for this project.
  if moved or new.labels is distinct from old.labels then
    for one in select btrim(l) from unnest(new.labels) with ordinality x (l, n) where btrim(l) <> '' order by n loop
      select l.name into name_ from public.task_labels l where l.workspace_id = new.workspace_id and l.project_id is not distinct from new.project_id and lower(l.name) = lower(one);
      if name_ is null then
        select count(*) into n_ from public.task_labels l where l.workspace_id = new.workspace_id and l.project_id is not distinct from new.project_id;
        if n_ >= 300 then raise exception 'A project can have 300 labels'; end if;
        insert into public.task_labels as l (workspace_id, project_id, name, color, position) values (new.workspace_id, new.project_id, one, (array['sky', 'violet', 'green', 'amber', 'pink', 'turquoise', 'yellow', 'red'])[1 + n_ % 8], n_ + 1)
          on conflict (workspace_id, project_id, lower(name)) do update set name = l.name returning l.name into name_;
      end if;
      if not name_ = any (names) then names := names || name_; end if;
    end loop;
    new.labels := names;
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

-- An archived task's files, links and the rest can only be read.
create function public.guard_task_part() returns trigger language plpgsql security definer set search_path = '' as $$
declare id_ uuid := case when tg_op = 'DELETE' then old.task_id else new.task_id end;
begin
  if auth.uid() is not null and pg_trigger_depth() = 1 and exists (select 1 from public.tasks t where t.id = id_ and t.archived_at is not null) then raise exception 'Restore this task to change it'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger archived before insert or update or delete on public.task_links for each row execute function public.guard_task_part();
create trigger archived before insert or update or delete on public.task_files for each row execute function public.guard_task_part();
create trigger archived before insert or update or delete on public.task_comments for each row execute function public.guard_task_part();

-- A vote is one or the other.
create function public.guard_reaction() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.emoji in ('👍', '👎') then
    delete from public.task_reactions r where r.task_id = new.task_id and r.comment_id is not distinct from new.comment_id and r.user_id = new.user_id and r.emoji in ('👍', '👎') and r.emoji <> new.emoji;
  end if;
  return new;
end $$;
create trigger guard before insert on public.task_reactions for each row execute function public.guard_reaction();

create function public.guard_draft() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if jsonb_typeof(new.data -> 'doc') = 'object' then new.data := new.data || jsonb_build_object('doc', public.rich_ready(new.data -> 'doc')); end if;
  if tg_op = 'INSERT' and (select count(*) from public.task_drafts d where d.workspace_id = new.workspace_id and d.user_id = new.user_id) >= 200 then raise exception 'You can keep 200 drafts. Delete some first'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.task_drafts for each row execute function public.guard_draft();

-- Who hears about it --------------------------------------------------------------------------------------------------

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'The emails are named another way: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''team_update''::text, ''team_due''::text, ');
end $$;

create function public.task_follow(p_ws uuid, p_task uuid, p_who uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.task_followers (workspace_id, task_id, user_id) select p_ws, p_task, p_who where public.on_team(p_ws, p_who) on conflict do nothing;
$$;
create function public.task_hearers(t public.tasks) returns setof uuid language sql stable security definer set search_path = '' as $$
  select f.user_id from public.task_followers f where f.task_id = t.id and f.following
  union select f.user_id from public.project_followers f where f.project_id = t.project_id and not exists (select 1 from public.task_followers x where x.task_id = t.id and x.user_id = f.user_id and not x.following);
$$;

-- What a follower chose to get by email. Several within 10 minutes about one task are one email.
create function public.task_update_mail(t public.tasks, p public.projects, who uuid, p_text text) returns void language plpgsql security definer set search_path = '' as $$
declare addr text; line jsonb; open uuid;
begin
  select u.email::text into addr from auth.users u where u.id = who;
  line := jsonb_build_object('by', (select u.email::text from auth.users u where u.id = auth.uid()), 'text', left(p_text, 600));
  select e.id into open from public.emails e where e.workspace_id = t.workspace_id and e.kind = 'team_update' and e.to_email = addr and e.state = 'waiting' and e.due_at > now() and e.data ->> 'id' = t.id::text for update skip locked limit 1;
  if open is not null then
    update public.emails e set data = e.data || jsonb_build_object('count', (e.data ->> 'count')::int + 1) || case when jsonb_array_length(e.data -> 'lines') < 10 then jsonb_build_object('lines', (e.data -> 'lines') || line) else '{}' end where e.id = open;
  else
    perform public.mail_put(t.workspace_id, 'team_update', 'update:' || gen_random_uuid(), addr, null, null, null, null, null,
      jsonb_build_object('id', t.id, 'name', p.key || '-' || t.number, 'title', t.title, 'project', p.name, 'count', 1, 'lines', jsonb_build_array(line)), now(), '10 minutes');
  end if;
end $$;

-- One line in someone's Inbox, and an email when they want one. A problem here never stops the save.
create function public.task_tell(t public.tasks, who uuid, p_kind text, p_data jsonb default '{}', p_text text default null) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects; open uuid; wants boolean;
begin
  if who is null or who = auth.uid() or t.trashed_at is not null or coalesce(current_setting('flex.still', true), '') = 'on' or not public.on_team(t.workspace_id, who) then return; end if;
  if t.project_id is not null then
    select * into p from public.projects x where x.id = t.project_id;
    if not public.project_sees(p, who) then return; end if;
  end if;
  select n.id into open from public.notices n where n.user_id = who and n.task_id = t.id and n.kind = p_kind and n.read_at is null and n.archived_at is null and coalesce(n.snoozed_until, now()) <= now() order by n.created_at desc limit 1 for update;
  if open is null then
    insert into public.notices (workspace_id, user_id, task_id, kind, actor_id, data) values (t.workspace_id, who, t.id, p_kind, auth.uid(), p_data);
  else
    update public.notices n set count = n.count + 1, actor_id = auth.uid(), created_at = now(), data = case p_kind
      when 'state' then n.data || (p_data - 'was')
      when 'change' then jsonb_build_object('fields', (select jsonb_agg(distinct f) from jsonb_array_elements((n.data -> 'fields') || (p_data -> 'fields')) f))
      else n.data || p_data end where n.id = open;
  end if;
  if p_text is not null then
    select case p_kind when 'comment' then m.comments when 'state' then m.states when 'change' then m.changes when 'created' then m.changes end into wants from public.task_mail m where m.workspace_id = t.workspace_id and m.user_id = who;
    if wants then perform public.task_update_mail(t, p, who, p_text); end if;
  end if;
exception when others then raise warning 'task notice: %', sqlerrm;
end $$;

create function public.task_mention_mail(t public.tasks, who uuid, p_once text, p_text text, p_where text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects;
begin
  if who = auth.uid() or not public.on_team(t.workspace_id, who) or exists (select 1 from public.task_mail m where m.workspace_id = t.workspace_id and m.user_id = who and not m.mentioned) then return; end if;
  select * into p from public.projects x where x.id = t.project_id;
  if p.id is not null and not public.project_sees(p, who) then return; end if;
  perform public.mail_put(t.workspace_id, 'team_mention', p_once, (select u.email::text from auth.users u where u.id = who), null, null, null, null, null,
    jsonb_build_object('id', t.id, 'name', p.key || '-' || t.number, 'title', t.title, 'project', p.name, 'by', (select u.email::text from auth.users u where u.id = auth.uid()), 'text', left(p_text, 600), 'where', p_where));
exception when others then raise warning 'mention email: %', sqlerrm;
end $$;

-- History, versions, subtasks that follow, and who hears about it.
create or replace function public.task_after() returns trigger language plpgsql security definer set search_path = '' as $$
declare who uuid; f text; o jsonb; n jsonb; v public.task_versions; wrote boolean := false; still boolean := coalesce(current_setting('flex.still', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then perform public.task_follow(new.workspace_id, new.id, auth.uid()); end if;
    if new.description <> '' then insert into public.task_versions (workspace_id, task_id, author_id, doc, description) values (new.workspace_id, new.id, auth.uid(), new.doc, new.description); end if;
    if new.project_id is not null then insert into public.task_events (workspace_id, task_id, actor_id, field) values (new.workspace_id, new.id, auth.uid(), 'created'); end if;
  else
    if new.project_id is distinct from old.project_id then
      -- The subtasks that were in the same project come along. The others stay in theirs.
      update public.tasks c set project_id = new.project_id where c.parent_id = new.id and c.project_id is not distinct from old.project_id;
      if new.project_id is null then update public.tasks c set parent_id = null where c.parent_id = new.id; end if;
    end if;
    if new.doc_rev <> old.doc_rev then
      select * into v from public.task_versions x where x.task_id = new.id order by x.id desc limit 1;
      -- What was there before versions were kept is the first one.
      if v.id is null and old.description <> '' then insert into public.task_versions (workspace_id, task_id, doc, description, created_at, saved_at) values (new.workspace_id, new.id, old.doc, old.description, old.created_at, old.created_at); end if;
      if v.author_id = auth.uid() and v.created_at > now() - interval '10 minutes' then
        update public.task_versions x set doc = new.doc, description = new.description, saved_at = now() where x.id = v.id;
      else
        insert into public.task_versions (workspace_id, task_id, author_id, doc, description) values (new.workspace_id, new.id, auth.uid(), new.doc, new.description);
        delete from public.task_versions x where x.task_id = new.id and x.id < (select min(y.id) from (select z.id from public.task_versions z where z.task_id = new.id order by z.id desc limit 50) y);
        wrote := true;
      end if;
    end if;
    if new.project_id is not null and not still then
      o := to_jsonb(old); n := to_jsonb(new);
      foreach f in array array['title', 'priority', 'assignees', 'labels', 'start_on', 'due_at', 'estimate'] loop
        if o -> f is distinct from n -> f then insert into public.task_events (workspace_id, task_id, actor_id, field, was, now) values (new.workspace_id, new.id, auth.uid(), f, o -> f, n -> f); end if;
      end loop;
      if wrote then insert into public.task_events (workspace_id, task_id, actor_id, field) values (new.workspace_id, new.id, auth.uid(), 'description'); end if;
      -- The other task may be private, so its name stays out.
      if new.parent_id is distinct from old.parent_id then insert into public.task_events (workspace_id, task_id, actor_id, field, now) values (new.workspace_id, new.id, auth.uid(), 'parent', to_jsonb(new.parent_id is not null)); end if;
      if new.project_id is distinct from old.project_id then
        insert into public.task_events (workspace_id, task_id, actor_id, field, now) values (new.workspace_id, new.id, auth.uid(), 'project', (select to_jsonb(p.name) from public.projects p where p.id = new.project_id));
      elsif new.state_id <> old.state_id then
        insert into public.task_events (workspace_id, task_id, actor_id, field, was, now)
          values (new.workspace_id, new.id, auth.uid(), 'state', (select to_jsonb(s.name) from public.project_states s where s.id = old.state_id), (select to_jsonb(s.name) from public.project_states s where s.id = new.state_id));
      end if;
    end if;
  end if;
  foreach who in array new.assignees loop
    if tg_op = 'INSERT' or not who = any (old.assignees) then
      perform public.task_follow(new.workspace_id, new.id, who);
      perform public.task_tell(new, who, 'assigned');
      perform public.task_assigned_mail(new, who);
    end if;
  end loop;
  -- The people a copied text names were told the first time.
  if new.doc is not null and (tg_op = 'INSERT' or new.doc is distinct from old.doc) and coalesce(current_setting('flex.copy', true), '') <> 'on' then
    foreach who in array public.rich_mentions(new.doc) loop
      continue when tg_op = 'UPDATE' and who = any (public.rich_mentions(old.doc));
      if new.project_id is null or exists (select 1 from public.projects p where p.id = new.project_id and public.project_sees(p, who)) then perform public.task_follow(new.workspace_id, new.id, who); end if;
      perform public.task_tell(new, who, 'mentioned', jsonb_build_object('text', left(new.description, 300), 'comment', null));
      -- Once an hour, so taking a name out and putting it back isn't two emails.
      perform public.task_mention_mail(new, who, 'mention:' || new.id || ':' || who || ':' || to_char(now(), 'YYYYMMDDHH24'), new.description, 'description');
    end loop;
  end if;
  return null;
end $$;

-- Every line of the history reaches whoever follows.
create function public.task_event_tell() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; who uuid; kind_ text; say text;
begin
  if coalesce(current_setting('flex.copy', true), '') = 'on' and new.field <> 'created' then return null; end if;
  select * into t from public.tasks x where x.id = new.task_id;
  kind_ := case new.field when 'created' then 'created' when 'state' then 'state' else 'change' end;
  say := case new.field when 'created' then 'Created this task' when 'state' then 'Moved it from ' || (new.was #>> '{}') || ' to ' || (new.now #>> '{}') when 'title' then 'Renamed it to ' || (new.now #>> '{}')
    when 'description' then 'Changed the description' when 'priority' then 'Changed the priority to ' || (new.now #>> '{}') when 'assignees' then 'Changed the assignees' when 'labels' then 'Changed the labels'
    when 'due_at' then coalesce('Changed the due date to ' || (new.now #>> '{}'), 'Removed the due date') when 'start_on' then coalesce('Changed the start date to ' || (new.now #>> '{}'), 'Removed the start date')
    when 'estimate' then 'Changed the estimate' when 'project' then 'Moved it to ' || (new.now #>> '{}') when 'file' then 'Changed the files' when 'link' then 'Changed the links' when 'relation' then 'Changed the related tasks'
    when 'archived' then 'Archived it' when 'unarchived' then 'Restored it from the archive' when 'restored' then 'Restored it from the trash' when 'parent' then 'Changed the parent task' else 'Changed this task' end;
  for who in select public.task_hearers(t) loop
    -- Someone who was just assigned hears that, and nothing twice.
    continue when new.field in ('created', 'assignees') and who = any (t.assignees) and (new.field = 'created' or not coalesce(new.was, '[]') ? who::text);
    perform public.task_tell(t, who, kind_, case kind_ when 'state' then jsonb_build_object('was', new.was, 'now', new.now) when 'change' then jsonb_build_object('fields', jsonb_build_array(new.field)) else '{}' end, say);
  end loop;
  return null;
exception when others then raise warning 'task news: %', sqlerrm; return null;
end $$;
create trigger tell after insert on public.task_events for each row execute function public.task_event_tell();

-- Files and links in the history. Nothing is written while the task itself is being deleted.
create function public.task_part_event() returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end); what text := case tg_table_name when 'task_files' then 'file' else 'link' end; called jsonb;
begin
  if coalesce((r ->> 'inline')::boolean, false) then return null; end if;
  called := to_jsonb(coalesce(r ->> 'name', nullif(r ->> 'title', ''), r ->> 'url'));
  insert into public.task_events (workspace_id, task_id, actor_id, field, was, now)
    select t.workspace_id, t.id, auth.uid(), what, case when tg_op = 'DELETE' then called end, case when tg_op = 'INSERT' then called end from public.tasks t where t.id = (r ->> 'task_id')::uuid and t.project_id is not null;
  return null;
end $$;
create trigger event after insert or delete on public.task_links for each row execute function public.task_part_event();
create trigger event after insert or delete on public.task_files for each row execute function public.task_part_event();

create or replace function public.guard_comment() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; p public.projects; up public.task_comments;
begin
  if new.doc is not null and (tg_op = 'INSERT' or new.doc is distinct from old.doc) then
    new.doc := public.rich_ready(new.doc);
    new.body := left(public.rich_text(new.doc), 10000);
    new.mentions := public.rich_mentions(new.doc);
  elsif tg_op = 'UPDATE' and new.body is distinct from old.body then
    new.doc := null;
  end if;
  if coalesce(btrim(new.body), '') = '' then raise exception 'Write something first'; end if;
  if tg_op = 'UPDATE' and (new.body is distinct from old.body or new.doc is distinct from old.doc) then new.edited_at := now(); end if;
  select * into t from public.tasks x where x.id = new.task_id;
  select * into p from public.projects x where x.id = t.project_id;
  -- One level: an answer to an answer goes under the same comment.
  if tg_op = 'INSERT' and new.parent_id is not null then
    select * into up from public.task_comments x where x.id = new.parent_id and x.task_id = new.task_id;
    if up.id is null then raise exception 'That comment was deleted'; end if;
    new.parent_id := coalesce(up.parent_id, up.id);
  end if;
  -- Someone who can't open the task can't be told about it.
  new.mentions := array(select distinct a from unnest(new.mentions) a where public.on_team(new.workspace_id, a) and (p.id is null or public.project_sees(p, a)));
  return new;
end $$;

create or replace function public.comment_mail() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; who uuid;
begin
  select * into t from public.tasks x where x.id = new.task_id;
  if tg_op = 'INSERT' and new.author_id is not null then perform public.task_follow(new.workspace_id, new.task_id, new.author_id); end if;
  foreach who in array new.mentions loop
    continue when tg_op = 'UPDATE' and who = any (old.mentions);
    perform public.task_follow(new.workspace_id, new.task_id, who);
    perform public.task_tell(t, who, 'mentioned', jsonb_build_object('text', left(new.body, 300), 'comment', new.id));
    perform public.task_mention_mail(t, who, 'mention:' || new.id || ':' || who, new.body, 'comment');
  end loop;
  if tg_op = 'INSERT' then
    for who in select public.task_hearers(t) loop
      continue when who = any (new.mentions);
      perform public.task_tell(t, who, 'comment', jsonb_build_object('text', left(new.body, 300), 'comment', new.id), 'Commented: ' || new.body);
    end loop;
  end if;
  return null;
exception when others then raise warning 'comment news: %', sqlerrm; return null;
end $$;
drop trigger mail on public.task_comments;
create trigger mail after insert or update on public.task_comments for each row execute function public.comment_mail();

-- What the app calls --------------------------------------------------------------------------------------------------

-- The description, formatted or plain, on top of the one that was read. Gives back its new number.
create function public.task_write(p_task uuid, p_rev int, p_doc jsonb default null, p_text text default null) returns int language plpgsql set search_path = '' as $$
declare rev int;
begin
  select t.doc_rev into rev from public.tasks t where t.id = p_task for update;
  if rev is null then raise exception 'Task not found'; end if;
  if rev <> p_rev then raise exception 'Someone else changed this description'; end if;
  update public.tasks t set doc = p_doc, description = coalesce(p_text, case when p_doc is null then '' else t.description end) where t.id = p_task returning t.doc_rev into rev;
  return rev;
end $$;

create function public.task_code(t public.tasks) returns text language sql stable security definer set search_path = '' as $$
  select p.key || '-' || t.number from public.projects p where p.id = t.project_id;
$$;

-- What's around a task: its parents up to the top, its relations, and how many of its subtasks are out of sight.
create function public.task_around(p_task uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare out jsonb;
begin
  if not public.can_task(p_task) then return null; end if;
  with recursive above (id, lvl) as (select t.parent_id, 1 from public.tasks t where t.id = p_task union select t.parent_id, a.lvl + 1 from above a join public.tasks t on t.id = a.id where a.lvl < 30 and t.parent_id is not null and t.trashed_at is null),
  links as (
    select r.id, case when r.kind = 'related' then 'related' when r.kind = 'blocks' then case when r.a = p_task then 'blocks' else 'blocked' end else case when r.a = p_task then 'duplicate' else 'duplicated' end end kind,
      case when r.a = p_task then r.b else r.a end other, r.created_at from public.task_relations r where p_task in (r.a, r.b)),
  seen as (select t.id, jsonb_build_object('id', t.id, 'title', t.title, 'code', public.task_code(t), 'closed', t.done_at is not null) j from public.tasks t where (t.id in (select a.id from above a) or t.id in (select l.other from links l)) and public.can_task(t.id))
  select jsonb_build_object(
    'above', coalesce((select jsonb_agg(s.j order by a.lvl desc) from above a join public.tasks t on t.id = a.id and t.trashed_at is null left join seen s on s.id = a.id), '[]'),
    -- One in the trash is left out, and is back when it's restored.
    'relations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'task', s.j) order by l.created_at) from links l join public.tasks t on t.id = l.other and t.trashed_at is null left join seen s on s.id = l.other), '[]'),
    'hidden_subs', (select count(*) from public.tasks c where c.parent_id = p_task and c.trashed_at is null and not public.can_task(c.id))) into out;
  return out;
end $$;

create function public.task_relate(p_task uuid, p_other uuid, p_kind text) returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; a_ uuid := p_task; b_ uuid := p_other; k text := p_kind; x uuid;
begin
  if not public.can_task(p_task) or not public.can_task(p_other) then raise exception 'Task not found'; end if;
  if p_task = p_other then raise exception 'Pick another task'; end if;
  select t.workspace_id into ws from public.tasks t where t.id = p_task;
  if not exists (select 1 from public.tasks t where t.id = p_other and t.workspace_id = ws) then raise exception 'Task not found'; end if;
  if exists (select 1 from public.tasks t where t.id = p_task and t.archived_at is not null) then raise exception 'Restore this task to change it'; end if;
  if p_kind in ('blocked', 'duplicated') then a_ := p_other; b_ := p_task; k := case p_kind when 'blocked' then 'blocks' else 'duplicate' end; end if;
  insert into public.task_relations as r (workspace_id, a, b, kind) values (ws, a_, b_, k) on conflict (least(a, b), greatest(a, b)) do update set a = excluded.a, b = excluded.b, kind = excluded.kind;
  foreach x in array array[p_task, p_other] loop
    insert into public.task_events (workspace_id, task_id, actor_id, field) select ws, x, auth.uid(), 'relation' from public.tasks t where t.id = x and t.project_id is not null;
  end loop;
end $$;
create function public.task_unrelate(p_task uuid, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r public.task_relations;
begin
  if not public.can_task(p_task) then raise exception 'Task not found'; end if;
  if exists (select 1 from public.tasks t where t.id = p_task and t.archived_at is not null) then raise exception 'Restore this task to change it'; end if;
  delete from public.task_relations x where x.id = p_id and p_task in (x.a, x.b) returning * into r;
  if r.id is not null then insert into public.task_events (workspace_id, task_id, actor_id, field) select t.workspace_id, t.id, auth.uid(), 'relation' from public.tasks t where t.id in (r.a, r.b) and t.project_id is not null; end if;
end $$;

-- Subtasks and open blockers of the tasks in a project, or of what's assigned to you. Counts only what you can open.
create function public.task_counts(p_ws uuid, p_project uuid default null) returns table (task_id uuid, subs int, done int, blocked boolean) language sql stable security definer set search_path = '' as $$
  with mine as (select t.id from public.tasks t where t.workspace_id = p_ws and t.trashed_at is null and public.is_member(p_ws)
    and case when p_project is not null then t.project_id = p_project and public.can_project(p_project) else t.assignees @> array[auth.uid()] and t.done_at is null and (t.project_id is null or public.can_project(t.project_id)) end),
  open_ as (select x.id from public.projects x where x.workspace_id = p_ws and public.can_project(x.id)),
  kids as (select c.parent_id id, count(*)::int n, count(c.done_at)::int d from public.tasks c join mine m on m.id = c.parent_id where c.trashed_at is null and c.project_id in (select o.id from open_ o) group by c.parent_id),
  stuck as (select distinct r.b id from public.task_relations r join mine m on m.id = r.b join public.tasks t on t.id = r.a where r.kind = 'blocks' and t.done_at is null and t.trashed_at is null)
  select m.id, coalesce(k.n, 0), coalesce(k.d, 0), s.id is not null from mine m left join kids k on k.id = m.id left join stuck s on s.id = m.id where k.id is not null or s.id is not null;
$$;

-- Tasks to pick a parent or a relation from: by number, or by words in the title.
create function public.task_find(p_ws uuid, p_words text, p_not uuid default null) returns table (id uuid, title text, code text, closed boolean, project text) language sql stable set search_path = '' as $$
  select t.id, t.title, p.key || '-' || t.number, t.done_at is not null, p.name from public.tasks t join public.projects p on p.id = t.project_id
    where t.workspace_id = p_ws and t.archived_at is null and p.archived_at is null and t.id is distinct from p_not
      and (btrim(p_words) = '' or p.key || '-' || t.number ilike replace(replace(btrim(p_words), '%', ''), '_', '') || '%' or position(lower(btrim(p_words)) in lower(t.title)) > 0)
    order by t.done_at is not null, lower(p.key || '-' || t.number) = lower(btrim(p_words)) desc, t.created_at desc limit 20;
$$;

-- A copy in the same project or another one. Files stay behind, except the pictures in the description.
create function public.task_copy(p_task uuid, p_project uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.tasks; p public.projects; made uuid; d text; f record; pics jsonb := '[]'; to_ uuid;
begin
  if not public.can_task(p_task) then raise exception 'Task not found'; end if;
  select * into t from public.tasks x where x.id = p_task;
  to_ := coalesce(p_project, t.project_id);
  if to_ is not null then
    select * into p from public.projects x where x.id = to_ and x.workspace_id = t.workspace_id;
    if p.id is null or not public.can_project(to_) then raise exception 'Project not found'; end if;
  end if;
  d := t.doc::text;
  for f in select x.id, gen_random_uuid() new_id from public.task_files x where x.task_id = t.id and x.inline and position(x.id::text in d) > 0 loop
    d := replace(d, f.id::text, f.new_id::text);
    pics := pics || jsonb_build_object('was', f.id, 'now', f.new_id);
  end loop;
  perform set_config('flex.copy', 'on', true);
  insert into public.tasks (workspace_id, project_id, company_id, state_id, title, description, doc, priority, assignees, labels, start_on, due_at, estimate)
    values (t.workspace_id, to_, case when to_ is null then t.company_id end, case when t.done_at is null then t.state_id end, t.title, t.description, d::jsonb, t.priority,
      array(select a from unnest(t.assignees) a where public.on_team(t.workspace_id, a) and (p.id is null or public.project_sees(p, a))),
      case when to_ is not distinct from t.project_id then t.labels else array(select l from unnest(t.labels) l where exists (select 1 from public.task_labels x where x.workspace_id = t.workspace_id and x.project_id = to_ and lower(x.name) = lower(l))) end,
      t.start_on, t.due_at, t.estimate) returning id into made;
  insert into public.task_files (id, workspace_id, task_id, name, data, inline) select (x ->> 'now')::uuid, o.workspace_id, made, o.name, o.data, true from jsonb_array_elements(pics) x join public.task_files o on o.id = (x ->> 'was')::uuid;
  insert into public.task_links (workspace_id, task_id, url, title) select l.workspace_id, made, l.url, l.title from public.task_links l where l.task_id = t.id order by l.created_at;
  perform set_config('flex.copy', 'off', true);
  return made;
end $$;

-- The archive keeps closed tasks out of the way.
create function public.task_archive(p_ids uuid[], p_on boolean) returns int language plpgsql security definer set search_path = '' as $$
declare t public.tasks; n int := 0;
begin
  perform set_config('flex.task', 'on', true);
  for t in select * from public.tasks x where x.id = any (p_ids) and public.can_task(x.id) and (x.archived_at is null) = p_on loop
    if p_on and t.done_at is null then raise exception 'Only done and cancelled tasks can be archived'; end if;
    update public.tasks x set archived_at = case when p_on then now() end where x.id = t.id;
    if t.project_id is not null then insert into public.task_events (workspace_id, task_id, actor_id, field) values (t.workspace_id, t.id, auth.uid(), case when p_on then 'archived' else 'unarchived' end); end if;
    n := n + 1;
  end loop;
  perform set_config('flex.task', 'off', true);
  return n;
end $$;

-- Deleting puts a task in the trash, with its subtasks in the same project, as one item.
create function public.task_trash(p_ids uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare t public.tasks; n int := 0;
begin
  perform set_config('flex.task', 'on', true);
  perform set_config('flex.still', 'on', true);
  for t in with recursive above (id, up) as (select x.id, x.parent_id from public.tasks x where x.id = any (p_ids) union select a.id, x.parent_id from above a join public.tasks x on x.id = a.up where x.parent_id is not null)
      select x.* from public.tasks x where x.id = any (p_ids) and public.can_task(x.id) order by exists (select 1 from above a where a.id = x.id and a.up = any (p_ids)) loop
    -- One that already went with its parent counts too.
    n := n + 1;
    with recursive below (id) as (select t.id union select c.id from below b join public.tasks c on c.parent_id = b.id and c.project_id is not distinct from t.project_id and c.trashed_at is null)
      update public.tasks x set trashed_at = now(), trashed_by = auth.uid(), trash_id = t.id where x.id in (select b.id from below b) and x.trashed_at is null;
  end loop;
  perform set_config('flex.still', 'off', true);
  perform set_config('flex.task', 'off', true);
  return n;
end $$;

-- What someone can bring back: what they deleted, and everything for owners and admins.
create function public.task_can_restore(t public.tasks) returns boolean language sql stable security definer set search_path = '' as $$
  select t.trash_id = t.id and public.is_member(t.workspace_id) and (t.project_id is null or public.can_project(t.project_id)) and (t.trashed_by = auth.uid() or public.is_admin(t.workspace_id));
$$;
create function public.task_trash_list(p_ws uuid) returns table (id uuid, title text, code text, place text, trashed_at timestamptz, trashed_by uuid, more int) language sql stable security definer set search_path = '' as $$
  select t.id, t.title, public.task_code(t), coalesce(p.name, c.name), t.trashed_at, t.trashed_by, (select count(*)::int - 1 from public.tasks x where x.trash_id = t.id)
    from public.tasks t left join public.projects p on p.id = t.project_id left join public.companies c on c.id = t.company_id
    where t.workspace_id = p_ws and t.trashed_at is not null and public.task_can_restore(t) order by t.trashed_at desc limit 1000;
$$;
create function public.task_restore(p_ids uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare t public.tasks; n int := 0;
begin
  perform set_config('flex.task', 'on', true);
  for t in select * from public.tasks x where x.id = any (p_ids) and x.trashed_at is not null and public.task_can_restore(x) loop
    update public.tasks x set trashed_at = null, trashed_by = null, trash_id = null where x.trash_id = t.id;
    if t.project_id is not null then insert into public.task_events (workspace_id, task_id, actor_id, field) values (t.workspace_id, t.id, auth.uid(), 'restored'); end if;
    n := n + 1;
  end loop;
  perform set_config('flex.task', 'off', true);
  return n;
end $$;
create function public.task_purge(p_ids uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare ids uuid[] := array(select x.id from public.tasks x where x.id = any (p_ids) and x.trashed_at is not null and public.task_can_restore(x));
begin
  delete from public.tasks x where x.trash_id = any (ids);
  return cardinality(ids);
end $$;

-- Adds and takes away on many tasks at once. Setting one value on many is bulk_update.
create function public.tasks_adjust(p_ids uuid[], p_add_labels text[] default '{}', p_drop_labels text[] default '{}', p_add_people uuid[] default '{}', p_drop_people uuid[] default '{}') returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  update public.tasks t set labels = array(select l from unnest(t.labels || p_add_labels) l where not l = any (p_drop_labels)), assignees = array(select a from unnest(t.assignees || p_add_people) a where not a = any (p_drop_people)) where t.id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end $$;

create function public.task_label_save(p_ws uuid, p_project uuid, p_name text, p_color text default null, p_group text default '', p_id uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare l public.task_labels; made uuid; n int; called text := btrim(coalesce(p_name, ''));
begin
  if called = '' then raise exception 'A name is needed'; end if;
  if length(called) > 40 and p_id is null then raise exception 'A label has up to 40 characters'; end if;
  if p_id is null then
    if not public.is_member(p_ws) or (p_project is not null and not public.can_project(p_project)) then raise exception 'Project not found'; end if;
    select count(*) into n from public.task_labels x where x.workspace_id = p_ws and x.project_id is not distinct from p_project;
    if n >= 300 then raise exception 'A project can have 300 labels'; end if;
    insert into public.task_labels (workspace_id, project_id, name, color, grp, position) values (p_ws, p_project, called, coalesce(p_color, (array['sky', 'violet', 'green', 'amber', 'pink', 'turquoise', 'yellow', 'red'])[1 + n % 8]), btrim(p_group), n + 1) returning id into made;
    return made;
  end if;
  select * into l from public.task_labels x where x.id = p_id for update;
  if l.id is null or not (case when l.project_id is null then public.is_admin(l.workspace_id) else public.can_manage_project(l.project_id) end) then raise exception 'Only the project lead and admins can change this'; end if;
  update public.task_labels x set name = called, color = coalesce(p_color, x.color), grp = btrim(p_group) where x.id = l.id;
  if called <> l.name then
    perform set_config('flex.task', 'on', true);
    perform set_config('flex.still', 'on', true);
    update public.tasks t set labels = array_replace(t.labels, l.name, called) where t.workspace_id = l.workspace_id and t.project_id is not distinct from l.project_id and t.labels @> array[l.name];
    perform set_config('flex.still', 'off', true);
    perform set_config('flex.task', 'off', true);
  end if;
  return l.id;
exception when unique_violation then raise exception 'Another label has this name';
end $$;
create function public.task_label_remove(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare l public.task_labels;
begin
  select * into l from public.task_labels x where x.id = p_id;
  if l.id is null or not (case when l.project_id is null then public.is_admin(l.workspace_id) else public.can_manage_project(l.project_id) end) then raise exception 'Only the project lead and admins can change this'; end if;
  perform set_config('flex.task', 'on', true);
  perform set_config('flex.still', 'on', true);
  update public.tasks t set labels = array_remove(t.labels, l.name) where t.workspace_id = l.workspace_id and t.project_id is not distinct from l.project_id and t.labels @> array[l.name];
  delete from public.task_labels x where x.id = l.id;
  perform set_config('flex.still', 'off', true);
  perform set_config('flex.task', 'off', true);
end $$;
create function public.task_labels_order(p_project uuid, p_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_project(p_project) then raise exception 'Only the project lead and admins can change this'; end if;
  update public.task_labels l set position = x.i from unnest(p_ids) with ordinality x (id, i) where l.id = x.id and l.project_id = p_project;
end $$;

-- Every minute: reminders for tasks that are due soon, from 8 in the morning where the agency is. Once a day: what's been in the
-- trash for 60 days, pictures nothing shows any more, and old news.
create function public.task_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare r record; one public.tasks;
begin
  for r in
    with soon as (
      select t.id, a who, t.due_at, t.workspace_id, (p_now at time zone w.timezone)::date today, coalesce(m.due, true) mail
        from public.tasks t join public.workspaces w on w.id = t.workspace_id cross join unnest(t.assignees) a left join public.projects p on p.id = t.project_id left join public.task_mail m on m.workspace_id = t.workspace_id and m.user_id = a
        where t.done_at is null and t.trashed_at is null and t.due_at between (p_now - interval '1 day')::date and (p_now + interval '16 days')::date and p.archived_at is null
          and extract(hour from p_now at time zone w.timezone) >= 8 and t.due_at between (p_now at time zone w.timezone)::date and (p_now at time zone w.timezone)::date + coalesce(m.due_days, 1)
          and public.on_team(t.workspace_id, a) and (p.id is null or public.project_sees(p, a))),
    fresh as (insert into public.task_reminded (task_id, user_id, due_on) select s.id, s.who, s.due_at from soon s on conflict do nothing returning task_id, user_id)
    select s.workspace_id ws, s.who, s.mail, s.today, array_agg(s.id order by s.due_at, s.id) ids from soon s join fresh f on f.task_id = s.id and f.user_id = s.who group by 1, 2, 3, 4
  loop
    for one in select * from public.tasks x where x.id = any (r.ids) loop perform public.task_tell(one, r.who, 'due', jsonb_build_object('due', one.due_at)); end loop;
    -- One email a day. What's given to someone later that day is in their Inbox.
    if r.mail then
      perform public.mail_put(r.ws, 'team_due', 'due:' || r.ws || ':' || r.who || ':' || r.today, (select u.email::text from auth.users u where u.id = r.who), null, null, null, null, null,
        jsonb_build_object('today', r.today, 'count', cardinality(r.ids), 'tasks', (select jsonb_agg(jsonb_build_object('id', x.id, 'name', public.task_code(x), 'title', x.title, 'due', x.due_at, 'project', (select p.name from public.projects p where p.id = x.project_id)) order by x.due_at, x.id) from (select * from public.tasks y where y.id = any (r.ids) order by y.due_at, y.id limit 10) x)));
    end if;
  end loop;
end $$;

-- Once a day: old trash, old news, and pictures nothing shows any more.
create function public.task_tidy(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare ran date;
begin
  select c.ran_on into ran from public.task_chores c for update skip locked;
  if not found or ran >= p_now::date then return; end if;
  update public.task_chores set ran_on = p_now::date;
  delete from public.tasks x where x.trashed_at < p_now - interval '60 days';
  delete from public.notices n where n.created_at < p_now - interval '180 days' and (n.read_at is not null or n.archived_at is not null);
  -- Every text is read once, however many pictures there are.
  with shown as materialized (
    select distinct m[1] id from (select x.doc from public.tasks x union all select x.doc from public.task_comments x union all select x.doc from public.task_versions x) d
      cross join lateral regexp_matches(d.doc::text, '"file": "([0-9a-f-]{36})"', 'g') m where d.doc is not null)
  delete from public.task_files f where f.inline and f.created_at < p_now - interval '2 days' and f.id::text not in (select s.id from shown s);
end $$;

-- What was there before -----------------------------------------------------------------------------------------------

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure);
begin
  if position(p_from in was) = 0 then raise exception '% has changed: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'company_id' then 'uuid' when 'lead_id' then 'uuid' end$a$, $b$when 'company_id' then 'uuid' when 'lead_id' then 'uuid' when 'default_assignee' then 'uuid' end$b$);
select public.patch_function('public.delete_records(text, uuid[])', $a$if t is null then raise exception 'Unknown record type'; end if;$a$, $b$if t is null then raise exception 'Unknown record type'; end if;
  if p_type = 'task' then return public.task_trash(p_ids); end if;$b$);
select public.patch_function('public.ask_client(uuid, uuid)', $a$x.company_id = c.id and x.done_at is null$a$, $b$x.company_id = c.id and x.done_at is null and x.trashed_at is null$b$);
-- Changing the columns also moves tasks that are archived or in the trash.
select public.patch_function('public.project_states_save(uuid, jsonb, uuid[])', $a$perform 1 from public.projects p where p.id = p_project for update;$a$, $b$perform 1 from public.projects p where p.id = p_project for update;
  perform set_config('flex.task', 'on', true);$b$);
select public.patch_function('public.guard_project()', $a$if new.due_on < new.start_on$a$, $b$if new.default_assignee is not null and new.private and not public.project_sees(new, new.default_assignee) then
    if new.default_assignee is distinct from old.default_assignee then raise exception 'Add this person to the project first'; end if;
    new.default_assignee := null;
  end if;
  if new.due_on < new.start_on$b$);
drop function public.patch_function(text, text, text);

-- New tasks stop going to someone who can't open the project any more. Leaving the team clears it by itself.
create function public.default_left() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.projects p set default_assignee = null where p.workspace_id = old.workspace_id and p.default_assignee = old.user_id and p.private and not public.project_sees(p, old.user_id);
  return null;
end $$;
create trigger default_left after delete on public.project_members for each row execute function public.default_left();
create trigger default_left after update of role on public.workspace_members for each row execute function public.default_left();

-- Labels typed so far become labels with a color. Two spellings of one become one, on every task.
do $$
begin
  perform set_config('flex.task', 'on', true);
  perform set_config('flex.still', 'on', true);
  insert into public.task_labels (workspace_id, project_id, name, color, position)
    select x.workspace_id, x.project_id, x.l, (array['sky', 'violet', 'green', 'amber', 'pink', 'turquoise', 'yellow', 'red'])[1 + (x.n - 1) % 8], x.n from (
      select y.*, row_number() over (partition by y.workspace_id, y.project_id order by y.created_at, y.l)::int n from (
        select distinct on (t.workspace_id, t.project_id, lower(l)) t.workspace_id, t.project_id, l, t.created_at from public.tasks t cross join unnest(t.labels) l order by t.workspace_id, t.project_id, lower(l), t.created_at, l) y) x;
  update public.tasks t set labels = array(select z.name from (select x.name, min(i) i from unnest(t.labels) with ordinality u (l, i) join public.task_labels x on x.workspace_id = t.workspace_id and x.project_id is not distinct from t.project_id and lower(x.name) = lower(u.l) group by x.name) z order by z.i)
    where exists (select 1 from unnest(t.labels) l where not exists (select 1 from public.task_labels x where x.workspace_id = t.workspace_id and x.project_id is not distinct from t.project_id and x.name = l));
  perform set_config('flex.still', 'off', true);
  perform set_config('flex.task', 'off', true);
end $$;
-- Whoever has a task or wrote on it follows it.
insert into public.task_followers (task_id, workspace_id, user_id)
  select t.id, t.workspace_id, a from public.tasks t cross join unnest(t.assignees) a where public.on_team(t.workspace_id, a)
  union select c.task_id, c.workspace_id, c.author_id from public.task_comments c where public.on_team(c.workspace_id, c.author_id)
  union select e.task_id, e.workspace_id, e.actor_id from public.task_events e where e.field = 'created' and public.on_team(e.workspace_id, e.actor_id)
  on conflict do nothing;

revoke execute on function public.rich_clean(jsonb, int), public.rich_text(jsonb), public.rich_mentions(jsonb), public.rich_ready(jsonb), public.can_task(uuid), public.guard_task_part(), public.guard_reaction(), public.guard_draft(),
  public.task_follow(uuid, uuid, uuid), public.task_hearers(public.tasks), public.task_update_mail(public.tasks, public.projects, uuid, text), public.task_tell(public.tasks, uuid, text, jsonb, text), public.task_mention_mail(public.tasks, uuid, text, text, text),
  public.task_event_tell(), public.task_part_event(), public.task_write(uuid, int, jsonb, text), public.task_code(public.tasks), public.task_around(uuid), public.task_relate(uuid, uuid, text), public.task_unrelate(uuid, uuid), public.task_counts(uuid, uuid),
  public.task_find(uuid, text, uuid), public.task_copy(uuid, uuid), public.task_archive(uuid[], boolean), public.task_trash(uuid[]), public.task_can_restore(public.tasks), public.task_trash_list(uuid), public.task_restore(uuid[]), public.task_purge(uuid[]),
  public.tasks_adjust(uuid[], text[], text[], uuid[], uuid[]), public.task_label_save(uuid, uuid, text, text, text, uuid), public.task_label_remove(uuid), public.task_labels_order(uuid, uuid[]), public.task_tick(timestamptz), public.task_tidy(timestamptz), public.default_left() from public, anon, authenticated;
grant execute on function public.can_task(uuid), public.task_write(uuid, int, jsonb, text), public.task_around(uuid), public.task_relate(uuid, uuid, text), public.task_unrelate(uuid, uuid), public.task_counts(uuid, uuid), public.task_find(uuid, text, uuid),
  public.task_copy(uuid, uuid), public.task_archive(uuid[], boolean), public.task_trash(uuid[]), public.task_trash_list(uuid), public.task_restore(uuid[]), public.task_purge(uuid[]), public.tasks_adjust(uuid[], text[], text[], uuid[], uuid[]),
  public.task_label_save(uuid, uuid, text, text, text, uuid), public.task_label_remove(uuid), public.task_labels_order(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.task_tick(timestamptz), public.task_tidy(timestamptz) to service_role;
