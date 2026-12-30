-- Moving in from another app (docs/logic.md, section 44): projects and tasks from the file ClickUp or Asana exports.
-- The browser reads the file. Everything is checked again here, and a batch that comes twice is added once.

create table public.imports (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  source text not null check (source in ('clickup', 'asana')),
  file text not null default '' check (length(file) <= 300),
  made_by uuid default auth.uid() references auth.users (id) on delete set null,
  projects uuid[] not null default '{}',
  -- What the keys in the file became: projects, columns and fields.
  refs jsonb not null default '{}',
  tasks int not null default 0,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  undone_at timestamptz
);
create index imports_ws on public.imports (workspace_id, created_at desc);
create table public.import_rows (
  import_id uuid not null references public.imports (id) on delete cascade,
  key text not null,
  task_id uuid references public.tasks (id) on delete cascade,
  primary key (import_id, key)
);
create index import_rows_task on public.import_rows (task_id);
alter table public.imports enable row level security;
alter table public.import_rows enable row level security;
revoke all on public.imports, public.import_rows from anon, authenticated;
create policy read on public.imports for select to authenticated using (public.is_admin(workspace_id));
grant select (id, workspace_id, source, file, made_by, projects, tasks, created_at, finished_at, undone_at) on public.imports to authenticated;
grant all on public.imports, public.import_rows to service_role;

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;
-- Hundreds of tasks that were already someone's aren't news.
select public.patch_function('public.task_assigned_mail(public.tasks, uuid)', $a$  if who = auth.uid() or t.project_id is null$a$, $b$  if coalesce(current_setting('flex.import', true), '') = 'on' then return; end if;
  if who = auth.uid() or t.project_id is null$b$);
drop function public.patch_function(text, text, text);

-- The import of this person's agency, held until the batch is in.
create function public.import_mine(p_id uuid) returns public.imports language plpgsql security definer set search_path = '' as $$
declare i public.imports;
begin
  select * into i from public.imports x where x.id = p_id for update;
  if i.id is null or not public.is_admin(i.workspace_id) then raise exception 'Import not found'; end if;
  return i;
end $$;

-- Makes the projects with their columns and fields. p_id is the browser's own, so trying again doesn't make them twice.
create function public.import_start(p_id uuid, p_ws uuid, p_source text, p_file text, p_projects jsonb, p_private boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.imports; x jsonb; s jsonb; pid uuid; made uuid; mine jsonb; refs_ jsonb := '{}'; all_ uuid[] := '{}'; n int; client uuid; k text;
begin
  if not public.is_admin(p_ws) then raise exception 'Only owners and admins can move projects in'; end if;
  perform pg_advisory_xact_lock(hashtextextended('import:' || p_id::text, 0));
  select * into i from public.imports y where y.id = p_id;
  if i.id is not null then
    if i.workspace_id <> p_ws then raise exception 'Import not found'; end if;
    return to_jsonb(i.projects);
  end if;
  if jsonb_typeof(p_projects) is distinct from 'array' or jsonb_array_length(p_projects) not between 1 and 200 then raise exception 'Move in 1 to 200 projects at a time'; end if;
  for x in select * from jsonb_array_elements(p_projects) loop
    k := x ->> 'key';
    select c.id into client from public.companies c where c.id = (x ->> 'company')::uuid and c.workspace_id = p_ws;
    pid := public.project_new(p_ws, left(btrim(x ->> 'name'), 200), client, coalesce(p_private, false), auth.uid());
    all_ := all_ || pid;
    mine := jsonb_build_object('p:' || k, pid);
    if jsonb_typeof(x -> 'states') = 'array' then
      if jsonb_array_length(x -> 'states') not between 2 and 20 then raise exception 'A project has 2 to 20 columns'; end if;
      delete from public.project_states y where y.project_id = pid;
      n := 0;
      for s in select * from jsonb_array_elements(x -> 'states') loop
        n := n + 1;
        insert into public.project_states (project_id, name, kind, position) values (pid, left(btrim(s ->> 'name'), 60), s ->> 'kind', n) returning id into made;
        mine := mine || jsonb_build_object('s:' || k || ':' || (s ->> 'key'), made);
      end loop;
      if public.project_state(pid, array['backlog', 'todo', 'doing']) is null or public.project_state(pid, array['done']) is null then raise exception 'Each project needs a status for open tasks and one for finished tasks'; end if;
    end if;
    if jsonb_typeof(x -> 'fields') = 'array' and jsonb_array_length(x -> 'fields') > 0 then
      update public.projects y set parts = array_append(y.parts, 'types') where y.id = pid and not 'types' = any (y.parts);
      n := 0;
      for s in select * from jsonb_array_elements(x -> 'fields') loop
        n := n + 1;
        insert into public.task_fields (workspace_id, project_id, name, kind, options, position) values (p_ws, pid, left(btrim(s ->> 'name'), 60), s ->> 'kind', coalesce(s -> 'options', '[]'), n) returning id into made;
        mine := mine || jsonb_build_object('f:' || k || ':' || (s ->> 'key'), made);
      end loop;
    end if;
    -- In a private project someone has to be a member to have a task.
    if p_private then
      insert into public.project_members (project_id, workspace_id, user_id) select distinct pid, p_ws, m::uuid from jsonb_array_elements_text(coalesce(x -> 'people', '[]')) m where public.on_team(p_ws, m::uuid) on conflict do nothing;
    end if;
    refs_ := refs_ || mine;
  end loop;
  insert into public.imports (id, workspace_id, source, file, projects, refs) values (p_id, p_ws, p_source, left(coalesce(p_file, ''), 300), all_, refs_);
  return to_jsonb(all_);
end $$;

-- Up to 200 tasks, a parent before what's inside it. Answers how many are in by now.
create function public.import_tasks(p_id uuid, p_rows jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare i public.imports := public.import_mine(p_id); x jsonb; c jsonb; p public.projects; up uuid; made uuid; first_ date; due date; got int := 0; f jsonb; born timestamptz;
begin
  if i.undone_at is not null then raise exception 'This import was undone'; end if;
  if i.finished_at is not null then return i.tasks; end if;
  -- Read once here, and not again from the table for every field.
  i.refs := i.refs || '{}';
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Up to 200 tasks at a time'; end if;
  if i.tasks + jsonb_array_length(p_rows) > 20200 then raise exception 'Up to 20,000 tasks in one import'; end if;
  perform set_config('flex.task', 'on', true); perform set_config('flex.still', 'on', true); perform set_config('flex.copy', 'on', true); perform set_config('flex.import', 'on', true);
  for x in select * from jsonb_array_elements(p_rows) loop
    continue when exists (select 1 from public.import_rows r where r.import_id = i.id and r.key = x ->> 'key');
    select * into p from public.projects y where y.id = (i.refs ->> ('p:' || (x ->> 'project')))::uuid and y.workspace_id = i.workspace_id;
    -- Someone deleted this project meanwhile.
    if p.id is null then
      insert into public.import_rows (import_id, key) values (i.id, x ->> 'key'); continue;
    end if;
    select r.task_id into up from public.import_rows r join public.tasks t on t.id = r.task_id where r.import_id = i.id and r.key = x ->> 'up' and t.trashed_at is null and t.archived_at is null;
    first_ := (x ->> 'start_on')::date; due := (x ->> 'due_at')::date;
    if first_ > due then first_ := null; end if;
    born := least(coalesce((x ->> 'created_at')::timestamptz, (x ->> 'done_at')::timestamptz, now()), now());
    select coalesce(jsonb_object_agg(i.refs ->> ('f:' || (x ->> 'project') || ':' || e.key), e.value), '{}') into f from jsonb_each(coalesce(x -> 'fields', '{}')) e where i.refs ? ('f:' || (x ->> 'project') || ':' || e.key);
    insert into public.tasks (workspace_id, project_id, parent_id, state_id, title, description, doc, priority, assignees, labels, estimate, start_on, due_at, created_at, done_at, fields, owner_id)
      values (i.workspace_id, p.id, up, (i.refs ->> ('s:' || (x ->> 'project') || ':' || (x ->> 'state')))::uuid, left(coalesce(nullif(btrim(x ->> 'title'), ''), 'Untitled'), 300), left(coalesce(x ->> 'description', ''), 20000), nullif(x -> 'doc', 'null'),
        coalesce(x ->> 'priority', 'none'), array(select a::uuid from jsonb_array_elements_text(coalesce(x -> 'assignees', '[]')) a where public.on_team(i.workspace_id, a::uuid) and public.project_sees(p, a::uuid) limit 20),
        array(select left(l, 60) from jsonb_array_elements_text(coalesce(x -> 'labels', '[]')) l limit 12), case when (x ->> 'estimate')::numeric between 0.01 and 99999 then (x ->> 'estimate')::numeric end,
        first_, due, born, case when x ->> 'done_at' is not null then greatest(born, least((x ->> 'done_at')::timestamptz, now())) end, f, auth.uid()) returning id into made;
    insert into public.import_rows (import_id, key, task_id) values (i.id, x ->> 'key', made);
    insert into public.task_links (workspace_id, task_id, url, title) select i.workspace_id, made, l ->> 'url', left(coalesce(l ->> 'title', ''), 200) from jsonb_array_elements(coalesce(x -> 'links', '[]')) l where l ->> 'url' ~* '^https?://[^\s<>"]+$' and length(l ->> 'url') <= 2000 limit 50;
    for c in select * from jsonb_array_elements(coalesce(x -> 'comments', '[]')) limit 200 loop
      continue when coalesce(btrim(c ->> 'text'), '') = '';
      insert into public.task_comments (workspace_id, task_id, author_id, body, created_at) values (i.workspace_id, made, (select (c ->> 'by')::uuid where public.on_team(i.workspace_id, (c ->> 'by')::uuid)), left(c ->> 'text', 10000), least(coalesce((c ->> 'at')::timestamptz, now()), now()));
    end loop;
    got := got + 1;
  end loop;
  -- Whoever moves everyone in would otherwise follow all of it.
  delete from public.task_followers w using public.import_rows r, public.tasks t where r.import_id = i.id and w.task_id = r.task_id and t.id = r.task_id and w.user_id = auth.uid() and not auth.uid() = any (t.assignees)
    and r.key in (select y ->> 'key' from jsonb_array_elements(p_rows) y);
  perform set_config('flex.task', 'off', true); perform set_config('flex.still', 'off', true); perform set_config('flex.copy', 'off', true); perform set_config('flex.import', 'off', true);
  update public.imports y set tasks = y.tasks + got where y.id = i.id;
  return i.tasks + got;
end $$;

-- The last step: which task waits for which. p_ties has pairs of keys, the first one blocks the second.
create function public.import_finish(p_id uuid, p_ties jsonb default '[]') returns int language plpgsql security definer set search_path = '' as $$
declare i public.imports := public.import_mine(p_id);
begin
  if i.undone_at is not null then raise exception 'This import was undone'; end if;
  if i.finished_at is not null then return i.tasks; end if;
  if jsonb_typeof(p_ties) is distinct from 'array' or jsonb_array_length(p_ties) > 20000 then raise exception 'Too many related tasks'; end if;
  insert into public.task_relations (workspace_id, a, b, kind)
    select distinct i.workspace_id, a.task_id, b.task_id, 'blocks' from jsonb_array_elements(p_ties) t join public.import_rows a on a.import_id = i.id and a.key = t ->> 0 join public.import_rows b on b.import_id = i.id and b.key = t ->> 1
      where a.task_id <> b.task_id and not exists (select 1 from jsonb_array_elements(p_ties) o where o ->> 0 = t ->> 1 and o ->> 1 = t ->> 0) on conflict do nothing;
  update public.imports y set finished_at = now() where y.id = i.id;
  return i.tasks;
end $$;

-- Takes an import back: its projects go, with everything in them.
create function public.import_undo(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i public.imports := public.import_mine(p_id);
begin
  if i.undone_at is not null then return; end if;
  if exists (select 1 from public.time_entries e where e.project_id = any (i.projects)) then raise exception 'Time was logged on these projects, so they stay. You can archive them instead.'; end if;
  delete from public.projects p where p.id = any (i.projects) and p.workspace_id = i.workspace_id;
  update public.imports y set undone_at = now() where y.id = i.id;
end $$;

revoke execute on function public.import_mine(uuid), public.import_start(uuid, uuid, text, text, jsonb, boolean), public.import_tasks(uuid, jsonb), public.import_finish(uuid, jsonb), public.import_undo(uuid) from public, anon, authenticated;
grant execute on function public.import_start(uuid, uuid, text, text, jsonb, boolean), public.import_tasks(uuid, jsonb), public.import_finish(uuid, jsonb), public.import_undo(uuid) to authenticated, service_role;
