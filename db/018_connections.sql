-- The agency's country, and assistants outside the app that read an agency's data for one of its people (docs/logic.md,
-- sections 18 and 22).

-- Country ------------------------------------------------------------------------------------------------------------------

alter table public.workspaces add column country text check (country ~ '^[A-Z]{2}$');
grant update (country) on public.workspaces to authenticated;
-- The country Stripe was told. It can't change on their side once the account's details are in.
alter table public.stripe_accounts add column country text;

create function public.guard_country() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.stripe_accounts a where a.workspace_id = new.id and a.country is not null and a.country is distinct from new.country and a.details_submitted) then
    raise exception 'The country can''t change once Stripe is connected';
  end if;
  return new;
end $$;
create trigger guard_country before update of country on public.workspaces for each row when (new.country is distinct from old.country) execute function public.guard_country();

-- Connections --------------------------------------------------------------------------------------------------------------
-- One row for each time someone lets an assistant read one agency. It only ever reads, and it ends when the person leaves
-- the team, when they or an admin disconnect it, or when it goes unused for 90 days.

create table public.connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null,
  client text not null check (client in ('chatgpt')),
  created_at timestamptz not null default now(),
  -- Null until the assistant has picked up its keys.
  used_at timestamptz,
  constraint connections_member_fkey foreign key (workspace_id, user_id) references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index connections_member on public.connections (workspace_id, user_id);
alter table public.connections enable row level security;
create policy "own or admins read" on public.connections for select to authenticated using (public.is_member(workspace_id) and (user_id = auth.uid() or public.is_admin(workspace_id)));
create policy "own or admins end" on public.connections for delete to authenticated using (public.is_member(workspace_id) and (user_id = auth.uid() or public.is_admin(workspace_id)));
grant select, delete on public.connections to authenticated;
grant all on public.connections to service_role;

-- Only the fingerprint of a key is kept, so a copy of this table opens nothing.
create table public.connection_keys (
  hash text primary key,
  connection_id uuid not null references public.connections (id) on delete cascade,
  kind text not null check (kind in ('code', 'access', 'refresh')),
  client_id text not null,
  redirect text,
  challenge text,
  until timestamptz not null,
  spent_at timestamptz,
  created_at timestamptz not null default now()
);
create index connection_keys_connection on public.connection_keys (connection_id);
alter table public.connection_keys enable row level security;
grant all on public.connection_keys to service_role;

create function public.key_hash(p text) returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

-- The person said yes. The code is good for one minute and one use.
create function public.connect_allow(p_ws uuid, p_client text, p_client_id text, p_redirect text, p_challenge text, p_code text) returns void language plpgsql security definer set search_path = '' as $$
declare made uuid;
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if p_challenge !~ '^[A-Za-z0-9_-]{43}$' or length(coalesce(p_code, '')) < 40 then raise exception 'Connection request not valid'; end if;
  -- What nothing can open any more.
  delete from public.connections c where c.workspace_id = p_ws and c.user_id = auth.uid()
    and not exists (select 1 from public.connection_keys k where k.connection_id = c.id and k.spent_at is null and k.until > now());
  if (select count(*) from public.connections c where c.workspace_id = p_ws and c.user_id = auth.uid()) >= 20 then raise exception 'Too many connections. Disconnect one first'; end if;
  insert into public.connections (workspace_id, user_id, client) values (p_ws, auth.uid(), p_client) returning id into made;
  insert into public.connection_keys (hash, connection_id, kind, client_id, redirect, challenge, until)
    values (public.key_hash(p_code), made, 'code', p_client_id, p_redirect, p_challenge, now() + interval '1 minute');
end $$;

create function public.connect_keys(p_connection uuid, p_client_id text, p_access text, p_refresh text) returns void language sql security definer set search_path = '' as $$
  delete from public.connection_keys k where k.connection_id = p_connection and k.until < now();
  insert into public.connection_keys (hash, connection_id, kind, client_id, until) values
    (public.key_hash(p_access), p_connection, 'access', p_client_id, now() + interval '1 hour'),
    (public.key_hash(p_refresh), p_connection, 'refresh', p_client_id, now() + interval '90 days');
  update public.connections c set used_at = now() where c.id = p_connection;
$$;

-- A code for its first keys. A code used twice was copied by someone, so the whole connection ends. False means no, and
-- nothing is raised, because raising would undo that.
create function public.connect_trade(p_code text, p_verifier text, p_client_id text, p_redirect text, p_access text, p_refresh text) returns boolean language plpgsql security definer set search_path = '' as $$
declare k public.connection_keys;
begin
  select * into k from public.connection_keys x where x.hash = public.key_hash(p_code) and x.kind = 'code' for update;
  if k.hash is null then return false; end if;
  if k.spent_at is not null then
    delete from public.connections c where c.id = k.connection_id;
    return false;
  end if;
  update public.connection_keys x set spent_at = now(), until = now() + interval '1 day' where x.hash = k.hash;
  if k.until < now() or k.client_id <> p_client_id or k.redirect <> p_redirect
    or k.challenge <> translate(encode(sha256(convert_to(p_verifier, 'UTF8')), 'base64'), '+/=', '-_') then return false; end if;
  perform public.connect_keys(k.connection_id, p_client_id, p_access, p_refresh);
  return true;
end $$;

-- New keys for old. The old one still works for a minute, for an answer lost on the way. After that, seeing it again means
-- someone else has a copy, so the connection ends.
create function public.connect_renew(p_old text, p_client_id text, p_access text, p_refresh text) returns boolean language plpgsql security definer set search_path = '' as $$
declare k public.connection_keys;
begin
  select * into k from public.connection_keys x where x.hash = public.key_hash(p_old) and x.kind = 'refresh' for update;
  if k.hash is null or k.until < now() or k.client_id <> p_client_id then return false; end if;
  if k.spent_at < now() - interval '1 minute' then
    delete from public.connections c where c.id = k.connection_id;
    return false;
  end if;
  update public.connection_keys x set spent_at = coalesce(x.spent_at, now()), until = least(x.until, now() + interval '7 days') where x.hash = k.hash;
  perform public.connect_keys(k.connection_id, p_client_id, p_access, p_refresh);
  return true;
end $$;

-- Whose key this is, or null.
create function public.connect_who(p_access text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.connections;
begin
  select x.* into c from public.connection_keys k join public.connections x on x.id = k.connection_id where k.hash = public.key_hash(p_access) and k.kind = 'access' and k.until > now();
  if c.id is null then return null; end if;
  update public.connections x set used_at = now() where x.id = c.id and x.used_at < now() - interval '1 minute';
  return (select jsonb_build_object('ws', w.id, 'user', c.user_id, 'email', u.email, 'agency', w.name, 'timezone', w.timezone, 'currency', w.currency, 'today', public.agency_today(w.id))
    from public.workspaces w, auth.users u where w.id = c.workspace_id and u.id = c.user_id);
end $$;

-- Answers ------------------------------------------------------------------------------------------------------------------
-- Each reads one agency and changes nothing. The server calls them after connect_who, so they don't ask who is calling.
-- Money is in whole units (1800.5 dollars), and no link that opens something for a client is ever included.

create function public.major(p bigint, p_currency text) returns numeric language sql immutable set search_path = '' as $$ select trim_scale(p::numeric / public.minor_units(p_currency)) $$;
-- Part of a client's name or website, as someone would say it.
create function public.sounds_like(p_name text, p_domain text, p_said text) returns boolean language sql immutable set search_path = '' as $$
  select btrim(coalesce(p_said, '')) = '' or position(lower(btrim(p_said)) in lower(p_name)) > 0 or position(lower(btrim(p_said)) in lower(coalesce(p_domain, ''))) > 0;
$$;

create function public.ask_unpaid(p_ws uuid, p_client text) returns jsonb language sql stable security definer set search_path = '' as $$
  with rows_ as (
    select i.*, c.name client_name, b.failure, b.retry_on, b.needs_card, b.status billing_status, public.agency_today(p_ws) - i.due_on late
      from public.invoices i join public.companies c on c.id = i.company_id left join public.billing b on b.company_id = i.company_id
      where i.workspace_id = p_ws and i.status in ('open', 'held') and public.sounds_like(c.name, c.domain, p_client)
  ), signed as (
    select q.*, c.name client_name, public.quote_totals(q.lines, q.tax_bp) t from public.quotes q join public.companies c on c.id = q.company_id
      where q.workspace_id = p_ws and q.status = 'signed' and q.paid_at is null and public.sounds_like(c.name, c.domain, p_client)
  )
  select jsonb_build_object(
    'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients, 'invoices', x.n)) from (select r.currency, sum(r.amount)::bigint amount, count(distinct r.company_id) clients, count(*) n from rows_ r group by r.currency order by 2 desc) x), '[]'),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('client', x.client_name, 'client_id', x.company_id, 'invoice', x.number, 'amount', public.major(x.amount, x.currency), 'currency', x.currency, 'due_on', x.due_on, 'days_late', greatest(x.late, 0),
        'state', case when x.status = 'held' then 'on hold' when x.late > 0 then 'overdue' else 'due' end, 'reason', x.failure, 'next_attempt_on', case when x.billing_status is distinct from 'paused' and not coalesce(x.needs_card, false) then x.retry_on end, 'new_card_required', coalesce(x.needs_card, false)) order by x.due_on, x.client_name)
      from (select * from rows_ order by due_on, client_name limit 100) x), '[]'),
    'signed_without_payment', coalesce((select jsonb_agg(jsonb_build_object('client', x.client_name, 'client_id', x.company_id, 'quote_id', x.id, 'quote', x.number, 'title', x.title, 'signed_at', x.signed_at, 'pay_by', x.pay_by, 'monthly', public.major((x.t ->> 'month')::bigint, x.currency), 'one_time', public.major((x.t ->> 'once')::bigint, x.currency), 'currency', x.currency) order by x.signed_at)
      from (select * from signed order by signed_at limit 50) x), '[]'));
$$;

create function public.ask_quotes(p_ws uuid, p_client text, p_status text) returns jsonb language sql stable security definer set search_path = '' as $$
  with rows_ as (
    select q.*, c.name client_name, public.quote_totals(q.lines, q.tax_bp) t,
      case when q.paid_at is not null then 'paid' when q.status in ('sent', 'viewed') and q.expires_on < public.agency_today(p_ws) then 'expired' else q.status end state
      from public.quotes q join public.companies c on c.id = q.company_id where q.workspace_id = p_ws and public.sounds_like(c.name, c.domain, p_client)
  ), picked as (select * from rows_ r where p_status is null or r.state = p_status)
  select jsonb_build_object('found', (select count(*) from picked), 'quotes', coalesce((select jsonb_agg(jsonb_build_object('quote_id', x.id, 'quote', x.number, 'client', x.client_name, 'client_id', x.company_id, 'title', x.title, 'status', x.state,
      'monthly', public.major((x.t ->> 'month')::bigint, x.currency), 'one_time', public.major((x.t ->> 'once')::bigint, x.currency), 'currency', x.currency, 'minimum_months', x.min_months,
      'services', (select jsonb_agg(jsonb_build_object('name', l ->> 'name', 'quantity', (l ->> 'qty')::int, 'price', public.major((l ->> 'price')::bigint, x.currency), 'billed', case l ->> 'every' when 'month' then 'monthly' else 'once' end, 'optional', (l ->> 'optional')::boolean, 'chosen', not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean)) from jsonb_array_elements(x.lines) l),
      'created_at', x.created_at, 'sent_at', x.sent_at, 'viewed_at', x.viewed_at, 'signed_at', x.signed_at, 'paid_at', x.paid_at, 'declined_at', x.declined_at, 'decline_reason', x.decline_reason, 'expires_on', x.expires_on) order by x.number desc)
    from (select * from picked order by number desc limit 25) x), '[]'));
$$;

create function public.ask_meetings(p_ws uuid, p_from date, p_to date) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select x.timezone zone from public.workspaces x where x.id = p_ws), rows_ as (
    select m.*, c.name client_name, u.email host, w.zone from w, public.meetings m left join public.companies c on c.id = m.company_id left join auth.users u on u.id = m.host_id
      where m.workspace_id = p_ws and m.status = 'booked' and (m.start_at at time zone w.zone)::date between p_from and p_to order by m.start_at limit 100)
  select jsonb_build_object('from', p_from, 'to', p_to, 'timezone', (select zone from w), 'meetings', coalesce((select jsonb_agg(jsonb_build_object('title', x.title, 'day', to_char(x.start_at at time zone x.zone, 'YYYY-MM-DD'), 'weekday', to_char(x.start_at at time zone x.zone, 'FMDay'),
      'starts', to_char(x.start_at at time zone x.zone, 'HH24:MI'), 'ends', to_char(x.end_at at time zone x.zone, 'HH24:MI'), 'client', x.client_name, 'client_id', x.company_id, 'person', x.name, 'email', x.email, 'host', x.host, 'missed', x.no_show) order by x.start_at) from rows_ x), '[]'));
$$;

-- One month's money, and what every month brings in now.
create function public.ask_money(p_ws uuid, p_month date) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select x.timezone zone, date_trunc('month', p_month)::date first_, (date_trunc('month', p_month) + interval '1 month')::date - 1 last_ from public.workspaces x where x.id = p_ws),
  came as (
    select y.company_id, y.currency, y.amount - y.refunded amount from public.payments y, w where y.workspace_id = p_ws and not y.disputed and (y.paid_at at time zone w.zone)::date between w.first_ and w.last_
    union all
    select i.company_id, i.currency, i.amount from public.invoices i, w where i.workspace_id = p_ws and i.status = 'paid' and i.method <> 'card' and (i.paid_at at time zone w.zone)::date between w.first_ and w.last_)
  select jsonb_build_object('month', to_char(p_month, 'YYYY-MM'),
    'received', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients)) from (select c.currency, sum(c.amount)::bigint amount, count(distinct c.company_id) clients from came c group by c.currency order by 2 desc) x), '[]'),
    'received_by_client', coalesce((select jsonb_agg(jsonb_build_object('client', x.name, 'client_id', x.company_id, 'amount', public.major(x.amount, x.currency), 'currency', x.currency) order by x.amount desc) from (select c.company_id, k.name, c.currency, sum(c.amount)::bigint amount from came c join public.companies k on k.id = c.company_id group by 1, 2, 3 order by 4 desc limit 50) x), '[]'),
    'monthly_retainers_now', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients)) from (select b.currency, sum(b.monthly)::bigint amount, count(*) clients from public.billing b where b.workspace_id = p_ws and b.status = 'active' group by b.currency order by 2 desc) x), '[]'));
$$;

create function public.ask_upcoming(p_ws uuid, p_days int) returns jsonb language sql stable security definer set search_path = '' as $$
  with rows_ as (select b.*, c.name client_name from public.billing b join public.companies c on c.id = b.company_id where b.workspace_id = p_ws and b.status = 'active' and b.next_on <= public.agency_today(p_ws) + p_days)
  select jsonb_build_object('until', public.agency_today(p_ws) + p_days,
    'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients)) from (select r.currency, sum(r.monthly)::bigint amount, count(*) clients from rows_ r group by r.currency order by 2 desc) x), '[]'),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('client', x.client_name, 'client_id', x.company_id, 'on', x.next_on, 'amount', public.major(x.monthly, x.currency), 'currency', x.currency, 'last_one', x.ending) order by x.next_on, x.client_name) from (select * from rows_ order by next_on, client_name limit 100) x), '[]'));
$$;

create function public.ask_clients(p_ws uuid, p_client text, p_status text) returns jsonb language sql stable security definer set search_path = '' as $$
  with rows_ as (select c.*, b.monthly, b.currency, b.status billing, b.next_on from public.companies c left join public.billing b on b.company_id = c.id where c.workspace_id = p_ws and public.sounds_like(c.name, c.domain, p_client) and (p_status is null or c.status = p_status))
  select jsonb_build_object('found', (select count(*) from rows_), 'clients', coalesce((select jsonb_agg(jsonb_build_object('client_id', x.id, 'name', x.name, 'website', x.domain, 'status', x.status, 'monthly', public.major(x.monthly, x.currency), 'currency', x.currency, 'billing', x.billing, 'next_charge_on', case when x.billing = 'active' then x.next_on end) order by x.name)
    from (select * from rows_ order by name limit 50) x), '[]'));
$$;

create function public.ask_client(p_ws uuid, p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('client_id', c.id, 'name', c.name, 'website', c.domain, 'status', c.status, 'added_at', c.created_at,
    'people', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'title', p.title, 'email', p.email, 'phone', p.phone)) from (select * from public.contacts x where x.company_id = c.id order by x.created_at limit 20) p), '[]'),
    'billing', (select jsonb_build_object('status', b.status, 'monthly', public.major(b.monthly, b.currency), 'currency', b.currency, 'next_charge_on', case when b.status = 'active' then b.next_on end, 'since', b.started_on, 'minimum_until', b.min_until, 'ending', b.ending, 'problem', b.failure) from public.billing b where b.company_id = c.id),
    'recent_invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice', i.number, 'status', i.status, 'due_on', i.due_on, 'amount', public.major(i.amount, i.currency), 'currency', i.currency, 'paid_at', i.paid_at) order by i.number desc) from (select * from public.invoices x where x.company_id = c.id order by x.number desc limit 12) i), '[]'),
    'open_tasks', coalesce((select jsonb_agg(jsonb_build_object('task', t.title, 'due_on', t.due_at) order by t.due_at) from (select * from public.tasks x where x.company_id = c.id and x.done_at is null order by x.due_at limit 20) t), '[]'),
    'recent_notes', coalesce((select jsonb_agg(jsonb_build_object('at', n.created_at, 'note', left(n.body, 1500)) order by n.created_at desc) from (select * from public.notes x where x.company_id = c.id order by x.created_at desc limit 5) n), '[]'),
    'next_meeting', (select jsonb_build_object('title', m.title, 'at', m.start_at) from public.meetings m where m.company_id = c.id and m.status = 'booked' and m.start_at > now() order by m.start_at limit 1))
  from public.companies c where c.id = p_id and c.workspace_id = p_ws;
$$;

-- A client's own links leave here with their token removed.
create function public.ask_attention(p_ws uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg((x - 'token' - 'amount' - 'month' - 'once') || jsonb_strip_nulls(jsonb_build_object('amount', public.major((x ->> 'amount')::bigint, x ->> 'currency'), 'month', public.major((x ->> 'month')::bigint, x ->> 'currency'), 'once', public.major((x ->> 'once')::bigint, x ->> 'currency')))), '[]')
    from (select e.x from jsonb_array_elements(public.home_needs(p_ws, public.agency_today(p_ws))) with ordinality e (x, n) order by e.n limit 50) s;
$$;

revoke execute on function public.guard_country(), public.key_hash(text), public.connect_allow(uuid, text, text, text, text, text), public.connect_keys(uuid, text, text, text), public.connect_trade(text, text, text, text, text, text), public.connect_renew(text, text, text, text), public.connect_who(text),
  public.major(bigint, text), public.sounds_like(text, text, text), public.ask_unpaid(uuid, text), public.ask_quotes(uuid, text, text), public.ask_meetings(uuid, date, date), public.ask_money(uuid, date), public.ask_upcoming(uuid, int), public.ask_clients(uuid, text, text), public.ask_client(uuid, uuid), public.ask_attention(uuid) from public, anon, authenticated;
grant execute on function public.connect_allow(uuid, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.connect_trade(text, text, text, text, text, text), public.connect_renew(text, text, text, text), public.connect_who(text),
  public.ask_unpaid(uuid, text), public.ask_quotes(uuid, text, text), public.ask_meetings(uuid, date, date), public.ask_money(uuid, date), public.ask_upcoming(uuid, int), public.ask_clients(uuid, text, text), public.ask_client(uuid, uuid), public.ask_attention(uuid) to service_role;
