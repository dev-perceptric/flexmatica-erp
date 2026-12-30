-- Pages of a project and the agency's wiki (docs/logic.md, section 42). Two people can write in one page at once: the database
-- keeps the order of what they type.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure);
begin
  if position(p_from in was) = 0 then raise exception '% has changed: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

-- What a text can hold now: a callout, a file, a link to a task or a page, and the mark of a comment.
select public.patch_function('public.rich_clean(jsonb, int)', $a$then jsonb_build_object('type', 'link', 'attrs', jsonb_build_object('href', m #>> '{attrs,href}')) else$a$,
  $b$then jsonb_build_object('type', 'link', 'attrs', jsonb_build_object('href', m #>> '{attrs,href}')) when m ->> 'type' = 'comment' then jsonb_build_object('type', 'comment', 'attrs', jsonb_build_object('id', m #>> '{attrs,id}')) else$b$);
select public.patch_function('public.rich_clean(jsonb, int)', $a$or (m ->> 'type' = 'link' and$a$, $b$or (m ->> 'type' = 'comment' and m #>> '{attrs,id}' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') or (m ->> 'type' = 'link' and$b$);
select public.patch_function('public.rich_clean(jsonb, int)', $a$    -- A picture is one of the task's files$a$, $b$    when t = 'callout' then jsonb_build_object('tone', case when a ->> 'tone' in ('blue', 'green', 'amber', 'red') then a ->> 'tone' else 'gray' end)
    when t = 'ref' and a ->> 'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and a ->> 'kind' in ('task', 'page') then jsonb_build_object('kind', a ->> 'kind', 'id', a ->> 'id')
    when t = 'file' and a ->> 'file' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then jsonb_build_object('file', a ->> 'file', 'name', left(coalesce(a ->> 'name', 'File'), 200), 'size', case when a ->> 'size' ~ '^\d{1,9}$' then (a ->> 'size')::int else 0 end)
    -- A picture is one of the task's files$b$);
-- A link never says the title here, since not everyone who reads this may see it.
select public.patch_function('public.rich_text(jsonb)', $a$  if t = 'picture' then return '[Picture]'; end if;$a$, $b$  if t = 'picture' then return '[Picture]'; end if;
  if t = 'ref' then return case n #>> '{attrs,kind}' when 'task' then '[Task]' else '[Page]' end; end if;
  if t = 'file' then return '[' || (n #>> '{attrs,name}') || ']'; end if;$b$);

-- Tables --------------------------------------------------------------------------------------------------------------

create table public.page_collections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  position double precision not null default extract(epoch from clock_timestamp()),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create table public.pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Without a project, it's in the wiki. A page inside another has the place of the one on top.
  project_id uuid,
  collection_id uuid,
  parent_id uuid,
  root_id uuid not null,
  position double precision not null default extract(epoch from clock_timestamp()),
  title text not null default '' check (length(title) <= 300),
  doc jsonb,
  body text not null default '',
  -- How many steps led to this text. A new epoch starts when the text came another way, like an old version.
  version int not null default 0,
  epoch int not null default 1,
  owner_id uuid default auth.uid() references auth.users (id) on delete set null,
  private boolean not null default false,
  template boolean not null default false,
  token text not null unique,
  is_on boolean not null default false,
  locked_at timestamptz,
  locked_by uuid references auth.users (id) on delete set null,
  archived_at timestamptz,
  -- The page that was archived, on everything that went along with it.
  archive_id uuid,
  trashed_at timestamptz,
  trashed_by uuid references auth.users (id) on delete set null,
  trash_id uuid,
  created_at timestamptz not null default now(),
  edited_at timestamptz not null default now(),
  edited_by uuid default auth.uid() references auth.users (id) on delete set null,
  kept_at timestamptz not null default now(),
  unique (workspace_id, id),
  check ((parent_id is null) = (root_id = id)),
  foreign key (workspace_id, project_id) references public.projects (workspace_id, id) on delete cascade,
  foreign key (workspace_id, collection_id) references public.page_collections (workspace_id, id) on delete set null (collection_id),
  foreign key (workspace_id, parent_id) references public.pages (workspace_id, id) on delete cascade
);
create index pages_place on public.pages (workspace_id, project_id);
create index pages_project on public.pages (project_id) where project_id is not null;
create index pages_parent on public.pages (parent_id);
create index pages_root on public.pages (root_id);
create index pages_collection on public.pages (collection_id) where collection_id is not null;
create index pages_trashed on public.pages (trashed_at) where trashed_at is not null;

-- Who a private page is shared with. Always on the page on top.
create table public.page_people (
  page_id uuid not null,
  workspace_id uuid not null,
  user_id uuid not null,
  can text not null check (can in ('view', 'edit')),
  primary key (page_id, user_id),
  foreign key (workspace_id, page_id) references public.pages (workspace_id, id) on delete cascade,
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index page_people_user on public.page_people (workspace_id, user_id);

-- What was typed, in the order everyone sees it. Two days of it, for whoever wrote offline.
create table public.page_steps (
  page_id uuid not null references public.pages (id) on delete cascade,
  version int not null,
  step jsonb not null,
  client text not null,
  created_at timestamptz not null default now(),
  primary key (page_id, version)
);
create index page_steps_old on public.page_steps (created_at);

create table public.page_versions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  page_id uuid not null,
  author_id uuid references auth.users (id) on delete set null,
  title text not null,
  doc jsonb,
  saved_at timestamptz not null default now(),
  foreign key (workspace_id, page_id) references public.pages (workspace_id, id) on delete cascade
);
create index page_versions_page on public.page_versions (page_id, id);

create table public.page_comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  page_id uuid not null,
  parent_id uuid references public.page_comments (id) on delete cascade,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  doc jsonb,
  body text not null default '',
  mentions uuid[] not null default '{}',
  -- The words it's about, which stay readable when the page has changed.
  quote text not null default '' check (length(quote) <= 500),
  settled_at timestamptz,
  settled_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  foreign key (workspace_id, page_id) references public.pages (workspace_id, id) on delete cascade
);
create index page_comments_page on public.page_comments (page_id, created_at);
create index page_comments_parent on public.page_comments (parent_id) where parent_id is not null;

create table public.page_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  page_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  data text not null check (data ~ '^[A-Za-z0-9+/]+={0,2}$' and length(data) <= 14000000),
  size int generated always as (length(data) / 4 * 3) stored,
  picture boolean not null default false,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, page_id) references public.pages (workspace_id, id) on delete cascade
);
alter table public.page_files alter column data set storage external;
create index page_files_page on public.page_files (page_id);
create index page_files_ws on public.page_files (workspace_id);
-- A picture or file that was pasted into another page belongs there too.
create table public.page_file_uses (
  page_id uuid not null references public.pages (id) on delete cascade,
  file_id uuid not null references public.page_files (id) on delete cascade,
  primary key (page_id, file_id)
);
create index page_file_uses_file on public.page_file_uses (file_id);

-- Who sees what -------------------------------------------------------------------------------------------------------

-- The page on top decides for all inside it.
create function public.page_sees(p public.pages, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pages r join public.workspace_members m on m.workspace_id = r.workspace_id and m.user_id = who
    where r.id = p.root_id and (r.project_id is null or exists (select 1 from public.projects x where x.id = r.project_id and public.project_sees(x, who)))
      and (not r.private or r.owner_id = who or (r.owner_id is null and m.role in ('owner', 'admin')) or exists (select 1 from public.page_people y where y.page_id = r.id and y.user_id = who)));
$$;
-- 'see', 'write', or 'manage', which is locking, moving, sharing and deleting it.
create function public.can_page(p_page uuid, p_what text default 'see') returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pages p join public.pages r on r.id = p.root_id where p.id = p_page and p.trashed_at is null and public.page_sees(p, auth.uid())
    and case p_what
      when 'see' then true
      when 'write' then p.locked_at is null and p.archived_at is null and (not r.private or auth.uid() = r.owner_id or r.owner_id is null and public.is_admin(p.workspace_id) or exists (select 1 from public.page_people y where y.page_id = r.id and y.user_id = auth.uid() and y.can = 'edit'))
      else auth.uid() = r.owner_id or auth.uid() = p.owner_id and not r.private or (not r.private or r.owner_id is null) and (public.is_admin(p.workspace_id) or r.project_id is not null and public.can_manage_project(r.project_id)) end);
$$;

alter table public.page_collections enable row level security;
alter table public.pages enable row level security;
alter table public.page_people enable row level security;
alter table public.page_steps enable row level security;
alter table public.page_versions enable row level security;
alter table public.page_comments enable row level security;
alter table public.page_files enable row level security;
-- Nobody reads this one directly.
alter table public.page_file_uses enable row level security;
create function public.can_page_file(p_file uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.page_files f where f.id = p_file and public.can_page(f.page_id)) or exists (select 1 from public.page_file_uses u where u.file_id = p_file and public.can_page(u.page_id));
$$;

create policy "the team" on public.page_collections for select to authenticated using (public.is_member(workspace_id));
create policy "the team adds" on public.page_collections for insert to authenticated with check (public.is_member(workspace_id) and created_by = auth.uid());
create policy "its maker or an admin edits" on public.page_collections for update to authenticated using (public.is_member(workspace_id) and (created_by = auth.uid() or public.is_admin(workspace_id))) with check (public.is_member(workspace_id));
create policy "its maker or an admin deletes" on public.page_collections for delete to authenticated using (public.is_member(workspace_id) and (created_by = auth.uid() or public.is_admin(workspace_id)));
create policy "who sees it" on public.pages for select to authenticated using (public.is_member(workspace_id) and trashed_at is null and public.page_sees(pages, auth.uid()));
create policy "who sees the page" on public.page_people for select to authenticated using (public.can_page(page_id));
create policy "who sees the page" on public.page_versions for select to authenticated using (public.can_page(page_id));
create policy "who sees the page" on public.page_comments for select to authenticated using (public.can_page(page_id));
create policy "who sees the page adds" on public.page_comments for insert to authenticated with check (author_id = auth.uid() and public.can_page(page_id));
create policy "authors edit" on public.page_comments for update to authenticated using (author_id = auth.uid() and public.can_page(page_id)) with check (author_id = auth.uid());
create policy "authors or its owner delete" on public.page_comments for delete to authenticated using (public.can_page(page_id) and (author_id = auth.uid() or public.can_page(page_id, 'manage')));
create policy "who sees the page" on public.page_files for select to authenticated using (public.can_page(page_id) or public.can_page_file(id));
create policy "who writes in it adds" on public.page_files for insert to authenticated with check (author_id = auth.uid() and public.can_page(page_id, 'write'));

revoke all on public.page_collections, public.pages, public.page_people, public.page_steps, public.page_versions, public.page_comments, public.page_files, public.page_file_uses from anon, authenticated;
grant select, delete, insert (id, workspace_id, name, position), update (name, position) on public.page_collections to authenticated;
grant select (id, workspace_id, project_id, collection_id, parent_id, root_id, position, title, doc, body, version, epoch, owner_id, private, template, is_on, locked_at, locked_by, archived_at, created_at, edited_at, edited_by) on public.pages to authenticated;
grant select on public.page_people, public.page_versions, public.page_comments, public.page_files to authenticated;
grant insert (id, workspace_id, page_id, parent_id, doc, quote), update (doc), delete on public.page_comments to authenticated;
grant insert (id, workspace_id, page_id, name, data, picture) on public.page_files to authenticated;
grant all on public.page_collections, public.pages, public.page_people, public.page_steps, public.page_versions, public.page_comments, public.page_files, public.page_file_uses to service_role;

-- Files share the agency's 300 MB.
select public.patch_function('public.storage_used(uuid)', $a$from public.project_files x where x.workspace_id = p_ws), 0)$a$, $b$from public.project_files x where x.workspace_id = p_ws), 0) + coalesce((select sum(x.size) from public.page_files x where x.workspace_id = p_ws), 0)$b$);
create function public.guard_page_file() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('files:' || new.workspace_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('form-files:' || new.workspace_id::text, 0));
  if public.storage_used(new.workspace_id) + length(new.data) / 4 * 3 > 300000000 then raise exception 'File storage is full'; end if;
  return new;
end $$;
create trigger guard before insert on public.page_files for each row execute function public.guard_page_file();
-- A page that goes for good leaves its files to the pages that show them as well.
create function public.page_files_stay() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.page_files f set page_id = u.page_id from (select distinct on (x.file_id) x.file_id, x.page_id from public.page_file_uses x join public.pages p on p.id = x.page_id and p.workspace_id = old.workspace_id where x.page_id <> old.id order by x.file_id, p.trashed_at is not null) u
    where f.page_id = old.id and f.id = u.file_id;
  return old;
end $$;
create trigger files_stay before delete on public.pages for each row execute function public.page_files_stay();

-- The tree --------------------------------------------------------------------------------------------------------------

create function public.pages_below(p_page uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  with recursive below (id) as (select p_page union select c.id from below b join public.pages c on c.parent_id = b.id) select id from below;
$$;
create function public.page_depth(p_page uuid) returns int language sql stable security definer set search_path = '' as $$
  with recursive up (id, n) as (select p_page, 1 union all select p.parent_id, n + 1 from up join public.pages p on p.id = up.id where p.parent_id is not null and n < 50) select coalesce(max(n), 0) from up;
$$;
-- Puts a page and what's inside it somewhere. The place has been checked.
create function public.page_place(p_page uuid, p_parent uuid, p_project uuid, p_collection uuid) returns void language plpgsql security definer set search_path = '' as $$
declare up public.pages; top public.pages; tall int; ids uuid[] := array(select public.pages_below(p_page));
begin
  if p_parent is not null then
    select * into up from public.pages x where x.id = p_parent;
    if p_parent = any (ids) then raise exception 'A page can''t be inside itself'; end if;
    with recursive down (id, n) as (select p_page, 1 union all select c.id, n + 1 from down join public.pages c on c.parent_id = down.id) select max(n) into tall from down;
    if public.page_depth(p_parent) + tall > 8 then raise exception 'Pages can be 8 levels deep'; end if;
    update public.pages x set parent_id = p_parent, root_id = up.root_id, is_on = false where x.id = p_page;
    delete from public.page_people y where y.page_id = p_page;
  else
    select r.* into top from public.pages x join public.pages r on r.id = x.root_id where x.id = p_page and r.id <> p_page and r.private;
    update public.pages x set parent_id = null, root_id = x.id where x.id = p_page;
    -- Out of a private page, it stays with the same people, whoever made it.
    if top.id is not null then
      update public.pages x set owner_id = top.owner_id where x.id = p_page;
      insert into public.page_people (page_id, workspace_id, user_id, can) select p_page, y.workspace_id, y.user_id, y.can from public.page_people y where y.page_id = top.id on conflict do nothing;
    end if;
  end if;
  update public.pages x set root_id = coalesce(up.root_id, p_page), project_id = case when up.id is null then p_project else up.project_id end, collection_id = case when up.id is null then p_collection else up.collection_id end, private = coalesce(up.private, (select y.private from public.pages y where y.id = p_page))
    where x.id = any (ids);
end $$;

-- What the app calls ----------------------------------------------------------------------------------------------------

-- A new page, empty or with the text and files of another one.
create function public.page_add(p_ws uuid, p_project uuid default null, p_collection uuid default null, p_parent uuid default null, p_title text default '', p_from uuid default null, p_private boolean default false, p_template boolean default false) returns uuid language plpgsql security definer set search_path = '' as $$
declare pid uuid := gen_random_uuid(); src public.pages; f record; fid uuid; d jsonb; shut boolean := false;
begin
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if p_parent is not null then
    if not public.can_page(p_parent, 'write') or not exists (select 1 from public.pages x where x.id = p_parent and x.workspace_id = p_ws and not x.template) then raise exception 'You can''t add a page here'; end if;
  elsif p_project is not null then
    if not public.can_project(p_project) or not exists (select 1 from public.projects x where x.id = p_project and x.workspace_id = p_ws and x.archived_at is null) then raise exception 'You can''t add a page here'; end if;
  end if;
  if p_collection is not null and not exists (select 1 from public.page_collections c where c.id = p_collection and c.workspace_id = p_ws) then raise exception 'Collection not found'; end if;
  if (select count(*) from public.pages x where x.workspace_id = p_ws) >= 10000 then raise exception 'An agency can have 10,000 pages'; end if;
  if p_from is not null then
    if not public.can_page(p_from) then raise exception 'Page not found'; end if;
    select * into src from public.pages x where x.id = p_from and x.workspace_id = p_ws;
    if src.id is null then raise exception 'Page not found'; end if;
    -- What only some could read doesn't open up by copying it. A page from someone's own template goes where they put it.
    shut := (src.private and not (src.template and src.owner_id is not distinct from auth.uid())) or (src.project_id is distinct from p_project and exists (select 1 from public.projects x where x.id = src.project_id and x.private));
  end if;
  insert into public.pages (id, workspace_id, root_id, title, token, private, template) values (pid, p_ws, pid, left(btrim(coalesce(nullif(btrim(p_title), ''), src.title, '')), 300), public.long_key(), (coalesce(p_private, false) or shut) and p_parent is null, coalesce(p_template, false));
  if src.doc is not null then
    d := src.doc;
    for f in select x.* from public.page_files x where (x.page_id = src.id or exists (select 1 from public.page_file_uses u where u.page_id = src.id and u.file_id = x.id)) and position(x.id::text in src.doc::text) > 0 loop
      fid := gen_random_uuid();
      insert into public.page_files (id, workspace_id, page_id, name, data, picture) values (fid, p_ws, pid, f.name, f.data, f.picture);
      d := replace(d::text, f.id::text, fid::text)::jsonb;
    end loop;
    -- The comments stay with the old one.
    d := public.page_unmark(d);
    update public.pages x set doc = d, body = public.rich_text(d) where x.id = pid;
  end if;
  perform public.page_place(pid, p_parent, case when p_parent is null then p_project end, case when p_parent is null and p_project is null then p_collection end);
  return pid;
end $$;
create function public.page_unmark(n jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(n) <> 'object' then n else (n - 'marks' - 'content')
    || case when n ? 'marks' then coalesce((select jsonb_build_object('marks', jsonb_agg(m order by i)) from jsonb_array_elements(n -> 'marks') with ordinality x (m, i) where m ->> 'type' <> 'comment' having count(*) > 0), '{}') else '{}' end
    || case when n ? 'content' then jsonb_build_object('content', (select jsonb_agg(public.page_unmark(c) order by i) from jsonb_array_elements(n -> 'content') with ordinality x (c, i))) else '{}' end end;
$$;

/* Takes what someone typed, when they had the newest text. Otherwise it says so, and they get the rest first. */
create function public.page_write(p_page uuid, p_epoch int, p_version int, p_steps jsonb, p_doc jsonb, p_client text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.pages; d jsonb; n int; was uuid[]; who uuid; same boolean;
begin
  if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps) not between 1 and 20000 or coalesce(p_client, '') !~ '^[\w-]{6,40}$' then raise exception 'This text can''t be saved'; end if;
  select * into p from public.pages x where x.id = p_page for update;
  if p.id is null or not public.can_page(p_page) then raise exception 'Page not found'; end if;
  if not public.can_page(p_page, 'write') then raise exception 'This page can only be read'; end if;
  if p.epoch <> p_epoch then return jsonb_build_object('again', true); end if;
  if p.version <> p_version then return jsonb_build_object('behind', true); end if;
  if length(p_doc::text) > 1000000 then raise exception 'This page is too long. Move a part of it to a page inside it'; end if;
  d := public.rich_clean(p_doc);
  if d is null then raise exception 'This text can''t be saved'; end if;
  -- Something that isn't allowed was left out, so what others have no longer fits. Everyone starts from the clean text.
  same := (select count(*) from jsonb_path_query(p_doc, '$.**.content[*]')) = (select count(*) from jsonb_path_query(d, '$.**.content[*]'));
  n := jsonb_array_length(p_steps);
  perform public.page_keep(p);
  was := public.rich_mentions(p.doc);
  update public.pages x set doc = d, body = public.rich_text(d), version = x.version + n, epoch = x.epoch + case when same then 0 else 1 end, edited_at = now(), edited_by = auth.uid() where x.id = p_page;
  if same then
    insert into public.page_steps (page_id, version, step, client) select p_page, p.version + i, s, p_client from jsonb_array_elements(p_steps) with ordinality x (s, i);
    if (p.version + n) / 100 > p.version / 100 then delete from public.page_steps s where s.page_id = p_page and (s.version <= p.version + n - 20000 or s.version <= p.version + n - 500 and s.created_at < now() - interval '2 days'); end if;
  else
    delete from public.page_steps s where s.page_id = p_page;
  end if;
  insert into public.page_file_uses (page_id, file_id) select p_page, f.id from public.page_files f
    where f.id in (select m[1]::uuid from regexp_matches(d::text, '"file": "([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})"', 'g') m) and f.page_id <> p_page and f.workspace_id = p.workspace_id and public.can_page_file(f.id) on conflict do nothing;
  foreach who in array public.rich_mentions(d) loop
    if not who = any (was) then perform public.page_tell(p, who, 'mentioned', jsonb_build_object('comment', null, 'text', null, 'page', true)); end if;
  end loop;
  return jsonb_build_object('version', p.version + n, 'again', not same);
end $$;

-- The text of before, when someone else starts or after a quiet while.
create function public.page_keep(p public.pages, p_always boolean default false) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p.doc is null or p.body = '' or not (p_always or p.edited_at < now() - interval '10 minutes' or (p.edited_by is distinct from auth.uid() and p.kept_at < now() - interval '10 minutes')) then return; end if;
  -- Nothing was written since the last one.
  if p.edited_at < p.kept_at and exists (select 1 from public.page_versions v where v.page_id = p.id) then return; end if;
  insert into public.page_versions (workspace_id, page_id, author_id, title, doc, saved_at) values (p.workspace_id, p.id, p.edited_by, p.title, p.doc, p.edited_at);
  update public.pages x set kept_at = now() where x.id = p.id;
  delete from public.page_versions v where v.page_id = p.id and v.id not in (select y.id from public.page_versions y where y.page_id = p.id order by y.id desc limit 200);
end $$;

/* What happened to a page since a version, or its whole text when that's shorter or there's a new epoch. */
create function public.page_since(p_page uuid, p_epoch int default null, p_version int default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.pages; steps jsonb;
begin
  if not public.can_page(p_page) then raise exception 'Page not found'; end if;
  select * into p from public.pages x where x.id = p_page;
  if p.epoch = p_epoch and p_version <= p.version then
    select coalesce(jsonb_agg(jsonb_build_array(s.step, s.client) order by s.version), '[]') into steps from public.page_steps s where s.page_id = p_page and s.version > p_version;
    if jsonb_array_length(steps) <> p.version - p_version then steps := null; end if;
  end if;
  return jsonb_build_object('epoch', p.epoch, 'version', p.version, 'title', p.title, 'write', public.can_page(p_page, 'write')) || case when steps is null then jsonb_build_object('doc', p.doc) else jsonb_build_object('steps', steps) end;
end $$;

create function public.page_state(p_page uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.pages;
begin
  if not public.can_page(p_page) then raise exception 'Page not found'; end if;
  select * into p from public.pages x where x.id = p_page;
  return jsonb_build_object('epoch', p.epoch, 'version', p.version, 'title', p.title, 'write', public.can_page(p_page, 'write'));
end $$;

/* Changes something about a page: its title, lock, archive, who sees it, its link. Answers with the link's key when it has one. */
create function public.page_set(p_page uuid, d jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare p public.pages; ids uuid[]; x jsonb;
begin
  select * into p from public.pages y where y.id = p_page for update;
  if p.id is null or not public.can_page(p_page) then raise exception 'Page not found'; end if;
  if d ? 'title' then
    if not public.can_page(p_page, 'write') then raise exception 'This page can only be read'; end if;
    -- A new title counts as an edit, so the text of before is kept first.
    perform public.page_keep(p);
    update public.pages y set title = left(btrim(coalesce(d ->> 'title', '')), 300), edited_at = now(), edited_by = auth.uid() where y.id = p_page;
  end if;
  if d - 'title' = '{}' then return null; end if;
  if not public.can_page(p_page, 'manage') then raise exception 'Only its owner or an admin can do this'; end if;
  ids := array(select public.pages_below(p_page));
  if d ? 'locked' then update public.pages y set locked_at = case when (d ->> 'locked')::boolean then now() end, locked_by = case when (d ->> 'locked')::boolean then auth.uid() end where y.id = p_page; end if;
  if d ? 'archived' then
    if (d ->> 'archived')::boolean then
      update public.pages y set archived_at = now(), archive_id = p_page, is_on = false where y.id = any (ids) and y.archived_at is null;
      delete from public.favorites f where f.page_id = any (ids);
    else
      if exists (select 1 from public.pages u where u.id = p.parent_id and u.archived_at is not null) then raise exception 'Restore the page it''s inside first'; end if;
      -- What was archived on its own before stays archived.
      update public.pages y set archived_at = null, archive_id = null where y.id = any (ids) and y.archive_id = p.archive_id;
    end if;
  end if;
  if d ?| array['private', 'people'] and p.parent_id is not null then raise exception 'Change this on the page on top'; end if;
  if d ? 'private' then
    -- Whoever makes a page private keeps it.
    if (d ->> 'private')::boolean and p.owner_id is distinct from auth.uid() then raise exception 'Only the owner of a page can make it private'; end if;
    update public.pages y set private = (d ->> 'private')::boolean where y.id = any (ids);
    if not (d ->> 'private')::boolean then delete from public.page_people y where y.page_id = p_page; end if;
  end if;
  if d ? 'people' then
    if not (select y.private from public.pages y where y.id = p_page) then raise exception 'Everyone sees this page already'; end if;
    delete from public.page_people y where y.page_id = p_page;
    insert into public.page_people (page_id, workspace_id, user_id, can) select p_page, p.workspace_id, k::uuid, v from jsonb_each_text(d -> 'people') e (k, v) where k::uuid is distinct from p.owner_id and public.on_team(p.workspace_id, k::uuid);
  end if;
  if d ?| array['on', 'renew'] then
    if p.template or p.archived_at is not null then raise exception 'This page can''t have a link'; end if;
    update public.pages y set is_on = coalesce((d ->> 'on')::boolean, y.is_on), token = case when (d ->> 'renew')::boolean then public.long_key() else y.token end where y.id = p_page;
  end if;
  return (select case when y.is_on then y.token end from public.pages y where y.id = p_page);
end $$;
create function public.page_link(p_page uuid) returns text language sql stable security definer set search_path = '' as $$
  select p.token from public.pages p where p.id = p_page and p.is_on and public.can_page(p_page, 'manage');
$$;

/* Moves a page with what's inside it. Under another page, it gets that one's place and visibility. */
create function public.page_move(p_page uuid, p_parent uuid default null, p_project uuid default null, p_collection uuid default null, p_position double precision default null) returns void language plpgsql security definer set search_path = '' as $$
declare p public.pages;
begin
  select * into p from public.pages x where x.id = p_page;
  if p.id is null or not public.can_page(p_page) then raise exception 'Page not found'; end if;
  if p.parent_id is distinct from p_parent or p.project_id is distinct from (case when p_parent is null then p_project else p.project_id end) or (p_parent is null and p.collection_id is distinct from p_collection) then
    if not public.can_page(p_page, 'manage') then raise exception 'Only its owner or an admin can move this page'; end if;
    if p.locked_at is not null then raise exception 'Unlock the page first'; end if;
    if p.archived_at is not null then raise exception 'Restore the page first'; end if;
    if p_parent is not null and not public.can_page(p_parent, 'write') then raise exception 'You can''t add a page here'; end if;
    if p_parent is not null and not exists (select 1 from public.pages x where x.id = p_parent and x.workspace_id = p.workspace_id and not x.template and not p.template) then raise exception 'You can''t add a page here'; end if;
    if p_parent is null and p_project is not null and (not public.can_project(p_project) or not exists (select 1 from public.projects x where x.id = p_project and x.workspace_id = p.workspace_id and x.archived_at is null)) then raise exception 'You can''t add a page here'; end if;
    if p_collection is not null and not exists (select 1 from public.page_collections c where c.id = p_collection and c.workspace_id = p.workspace_id) then raise exception 'Collection not found'; end if;
    -- Under a private page only its people see it, so that's for the owner to decide.
    if p.owner_id is distinct from auth.uid() and p.root_id is distinct from (select x.root_id from public.pages x where x.id = p_parent) and exists (select 1 from public.pages x where x.id = p_parent and x.private) and not p.private then raise exception 'Only the owner of a page can make it private'; end if;
    perform pg_advisory_xact_lock(hashtextextended('pages:' || p.workspace_id::text, 0));
    perform public.page_place(p_page, p_parent, p_project, case when p_project is null then p_collection end);
  elsif not public.can_page(p_page, 'write') then raise exception 'This page can only be read';
  end if;
  if p_position is not null then update public.pages x set position = p_position where x.id = p_page; end if;
end $$;

-- Deleting puts it in the trash with what's inside it, as one item.
create function public.page_trash(p_page uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_page(p_page, 'manage') then raise exception 'Only its owner or an admin can delete this page'; end if;
  update public.pages x set trashed_at = now(), trashed_by = auth.uid(), trash_id = p_page, is_on = false where x.id in (select public.pages_below(p_page)) and x.trashed_at is null;
end $$;
create function public.page_can_restore(p public.pages) returns boolean language sql stable security definer set search_path = '' as $$
  select p.trash_id = p.id and public.page_sees(p, auth.uid()) and (p.trashed_by = auth.uid() or p.owner_id = auth.uid() or public.is_admin(p.workspace_id));
$$;
create function public.page_trash_list(p_ws uuid) returns table (id uuid, title text, place text, trashed_at timestamptz, trashed_by uuid, more int) language sql stable security definer set search_path = '' as $$
  select p.id, p.title, coalesce(x.name, 'Wiki'), p.trashed_at, p.trashed_by, (select count(*)::int - 1 from public.pages y where y.trash_id = p.id)
    from public.pages p left join public.projects x on x.id = p.project_id where p.workspace_id = p_ws and p.trashed_at is not null and public.page_can_restore(p) order by p.trashed_at desc limit 500;
$$;
create function public.page_restore(p_page uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.pages;
begin
  select * into p from public.pages x where x.id = p_page for update;
  if p.id is null or p.trashed_at is null or not public.page_can_restore(p) then raise exception 'Page not found'; end if;
  update public.pages x set trashed_at = null, trashed_by = null, trash_id = null where x.trash_id = p_page;
  -- The page it was inside is still in the trash, so it stands on its own.
  if exists (select 1 from public.pages u where u.id = p.parent_id and u.trashed_at is not null) then perform public.page_place(p_page, null, p.project_id, p.collection_id); end if;
end $$;
create function public.page_delete(p_page uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.pages;
begin
  select * into p from public.pages x where x.id = p_page for update;
  if p.id is null or p.trashed_at is null or not public.page_can_restore(p) then raise exception 'Page not found'; end if;
  delete from public.pages x where x.id = p_page;
end $$;

create function public.page_version_restore(p_page uuid, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare p public.pages; v public.page_versions;
begin
  select * into p from public.pages x where x.id = p_page for update;
  if p.id is null or not public.can_page(p_page, 'write') then raise exception 'This page can only be read'; end if;
  select * into v from public.page_versions x where x.id = p_id and x.page_id = p_page;
  if v.id is null then raise exception 'Version not found'; end if;
  perform public.page_keep(p, true);
  update public.pages x set doc = v.doc, body = coalesce(public.rich_text(v.doc), ''), title = v.title, epoch = x.epoch + 1, version = x.version + 1, edited_at = now(), edited_by = auth.uid() where x.id = p_page;
  delete from public.page_steps s where s.page_id = p_page;
end $$;

-- Comments ----------------------------------------------------------------------------------------------------------------

create function public.guard_page_comment() returns trigger language plpgsql security definer set search_path = '' as $$
declare up public.page_comments;
begin
  if tg_op = 'UPDATE' and new.doc is not distinct from old.doc then return new; end if;
  new.doc := public.rich_ready(new.doc);
  if new.doc is null then raise exception 'Write something first'; end if;
  new.body := left(public.rich_text(new.doc), 10000);
  new.mentions := public.rich_mentions(new.doc);
  if tg_op = 'INSERT' and new.parent_id is not null then
    select * into up from public.page_comments x where x.id = new.parent_id and x.page_id = new.page_id;
    if up.id is null then raise exception 'Comment not found'; end if;
    -- One level of answers.
    new.parent_id := coalesce(up.parent_id, up.id);
    new.quote := '';
  end if;
  if tg_op = 'UPDATE' then new.edited_at := now(); end if;
  return new;
end $$;
create trigger guard before insert or update on public.page_comments for each row execute function public.guard_page_comment();

create function public.page_tell(p public.pages, who uuid, p_kind text, p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if who is null or who = auth.uid() or p.trashed_at is not null or not public.page_sees(p, who) then return; end if;
  update public.notices n set count = n.count + 1, actor_id = auth.uid(), created_at = now(), data = n.data || p_data where n.user_id = who and n.page_id = p.id and n.kind = p_kind and n.read_at is null and n.archived_at is null and coalesce(n.snoozed_until, now()) <= now();
  if not found then insert into public.notices (workspace_id, user_id, page_id, kind, actor_id, data) values (p.workspace_id, who, p.id, p_kind, auth.uid(), p_data); end if;
exception when others then raise warning 'page notice: %', sqlerrm;
end $$;
create function public.page_comment_after() returns trigger language plpgsql security definer set search_path = '' as $$
declare p public.pages; who uuid; data jsonb := jsonb_build_object('text', left(new.body, 300), 'comment', new.id, 'page', true);
begin
  select * into p from public.pages x where x.id = new.page_id;
  foreach who in array new.mentions loop
    if tg_op = 'INSERT' or not who = any (old.mentions) then perform public.page_tell(p, who, 'mentioned', data); end if;
  end loop;
  if tg_op = 'INSERT' then
    -- The page's owner, and everyone in the same conversation.
    for who in select p.owner_id union select x.author_id from public.page_comments x where new.parent_id is not null and new.parent_id in (x.id, x.parent_id) loop
      if not who = any (new.mentions) then perform public.page_tell(p, who, 'comment', data); end if;
    end loop;
    -- An answer opens it again.
    update public.page_comments x set settled_at = null, settled_by = null where x.id = new.parent_id and x.settled_at is not null;
  end if;
  return null;
end $$;
create trigger after_ after insert or update of doc on public.page_comments for each row execute function public.page_comment_after();
create function public.page_comment_settle(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.page_comments c set settled_at = case when p_on then now() end, settled_by = case when p_on then auth.uid() end where c.id = p_id and c.parent_id is null and public.can_page(c.page_id);
  if not found then raise exception 'Comment not found'; end if;
end $$;

-- The link ------------------------------------------------------------------------------------------------------------------

/* A page behind a link, or one inside it, for the server. */
create function public.page_open(p_token text, p_page uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.pages; p public.pages;
begin
  select * into r from public.pages x where x.token = p_token and x.is_on and x.trashed_at is null and x.archived_at is null;
  if r.id is null then return null; end if;
  select * into p from public.pages x where x.id = coalesce(p_page, r.id) and x.trashed_at is null and x.archived_at is null and x.id in (select public.pages_below(r.id));
  if p.id is null then return null; end if;
  return jsonb_build_object('id', p.id, 'title', p.title, 'doc', public.page_unmark(p.doc), 'edited', p.edited_at, 'agency', (select w.name from public.workspaces w where w.id = r.workspace_id),
    'tree', (select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'parent', case when x.id <> r.id then x.parent_id end) order by x.position, x.id) from public.pages x where x.trashed_at is null and x.archived_at is null and x.id in (select public.pages_below(r.id))));
end $$;
create function public.page_file_open(p_token text, p_page uuid, p_file uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', f.name, 'data', f.data, 'picture', f.picture) from public.page_files f join public.pages p on p.id = p_page and p.workspace_id = f.workspace_id
    where f.id = p_file and (f.page_id = p.id or exists (select 1 from public.page_file_uses u where u.page_id = p.id and u.file_id = f.id)) and public.page_open(p_token, p_page) is not null and position(f.id::text in p.doc::text) > 0;
$$;

-- Older parts that learn about pages -----------------------------------------------------------------------------------------

do $$
declare d text;
begin
  select pg_get_constraintdef(c.oid) into d from pg_constraint c where c.conrelid = 'public.projects'::regclass and c.conname = 'projects_parts';
  if position('ARRAY[' in d) = 0 then raise exception 'projects_parts has changed: %', d; end if;
  alter table public.projects drop constraint projects_parts;
  execute 'alter table public.projects add constraint projects_parts ' || replace(d, 'ARRAY[', 'ARRAY[''pages''::text, ');
end $$;
do $$
declare was text := pg_get_functiondef('public.brand_of(text, text)'::regprocedure);
begin
  if position('      when ''workspace'' then' in was) = 0 then raise exception 'brand_of has changed'; end if;
  execute replace(was, '      when ''workspace'' then', '      when ''page'' then (select x.workspace_id from public.pages x where x.token = p_key and x.is_on and x.trashed_at is null and x.archived_at is null)
      when ''workspace'' then');
end $$;

alter table public.favorites
  add column page_id uuid references public.pages (id) on delete cascade,
  add constraint favorites_page_once unique (user_id, page_id);
do $$
declare c text;
begin
  select x.conname into c from pg_constraint x where x.conrelid = 'public.favorites'::regclass and x.contype = 'c' and pg_get_constraintdef(x.oid) like '%num_nonnulls%';
  execute format('alter table public.favorites drop constraint %I', c);
end $$;
alter table public.favorites add constraint favorites_one check (num_nonnulls(project_id, view_id, page_id) = 1);
create index favorites_page on public.favorites (page_id);

alter table public.notices
  add column page_id uuid,
  add constraint notices_page_fkey foreign key (workspace_id, page_id) references public.pages (workspace_id, id) on delete cascade,
  drop constraint notices_about,
  add constraint notices_about check (num_nonnulls(task_id, project_id, page_id) = 1);
create index notices_page on public.notices (page_id) where page_id is not null;
drop policy "your own" on public.notices;
drop policy "your own changes" on public.notices;
create policy "your own" on public.notices for select to authenticated using (user_id = auth.uid() and case when page_id is not null then public.can_page(page_id) else public.can_notice(task_id, project_id) end);
create policy "your own changes" on public.notices for update to authenticated using (user_id = auth.uid() and case when page_id is not null then public.can_page(page_id) else public.can_notice(task_id, project_id) end) with check (user_id = auth.uid());

alter table public.recent_items drop constraint recent_items_kind_check, add constraint recent_items_kind_check check (kind in ('task', 'project', 'client', 'quote', 'page'));
-- Halfway the function doesn't fit together yet, so it isn't checked until the last of these.
set local check_function_bodies = off;
select public.patch_function('public.recent_list(uuid)', $a$coalesce(t.title, p.name, c.name, $a$, $b$coalesce(t.title, p.name, c.name, case when pg.id is not null then coalesce(nullif(pg.title, ''), 'Untitled') end, $b$);
select public.patch_function('public.recent_list(uuid)', $a$  where r.workspace_id = p_ws and r.user_id$a$, $b$    left join public.pages pg on r.kind = 'page' and pg.id = r.item and pg.workspace_id = p_ws and public.can_page(pg.id)
  where r.workspace_id = p_ws and r.user_id$b$);
set local check_function_bodies = on;
select public.patch_function('public.recent_list(uuid)', $a$num_nonnulls(t.id, p.id, c.id, q.id)$a$, $b$num_nonnulls(t.id, p.id, c.id, q.id, pg.id)$b$);
select public.patch_function('public.search_all(uuid, text, int)', $a$  return query select 'client', c.id$a$, $b$  return query select 'page', g.id, coalesce(nullif(g.title, ''), 'Untitled'), concat_ws(', ', coalesce(p.name, 'Wiki'), case when g.template then 'template' end, case when g.archived_at is not null then 'archived' end), case when not public.has_words(g.title, words) then public.words_near(g.body, words) end, null::uuid, false
    from public.pages g left join public.projects p on p.id = g.project_id
    where g.workspace_id = p_ws and g.trashed_at is null and (g.project_id is null or g.project_id = any (seen)) and public.has_words(concat_ws(' ', g.title, g.body), words) and public.page_sees(g, auth.uid())
    order by public.has_words(g.title, words) desc, g.archived_at is not null, starts_with(lower(g.title), one) desc, g.edited_at desc limit most;
  return query select 'client', c.id$b$);
select public.patch_function('public.task_tidy(timestamptz)', $a$  delete from public.tasks x where x.trashed_at < p_now - interval '60 days';$a$, $b$  delete from public.tasks x where x.trashed_at < p_now - interval '60 days';
  delete from public.pages x where x.trashed_at < p_now - interval '60 days';
  delete from public.page_steps x where x.created_at < p_now - interval '2 days';
  with used as materialized (
    select distinct m[1] id from (select x.doc from public.pages x union all select x.doc from public.page_versions x) d cross join lateral regexp_matches(d.doc::text, '"file": "([0-9a-f-]{36})"', 'g') m where d.doc is not null)
  delete from public.page_files f where f.created_at < p_now - interval '2 days' and f.id::text not in (select u.id from used u);$b$);

-- A private page of someone who left goes to the owners and admins.
create function public.page_people_left() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.pages p set owner_id = null where p.workspace_id = old.workspace_id and p.owner_id = old.user_id;
  return null;
end $$;
create trigger left_pages after delete on public.workspace_members for each row execute function public.page_people_left();

drop function public.patch_function(text, text, text);
revoke execute on function public.page_sees(public.pages, uuid), public.can_page(uuid, text), public.can_page_file(uuid), public.page_files_stay(), public.guard_page_file(), public.pages_below(uuid), public.page_depth(uuid), public.page_place(uuid, uuid, uuid, uuid),
  public.page_add(uuid, uuid, uuid, uuid, text, uuid, boolean, boolean), public.page_unmark(jsonb), public.page_write(uuid, int, int, jsonb, jsonb, text), public.page_keep(public.pages, boolean), public.page_since(uuid, int, int), public.page_state(uuid), public.page_set(uuid, jsonb), public.page_link(uuid),
  public.page_move(uuid, uuid, uuid, uuid, double precision), public.page_trash(uuid), public.page_can_restore(public.pages), public.page_trash_list(uuid), public.page_restore(uuid), public.page_delete(uuid), public.page_version_restore(uuid, bigint),
  public.guard_page_comment(), public.page_tell(public.pages, uuid, text, jsonb), public.page_comment_after(), public.page_comment_settle(uuid, boolean), public.page_open(text, uuid), public.page_file_open(text, uuid, uuid), public.page_people_left() from public, anon, authenticated;
grant execute on function public.page_sees(public.pages, uuid), public.can_page(uuid, text), public.can_page_file(uuid), public.page_add(uuid, uuid, uuid, uuid, text, uuid, boolean, boolean), public.page_write(uuid, int, int, jsonb, jsonb, text), public.page_since(uuid, int, int), public.page_state(uuid), public.page_set(uuid, jsonb), public.page_link(uuid),
  public.page_move(uuid, uuid, uuid, uuid, double precision), public.page_trash(uuid), public.page_trash_list(uuid), public.page_restore(uuid), public.page_delete(uuid), public.page_version_restore(uuid, bigint), public.page_comment_settle(uuid, boolean) to authenticated, service_role;
grant execute on function public.page_open(text, uuid), public.page_file_open(text, uuid, uuid) to service_role;
