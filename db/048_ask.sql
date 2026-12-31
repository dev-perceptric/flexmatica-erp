-- Asking the AI about work, and letting it change tasks after a yes (docs/logic.md, section 46). Everything here that reads or
-- changes tasks runs with the rights of the person who asks, so the same row rules decide as on every screen.

create table public.ai_chats (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null,
  title text not null default '' check (length(title) <= 120),
  -- What the AI reads back, letter by letter as it was: it refuses its own thoughts when anything before them changed, and jsonb
  -- would put the keys in another order. Only the server sees it.
  messages text not null default '[]',
  -- What the person sees.
  shown jsonb not null default '[]' check (jsonb_typeof(shown) = 'array'),
  -- A change that waits for a yes: {call, kind, do, say}.
  waits jsonb,
  busy_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index ai_chats_user on public.ai_chats (user_id, workspace_id, updated_at desc);
create index ai_chats_old on public.ai_chats (updated_at);
create table public.ai_uses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  tokens_in int not null default 0,
  tokens_out int not null default 0,
  created_at timestamptz not null default now()
);
create index ai_uses_recent on public.ai_uses (workspace_id, created_at);
create index ai_uses_day on public.ai_uses (created_at);
alter table public.ai_chats enable row level security;
alter table public.ai_uses enable row level security;
create policy "your own" on public.ai_chats for select to authenticated using (user_id = auth.uid() and public.is_member(workspace_id));
create policy "your own goes" on public.ai_chats for delete to authenticated using (user_id = auth.uid());
revoke all on public.ai_chats, public.ai_uses from anon, authenticated;
grant select (id, workspace_id, user_id, title, shown, waits, busy_until, created_at, updated_at), delete on public.ai_chats to authenticated;
grant all on public.ai_chats, public.ai_uses to service_role;

-- A turn starts: with a question, or with a yes or no to the change that waits. One at a time in a chat.
create function public.ai_open(p_ws uuid, p_chat uuid, p_text text, p_yes boolean, p_call text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.ai_chats; w public.workspaces; use_ uuid;
begin
  if not public.is_member(p_ws) then raise exception 'Agency not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai:' || p_ws::text, 0));
  if p_chat is null then
    if p_yes is not null or coalesce(btrim(p_text), '') = '' then raise exception 'Question required'; end if;
  else
    select * into c from public.ai_chats x where x.id = p_chat and x.user_id = auth.uid() and x.workspace_id = p_ws for update;
    if c.id is null then raise exception 'This chat was deleted'; end if;
    if c.busy_until > now() then raise exception 'The AI is still answering'; end if;
    if p_yes is not null and c.waits is null then raise exception 'This was already answered'; end if;
    -- A yes is to the change on the screen. Another window may have asked for another one since.
    if p_yes is not null and c.waits ->> 'call' is distinct from p_call then raise exception 'Another change waits in this chat now. Please open the chat again.'; end if;
    if length(c.messages) > 600000 then raise exception 'This chat is full. Please start a new one.'; end if;
  end if;
  if (select count(*) from public.ai_uses u where u.workspace_id = p_ws and u.user_id = auth.uid() and u.created_at > now() - interval '1 hour') >= 60 then raise exception 'Hourly AI limit reached. Please try again later.'; end if;
  if (select count(*) from public.ai_uses u where u.workspace_id = p_ws and u.created_at > now() - interval '1 day') >= 500 then raise exception 'Daily AI limit reached. Please try again tomorrow.'; end if;
  if (select count(*) from public.ai_uses u where u.created_at > now() - interval '1 day') >= 5000 then raise exception 'AI is busy. Please try again later.'; end if;
  insert into public.ai_uses (workspace_id, user_id) values (p_ws, auth.uid()) returning id into use_;
  if p_chat is null then
    insert into public.ai_chats as x (workspace_id, user_id, title, busy_until) values (p_ws, auth.uid(), left(regexp_replace(btrim(p_text), '\s+', ' ', 'g'), 80), now() + interval '5 minutes') returning * into c;
  else
    -- What waited is taken out here, so a second click can't do it twice.
    update public.ai_chats x set busy_until = now() + interval '5 minutes', waits = null where x.id = c.id;
  end if;
  -- The question shows at once, also where the answer goes on without its window.
  if coalesce(p_text, '') <> '' then update public.ai_chats x set shown = x.shown || jsonb_build_object('who', 'you', 'text', p_text) where x.id = c.id; end if;
  select * into w from public.workspaces x where x.id = p_ws;
  return jsonb_build_object('chat', c.id, 'use', use_, 'messages', c.messages, 'shown', c.shown, 'waits', c.waits,
    'me', jsonb_build_object('ws', w.id, 'user', auth.uid(), 'email', (select u.email from auth.users u where u.id = auth.uid()), 'agency', w.name, 'timezone', w.timezone, 'currency', w.currency, 'today', public.agency_today(w.id)),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'role', m.role) order by u.email), '[]') from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws));
end $$;
create function public.ai_close(p_chat uuid, p_use uuid, p_messages text, p_shown jsonb, p_waits jsonb, p_in int, p_out int) returns void language sql security definer set search_path = '' as $$
  update public.ai_uses u set tokens_in = p_in, tokens_out = p_out where u.id = p_use;
  update public.ai_chats c set messages = p_messages, shown = p_shown, waits = p_waits, busy_until = null, updated_at = now() where c.id = p_chat;
$$;
create function public.ai_mine(p_chat uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ai_chats c where c.id = p_chat and c.user_id = auth.uid());
$$;
create function public.ai_tidy(p_now timestamptz) returns void language sql security definer set search_path = '' as $$
  delete from public.ai_chats c where c.updated_at < p_now - interval '30 days';
  delete from public.ai_uses u where u.created_at < p_now - interval '400 days';
$$;

-- Finding what someone means, by its name. What isn't clear is said, so the AI can ask.
create function public.ai_person(p_ws uuid, p_name text) returns uuid language plpgsql stable set search_path = '' as $$
declare ids uuid[]; one text := lower(btrim(p_name));
begin
  if one in ('me', 'myself') then return auth.uid(); end if;
  select array_agg(t.user_id) into ids from public.team(p_ws) t where t.user_id is not null and (lower(t.email) = one or t.user_id::text = one);
  if ids is null then select array_agg(t.user_id) into ids from public.team(p_ws) t where t.user_id is not null and starts_with(lower(t.email), one); end if;
  if cardinality(ids) = 1 then return ids[1]; end if;
  raise exception '%', case when ids is null then format('Nobody on the team is called "%s"', p_name) else format('More than one person fits "%s". Use the full email address.', p_name) end;
end $$;
create function public.ai_project(p_ws uuid, p_name text) returns uuid language plpgsql stable set search_path = '' as $$
declare ids uuid[]; one text := lower(btrim(p_name));
begin
  select array_agg(p.id) into ids from public.projects p where p.workspace_id = p_ws and (p.id::text = one or lower(p.key) = one or lower(p.name) = one);
  if ids is null then select array_agg(p.id) into ids from public.projects p where p.workspace_id = p_ws and p.archived_at is null and strpos(lower(p.name), one) > 0; end if;
  if cardinality(ids) = 1 then return ids[1]; end if;
  raise exception '%', case when ids is null then format('No project "%s"', p_name) else format('More than one project fits "%s". Use its key.', p_name) end;
end $$;
create function public.ai_task_id(p_ws uuid, p_ref text) returns uuid language plpgsql stable set search_path = '' as $$
declare id_ uuid; one text := upper(btrim(p_ref));
begin
  if lower(one) ~ '^[0-9a-f]{8}-[0-9a-f-]{27}$' then select t.id into id_ from public.tasks t where t.workspace_id = p_ws and t.id = lower(one)::uuid;
  elsif one ~ '^[A-Z0-9]+-\d{1,9}$' then select t.id into id_ from public.projects p join public.tasks t on t.project_id = p.id where p.workspace_id = p_ws and p.key = split_part(one, '-', 1) and t.number = split_part(one, '-', 2)::int; end if;
  if id_ is null then raise exception '%', format('No task "%s". Look it up first and use its code or id.', p_ref); end if;
  return id_;
end $$;
create function public.ai_state(p_project uuid, p_name text) returns uuid language plpgsql stable set search_path = '' as $$
declare id_ uuid;
begin
  select s.id into id_ from public.project_states s where s.project_id = p_project and lower(s.name) = lower(btrim(p_name)) limit 1;
  if id_ is null then raise exception '%', format('No status "%s" there. The statuses are: %s', p_name, (select string_agg(s.name, ', ' order by s.position) from public.project_states s where s.project_id = p_project)); end if;
  return id_;
end $$;
create function public.ai_names(p_ws uuid, p_ids uuid[]) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(t.email order by t.email), '[]') from public.team(p_ws) t where t.user_id = any (p_ids);
$$;
create function public.ai_ref(t public.tasks) returns text language sql stable set search_path = '' as $$
  select concat_ws(' ', (select p.key || '-' || t.number from public.projects p where p.id = t.project_id), t.title);
$$;

-- What it can look at -------------------------------------------------------------------------------------------------

create function public.ai_projects(p_ws uuid, p_find text) returns jsonb language sql stable set search_path = '' as $$
  with p as (select x.*, c.name client from public.projects x left join public.companies c on c.id = x.company_id where x.workspace_id = p_ws and x.archived_at is null and (p_find is null or strpos(lower(concat_ws(' ', x.key, x.name, c.name)), lower(p_find)) > 0) order by x.name limit 60)
  select jsonb_build_object('projects', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('project_id', p.id, 'key', p.key, 'name', p.name, 'client', p.client, 'health', p.status, 'start', p.start_on, 'due', p.due_on, 'lead', (public.ai_names(p_ws, array[p.lead_id]) ->> 0),
    'open_tasks', n.open_, 'done_tasks', n.done_, 'overdue_tasks', n.late, 'statuses', (select jsonb_agg(jsonb_build_object('name', s.name, 'kind', s.kind) order by s.position) from public.project_states s where s.project_id = p.id))) order by p.name), '[]'))
  from p cross join lateral (select count(*) filter (where s.kind not in ('done', 'cancelled')) open_, count(*) filter (where s.kind = 'done') done_, count(*) filter (where s.kind not in ('done', 'cancelled') and t.due_at < public.agency_today(p_ws)) late
    from public.tasks t join public.project_states s on s.id = t.state_id where t.project_id = p.id) n;
$$;

create function public.ai_tasks(p_ws uuid, p jsonb) returns jsonb language plpgsql stable set search_path = '' as $$
declare who uuid; proj uuid; today_ date := public.agency_today(p_ws); out jsonb;
begin
  if p ? 'assignee' and lower(p ->> 'assignee') <> 'nobody' then who := public.ai_person(p_ws, p ->> 'assignee'); end if;
  if p ? 'project' then proj := public.ai_project(p_ws, p ->> 'project'); end if;
  with hit as (
    select t.*, x.key, x.name project, c.name client, coalesce(s.name, case when t.done_at is null then 'To do' else 'Done' end) status, coalesce(s.kind, case when t.done_at is null then 'todo' else 'done' end) kind
    from public.tasks t left join public.projects x on x.id = t.project_id left join public.project_states s on s.id = t.state_id left join public.companies c on c.id = coalesce(t.company_id, x.company_id)
    where t.workspace_id = p_ws and (proj is null or t.project_id = proj) and (t.archived_at is null or coalesce((p ->> 'archived')::boolean, false))
      and (who is null or t.assignees @> array[who]) and (lower(p ->> 'assignee') is distinct from 'nobody' or t.assignees = '{}')
      and (not p ? 'text' or public.has_words(concat_ws(' ', x.key || '-' || t.number, t.title, t.description), regexp_split_to_array(lower(btrim(p ->> 'text')), '\s+')))
      and (not p ? 'client' or strpos(lower(c.name), lower(p ->> 'client')) > 0) and (not p ? 'priority' or t.priority = p ->> 'priority') and (not p ? 'label' or exists (select 1 from unnest(t.labels) l where lower(l) = lower(p ->> 'label')))
      and (not p ? 'due_from' or t.due_at >= (p ->> 'due_from')::date) and (not p ? 'due_to' or t.due_at <= (p ->> 'due_to')::date)
      and (not p ? 'done_from' or t.done_at >= (p ->> 'done_from')::date) and (not p ? 'done_to' or t.done_at < (p ->> 'done_to')::date + 1) and (not p ? 'created_from' or t.created_at >= (p ->> 'created_from')::date)),
  kept as (select * from hit h where (not p ? 'status' or lower(h.status) = lower(p ->> 'status'))
      and case coalesce(p ->> 'state', case when p ?| array['status', 'done_from', 'done_to'] then 'all' else 'open' end) when 'all' then true when 'open' then h.kind not in ('done', 'cancelled') when 'overdue' then h.kind not in ('done', 'cancelled') and h.due_at < today_ else h.kind = p ->> 'state' end),
  shown as (select * from kept k order by k.kind in ('done', 'cancelled'), case when k.kind = 'done' then k.done_at end desc, k.due_at nulls last, array_position(array['urgent', 'high', 'medium', 'low', 'none'], k.priority), k.created_at desc limit least(coalesce((p ->> 'limit')::int, 30), 60))
  select jsonb_build_object('found', (select count(*) from kept), 'tasks', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('task_id', s.id, 'code', s.key || '-' || s.number, 'title', s.title, 'project', s.project, 'client', s.client, 'status', s.status, 'status_kind', s.kind,
    'priority', nullif(s.priority, 'none'), 'assignees', nullif(public.ai_names(p_ws, s.assignees), '[]'), 'start', s.start_on, 'due', s.due_at, 'days_late', case when s.kind not in ('done', 'cancelled') and s.due_at < today_ then today_ - s.due_at end, 'done', s.done_at::date, 'labels', nullif(to_jsonb(s.labels), '[]'), 'estimate', s.estimate))), '[]')) into out from shown s;
  return out;
end $$;

-- Which tasks one waits for, and which wait for it. Only ids: the tasks themselves are read with the person's own rights.
create function public.ai_ties(p_task uuid) returns table (id uuid, first boolean) language sql stable security definer set search_path = '' as $$
  select case when r.a = p_task then r.b else r.a end, r.b = p_task from public.task_relations r where p_task in (r.a, r.b) and r.kind = 'blocks' and public.can_task(p_task);
$$;
create function public.ai_task(p_ws uuid, p_ref text) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('task_id', t.id, 'code', p.key || '-' || t.number, 'title', t.title, 'project', p.name, 'client', c.name, 'status', coalesce(s.name, case when t.done_at is null then 'To do' else 'Done' end), 'priority', t.priority, 'assignees', public.ai_names(p_ws, t.assignees),
    'start', t.start_on, 'due', t.due_at, 'done', t.done_at, 'created', t.created_at, 'estimate', t.estimate, 'labels', t.labels, 'client_sees_it', t.shared, 'archived', t.archived_at is not null, 'description', left(t.description, 8000),
    'parent', (select public.ai_ref(x) from public.tasks x where x.id = t.parent_id), 'subtasks', (select jsonb_agg(public.ai_ref(x) order by x.number) from public.tasks x where x.parent_id = t.id),
    'waits_for', (select jsonb_agg(public.ai_ref(x)) from public.ai_ties(t.id) r join public.tasks x on x.id = r.id where r.first), 'holds_up', (select jsonb_agg(public.ai_ref(x)) from public.ai_ties(t.id) r join public.tasks x on x.id = r.id where not r.first),
    'hours_logged', (select round(sum(e.minutes) / 60.0, 2) from public.time_entries e where e.task_id = t.id),
    'comments', (select jsonb_agg(jsonb_build_object('by', coalesce(m.by_name, m.by_rule, public.ai_names(p_ws, array[m.author_id]) ->> 0), 'at', m.created_at, 'text', left(m.body, 1500)) order by m.created_at) from (select * from public.task_comments y where y.task_id = t.id order by y.created_at desc limit 25) m)))
  from public.tasks t left join public.projects p on p.id = t.project_id left join public.project_states s on s.id = t.state_id left join public.companies c on c.id = coalesce(t.company_id, p.company_id) where t.id = public.ai_task_id(p_ws, p_ref);
$$;

create function public.ai_time(p_ws uuid, p_from date, p_to date, p_project text, p_person text, p_by text) returns jsonb language plpgsql stable set search_path = '' as $$
declare proj uuid; who uuid;
begin
  if p_project is not null then proj := public.ai_project(p_ws, p_project); end if;
  if p_person is not null then who := public.ai_person(p_ws, p_person); end if;
  return (with e as (select x.*, case p_by when 'person' then coalesce(public.ai_names(p_ws, array[x.user_id]) ->> 0, x.person) when 'client' then coalesce(c.name, 'No client') when 'task' then coalesce(p.key || '-' || t.number || ' ' || t.title, x.title) else p.name end as name
      from public.time_entries x join public.projects p on p.id = x.project_id left join public.companies c on c.id = p.company_id left join public.tasks t on t.id = x.task_id
      where x.workspace_id = p_ws and x.day between p_from and p_to and (proj is null or x.project_id = proj) and (who is null or x.user_id = who)),
    g as (select e.name, sum(e.minutes) m, coalesce(sum(e.minutes) filter (where e.billable), 0) b from e group by e.name order by 2 desc limit 60)
    select jsonb_build_object('from', p_from, 'to', p_to, 'hours', round(coalesce((select sum(e.minutes) from e), 0) / 60.0, 2), 'billable_hours', round(coalesce((select sum(e.minutes) from e where e.billable), 0) / 60.0, 2),
      'rows', coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'hours', round(g.m / 60.0, 2), 'billable_hours', round(g.b / 60.0, 2)) order by g.m desc), '[]')) from g);
end $$;

-- What it can change --------------------------------------------------------------------------------------------------

-- Turns names into the real things and says, in words, what would change. Nothing is saved here.
create function public.ai_plan(p_ws uuid, p_kind text, p jsonb) returns jsonb language plpgsql stable set search_path = '' as $$
declare x jsonb; do_ jsonb := '[]'; say jsonb := '[]'; one jsonb; lines jsonb; proj uuid; pname text; st uuid; people uuid[]; t public.tasks; seen uuid[] := '{}'; old text;
begin
  if p_kind = 'comment' then
    select * into t from public.tasks y where y.id = public.ai_task_id(p_ws, p ->> 'task');
    return jsonb_build_object('do', jsonb_build_array(jsonb_build_object('task', t.id, 'text', p ->> 'text')), 'say', jsonb_build_array(jsonb_build_object('id', t.id, 'title', public.ai_ref(t), 'text', p ->> 'text')));
  end if;
  for x in select v from jsonb_array_elements(p -> 'tasks') v loop
    x := jsonb_strip_nulls(x) || (select coalesce(jsonb_object_agg(k, 'null'::jsonb), '{}') from jsonb_array_elements_text(coalesce(x -> 'clear', '[]')) k where k in ('due', 'start', 'estimate', 'description', 'parent'));
    lines := '[]'; proj := null; st := null; people := null; t := null;
    if p_kind = 'change' then
      select * into t from public.tasks y where y.id = public.ai_task_id(p_ws, x ->> 'task') ;
      if t.id = any (seen) then raise exception '%', format('%s is in the list twice', public.ai_ref(t)); end if;
      seen := seen || t.id;
      if t.archived_at is not null then raise exception '%', format('%s is archived, so it can''t be changed', public.ai_ref(t)); end if;
      one := jsonb_build_object('id', t.id);
    else
      if coalesce(btrim(x ->> 'title'), '') = '' then raise exception 'A task needs a title'; end if;
      one := jsonb_build_object('title', left(btrim(x ->> 'title'), 500));
    end if;
    -- A subtask is in its parent's project, unless it's in one already.
    if x ->> 'parent' is not null and not x ? 'project' and t.project_id is null then
      x := x || jsonb_build_object('project', (select y.project_id from public.tasks y where y.id = public.ai_task_id(p_ws, x ->> 'parent')));
      if x ->> 'project' is null then raise exception 'A parent task has to be in a project'; end if;
    end if;
    if x ? 'project' then
      proj := public.ai_project(p_ws, x ->> 'project');
      select y.name into pname from public.projects y where y.id = proj and y.archived_at is null;
      if pname is null then raise exception 'That project is archived'; end if;
      if proj is distinct from t.project_id then one := one || jsonb_build_object('project_id', proj); lines := lines || jsonb_build_object('what', 'Project', 'was', (select y.name from public.projects y where y.id = t.project_id), 'now', pname); end if;
    end if;
    -- What moving to another project does by itself.
    if proj is not null and t.project_id is not null and proj <> t.project_id then
      if exists (select 1 from public.tasks y where y.parent_id = t.id) then lines := lines || jsonb_build_object('what', 'Subtasks', 'was', null, 'now', format('%s move along', (select count(*) from public.tasks y where y.parent_id = t.id))); end if;
      if not x ? 'status' then
        select s.name into old from public.project_states z join public.project_states s on s.project_id = proj where z.id = t.state_id order by s.kind = z.kind desc, array_position(case when t.done_at is null then array['todo', 'backlog', 'doing'] else array['done', 'cancelled'] end, s.kind) nulls last, s.position limit 1;
        if old is distinct from (select s.name from public.project_states s where s.id = t.state_id) then lines := lines || jsonb_build_object('what', 'Status', 'was', (select s.name from public.project_states s where s.id = t.state_id), 'now', old); end if;
      end if;
      if t.cycle_id is not null then lines := lines || jsonb_build_object('what', 'Cycle', 'was', (select c.name from public.cycles c where c.id = t.cycle_id), 'now', null); end if;
      if t.milestone_id is not null then lines := lines || jsonb_build_object('what', 'Milestone', 'was', (select m.name from public.milestones m where m.id = t.milestone_id), 'now', null); end if;
      if t.modules <> '{}' then lines := lines || jsonb_build_object('what', 'Modules', 'was', (select jsonb_agg(m.name) from public.modules m where m.id = any (t.modules)), 'now', null); end if;
      if t.shared then lines := lines || jsonb_build_object('what', 'Visible to client', 'was', 'Yes', 'now', 'No'); end if;
    end if;
    proj := coalesce(proj, t.project_id);
    -- Without a project, a task is its maker's.
    if p_kind = 'create' and proj is null and coalesce(x -> 'assignees', '[]') = '[]' then
      one := one || jsonb_build_object('assignees', array[auth.uid()]); lines := lines || jsonb_build_object('what', 'Assignees', 'was', null, 'now', public.ai_names(p_ws, array[auth.uid()])); x := x - 'assignees';
    end if;
    if x ? 'title' and p_kind = 'change' and btrim(x ->> 'title') <> t.title then one := one || jsonb_build_object('title', left(btrim(x ->> 'title'), 500)); lines := lines || jsonb_build_object('what', 'Title', 'was', t.title, 'now', btrim(x ->> 'title')); end if;
    if x ? 'status' then
      if proj is not null then
        st := public.ai_state(proj, x ->> 'status');
        if st is distinct from t.state_id then one := one || jsonb_build_object('state_id', st); lines := lines || jsonb_build_object('what', 'Status', 'was', (select s.name from public.project_states s where s.id = t.state_id), 'now', (select s.name from public.project_states s where s.id = st)); end if;
      elsif lower(x ->> 'status') in ('done', 'to do') then
        if (lower(x ->> 'status') = 'done') <> (t.done_at is not null) then one := one || jsonb_build_object('done_at', case when lower(x ->> 'status') = 'done' then to_jsonb(now()) else 'null' end); lines := lines || jsonb_build_object('what', 'Status', 'was', case when t.done_at is null then 'To do' else 'Done' end, 'now', x ->> 'status'); end if;
      else raise exception 'A task without a project is either Done or To do'; end if;
    end if;
    if x ? 'priority' and x ->> 'priority' is distinct from coalesce(t.priority, 'none') then one := one || jsonb_build_object('priority', x -> 'priority'); lines := lines || jsonb_build_object('what', 'Priority', 'was', t.priority, 'now', x ->> 'priority'); end if;
    if x ? 'assignees' then
      people := array(select distinct public.ai_person(p_ws, n) from jsonb_array_elements_text(x -> 'assignees') n);
      if p_kind = 'create' or not (people @> t.assignees and t.assignees @> people) then one := one || jsonb_build_object('assignees', people); lines := lines || jsonb_build_object('what', 'Assignees', 'was', public.ai_names(p_ws, t.assignees), 'now', public.ai_names(p_ws, people)); end if;
    end if;
    if x ? 'due' and (x ->> 'due')::date is distinct from t.due_at then one := one || jsonb_build_object('due_at', x -> 'due'); lines := lines || jsonb_build_object('what', 'Due date', 'was', t.due_at, 'now', x -> 'due'); end if;
    if x ? 'start' and (x ->> 'start')::date is distinct from t.start_on then one := one || jsonb_build_object('start_on', x -> 'start'); lines := lines || jsonb_build_object('what', 'Start date', 'was', t.start_on, 'now', x -> 'start'); end if;
    if x ? 'estimate' and (x ->> 'estimate')::numeric is distinct from t.estimate then one := one || jsonb_build_object('estimate', x -> 'estimate'); lines := lines || jsonb_build_object('what', 'Estimate', 'was', t.estimate, 'now', x -> 'estimate'); end if;
    if x ? 'labels' and x -> 'labels' <> to_jsonb(coalesce(t.labels, '{}')) then one := one || jsonb_build_object('labels', x -> 'labels'); lines := lines || jsonb_build_object('what', 'Labels', 'was', t.labels, 'now', x -> 'labels'); end if;
    if x ? 'description' and coalesce(x ->> 'description', '') <> coalesce(t.description, '') then one := one || jsonb_build_object('description', coalesce(x ->> 'description', '')); lines := lines || jsonb_build_object('what', 'Description', 'was', left(t.description, 2000), 'now', x -> 'description'); end if;
    if x ? 'parent' then
      declare up uuid := case when x ->> 'parent' is not null then public.ai_task_id(p_ws, x ->> 'parent') end; begin
        if up is distinct from t.parent_id then one := one || jsonb_build_object('parent_id', up); lines := lines || jsonb_build_object('what', 'Parent task', 'was', (select public.ai_ref(y) from public.tasks y where y.id = t.parent_id), 'now', (select public.ai_ref(y) from public.tasks y where y.id = up)); end if;
      end;
    end if;
    if p_kind = 'change' and lines = '[]' then continue; end if;
    do_ := do_ || one; say := say || jsonb_build_object('id', t.id, 'title', case when t.id is null then one ->> 'title' else public.ai_ref(t) end, 'lines', lines);
  end loop;
  if do_ = '[]' then raise exception 'Nothing would change: it already is like that'; end if;
  return jsonb_build_object('do', do_, 'say', say);
end $$;

-- All of it or nothing.
create function public.ai_do(p_ws uuid, p_kind text, p_do jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare x jsonb; k text; made public.tasks; out jsonb := '[]'; first_ text;
begin
  if not public.is_member(p_ws) then raise exception 'Agency not found'; end if;
  for x in select v from jsonb_array_elements(p_do) with ordinality y (v, n) order by v ->> 'id' nulls first, n loop
    if p_kind = 'comment' then
      insert into public.task_comments (workspace_id, task_id, body) values (p_ws, (x ->> 'task')::uuid, x ->> 'text');
      out := out || jsonb_build_object('task_id', x -> 'task');
    elsif p_kind = 'create' then
      insert into public.tasks (workspace_id, project_id, title, description, priority, state_id, assignees, labels, start_on, due_at, estimate, parent_id, done_at)
        values (p_ws, (x ->> 'project_id')::uuid, x ->> 'title', coalesce(x ->> 'description', ''), coalesce(x ->> 'priority', 'none'), (x ->> 'state_id')::uuid, array(select v::uuid from jsonb_array_elements_text(coalesce(x -> 'assignees', '[]')) v), array(select jsonb_array_elements_text(coalesce(x -> 'labels', '[]'))),
          (x ->> 'start_on')::date, (x ->> 'due_at')::date, (x ->> 'estimate')::numeric, (x ->> 'parent_id')::uuid, (x ->> 'done_at')::timestamptz) returning * into made;
      out := out || jsonb_build_object('task_id', made.id, 'task', public.ai_ref(made));
    else
      -- Another project first: its statuses and labels are its own.
      -- Of two dates, the one that never puts the due date before the start.
      select case when (x ->> 'start_on')::date > t.due_at then 'due_at' else 'start_on' end into first_ from public.tasks t where t.id = (x ->> 'id')::uuid;
      for k in select y from jsonb_object_keys(x) y where y <> 'id' order by y <> 'project_id', y <> first_, y loop perform public.set_cell('task', (x ->> 'id')::uuid, k, x -> k); end loop;
      out := out || (select jsonb_build_object('task_id', t.id, 'task', public.ai_ref(t)) from public.tasks t where t.id = (x ->> 'id')::uuid);
    end if;
  end loop;
  return out;
end $$;

revoke execute on function public.ai_open(uuid, uuid, text, boolean, text), public.ai_close(uuid, uuid, text, jsonb, jsonb, int, int), public.ai_tidy(timestamptz), public.ai_mine(uuid), public.ai_person(uuid, text), public.ai_project(uuid, text), public.ai_task_id(uuid, text), public.ai_state(uuid, text), public.ai_names(uuid, uuid[]),
  public.ai_projects(uuid, text), public.ai_tasks(uuid, jsonb), public.ai_task(uuid, text), public.ai_ties(uuid), public.ai_time(uuid, date, date, text, text, text), public.ai_plan(uuid, text, jsonb), public.ai_ref(public.tasks), public.ai_do(uuid, text, jsonb) from public, anon, authenticated;
-- A pure function of words that searching here needs too.
grant execute on function public.has_words(text, text[]) to authenticated;
grant execute on function public.ai_open(uuid, uuid, text, boolean, text), public.ai_mine(uuid), public.ai_person(uuid, text), public.ai_project(uuid, text), public.ai_task_id(uuid, text), public.ai_state(uuid, text), public.ai_names(uuid, uuid[]), public.ai_projects(uuid, text), public.ai_tasks(uuid, jsonb), public.ai_task(uuid, text), public.ai_ties(uuid),
  public.ai_time(uuid, date, date, text, text, text), public.ai_plan(uuid, text, jsonb), public.ai_ref(public.tasks), public.ai_do(uuid, text, jsonb) to authenticated;
grant execute on function public.ai_close(uuid, uuid, text, jsonb, jsonb, int, int), public.ai_tidy(timestamptz) to service_role;
