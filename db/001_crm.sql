-- The CRM: teams, clients (companies), people (contacts), deals, their stages, saved views, custom fields, notes, tasks.
-- Runs after the sign-in service has made the auth schema. Table and function names match what the list and board call.

-- Teams ---------------------------------------------------------------------------------------------------------------

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'America/New_York' check (length(timezone) between 1 and 64),
  trial_ends_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user on public.workspace_members (user_id);

-- An invite is only its token's hash, so reading the table never gives anyone a way in.
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (length(email) between 3 and 254),
  role text not null default 'member' check (role in ('admin', 'member')),
  token_hash bytea not null unique,
  invited_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index invites_open on public.invites (workspace_id, lower(email)) where accepted_at is null;

create function public.is_member(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = auth.uid());
$$;
create function public.is_admin(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = auth.uid() and m.role in ('owner', 'admin'));
$$;
-- Whether someone is on a team, for owners picked on records.
create function public.on_team(ws uuid, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = who);
$$;

-- Records -------------------------------------------------------------------------------------------------------------
-- Links between records carry the workspace too, so a record can never point into another team's data.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  domain text check (domain is null or length(domain) between 3 and 253),
  status text not null default 'lead' check (status in ('lead', 'active', 'paused', 'ended')),
  owner_id uuid references auth.users (id) on delete set null default auth.uid(),
  fields jsonb not null default '{}',
  board_position double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create unique index companies_domain on public.companies (workspace_id, lower(domain)) where domain is not null;
create index companies_recent on public.companies (workspace_id, created_at desc);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  email text check (email is null or length(email) between 3 and 254),
  phone text check (length(phone) <= 40),
  title text check (length(title) <= 120),
  company_id uuid,
  owner_id uuid references auth.users (id) on delete set null default auth.uid(),
  fields jsonb not null default '{}',
  board_position double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  constraint contacts_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete set null (company_id)
);
create unique index contacts_email on public.contacts (workspace_id, lower(email)) where email is not null;
create index contacts_company on public.contacts (workspace_id, company_id);
create index contacts_recent on public.contacts (workspace_id, created_at desc);

create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null default 'deal' check (object = 'deal'),
  name text not null check (length(btrim(name)) between 1 and 80),
  position int not null default 0,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create unique index pipelines_default on public.pipelines (workspace_id, object) where is_default;

create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  pipeline_id uuid not null references public.pipelines (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,60}$'),
  name text not null check (length(btrim(name)) between 1 and 60),
  position int not null default 0,
  probability int not null default 10 check (probability between 0 and 100),
  kind text not null default 'open' check (kind in ('open', 'won', 'lost')),
  required text[] not null default '{}' check (cardinality(required) <= 30),
  unique (pipeline_id, key)
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid,
  contact_id uuid,
  pipeline_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  stage text not null default 'lead',
  monthly numeric(14, 2) check (monthly >= 0),
  amount numeric(14, 2) check (amount >= 0),
  probability int check (probability between 0 and 100),
  close_date date,
  next_step text check (length(next_step) <= 500),
  owner_id uuid references auth.users (id) on delete set null default auth.uid(),
  fields jsonb not null default '{}',
  board_position double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  constraint deals_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete set null (company_id),
  constraint deals_contact_fkey foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id),
  constraint deals_pipeline_fkey foreign key (workspace_id, pipeline_id) references public.pipelines (workspace_id, id),
  constraint deals_stage_fkey foreign key (pipeline_id, stage) references public.pipeline_stages (pipeline_id, key)
);
create index deals_pipeline on public.deals (workspace_id, pipeline_id, stage);
create index deals_stage on public.deals (pipeline_id, stage);
create index deals_company on public.deals (workspace_id, company_id);
create index deals_contact on public.deals (workspace_id, contact_id);

create table public.attributes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('company', 'person', 'deal')),
  -- Never a built-in column's name, so a save always knows which one it means.
  key text not null check (key ~ '^[a-z0-9_]{1,60}$' and key not in ('name', 'domain', 'status', 'owner_id', 'email', 'phone', 'title', 'company', 'company_id', 'contact_id', 'pipeline_id', 'stage', 'amount', 'monthly', 'probability', 'close_date', 'next_step', 'fields', 'created_at', 'updated_at')),
  label text not null check (length(btrim(label)) between 1 and 80),
  type text not null check (type in ('text', 'long_text', 'number', 'currency', 'percent', 'date', 'datetime', 'select', 'multi_select', 'checkbox', 'url', 'email', 'phone', 'user', 'rating')),
  options jsonb not null default '[]',
  config jsonb not null default '{}',
  icon text check (length(icon) <= 40),
  description text check (length(description) <= 500),
  position int not null default 0,
  active boolean not null default true,
  required boolean not null default false,
  is_unique boolean not null default false,
  default_value jsonb,
  created_at timestamptz not null default now(),
  unique (workspace_id, object, key)
);

create table public.views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  object text not null check (object in ('company', 'person', 'deal')),
  name text not null check (length(btrim(name)) between 1 and 80),
  config jsonb not null default '{}',
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index views_object on public.views (workspace_id, object);

-- Notes and tasks sit on a client. A task can stand on its own.
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null,
  author_id uuid default auth.uid() references auth.users (id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notes_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade
);
create index notes_company on public.notes (workspace_id, company_id, created_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid,
  title text not null check (length(btrim(title)) between 1 and 300),
  due_at date,
  done_at timestamptz,
  owner_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint tasks_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade
);
create index tasks_company on public.tasks (workspace_id, company_id);

-- Guards --------------------------------------------------------------------------------------------------------------

-- A record stays with its team, its owner is on that team, and updated_at is always right.
create function public.guard_record() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
    new.updated_at := now();
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) and not public.on_team(new.workspace_id, new.owner_id) then
    raise exception 'Pick someone on your team';
  end if;
  return new;
end $$;

-- A stage can ask for fields before a deal enters it. lib/pipelines.ts (isRuleError) knows this message.
create function public.guard_stage() returns trigger language plpgsql set search_path = '' as $$
declare st public.pipeline_stages; missing text; rec jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' and new.stage = old.stage and new.pipeline_id = old.pipeline_id then return new; end if;
  select * into st from public.pipeline_stages s where s.pipeline_id = new.pipeline_id and s.key = new.stage;
  select string_agg(coalesce(case k when 'monthly' then 'Monthly fee' when 'amount' then 'One-time' when 'close_date' then 'Close date' when 'next_step' then 'Next step' when 'owner_id' then 'Owner' when 'company_id' then 'Client' end,
      (select a.label from public.attributes a where a.workspace_id = new.workspace_id and a.object = 'deal' and a.key = k)), ', ' order by n)
    into missing
    from unnest(st.required) with ordinality r (k, n)
    where nullif(coalesce(rec ->> k, new.fields ->> k), '') is null;
  if missing is not null then raise exception 'Fill % to move to %', missing, st.name; end if;
  return new;
end $$;
create trigger guard before insert or update on public.companies for each row execute function public.guard_record();
create trigger guard before insert or update on public.contacts for each row execute function public.guard_record();
create trigger guard before insert or update on public.deals for each row execute function public.guard_record();
create trigger guard_stage before insert or update on public.deals for each row execute function public.guard_stage();

create function public.stay_put() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  return new;
end $$;
create trigger stay_put before update on public.pipelines for each row execute function public.stay_put();
create trigger stay_put before update on public.attributes for each row execute function public.stay_put();
create trigger stay_put before update on public.views for each row execute function public.stay_put();
create trigger stay_put before update on public.notes for each row execute function public.stay_put();
create trigger stay_put before update on public.tasks for each row execute function public.stay_put();

-- Who sees what -------------------------------------------------------------------------------------------------------

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.invites enable row level security;
alter table public.companies enable row level security;
alter table public.contacts enable row level security;
alter table public.deals enable row level security;
alter table public.pipelines enable row level security;
alter table public.pipeline_stages enable row level security;
alter table public.attributes enable row level security;
alter table public.views enable row level security;
alter table public.notes enable row level security;
alter table public.tasks enable row level security;

create policy "members read" on public.workspaces for select to authenticated using (public.is_member(id));
create policy "admins edit" on public.workspaces for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));
create policy "members read" on public.workspace_members for select to authenticated using (public.is_member(workspace_id));
create policy "admins read" on public.invites for select to authenticated using (public.is_admin(workspace_id));
create policy "admins delete" on public.invites for delete to authenticated using (public.is_admin(workspace_id));

create policy "members all" on public.companies for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
create policy "members all" on public.contacts for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
create policy "members all" on public.deals for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
create policy "members all" on public.tasks for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));

create policy "members read" on public.pipelines for select to authenticated using (public.is_member(workspace_id));
create policy "admins add" on public.pipelines for insert to authenticated with check (public.is_admin(workspace_id));
create policy "admins edit" on public.pipelines for update to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));
create policy "members read" on public.pipeline_stages for select to authenticated using (exists (select 1 from public.pipelines p where p.id = pipeline_id and public.is_member(p.workspace_id)));
create policy "admins add" on public.pipeline_stages for insert to authenticated with check (exists (select 1 from public.pipelines p where p.id = pipeline_id and public.is_admin(p.workspace_id)));
create policy "admins edit" on public.pipeline_stages for update to authenticated using (exists (select 1 from public.pipelines p where p.id = pipeline_id and public.is_admin(p.workspace_id))) with check (exists (select 1 from public.pipelines p where p.id = pipeline_id and public.is_admin(p.workspace_id)));

create policy "members read" on public.attributes for select to authenticated using (public.is_member(workspace_id));
create policy "admins write" on public.attributes for all to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));

-- A view is shared with the team. Whoever made it, or an admin, changes it.
create policy "members read" on public.views for select to authenticated using (public.is_member(workspace_id));
create policy "members add" on public.views for insert to authenticated with check (public.is_member(workspace_id) and owner_id = auth.uid());
create policy "owner or admin edit" on public.views for update to authenticated using (public.is_member(workspace_id) and (owner_id = auth.uid() or public.is_admin(workspace_id))) with check (public.is_member(workspace_id));
create policy "owner or admin delete" on public.views for delete to authenticated using (public.is_member(workspace_id) and (owner_id = auth.uid() or public.is_admin(workspace_id)));

create policy "members read" on public.notes for select to authenticated using (public.is_member(workspace_id));
create policy "members add" on public.notes for insert to authenticated with check (public.is_member(workspace_id) and author_id = auth.uid());
create policy "authors edit" on public.notes for update to authenticated using (public.is_member(workspace_id) and author_id = auth.uid()) with check (public.is_member(workspace_id) and author_id = auth.uid());
create policy "authors or admins delete" on public.notes for delete to authenticated using (public.is_member(workspace_id) and (author_id = auth.uid() or public.is_admin(workspace_id)));

grant select on public.workspaces, public.workspace_members to authenticated;
grant update (name, currency, timezone) on public.workspaces to authenticated;
-- Not token_hash: nobody needs to read it.
grant select (id, workspace_id, email, role, invited_by, expires_at, accepted_at, created_at) on public.invites to authenticated;
grant delete on public.invites to authenticated;
grant select, insert, update, delete on public.companies, public.contacts, public.deals, public.attributes, public.views, public.notes, public.tasks to authenticated;
grant select, insert, update on public.pipelines, public.pipeline_stages to authenticated;
grant all on all tables in schema public to service_role;

-- Teams: what the app calls -------------------------------------------------------------------------------------------

create function public.ensure_default_pipeline(p_ws uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare pid uuid;
begin
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  perform pg_advisory_xact_lock(hashtextextended('pipeline:' || p_ws::text, 0));
  select p.id into pid from public.pipelines p where p.workspace_id = p_ws order by p.is_default desc, p.position limit 1;
  if pid is not null then return pid; end if;
  insert into public.pipelines (workspace_id, name, is_default) values (p_ws, 'Sales', true) returning id into pid;
  insert into public.pipeline_stages (pipeline_id, key, name, position, probability, kind) values
    (pid, 'lead', 'Lead', 0, 10, 'open'),
    (pid, 'proposal', 'Proposal sent', 1, 50, 'open'),
    (pid, 'won', 'Signed', 2, 100, 'won'),
    (pid, 'lost', 'Lost', 3, 0, 'lost');
  return pid;
end $$;

create function public.create_workspace(p_name text, p_timezone text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select count(*) from public.workspace_members m where m.user_id = auth.uid() and m.role = 'owner') >= 10 then raise exception 'You already own 10 workspaces'; end if;
  insert into public.workspaces (name, timezone)
    values (btrim(p_name), coalesce((select z.name from pg_catalog.pg_timezone_names z where z.name = p_timezone), 'America/New_York')) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  perform public.ensure_default_pipeline(ws);
  return ws;
end $$;

create function public.team(p_ws uuid) returns table (user_id uuid, email text, role text, joined_at timestamptz, pending boolean, invite_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, m.role, m.created_at, false, null::uuid
    from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws and public.is_member(p_ws)
  union all
  select null, i.email, i.role, i.created_at, true, i.id
    from public.invites i where i.workspace_id = p_ws and i.accepted_at is null and i.expires_at > now() and public.is_member(p_ws)
  order by 5, 4;
$$;

-- Gives back the token once. Inviting the same address again replaces the old link.
create function public.invite_create(p_ws uuid, p_email text, p_role text default 'member') returns text language plpgsql security definer set search_path = '' as $$
declare token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
declare addr text := lower(btrim(p_email));
begin
  if not public.is_admin(p_ws) then raise exception 'Only owners and admins can invite people'; end if;
  if addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a full email address'; end if;
  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws and lower(u.email) = addr) then raise exception 'Already a team member'; end if;
  delete from public.invites i where i.workspace_id = p_ws and lower(i.email) = addr and i.accepted_at is null;
  insert into public.invites (workspace_id, email, role, token_hash, invited_by) values (p_ws, addr, p_role, sha256(convert_to(token, 'UTF8')), auth.uid());
  -- The link by email (db/006_emails.sql), when emails are on.
  perform public.mail_put(p_ws, 'invite', 'invite:' || gen_random_uuid(), addr, null, (select u.email::text from auth.users u where u.id = auth.uid()), null, null, null, jsonb_build_object('token', token));
  return token;
end $$;

-- The link works once, before it expires, and only for the address it was sent to.
create function public.invite_accept(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.invites;
begin
  select * into inv from public.invites i where i.token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if inv.id is null or inv.accepted_at is not null or inv.expires_at < now() then raise exception 'This invitation has expired'; end if;
  if not exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = lower(inv.email) and u.email_confirmed_at is not null) then
    raise exception 'This invitation is for a different email address';
  end if;
  insert into public.workspace_members (workspace_id, user_id, role) values (inv.workspace_id, auth.uid(), inv.role) on conflict do nothing;
  update public.invites set accepted_at = now() where id = inv.id;
  return inv.workspace_id;
end $$;

-- Owners change roles and remove people. Anyone can leave. The last owner stays.
create function public.member_set_role(p_ws uuid, p_user uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.workspaces w where w.id = p_ws for update;
  if not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.user_id = auth.uid() and m.role = 'owner') then raise exception 'Only an owner can change roles'; end if;
  update public.workspace_members m set role = p_role where m.workspace_id = p_ws and m.user_id = p_user;
  if not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.role = 'owner') then raise exception 'A workspace needs an owner'; end if;
end $$;
create function public.member_remove(p_ws uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.workspaces w where w.id = p_ws for update;
  if p_user <> auth.uid() and not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.user_id = auth.uid() and m.role = 'owner') then raise exception 'Only an owner can remove people'; end if;
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  delete from public.workspace_members m where m.workspace_id = p_ws and m.user_id = p_user;
  if not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.role = 'owner') then raise exception 'A workspace needs an owner'; end if;
  update public.companies set owner_id = null where workspace_id = p_ws and owner_id = p_user;
  update public.contacts set owner_id = null where workspace_id = p_ws and owner_id = p_user;
  update public.deals set owner_id = null where workspace_id = p_ws and owner_id = p_user;
end $$;

-- Records: what the lists call ----------------------------------------------------------------------------------------
-- These run as the person calling them, so the rules above decide what they can touch.

create function public.record_table(p_type text) returns text language sql immutable set search_path = '' as $$
  select case p_type when 'company' then 'companies' when 'person' then 'contacts' when 'deal' then 'deals' end;
$$;

-- Saves one value on a record and gives back the old one. A key is a column on this list or one of the team's own fields.
create function public.set_cell(p_type text, p_id uuid, p_key text, p_value jsonb) returns jsonb language plpgsql set search_path = '' as $$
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
  end;
  execute format('select to_jsonb(r), r.workspace_id from public.%I r where r.id = $1 for update', t) into old, ws using p_id;
  if ws is null then raise exception 'Record not found'; end if;
  if cast_to is not null then
    if p_key = 'name' and v is null then raise exception 'A name is needed'; end if;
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

create function public.update_record(p_type text, p_id uuid, p_key text, p_value jsonb) returns void language sql set search_path = '' as $$
  select public.set_cell(p_type, p_id, p_key, p_value);
$$;

create function public.bulk_set_cells(p_type text, p_cells jsonb) returns table (id uuid, key text, old_value jsonb) language plpgsql set search_path = '' as $$
declare c record;
begin
  if jsonb_array_length(p_cells) > 500 then raise exception 'Edit up to 500 cells at a time'; end if;
  for c in select (x ->> 'id')::uuid as id, x ->> 'key' as key, x -> 'value' as value from jsonb_array_elements(p_cells) x order by x ->> 'id' loop
    id := c.id; key := c.key; old_value := public.set_cell(p_type, c.id, c.key, c.value);
    return next;
  end loop;
end $$;

create function public.bulk_update(p_type text, p_ids uuid[], p_key text, p_value jsonb) returns table (id uuid, old_value jsonb) language plpgsql set search_path = '' as $$
declare one uuid;
begin
  if cardinality(p_ids) > 1000 then raise exception 'Edit up to 1,000 records at a time'; end if;
  for one in select distinct x from unnest(p_ids) x order by x loop
    id := one; old_value := public.set_cell(p_type, one, p_key, p_value);
    return next;
  end loop;
end $$;

create function public.set_board_positions(p_ws uuid, p_object text, p_items jsonb) returns void language plpgsql set search_path = '' as $$
declare t text := public.record_table(p_object);
begin
  if t is null then raise exception 'Unknown record type'; end if;
  if jsonb_array_length(p_items) > 2000 then raise exception 'Too many cards at once'; end if;
  execute format('update public.%I r set board_position = (x ->> ''position'')::double precision from jsonb_array_elements($1) x where r.id = (x ->> ''id'')::uuid and r.workspace_id = $2', t) using p_items, p_ws;
end $$;

-- Makes a record from a few values and gives it back. A person or deal can name its client, which is made if it's new.
create function public.record_new(p_ws uuid, p_type text, p_values jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  t text := public.record_table(p_type);
  new_id uuid;
  k text;
  v jsonb := coalesce(p_values, '{}');
  cid uuid := nullif(v ->> 'company_id', '')::uuid;
  pid uuid;
  label text := coalesce(nullif(btrim(v ->> 'name'), ''), nullif(btrim(v ->> 'domain'), ''), nullif(btrim(v ->> 'email'), ''));
begin
  if t is null then raise exception 'Unknown record type'; end if;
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

create function public.delete_records(p_type text, p_ids uuid[]) returns int language plpgsql set search_path = '' as $$
declare n int; t text := public.record_table(p_type);
begin
  if t is null then raise exception 'Unknown record type'; end if;
  execute format('delete from public.%I where id = any ($1)', t) using p_ids;
  get diagnostics n = row_count;
  return n;
end $$;

-- Removing a stage moves its deals to another one. Removing a pipeline moves its deals to the first stage of the main one.
create function public.pipeline_stage_remove(p_pipeline uuid, p_key text, p_to text default null) returns void language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select p.workspace_id into ws from public.pipelines p where p.id = p_pipeline for update;
  if ws is null or not public.is_admin(ws) then raise exception 'Only owners and admins can change stages'; end if;
  if p_to is not null and p_to <> p_key then update public.deals set stage = p_to where pipeline_id = p_pipeline and stage = p_key; end if;
  if exists (select 1 from public.deals d where d.pipeline_id = p_pipeline and d.stage = p_key) then raise exception 'Move this stage''s deals first'; end if;
  delete from public.pipeline_stages s where s.pipeline_id = p_pipeline and s.key = p_key;
end $$;
create function public.pipeline_remove(p_pipeline uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.pipelines; main uuid; first_key text;
begin
  select * into p from public.pipelines x where x.id = p_pipeline for update;
  if p.id is null or not public.is_admin(p.workspace_id) then raise exception 'Only owners and admins can change pipelines'; end if;
  if p.is_default then raise exception 'This is your main pipeline'; end if;
  select x.id into main from public.pipelines x where x.workspace_id = p.workspace_id and x.is_default;
  select s.key into first_key from public.pipeline_stages s where s.pipeline_id = main order by s.position limit 1;
  update public.deals d set pipeline_id = main, stage = first_key where d.pipeline_id = p.id;
  delete from public.pipelines where id = p.id;
end $$;

grant execute on function
  public.is_member(uuid), public.is_admin(uuid), public.on_team(uuid, uuid), public.record_table(text), public.guard_record(), public.guard_stage(), public.stay_put(),
  public.ensure_default_pipeline(uuid), public.create_workspace(text, text), public.team(uuid), public.invite_create(uuid, text, text), public.invite_accept(text),
  public.member_set_role(uuid, uuid, text), public.member_remove(uuid, uuid), public.set_cell(text, uuid, text, jsonb), public.update_record(text, uuid, text, jsonb),
  public.bulk_set_cells(text, jsonb), public.bulk_update(text, uuid[], text, jsonb), public.set_board_positions(uuid, text, jsonb), public.record_new(uuid, text, jsonb),
  public.delete_records(text, uuid[]), public.pipeline_stage_remove(uuid, text, text), public.pipeline_remove(uuid)
to authenticated, service_role;
