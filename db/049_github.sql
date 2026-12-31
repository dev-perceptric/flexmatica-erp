-- Pull requests on tasks (docs/logic.md, section 47). GitHub tells us about them itself, signed with a secret the agency put there,
-- so no key to the code is ever kept here.

create table public.github (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  -- Part of the address GitHub sends to.
  id uuid not null unique default gen_random_uuid(),
  secret text not null,
  heard_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.pulls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  repo_id bigint not null,
  repo text not null check (length(repo) <= 200),
  number int not null,
  title text not null check (length(title) <= 300),
  url text not null check (url ~ '^https://[^\s<>"]+$' and length(url) <= 500),
  state text not null check (state in ('draft', 'open', 'merged', 'closed')),
  author text not null default '' check (length(author) <= 100),
  -- GitHub's own time of this news. Older news that comes late changes nothing.
  updated_at timestamptz not null,
  unique (workspace_id, repo_id, number),
  unique (workspace_id, id)
);
create table public.pull_tasks (
  workspace_id uuid not null,
  pull_id uuid not null,
  task_id uuid not null,
  -- What the task's automations heard last, so the same news twice does nothing.
  told text,
  primary key (pull_id, task_id),
  foreign key (workspace_id, pull_id) references public.pulls (workspace_id, id) on delete cascade,
  foreign key (workspace_id, task_id) references public.tasks (workspace_id, id) on delete cascade
);
create index pull_tasks_task on public.pull_tasks (task_id);
alter table public.github enable row level security;
alter table public.pulls enable row level security;
alter table public.pull_tasks enable row level security;
revoke all on public.github, public.pulls, public.pull_tasks from anon, authenticated;
create policy "the team knows it's there" on public.github for select to authenticated using (public.is_member(workspace_id));
create policy "with the task" on public.pull_tasks for select to authenticated using (public.can_task(task_id));
create policy "with a task" on public.pulls for select to authenticated using (exists (select 1 from public.pull_tasks x where x.pull_id = pulls.id));
grant select (workspace_id, heard_at, created_at) on public.github to authenticated;
grant select on public.pulls, public.pull_tasks to authenticated;
grant all on public.github, public.pulls, public.pull_tasks to service_role;

-- The address and the secret, for owners and admins. A new secret ends the old one at once.
create function public.github_on(p_ws uuid, p_new boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g public.github; fresh text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_admin(p_ws) then raise exception 'Owner or admin access required'; end if;
  insert into public.github as x (workspace_id, secret, created_by) values (p_ws, fresh, auth.uid())
    on conflict (workspace_id) do update set secret = case when p_new then fresh else x.secret end, heard_at = case when p_new then null else x.heard_at end returning * into g;
  return jsonb_build_object('id', g.id, 'secret', g.secret);
end $$;
create function public.github_off(p_ws uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_ws) then raise exception 'Owner or admin access required'; end if;
  delete from public.github g where g.workspace_id = p_ws;
end $$;
create function public.github_secret(p_id uuid) returns text language sql stable security definer set search_path = '' as $$ select g.secret from public.github g where g.id = p_id $$;

alter table public.task_rules drop constraint task_rules_trigger_check, add constraint task_rules_trigger_check check (trigger in ('created', 'changed', 'state', 'assigned', 'comment', 'due', 'pull_opened', 'pull_merged'));

-- News of a pull request, checked and read by the server. Without one: only that GitHub got through.
create function public.github_heard(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare g public.github; r public.pulls; x record; was text;
begin
  update public.github y set heard_at = now() where y.id = p_id returning * into g;
  if g.id is null or p is null then return; end if;
  select y.state into was from public.pulls y where y.workspace_id = g.workspace_id and y.repo_id = (p ->> 'repo_id')::bigint and y.number = (p ->> 'number')::int;
  -- One that names no task isn't kept, unless it did before.
  if was is null and not exists (select 1 from jsonb_array_elements(p -> 'tasks') n join public.projects j on j.workspace_id = g.workspace_id and j.key = split_part(n ->> 'code', '-', 1) join public.tasks t on t.project_id = j.id and t.number = split_part(n ->> 'code', '-', 2)::int and t.trashed_at is null) then return; end if;
  insert into public.pulls as y (workspace_id, repo_id, repo, number, title, url, state, author, updated_at)
    values (g.workspace_id, (p ->> 'repo_id')::bigint, p ->> 'repo', (p ->> 'number')::int, p ->> 'title', p ->> 'url', p ->> 'state', p ->> 'author', (p ->> 'at')::timestamptz)
    on conflict (workspace_id, repo_id, number) do update set repo = excluded.repo, title = excluded.title, url = excluded.url, state = excluded.state, author = excluded.author, updated_at = excluded.updated_at where excluded.updated_at >= y.updated_at returning * into r;
  if r.id is null then return; end if;
  delete from public.pull_tasks y where y.pull_id = r.id and not exists (select 1 from jsonb_array_elements(p -> 'tasks') n join public.projects j on j.workspace_id = g.workspace_id and j.key = split_part(n ->> 'code', '-', 1) join public.tasks t on t.project_id = j.id and t.number = split_part(n ->> 'code', '-', 2)::int where t.id = y.task_id);
  -- Always in the same order, so two at once wait for each other.
  for x in select t.id, bool_or((n ->> 'moves')::boolean) moves from jsonb_array_elements(p -> 'tasks') n join public.projects j on j.workspace_id = g.workspace_id and j.key = split_part(n ->> 'code', '-', 1) join public.tasks t on t.project_id = j.id and t.number = split_part(n ->> 'code', '-', 2)::int and t.trashed_at is null group by t.id order by t.id loop
    perform 1 from public.tasks t where t.id = x.id for update;
    insert into public.pull_tasks (workspace_id, pull_id, task_id) values (g.workspace_id, r.id, x.id) on conflict do nothing;
    select y.told into was from public.pull_tasks y where y.pull_id = r.id and y.task_id = x.id;
    continue when not x.moves or was is not distinct from r.state;
    update public.pull_tasks y set told = r.state where y.pull_id = r.id and y.task_id = x.id;
    if r.state = 'open' then perform public.rules_soon(x.id, array['pull_opened']); elsif r.state = 'merged' then perform public.rules_soon(x.id, array['pull_merged']); end if;
  end loop;
end $$;

revoke execute on function public.github_on(uuid, boolean), public.github_off(uuid), public.github_secret(uuid), public.github_heard(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.github_on(uuid, boolean), public.github_off(uuid) to authenticated;
grant execute on function public.github_secret(uuid), public.github_heard(uuid, jsonb) to service_role;
