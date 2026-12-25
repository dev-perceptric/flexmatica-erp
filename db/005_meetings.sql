-- Meetings (docs/logic.md, section 9): weekly hours, meeting types with a public link each, and what gets booked. The server
-- works out which times are open (lib/slots.ts). Taking one happens here, under a lock, so two people never get the same.

-- Seven days from Sunday, each with up to three stretches of [from, to] in minutes after midnight, in order.
create function public.week_ok(w jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare d jsonb; r jsonb; last_ int;
begin
  if jsonb_typeof(w) is distinct from 'array' or jsonb_array_length(w) <> 7 then return false; end if;
  for d in select * from jsonb_array_elements(w) loop
    if jsonb_typeof(d) <> 'array' or jsonb_array_length(d) > 3 then return false; end if;
    last_ := -1;
    for r in select * from jsonb_array_elements(d) loop
      if jsonb_typeof(r) <> 'array' or jsonb_array_length(r) <> 2 or r ->> 0 !~ '^\d{1,4}$' or r ->> 1 !~ '^\d{1,4}$' then return false; end if;
      if (r ->> 0)::int <= last_ or (r ->> 1)::int <= (r ->> 0)::int or (r ->> 1)::int > 1440 then return false; end if;
      last_ := (r ->> 1)::int;
    end loop;
  end loop;
  return true;
end $$;

-- One person's availability. It goes when they leave the team, and their links with it.
create table public.hours (
  workspace_id uuid not null,
  user_id uuid not null,
  timezone text not null check (length(timezone) between 1 and 64),
  week jsonb not null default '[[],[[540,1020]],[[540,1020]],[[540,1020]],[[540,1020]],[[540,1020]],[]]' check (public.week_ok(week)),
  off date[] not null default '{}' check (cardinality(off) <= 100),
  gap int not null default 15 check (gap between 0 and 120),
  notice int not null default 240 check (notice between 0 and 20160),
  ahead int not null default 30 check (ahead between 1 and 90),
  per_day int check (per_day between 1 and 20),
  -- Null until they've looked at it, which is a step in the setup.
  saved_at timestamptz,
  primary key (workspace_id, user_id),
  foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);

create table public.meeting_types (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  owner_id uuid not null default auth.uid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 500),
  minutes int not null default 30 check (minutes in (15, 30, 45, 60, 90)),
  place text not null default 'phone' check (place in ('phone', 'video', 'address')),
  place_at text not null default '' check (length(place_at) <= 500),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  -- It becomes a link on a public page, so it's a web address and nothing else.
  constraint place_filled check (case place when 'video' then place_at ~ '^https://[^\s]+$' when 'address' then btrim(place_at) <> '' else true end),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index meeting_types_owner on public.meeting_types (workspace_id, owner_id, created_at);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  type_id uuid references public.meeting_types (id) on delete set null,
  host_id uuid references auth.users (id) on delete set null,
  company_id uuid,
  contact_id uuid,
  -- As it was when they booked. Editing the type later doesn't change a meeting that's already agreed.
  title text not null,
  minutes int not null,
  place text not null,
  place_at text not null default '',
  name text not null check (length(name) between 2 and 200),
  email text not null check (length(email) <= 254),
  phone text check (length(phone) <= 40),
  note text not null default '' check (length(note) <= 2000),
  timezone text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  -- The end with the gap after it.
  free_at timestamptz not null,
  status text not null default 'booked' check (status in ('booked', 'cancelled')),
  no_show boolean not null default false,
  -- How often it was moved, for calendars that got an earlier file.
  moves int not null default 0,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  cancelled_at timestamptz,
  cancelled_by text check (cancelled_by in ('client', 'host')),
  created_at timestamptz not null default now(),
  check (start_at < end_at and end_at <= free_at),
  foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete set null (company_id),
  foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id)
);
create index meetings_host on public.meetings (host_id, start_at) where status = 'booked';
create index meetings_company on public.meetings (company_id, start_at);
create index meetings_recent on public.meetings (workspace_id, start_at);

-- Where bookings came from, kept for a day so one visitor can't fill a calendar. Nobody can read it from a browser.
create table public.booking_ips (ip text not null, at timestamptz not null default now());
create index booking_ips_ip on public.booking_ips (ip, at);

alter table public.hours enable row level security;
alter table public.meeting_types enable row level security;
alter table public.meetings enable row level security;
alter table public.booking_ips enable row level security;
create policy "members read" on public.hours for select to authenticated using (public.is_member(workspace_id));
create policy "own edit" on public.hours for update to authenticated using (public.is_member(workspace_id) and user_id = auth.uid()) with check (public.is_member(workspace_id) and user_id = auth.uid());
create policy "members read" on public.meeting_types for select to authenticated using (public.is_member(workspace_id));
create policy "own write" on public.meeting_types for all to authenticated using (public.is_member(workspace_id) and owner_id = auth.uid()) with check (public.is_member(workspace_id) and owner_id = auth.uid());
create policy "members read" on public.meetings for select to authenticated using (public.is_member(workspace_id));
grant select on public.hours, public.meetings to authenticated;
grant update (timezone, week, off, gap, notice, ahead, per_day, saved_at) on public.hours to authenticated;
grant select, delete on public.meeting_types to authenticated;
grant insert (workspace_id, slug, name, description, minutes, place, place_at) on public.meeting_types to authenticated;
grant update (slug, name, description, minutes, place, place_at, active) on public.meeting_types to authenticated;
grant all on public.hours, public.meeting_types, public.meetings, public.booking_ips to service_role;

-- The first look at Meetings: office hours and one "Intro call", so there's a link to share at once. It only happens once,
-- so types someone deletes stay deleted.
create function public.meetings_setup(p_ws uuid) returns void language plpgsql security definer set search_path = '' as $$
declare w public.workspaces; base text; who text; try_ text;
begin
  select * into w from public.workspaces x where x.id = p_ws;
  if w.id is null or not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  insert into public.hours (workspace_id, user_id, timezone) values (p_ws, auth.uid(), w.timezone) on conflict do nothing;
  if not found then return; end if;
  base := btrim(left(btrim(regexp_replace(lower(w.name), '[^a-z0-9]+', '-', 'g'), '-'), 28), '-');
  if length(base) < 3 then base := 'meeting'; end if;
  select btrim(left(regexp_replace(lower(split_part(u.email, '@', 1)), '[^a-z0-9]+', '-', 'g'), 14), '-') into who from auth.users u where u.id = auth.uid();
  foreach try_ in array array[base, base || '-' || coalesce(nullif(who, ''), 'team'), base || '-' || left(replace(gen_random_uuid()::text, '-', ''), 8)] loop
    insert into public.meeting_types (workspace_id, owner_id, slug, name) values (p_ws, auth.uid(), try_, 'Intro call') on conflict (slug) do nothing;
    exit when found;
  end loop;
end $$;

-- What a visitor sees --------------------------------------------------------------------------------------------------

-- The page behind a booking link. The video link only shows once someone has booked.
create function public.book_open(p_slug text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'title', t.name, 'description', t.description, 'minutes', t.minutes, 'place', t.place,
      'place_at', case when t.place = 'address' then t.place_at else '' end, 'mine', public.is_member(w.id))
    from public.meeting_types t join public.workspaces w on w.id = t.workspace_id where t.slug = lower(p_slug) and t.active;
$$;

-- The page behind a booked meeting's private link.
create function public.meeting_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'title', m.title, 'minutes', m.minutes, 'start', m.start_at, 'end', m.end_at, 'moves', m.moves,
      'state', case when m.status = 'cancelled' then 'cancelled' when m.end_at < now() then 'past' when m.start_at <= now() then 'now' else 'booked' end,
      'place', m.place, 'place_at', case when m.status = 'cancelled' then '' else m.place_at end, 'phone', m.phone, 'movable', h.user_id is not null, 'slug', t.slug)
    from public.meetings m join public.workspaces w on w.id = m.workspace_id
    left join public.hours h on h.workspace_id = m.workspace_id and h.user_id = m.host_id
    left join public.meeting_types t on t.id = m.type_id and t.active
    where m.token = p_token;
$$;

-- What the server needs to work out open times, for a link or for a meeting being moved. Only the server may ask.
create function public.book_facts(p_slug text, p_token text default null) returns jsonb language sql stable security definer set search_path = '' as $$
  with who as (
    select t.workspace_id ws, t.owner_id host, t.minutes, null::uuid except_ from public.meeting_types t where p_token is null and t.slug = lower(p_slug) and t.active
    union all
    select m.workspace_id, m.host_id, m.minutes, m.id from public.meetings m where m.token = p_token and m.status = 'booked' and m.start_at > now()
  )
  select jsonb_build_object('minutes', who.minutes, 'rules', jsonb_build_object('timezone', h.timezone, 'week', h.week, 'off', h.off, 'gap', h.gap, 'notice', h.notice, 'ahead', h.ahead, 'perDay', h.per_day),
      -- Every link of the same person counts, in any workspace: they can only be in one place.
      'taken', coalesce((select jsonb_agg(jsonb_build_object('start', extract(epoch from b.start_at) * 1000, 'free', extract(epoch from b.free_at) * 1000)) from public.meetings b
        where b.host_id = who.host and b.status = 'booked' and b.free_at > now() - interval '1 day' and b.id is distinct from who.except_), '[]'))
    from who join public.hours h on h.workspace_id = who.ws and h.user_id = who.host;
$$;

-- Taking a time --------------------------------------------------------------------------------------------------------

-- Email services anyone can use: an address there says nothing about the company.
create function public.free_email(p_domain text) returns boolean language sql immutable set search_path = '' as $$
  select p_domain ~ '^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|gmx|proton|protonmail|pm|zoho|yandex|mail|fastmail|hey|tutanota|web|comcast|verizon|att|btinternet|orange|free|qq|163|126|naver|libero|t-online|duck)\.((co|com)\.)?[a-z]{2,3}$';
$$;

-- Refuses a time that's no longer free. The caller holds the lock on the host.
create function public.meeting_guard(p_ws uuid, p_host uuid, p_start timestamptz, p_minutes int, p_except uuid) returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare h public.hours; free_ timestamptz;
begin
  select * into h from public.hours x where x.workspace_id = p_ws and x.user_id = p_host;
  if h.user_id is null then raise exception 'Booking unavailable'; end if;
  free_ := p_start + make_interval(mins => p_minutes + h.gap);
  if p_start <= now()
    or exists (select 1 from public.meetings b where b.host_id = p_host and b.status = 'booked' and b.id is distinct from p_except and b.start_at < free_ and b.free_at > p_start)
    or (h.per_day is not null and h.per_day <= (select count(*) from public.meetings b where b.host_id = p_host and b.status = 'booked' and b.id is distinct from p_except
      and (b.start_at at time zone h.timezone)::date = (p_start at time zone h.timezone)::date))
  then raise exception 'This time is no longer available'; end if;
  return free_;
end $$;

-- Books a time the server has found open, and finds or makes the client it belongs to. Gives back the visitor's private token.
create function public.book_take(p_slug text, p_start timestamptz, p jsonb, p_ip text) returns text language plpgsql security definer set search_path = '' as $$
declare
  t public.meeting_types; person public.contacts; cid uuid; free_ timestamptz; made text;
  name_ text := btrim(coalesce(p ->> 'name', '')); addr text := lower(btrim(coalesce(p ->> 'email', ''))); phone_ text := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  company_ text := nullif(btrim(coalesce(p ->> 'company', '')), ''); dom text := split_part(addr, '@', 2);
begin
  select * into t from public.meeting_types x where x.slug = lower(p_slug) and x.active;
  if t.id is null then raise exception 'Booking unavailable'; end if;
  if length(name_) not between 2 and 200 then raise exception 'Full name required'; end if;
  if addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(addr) > 254 then raise exception 'Valid email address required'; end if;
  if t.place = 'phone' and (phone_ is null or length(regexp_replace(phone_, '\D', '', 'g')) < 6) then raise exception 'Phone number required'; end if;
  if length(phone_) > 40 or length(company_) > 200 or length(p ->> 'note') > 2000 then raise exception 'Shorter text required'; end if;
  -- One at a time per host, and per workspace, so the same new email never makes two clients.
  perform pg_advisory_xact_lock(hashtextextended('host:' || t.owner_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('booker:' || t.workspace_id::text, 0));
  free_ := public.meeting_guard(t.workspace_id, t.owner_id, p_start, t.minutes, null);
  if (select count(*) from public.meetings b where b.host_id = t.owner_id and b.status = 'booked' and b.start_at > now() and b.email = addr) >= 2 then
    raise exception 'Two upcoming meetings are already booked with this email address';
  end if;
  delete from public.booking_ips i where i.at < now() - interval '1 day';
  if p_ip is not null then
    if (select count(*) from public.booking_ips i where i.ip = p_ip) >= 5 then raise exception 'Booking limit reached. Please try again tomorrow'; end if;
    insert into public.booking_ips (ip) values (p_ip);
  end if;

  select * into person from public.contacts c where c.workspace_id = t.workspace_id and lower(c.email) = addr;
  cid := person.company_id;
  if cid is null and not public.free_email(dom) then
    select c.id into cid from public.companies c where c.workspace_id = t.workspace_id and split_part(regexp_replace(lower(c.domain), '^(https?://)?(www\.)?', ''), '/', 1) = dom order by c.created_at limit 1;
  end if;
  if cid is null then
    insert into public.companies (workspace_id, name, domain, owner_id)
      values (t.workspace_id, coalesce(company_, name_), case when not public.free_email(dom) then dom end, t.owner_id) returning id into cid;
  end if;
  if person.id is null then
    insert into public.contacts (workspace_id, name, email, phone, company_id, owner_id) values (t.workspace_id, name_, addr, phone_, cid, t.owner_id) returning * into person;
  elsif person.company_id is null or (person.phone is null and phone_ is not null) then
    -- Only what's empty is filled in. A stranger typing someone's email can't rename them.
    update public.contacts c set company_id = coalesce(c.company_id, cid), phone = coalesce(c.phone, phone_) where c.id = person.id;
  end if;

  insert into public.meetings (workspace_id, type_id, host_id, company_id, contact_id, title, minutes, place, place_at, name, email, phone, note, timezone, start_at, end_at, free_at)
    values (t.workspace_id, t.id, t.owner_id, cid, person.id, t.name, t.minutes, t.place, t.place_at, name_, addr, phone_, btrim(coalesce(p ->> 'note', '')),
      coalesce((select z.name from pg_catalog.pg_timezone_names z where z.name = p ->> 'timezone'), 'UTC'), p_start, p_start + make_interval(mins => t.minutes), free_)
    returning token into made;
  return made;
end $$;

create function public.book_move(p_token text, p_start timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare m public.meetings; free_ timestamptz;
begin
  select * into m from public.meetings x where x.token = p_token;
  if m.host_id is null then raise exception 'Meeting not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('host:' || m.host_id::text, 0));
  select * into m from public.meetings x where x.id = m.id for update;
  if m.status <> 'booked' or m.start_at <= now() then raise exception 'This meeting can no longer be changed'; end if;
  free_ := public.meeting_guard(m.workspace_id, m.host_id, p_start, m.minutes, m.id);
  update public.meetings set start_at = p_start, end_at = p_start + make_interval(mins => m.minutes), free_at = free_, moves = moves + 1 where id = m.id;
end $$;

-- The visitor's own cancel, from their private link.
create function public.book_cancel(p_token text) returns void language plpgsql security definer set search_path = '' as $$
declare m public.meetings;
begin
  select * into m from public.meetings x where x.token = p_token for update;
  if m.id is null then raise exception 'Meeting not found'; end if;
  if m.status = 'cancelled' then return; end if;
  if m.start_at <= now() then raise exception 'This meeting can no longer be changed'; end if;
  update public.meetings set status = 'cancelled', moves = moves + 1, cancelled_at = now(), cancelled_by = case when public.is_member(m.workspace_id) then 'host' else 'client' end where id = m.id;
end $$;

-- The team's side -----------------------------------------------------------------------------------------------------

create function public.meeting_cancel(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.meetings;
begin
  select * into m from public.meetings x where x.id = p_id for update;
  if m.id is null or not public.is_member(m.workspace_id) then raise exception 'Meeting not found'; end if;
  if m.host_id is distinct from auth.uid() and not public.is_admin(m.workspace_id) then raise exception 'Only the host or an admin can cancel this meeting'; end if;
  if m.status = 'cancelled' then return; end if;
  if m.start_at <= now() then raise exception 'This meeting can no longer be changed'; end if;
  update public.meetings set status = 'cancelled', moves = moves + 1, cancelled_at = now(), cancelled_by = 'host' where id = p_id;
end $$;

create function public.meeting_no_show(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.meetings m set no_show = p_on where m.id = p_id and m.status = 'booked' and m.start_at <= now() and public.is_member(m.workspace_id);
  if not found then raise exception 'Meeting not found'; end if;
end $$;

grant execute on function public.week_ok(jsonb), public.meetings_setup(uuid), public.meeting_cancel(uuid), public.meeting_no_show(uuid, boolean) to authenticated, service_role;
grant execute on function public.book_open(text), public.meeting_open(text), public.book_cancel(text) to anon, authenticated, service_role;
grant execute on function public.book_facts(text, text), public.book_take(text, timestamptz, jsonb, text), public.book_move(text, timestamptz) to service_role;
