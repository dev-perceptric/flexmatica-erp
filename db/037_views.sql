-- Views (docs/logic.md, section 36): private, shared and locked views, favorites, recent items, notes, two more kinds of links between
-- tasks, moving several dates at once, and one search over everything.

-- Views ---------------------------------------------------------------------------------------------------------------

alter table public.views add column private boolean not null default false, add column locked boolean not null default false;
do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'views_object_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'The lists with views are named another way: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''all_task''::text, ');
end $$;

-- Who a view is shared with. Someone who leaves the team loses it by itself.
create table public.view_people (
  view_id uuid not null references public.views (id) on delete cascade,
  workspace_id uuid not null,
  user_id uuid not null,
  can_edit boolean not null default false,
  primary key (view_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index view_people_user on public.view_people (user_id);

create function public.view_shared(p_view uuid, p_edit boolean default false) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.view_people s where s.view_id = p_view and s.user_id = auth.uid() and (s.can_edit or not p_edit));
$$;
create function public.owns_view(p_view uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.views v where v.id = p_view and v.owner_id = auth.uid());
$$;
-- A private view is for its owner and whoever it's shared with, not for admins.
create policy "private ones" on public.views as restrictive for all to authenticated
  using (not private or owner_id = auth.uid() or public.view_shared(id)) with check (not private or owner_id = auth.uid() or public.view_shared(id));
create policy "shared to edit" on public.views for update to authenticated
  using (public.is_member(workspace_id) and public.view_shared(id, true)) with check (public.is_member(workspace_id));

create function public.guard_view() returns trigger language plpgsql security definer set search_path = '' as $$
declare mine boolean := old.owner_id = auth.uid();
begin
  if auth.uid() is null then return new; end if;
  if new.owner_id <> old.owner_id or new.object <> old.object or new.project_id is distinct from old.project_id then raise exception 'A view stays with its list'; end if;
  if new.private <> old.private and not mine then raise exception 'Only the person who made this view can change who sees it'; end if;
  if new.locked <> old.locked and not mine and not public.is_admin(old.workspace_id) then raise exception 'Only the person who made this view, or an admin, can lock it'; end if;
  if old.locked and new.locked and (new.name <> old.name or new.config <> old.config) then raise exception 'Unlock this view to change it'; end if;
  return new;
end $$;
create trigger guard before update on public.views for each row execute function public.guard_view();

create function public.view_share(p_id uuid, p_private boolean, p_people jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v public.views;
begin
  select * into v from public.views x where x.id = p_id and x.owner_id = auth.uid() and public.is_member(x.workspace_id);
  if v.id is null then raise exception 'Only the person who made this view can change who sees it'; end if;
  if exists (select 1 from jsonb_to_recordset(p_people) x (id uuid) where not coalesce(public.on_team(v.workspace_id, x.id), false)) then raise exception 'Pick someone on your team'; end if;
  update public.views x set private = p_private where x.id = p_id and x.private <> p_private;
  delete from public.view_people s where s.view_id = p_id;
  insert into public.view_people (view_id, workspace_id, user_id, can_edit)
    select p_id, v.workspace_id, x.id, bool_or(coalesce(x.edit, false)) from jsonb_to_recordset(p_people) x (id uuid, edit boolean) where x.id <> v.owner_id group by x.id;
end $$;

-- Each person's own things --------------------------------------------------------------------------------------------

create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  project_id uuid references public.projects (id) on delete cascade,
  view_id uuid references public.views (id) on delete cascade,
  position double precision not null default extract(epoch from clock_timestamp()),
  check (num_nonnulls(project_id, view_id) = 1),
  unique (user_id, project_id),
  unique (user_id, view_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index favorites_project on public.favorites (project_id);
create index favorites_view on public.favorites (view_id);

-- What each person opened last. Names are looked up when it's shown, so it never says more than they may see.
create table public.recent_items (
  workspace_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in ('task', 'project', 'client', 'quote')),
  item uuid not null,
  opened_at timestamptz not null default now(),
  primary key (workspace_id, user_id, kind, item),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

create table public.stickies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null default auth.uid(),
  doc jsonb,
  body text not null default '',
  color text not null default 'yellow' check (color in ('yellow', 'amber', 'red', 'pink', 'violet', 'sky', 'turquoise', 'green', 'gray')),
  position double precision not null default -extract(epoch from clock_timestamp()),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index stickies_user on public.stickies (workspace_id, user_id);
create function public.guard_sticky() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.workspace_id <> old.workspace_id or new.user_id <> old.user_id) then raise exception 'A note stays with the person who wrote it'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.stickies s where s.workspace_id = new.workspace_id and s.user_id = new.user_id) >= 500 then raise exception 'That''s 500 notes. Delete some to add more'; end if;
  new.doc := case when new.doc is not null then public.rich_ready(new.doc) end;
  new.body := coalesce(public.rich_text(new.doc), '');
  if tg_op = 'UPDATE' and new.doc is distinct from old.doc then new.updated_at := now(); end if;
  return new;
end $$;
create trigger guard before insert or update on public.stickies for each row execute function public.guard_sticky();

alter table public.view_people enable row level security;
alter table public.favorites enable row level security;
alter table public.recent_items enable row level security;
alter table public.stickies enable row level security;
create policy "theirs, or on their view" on public.view_people for select to authenticated using (public.is_member(workspace_id) and (user_id = auth.uid() or public.owns_view(view_id)));
create policy "their own" on public.favorites for all to authenticated using (user_id = auth.uid() and public.is_member(workspace_id))
  with check (user_id = auth.uid() and public.is_member(workspace_id) and (project_id is null or exists (select 1 from public.projects p where p.id = project_id and p.workspace_id = favorites.workspace_id))
    and (view_id is null or exists (select 1 from public.views v where v.id = view_id and v.workspace_id = favorites.workspace_id)));
create policy "their own" on public.stickies for all to authenticated using (user_id = auth.uid() and public.is_member(workspace_id)) with check (user_id = auth.uid() and public.is_member(workspace_id));
grant select on public.view_people to authenticated;
grant select, insert, delete, update (position) on public.favorites to authenticated;
grant select, delete, insert (workspace_id, doc, color, position), update (doc, color, position) on public.stickies to authenticated;
grant all on public.view_people, public.favorites, public.recent_items, public.stickies to service_role;

create function public.recent_add(p_ws uuid, p_kind text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member(p_ws) then return; end if;
  insert into public.recent_items (workspace_id, user_id, kind, item) values (p_ws, auth.uid(), p_kind, p_id) on conflict (workspace_id, user_id, kind, item) do update set opened_at = now();
  delete from public.recent_items r where r.workspace_id = p_ws and r.user_id = auth.uid()
    and (r.kind, r.item) not in (select x.kind, x.item from public.recent_items x where x.workspace_id = p_ws and x.user_id = auth.uid() order by x.opened_at desc limit 30);
end $$;
create function public.recent_list(p_ws uuid) returns table (kind text, id uuid, title text, sub text) language sql stable security definer set search_path = '' as $$
  with open_ as (select p.id, p.name, p.key from public.projects p where p.workspace_id = p_ws and public.can_project(p.id))
  select r.kind, r.item, coalesce(t.title, p.name, c.name, nullif(q.title, ''), 'Quote ' || q.number),
    case r.kind when 'task' then coalesce(tp.key || '-' || t.number, 'Task') when 'quote' then (select x.name from public.companies x where x.id = q.company_id) end
  from public.recent_items r
    left join public.tasks t on r.kind = 'task' and t.id = r.item and t.workspace_id = p_ws and t.trashed_at is null and (t.project_id is null or t.project_id in (select o.id from open_ o))
    left join open_ tp on tp.id = t.project_id
    left join open_ p on r.kind = 'project' and p.id = r.item
    left join public.companies c on r.kind = 'client' and c.id = r.item and c.workspace_id = p_ws
    left join public.quotes q on r.kind = 'quote' and q.id = r.item and q.workspace_id = p_ws
  where r.workspace_id = p_ws and r.user_id = auth.uid() and public.is_member(p_ws) and num_nonnulls(t.id, p.id, c.id, q.id) = 1
  order by r.opened_at desc limit 12;
$$;

-- Links between tasks -------------------------------------------------------------------------------------------------

-- a starts before b, and a finishes before b. 'blocks' already says a finishes before b starts.
alter table public.task_relations drop constraint task_relations_kind_check, add constraint task_relations_kind_check check (kind in ('related', 'duplicate', 'blocks', 'starts', 'finishes'));

create or replace function public.task_relate(p_task uuid, p_other uuid, p_kind text) returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid; a_ uuid := p_task; b_ uuid := p_other; k text := p_kind; x uuid;
begin
  if not public.can_task(p_task) or not public.can_task(p_other) then raise exception 'Task not found'; end if;
  if p_task = p_other then raise exception 'Pick another task'; end if;
  select t.workspace_id into ws from public.tasks t where t.id = p_task;
  if not exists (select 1 from public.tasks t where t.id = p_other and t.workspace_id = ws) then raise exception 'Task not found'; end if;
  if exists (select 1 from public.tasks t where t.id = p_task and t.archived_at is not null) then raise exception 'Restore this task to change it'; end if;
  if p_kind in ('blocked', 'duplicated', 'started', 'finished') then a_ := p_other; b_ := p_task; k := case p_kind when 'blocked' then 'blocks' when 'duplicated' then 'duplicate' when 'started' then 'starts' else 'finishes' end; end if;
  insert into public.task_relations as r (workspace_id, a, b, kind) values (ws, a_, b_, k) on conflict (least(a, b), greatest(a, b)) do update set a = excluded.a, b = excluded.b, kind = excluded.kind;
  foreach x in array array[p_task, p_other] loop
    insert into public.task_events (workspace_id, task_id, actor_id, field) select ws, x, auth.uid(), 'relation' from public.tasks t where t.id = x and t.project_id is not null;
  end loop;
end $$;
-- A link drawn on the timeline. It never replaces what two tasks already are to each other.
create function public.task_tie(p_a uuid, p_b uuid, p_kind text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('blocks', 'starts', 'finishes') then raise exception 'Pick a kind of link'; end if;
  if public.can_task(p_a) and public.can_task(p_b) and exists (select 1 from public.task_relations r where least(r.a, r.b) = least(p_a, p_b) and greatest(r.a, r.b) = greatest(p_a, p_b)) then
    raise exception 'These two tasks are already linked. Open one of them to change it'; end if;
  perform public.task_relate(p_a, p_b, p_kind);
end $$;
-- Every link whose two tasks someone can open: around one project, or everywhere.
create function public.task_ties(p_ws uuid, p_project uuid default null) returns table (id uuid, a uuid, b uuid, kind text) language sql stable security definer set search_path = '' as $$
  with open_ as (select p.id from public.projects p where p.workspace_id = p_ws and public.is_member(p_ws) and public.can_project(p.id))
  select r.id, r.a, r.b, r.kind from public.task_relations r join public.tasks x on x.id = r.a join public.tasks y on y.id = r.b
    where r.workspace_id = p_ws and x.trashed_at is null and y.trashed_at is null and x.project_id in (select o.id from open_ o) and y.project_id in (select o.id from open_ o)
      and (p_project is null or p_project in (x.project_id, y.project_id));
$$;

create or replace function public.task_around(p_task uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare out jsonb;
begin
  if not public.can_task(p_task) then return null; end if;
  with recursive above (id, lvl) as (select t.parent_id, 1 from public.tasks t where t.id = p_task union select t.parent_id, a.lvl + 1 from above a join public.tasks t on t.id = a.id where a.lvl < 30 and t.parent_id is not null and t.trashed_at is null),
  links as (
    select r.id, case when r.kind = 'related' then 'related' when r.a = p_task then r.kind
        else case r.kind when 'blocks' then 'blocked' when 'starts' then 'started' when 'finishes' then 'finished' else 'duplicated' end end kind,
      case when r.a = p_task then r.b else r.a end other, r.created_at from public.task_relations r where p_task in (r.a, r.b)),
  seen as (select t.id, jsonb_build_object('id', t.id, 'title', t.title, 'code', public.task_code(t), 'closed', t.done_at is not null) j from public.tasks t where (t.id in (select a.id from above a) or t.id in (select l.other from links l)) and public.can_task(t.id))
  select jsonb_build_object(
    'above', coalesce((select jsonb_agg(s.j order by a.lvl desc) from above a join public.tasks t on t.id = a.id and t.trashed_at is null left join seen s on s.id = a.id), '[]'),
    -- One in the trash is left out, and is back when it's restored.
    'relations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'task', s.j) order by l.created_at) from links l join public.tasks t on t.id = l.other and t.trashed_at is null left join seen s on s.id = l.other), '[]'),
    'hidden_subs', (select count(*) from public.tasks c where c.parent_id = p_task and c.trashed_at is null and not public.can_task(c.id))) into out;
  return out;
end $$;

-- Dates of several tasks, moved together on a timeline: all of them or none. One whose dates someone else changed
-- in the meantime stops the move. Sending the same move again is fine, for when the first answer got lost.
create function public.tasks_move(p_items jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare was jsonb; n int;
begin
  if jsonb_array_length(p_items) > 2000 then raise exception 'Move up to 2,000 tasks at a time'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'start_on', o.start_on, 'due_at', o.due_at)), '[]') into was
    from (select t.id, t.start_on, t.due_at from public.tasks t where t.id in (select x.id from jsonb_to_recordset(p_items) x (id uuid)) order by t.id for update) o;
  select count(distinct x.id) into n from jsonb_to_recordset(p_items) x (id uuid);
  if n <> jsonb_array_length(was) then raise exception 'One of these tasks was moved or deleted. Try again'; end if;
  if exists (select 1 from jsonb_to_recordset(p_items) x (id uuid, start_on date, due_at date, "from" jsonb) join public.tasks t on t.id = x.id
    where x."from" is not null and (t.start_on, t.due_at) is distinct from (x.start_on, x.due_at) and (t.start_on, t.due_at) is distinct from ((x."from" ->> 'start_on')::date, (x."from" ->> 'due_at')::date)) then
    raise exception 'Someone changed these dates in the meantime. Have a look, then move it again'; end if;
  update public.tasks t set start_on = x.start_on, due_at = x.due_at from jsonb_to_recordset(p_items) x (id uuid, start_on date, due_at date) where t.id = x.id and (t.start_on, t.due_at) is distinct from (x.start_on, x.due_at);
  return was;
end $$;

-- What a card can count, now with files, links and comments, and for every task when a list has them all.
drop function public.task_counts(uuid, uuid);
create function public.task_counts(p_ws uuid, p_project uuid default null, p_all boolean default false)
  returns table (task_id uuid, subs int, done int, blocked boolean, files int, links int, comments int) language sql stable security definer set search_path = '' as $$
  with open_ as (select x.id from public.projects x where x.workspace_id = p_ws and public.can_project(x.id)),
  mine as (select t.id from public.tasks t where t.workspace_id = p_ws and t.trashed_at is null and public.is_member(p_ws) and (t.project_id is null or t.project_id in (select o.id from open_ o))
    and case when p_project is not null then t.project_id = p_project else p_all or (t.assignees @> array[auth.uid()] and t.done_at is null) end),
  kids as (select c.parent_id id, count(*)::int n, count(c.done_at)::int d from public.tasks c join mine m on m.id = c.parent_id where c.trashed_at is null and c.project_id in (select o.id from open_ o) group by c.parent_id),
  stuck as (select distinct r.b id from public.task_relations r join mine m on m.id = r.b join public.tasks t on t.id = r.a where r.kind = 'blocks' and t.done_at is null and t.trashed_at is null),
  f as (select x.task_id id, count(*)::int n from public.task_files x join mine m on m.id = x.task_id where not x.inline group by x.task_id),
  l as (select x.task_id id, count(*)::int n from public.task_links x join mine m on m.id = x.task_id group by x.task_id),
  c as (select x.task_id id, count(*)::int n from public.task_comments x join mine m on m.id = x.task_id group by x.task_id)
  select m.id, coalesce(k.n, 0), coalesce(k.d, 0), s.id is not null, coalesce(f.n, 0), coalesce(l.n, 0), coalesce(c.n, 0)
    from mine m left join kids k on k.id = m.id left join stuck s on s.id = m.id left join f on f.id = m.id left join l on l.id = m.id left join c on c.id = m.id
    where k.id is not null or s.id is not null or f.id is not null or l.id is not null or c.id is not null;
$$;

-- Search --------------------------------------------------------------------------------------------------------------

-- Every word has to be in it, in any order. Only from what the person can open: projects are checked once, not per task.
create function public.has_words(p_text text, p_words text[]) returns boolean language sql immutable set search_path = '' as $$
  select not exists (select 1 from unnest(p_words) w where position(w in lower(p_text)) = 0);
$$;
-- The part of a long text around the first word, on one line.
create function public.words_near(p_text text, p_words text[]) returns text language sql immutable set search_path = '' as $$
  select case when s.at > 41 then '…' else '' end || btrim(regexp_replace(substr(p_text, greatest(s.at - 40, 1), 140), '\s+', ' ', 'g')) || case when length(p_text) > greatest(s.at - 40, 1) + 139 then '…' else '' end
    from (select position(p_words[1] in lower(p_text)) at) s;
$$;
create function public.search_all(p_ws uuid, p_words text, p_most int default 6) returns table (kind text, id uuid, title text, sub text, near text, at_ uuid, done boolean) language plpgsql stable security definer set search_path = '' as $$
declare
  words text[] := (select coalesce(array_agg(w), '{}') from (select w from regexp_split_to_table(lower(btrim(left(p_words, 200))), '\s+') w where w <> '' limit 8) x);
  most int := least(greatest(p_most, 1), 50);
  seen uuid[];
  one text;
begin
  if not public.is_member(p_ws) or cardinality(words) = 0 then return; end if;
  one := array_to_string(words, ' ');
  seen := array(select p.id from public.projects p where p.workspace_id = p_ws and public.can_project(p.id));
  return query
    with hit as materialized (
      select t.id, t.title, t.description, t.done_at, t.archived_at, t.created_at, p.key || '-' || t.number code, coalesce(p.name, c.name) place, public.has_words(concat_ws(' ', p.key || '-' || t.number, t.title), words) head
      from public.tasks t left join public.projects p on p.id = t.project_id left join public.companies c on c.id = t.company_id
      where t.workspace_id = p_ws and t.trashed_at is null and (t.project_id is null or t.project_id = any (seen)) and public.has_words(concat_ws(' ', p.key || '-' || t.number, t.title, t.description), words))
    select 'task', h.id, h.title, concat_ws(', ', h.code, h.place, case when h.archived_at is not null then 'archived' end), case when not h.head then public.words_near(h.description, words) end, null::uuid, h.done_at is not null from hit h
      order by lower(h.code) = one desc nulls last, h.head desc, h.archived_at is not null, h.done_at is not null, starts_with(lower(h.title), one) desc, h.created_at desc limit most;
  return query select 'project', p.id, p.name, concat_ws(', ', p.key, c.name, case when p.archived_at is not null then 'archived' end), null, null::uuid, false from public.projects p left join public.companies c on c.id = p.company_id
    where p.id = any (seen) and public.has_words(p.key || ' ' || p.name, words) order by p.archived_at is not null, starts_with(lower(p.name), one) desc, p.name limit most;
  return query select 'client', c.id, c.name, c.domain, null, null::uuid, false from public.companies c where c.workspace_id = p_ws and public.has_words(concat_ws(' ', c.name, c.domain), words) order by starts_with(lower(c.name), one) desc, c.name limit most;
  return query select 'person', x.id, x.name, concat_ws(', ', c.name, x.email), null, x.company_id, false from public.contacts x left join public.companies c on c.id = x.company_id
    where x.workspace_id = p_ws and public.has_words(concat_ws(' ', x.name, x.email), words) order by starts_with(lower(x.name), one) desc, x.name limit most;
  return query select 'deal', d.id, d.name, c.name, null, d.company_id, false from public.deals d left join public.companies c on c.id = d.company_id
    where d.workspace_id = p_ws and public.has_words(concat_ws(' ', d.name, c.name), words) order by starts_with(lower(d.name), one) desc, d.created_at desc limit most;
  return query select 'quote', q.id, coalesce(nullif(q.title, ''), 'Quote ' || q.number), concat_ws(', ', 'Quote ' || q.number, c.name), null, null::uuid, false from public.quotes q left join public.companies c on c.id = q.company_id
    where q.workspace_id = p_ws and public.has_words(concat_ws(' ', 'quote', q.number, q.title, c.name), words) order by q.number::text = one desc, q.created_at desc limit most;
  return query select 'invoice', i.id, 'Invoice ' || i.number, i.client, null, null::uuid, i.paid_at is not null from public.invoices i
    where i.workspace_id = p_ws and public.has_words(concat_ws(' ', 'invoice', i.number, i.client), words) order by i.number::text = one desc, i.created_at desc limit most;
  return query select 'comment', m.id, t.title, coalesce(p.name, c.name), public.words_near(m.body, words), t.id, false
    from public.task_comments m join public.tasks t on t.id = m.task_id left join public.projects p on p.id = t.project_id left join public.companies c on c.id = t.company_id
    where m.workspace_id = p_ws and t.trashed_at is null and (t.project_id is null or t.project_id = any (seen)) and public.has_words(m.body, words) order by m.created_at desc limit most;
  return query select 'view', v.id, v.name, p.name, v.object, v.project_id, false from public.views v left join public.projects p on p.id = v.project_id
    where v.workspace_id = p_ws and (v.project_id is null or v.project_id = any (seen)) and (not v.private or v.owner_id = auth.uid() or public.view_shared(v.id)) and public.has_words(v.name, words) order by v.name limit most;
end $$;

revoke execute on function public.view_shared(uuid, boolean), public.owns_view(uuid), public.guard_view(), public.view_share(uuid, boolean, jsonb), public.guard_sticky(), public.recent_add(uuid, text, uuid), public.recent_list(uuid),
  public.task_tie(uuid, uuid, text), public.task_ties(uuid, uuid), public.tasks_move(jsonb), public.task_counts(uuid, uuid, boolean), public.has_words(text, text[]), public.words_near(text, text[]), public.search_all(uuid, text, int) from public, anon, authenticated;
grant execute on function public.view_shared(uuid, boolean), public.owns_view(uuid), public.view_share(uuid, boolean, jsonb), public.recent_add(uuid, text, uuid), public.recent_list(uuid), public.task_tie(uuid, uuid, text),
  public.task_ties(uuid, uuid), public.tasks_move(jsonb), public.task_counts(uuid, uuid, boolean), public.search_all(uuid, text, int) to authenticated, service_role;
