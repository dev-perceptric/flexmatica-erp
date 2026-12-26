-- What happens here, told to other apps (docs/logic.md, section 33). An agency adds web addresses that get a signed request for
-- each event, and one Slack channel. An event is only written down when something listens for it, and is kept for 30 days.
-- Nothing in an event opens anything: no card, no link with a token, no contract text.

create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

create function public.event_types() returns text[] language sql immutable set search_path = '' as $$
  select array['client.added', 'quote.viewed', 'quote.signed', 'quote.declined', 'payment.received', 'payment.failed', 'agreement.ending'];
$$;

-- Who listens -------------------------------------------------------------------------------------------------------------

create table public.hooks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('web', 'slack')),
  types text[] not null check (types <@ public.event_types() and cardinality(types) between 1 and 20),
  active boolean not null default true,
  -- Why it's off or can't send, when that wasn't asked for: every delivery failed for days, the address is gone, Slack signed us out.
  problem text check (problem in ('failing', 'gone', 'signed_out', 'channel')),
  -- web: where to, and what its requests are signed with. A replaced secret signs along for a day.
  url text check (length(url) <= 2000),
  secret text,
  old_secret text,
  old_until timestamptz,
  -- slack: Composio's reference to the sign-in, the Slack workspace's name, and the channel once it's picked.
  account text,
  team text,
  channel_id text,
  channel_name text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint hooks_whole check (case kind when 'web' then url is not null and secret is not null else account is not null end)
);
create unique index hooks_slack on public.hooks (workspace_id) where kind = 'slack';
create unique index hooks_url on public.hooks (workspace_id, url) where kind = 'web';
alter table public.hooks enable row level security;
create policy "admins read" on public.hooks for select to authenticated using (public.is_admin(workspace_id));
revoke all on public.hooks from anon, authenticated;
grant select (id, workspace_id, kind, types, active, problem, url, old_until, team, channel_id, channel_name, created_at) on public.hooks to authenticated;
grant all on public.hooks to service_role;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  type text not null check (type = any (public.event_types())),
  -- One event, however many times it's noticed.
  once text not null,
  company_id uuid references public.companies (id) on delete cascade,
  -- The page about it in the app, without the app's address.
  path text not null,
  data jsonb not null,
  test boolean not null default false,
  at timestamptz not null default now(),
  constraint events_once unique (workspace_id, once)
);
create index events_company on public.events (company_id) where company_id is not null;
create index events_at on public.events (at);
alter table public.events enable row level security;
create policy "admins read" on public.events for select to authenticated using (public.is_admin(workspace_id));
revoke all on public.events from anon, authenticated;
grant select on public.events to authenticated;
grant all on public.events to service_role;

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  hook_id uuid not null references public.hooks (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'failed')),
  tries int not null default 0,
  next_at timestamptz not null default now(),
  leased_until timestamptz,
  -- What the last try got: the address's own number, or why there was none.
  answer int,
  note text check (length(note) <= 300),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (hook_id, event_id)
);
create index deliveries_due on public.deliveries (next_at) where state = 'waiting';
create index deliveries_recent on public.deliveries (workspace_id, created_at desc);
create index deliveries_event on public.deliveries (event_id);
alter table public.deliveries enable row level security;
create policy "admins read" on public.deliveries for select to authenticated using (public.is_admin(workspace_id));
revoke all on public.deliveries from anon, authenticated;
grant select on public.deliveries to authenticated;
grant all on public.deliveries to service_role;

-- What an event says --------------------------------------------------------------------------------------------------------

create function public.event_client(p_company uuid, p_contact uuid default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'website', c.domain, 'contact_name', k.name, 'contact_email', k.email)
    from public.companies c left join lateral (select x.name, x.email from public.contacts x where x.company_id = c.id or x.id = p_contact
      order by (x.id = p_contact) desc nulls last, x.email is null, x.created_at, x.id limit 1) k on true where c.id = p_company;
$$;

create function public.event_quote(q public.quotes) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'currency', q.currency, 'monthly', public.major((t ->> 'month')::bigint, q.currency), 'quarterly', public.major(coalesce((t ->> 'quarter')::bigint, 0), q.currency),
    'yearly', public.major(coalesce((t ->> 'year')::bigint, 0), q.currency), 'one_time', public.major((t ->> 'once')::bigint, q.currency))
  from (select coalesce(q.signature -> 'totals', public.quote_totals(q.lines, q.tax_bp)) t) x;
$$;

-- Writes an event down for everyone who listens for it. Whatever goes wrong here never stops what happened.
create function public.event_put(p_ws uuid, p_type text, p_once text, p_company uuid, p_path text, p_data jsonb, p_wait interval default '0') returns void language plpgsql security definer set search_path = '' as $$
declare made uuid;
begin
  if not exists (select 1 from public.hooks h where h.workspace_id = p_ws and h.active and p_type = any (h.types)) then return; end if;
  insert into public.events (workspace_id, type, once, company_id, path, data) values (p_ws, p_type, p_once, p_company, p_path, p_data) on conflict on constraint events_once do nothing returning id into made;
  if made is null then return; end if;
  insert into public.deliveries (workspace_id, hook_id, event_id, next_at) select p_ws, h.id, made, now() + p_wait from public.hooks h where h.workspace_id = p_ws and h.active and p_type = any (h.types);
exception when others then
  raise warning 'Event % not listed: %', p_once, sqlerrm;
end $$;

-- What happened -------------------------------------------------------------------------------------------------------------

-- People add a client first and its person a moment later, so this waits half a minute and is read again before it goes.
create function public.event_company() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.event_put(new.workspace_id, 'client.added', 'client:' || new.id, new.id, '/clients/' || new.id, jsonb_build_object('client', public.event_client(new.id)), '30 seconds');
  return null;
end $$;
create trigger event after insert on public.companies for each row execute function public.event_company();

-- A client who moves here from another app confirms terms they already have. That is no new sale.
create function public.event_quote_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare said jsonb; type_ text;
begin
  type_ := 'quote.' || new.status;
  said := jsonb_build_object('client', public.event_client(new.company_id, new.contact_id), 'quote', public.event_quote(new)) || case new.status
    when 'signed' then jsonb_build_object('signed_by', new.signature ->> 'name', 'signed_at', new.signed_at)
    when 'declined' then jsonb_build_object('reason', nullif(btrim(new.decline_reason), ''), 'declined_at', new.declined_at) else jsonb_build_object('viewed_at', new.viewed_at) end;
  perform public.event_put(new.workspace_id, type_, new.status || ':' || new.id || ':' || new.version, new.company_id, '/quotes/' || new.id, said);
  return null;
exception when others then
  raise warning 'Event for quote % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger event after update of status on public.quotes for each row when (new.status in ('viewed', 'signed', 'declined') and old.status <> new.status and new.starts <> 'day') execute function public.event_quote_change();

create function public.event_payment(p_payment public.payments) returns void language plpgsql security definer set search_path = '' as $$
declare fine boolean := p_payment.state = 'paid'; numbers jsonb;
begin
  -- A payment the bank took back has let go of its invoices by now.
  select coalesce(jsonb_agg(x.number order by x.number), '[]') into numbers from (select distinct i.number from public.invoices i where i.payment_id = p_payment.id) x;
  perform public.event_put(p_payment.workspace_id, case when fine then 'payment.received' else 'payment.failed' end, p_payment.state || ':' || p_payment.id, p_payment.company_id, '/clients/' || p_payment.company_id || '/billing',
    jsonb_build_object('client', public.event_client(p_payment.company_id), 'payment', jsonb_build_object('id', p_payment.id, 'amount', public.major(p_payment.amount, p_payment.currency), 'currency', p_payment.currency, 'method', p_payment.kind, 'invoices', numbers))
      || case when fine then jsonb_build_object('paid_at', p_payment.paid_at) else jsonb_build_object('reason', p_payment.failure) end);
end $$;
-- At the end of the transaction, when its invoices are marked as paid too.
create function public.event_payment_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare y public.payments;
begin
  select * into y from public.payments x where x.id = new.id;
  if y.id is not null then perform public.event_payment(y); end if;
  return null;
exception when others then
  raise warning 'Event for payment % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create constraint trigger event_new after insert on public.payments deferrable initially deferred for each row when (new.state <> 'processing') execute function public.event_payment_change();
create constraint trigger event_change after update on public.payments deferrable initially deferred for each row when (new.state <> 'processing' and old.state <> new.state) execute function public.event_payment_change();

-- One the agency recorded itself: a check, a transfer or cash.
create function public.event_by_hand() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.event_put(new.workspace_id, 'payment.received', 'paid:' || new.id || ':' || extract(epoch from new.paid_at), new.company_id, '/clients/' || new.company_id || '/billing',
    jsonb_build_object('client', public.event_client(new.company_id), 'payment', jsonb_build_object('id', new.id, 'amount', public.major(new.amount, new.currency), 'currency', new.currency, 'method', new.method, 'invoices', jsonb_build_array(new.number)), 'paid_at', new.paid_at));
  return null;
exception when others then
  raise warning 'Event for invoice % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger event after update of status on public.invoices for each row when (new.status = 'paid' and old.status <> 'paid' and new.method in ('transfer', 'check', 'cash')) execute function public.event_by_hand();

-- A saved card that was refused. A client trying cards on a payment page sees it there, and a bank's refusal comes with its payment.
create function public.event_refused() returns trigger language plpgsql security definer set search_path = '' as $$
declare co uuid; space uuid; numbers jsonb;
begin
  if tg_table_name = 'collections' then
    co := new.company_id; space := new.workspace_id;
    select coalesce(jsonb_agg(x.number order by x.number), '[]') into numbers from (select distinct i.number from public.invoices i where i.collection_id = new.id) x;
  else
    select s.company_id, s.workspace_id, jsonb_build_array(s.number) into co, space, numbers from public.sales s where s.id = new.sale_id;
  end if;
  perform public.event_put(space, 'payment.failed', 'refused:' || new.id, co, '/clients/' || co || '/billing', jsonb_build_object('client', public.event_client(co),
    'payment', jsonb_build_object('id', new.id, 'amount', public.major(new.amount, new.currency), 'currency', new.currency, 'method', 'card', 'invoices', numbers), 'reason', new.failure));
  return null;
exception when others then
  raise warning 'Event for refused charge % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger event after update of state on public.collections for each row when (new.state = 'failed' and old.state <> 'failed' and new.how = 'saved' and new.way is distinct from 'bank' and new.amount > 0) execute function public.event_refused();
create trigger event after update of state on public.sale_tries for each row when (new.state = 'failed' and old.state <> 'failed' and new.how = 'saved' and new.way <> 'bank' and new.amount > 0) execute function public.event_refused();

-- Once an hour: agreements that end within 30 days, as on Home, and what's old enough to forget.
create function public.events_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  delete from public.events e where e.at < p_now - interval '30 days';
  update public.hooks set old_secret = null, old_until = null where old_until < p_now;
  for r in select b.*, d.day from (select distinct h.workspace_id from public.hooks h where h.active and 'agreement.ending' = any (h.types)) w join public.billing b on b.workspace_id = w.workspace_id and b.status = 'active'
      cross join lateral (select (p_now at time zone (select x.timezone from public.workspaces x where x.id = b.workspace_id))::date today) n cross join lateral (select case when b.ending then b.next_on else b.min_until end) d (day)
      where d.day between n.today and n.today + 30 and not exists (select 1 from public.billing_parts p where p.company_id = b.company_id and p.pending and p.ended_on is null) loop
    perform public.event_put(r.workspace_id, 'agreement.ending', 'ending:' || r.company_id || ':' || r.day || case when r.ending then ':last' else '' end, r.company_id, '/clients/' || r.company_id || '/billing',
      jsonb_build_object('client', public.event_client(r.company_id), 'agreement', jsonb_build_object('ends_on', r.day, 'final_payment', r.ending, 'monthly', public.major(r.monthly, r.currency), 'currency', r.currency)));
  end loop;
end $$;

-- Sending -------------------------------------------------------------------------------------------------------------------

-- How long until the next try, by how many there were: about three days in all. A chat message days later helps nobody.
create function public.delivery_wait(p_kind text, p_tries int) returns interval language sql immutable set search_path = '' as $$
  select (case p_kind when 'web' then array['5 seconds', '5 minutes', '30 minutes', '2 hours', '5 hours', '10 hours', '14 hours', '20 hours', '24 hours'] else array['1 minute', '5 minutes', '30 minutes', '2 hours'] end)[p_tries]::interval;
$$;

-- Takes what's due, oldest first and a few for each address, so a slow one holds up nobody else. `p_only`: one, right now.
create function public.deliveries_next(p_only uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare taken uuid[];
begin
  if p_only is null then
    update public.deliveries d set state = 'failed', note = coalesce(d.note, 'No answer') where d.state = 'waiting' and d.leased_until < now() and public.delivery_wait((select h.kind from public.hooks h where h.id = d.hook_id), d.tries) is null and d.tries > 0;
  end if;
  with free as (
    select h.id, h.kind from public.hooks h where (h.active and h.problem is null and (h.kind = 'web' or h.channel_id is not null) or p_only is not null)
  ), due as (
    select d.id from free f cross join lateral (select x.id from public.deliveries x where x.hook_id = f.id and x.state = 'waiting' and (x.leased_until is null or x.leased_until < now()) and case when p_only is null then x.next_at <= now() else x.id = p_only end
      order by x.next_at, x.created_at limit case f.kind when 'web' then 5 else 50 end for update skip locked) d limit 300
  ), kept as (
    update public.deliveries d set tries = d.tries + 1, leased_until = now() + interval '3 minutes' from due where d.id = due.id returning d.id, d.event_id, d.tries)
  select array_agg(k.id) into taken from kept k;
  -- A new client's person, website and name, as they are by now.
  update public.events e set data = jsonb_build_object('client', public.event_client(e.company_id)) from public.deliveries d where d.id = any (taken) and d.event_id = e.id and e.type = 'client.added' and not e.test and e.company_id is not null
    and not exists (select 1 from public.deliveries o where o.event_id = e.id and (o.tries > 1 or o.state <> 'waiting'));
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'tries', d.tries, 'hook', h.id, 'ws', h.workspace_id, 'kind', h.kind, 'url', h.url,
      'secrets', case when h.kind = 'web' then jsonb_build_array(h.secret) || case when h.old_until > now() then jsonb_build_array(h.old_secret) else '[]' end end, 'account', h.account, 'channel', h.channel_id,
      'event', jsonb_build_object('id', e.id, 'type', e.type, 'at', e.at, 'path', e.path, 'data', e.data, 'test', e.test)) order by e.at, e.id)
    from public.deliveries d join public.hooks h on h.id = d.hook_id join public.events e on e.id = d.event_id where d.id = any (taken)), '[]');
end $$;

create function public.delivery_sent(p_ids uuid[], p_answer int) returns void language sql security definer set search_path = '' as $$
  update public.deliveries set state = 'sent', answer = p_answer, note = null, sent_at = now(), leased_until = null where id = any (p_ids);
$$;

-- p_how: `again` it may work later, `no` it never will, and what's wrong with the listener itself: `gone`, `signed_out`, `channel`.
create function public.delivery_failed(p_ids uuid[], p_how text, p_answer int, p_note text, p_after int default null) returns void language plpgsql security definer set search_path = '' as $$
declare h public.hooks; first_ timestamptz;
begin
  select k.* into h from public.hooks k join public.deliveries d on d.hook_id = k.id where d.id = p_ids[1] for update of k;
  if h.id is null then return; end if;
  update public.deliveries d set answer = p_answer, note = left(p_note, 300), leased_until = null,
    -- For a sign-in or a channel, what's waiting goes once that is put right.
    state = case when p_how in ('signed_out', 'channel') and not e.test then 'waiting' when p_how <> 'again' or e.test or public.delivery_wait(h.kind, d.tries) is null then 'failed' else 'waiting' end,
    tries = case when p_how in ('signed_out', 'channel') then 0 else d.tries end,
    next_at = now() + greatest(coalesce(public.delivery_wait(h.kind, d.tries), '0') * (0.9 + random() * 0.2), make_interval(secs => least(coalesce(p_after, 0), 86400)))
    from public.events e where d.id = any (p_ids) and e.id = d.event_id;
  if p_how in ('gone', 'signed_out', 'channel') then
    update public.hooks set problem = p_how, active = active and p_how <> 'gone' where id = h.id;
  elsif exists (select 1 from public.deliveries d join public.events e on e.id = d.event_id where d.id = any (p_ids) and d.state = 'failed' and not e.test) then
    -- Given up on one after days, and nothing else got through since: nobody is there.
    select min(d.created_at) into first_ from public.deliveries d join public.events e on e.id = d.event_id where d.id = any (p_ids) and d.state = 'failed' and not e.test;
    if h.kind = 'web' and p_how = 'again' and not exists (select 1 from public.deliveries d where d.hook_id = h.id and d.state = 'sent' and d.sent_at > first_) then
      update public.hooks set problem = 'failing', active = false where id = h.id;
    end if;
  end if;
end $$;

-- Sends again what failed, or what waits for its next try.
create function public.deliveries_retry(p_ws uuid, p_ids uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.deliveries d set state = 'waiting', tries = 0, next_at = now(), note = null, answer = null from public.hooks h, public.events e where h.id = d.hook_id and e.id = d.event_id and h.active and d.workspace_id = p_ws and d.id = any (p_ids) and d.state <> 'sent' and not e.test
    and (d.leased_until is null or d.leased_until < now());
  get diagnostics n = row_count;
  return n;
end $$;

-- A made-up event for one listener. Answers with its delivery.
create function public.event_test(p_hook uuid, p_type text, p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare h public.hooks; made uuid; out_ uuid;
begin
  select * into h from public.hooks x where x.id = p_hook;
  insert into public.events (workspace_id, type, once, path, data, test) values (h.workspace_id, p_type, 'test:' || gen_random_uuid(), '', p_data, true) returning id into made;
  insert into public.deliveries (workspace_id, hook_id, event_id, next_at) values (h.workspace_id, h.id, made, now() + interval '1 day') returning id into out_;
  return out_;
end $$;

-- The signing secret, for the people who set it up on the other side.
create function public.hook_secret(p_id uuid) returns text language plpgsql stable security definer set search_path = '' as $$
declare h public.hooks;
begin
  select * into h from public.hooks x where x.id = p_id and x.kind = 'web';
  if h.id is null or not public.is_admin(h.workspace_id) then raise exception 'Webhook not found'; end if;
  return h.secret;
end $$;

-- The sign-in to Slack goes the way the one to the books does.
alter table public.accounting_attempts drop constraint accounting_attempts_provider_check, add constraint accounting_attempts_provider_check check (provider in ('quickbooks', 'xero', 'slack'));

-- On Home, for those who can put it right.
select public.patch_function('public.home_needs(uuid, date)', $a$q.sent_at < now() - interval '2 days')) t where t.n > 0 and public.is_admin(p_ws)) x;$a$, $b$q.sent_at < now() - interval '2 days')) t where t.n > 0 and public.is_admin(p_ws)
    union all
    select 4, 2100, jsonb_build_object('kind', 'hook', 'hook', h.id, 'name', case h.kind when 'slack' then 'Slack' else substring(h.url from '^[a-z]+://([^/?#]+)') end, 'title', h.kind, 'note', h.problem) from public.hooks h
      where h.workspace_id = p_ws and h.problem is not null and public.is_admin(p_ws)) x;$b$);

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'views_object_check');
begin
  if position('ARRAY[''move''::text' in d) = 0 then raise exception 'The lists with views are named another way: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || replace(d, 'ARRAY[''move''::text', 'ARRAY[''delivery''::text, ''move''::text');
end $$;

revoke execute on function public.event_types(), public.event_client(uuid, uuid), public.event_quote(public.quotes), public.event_put(uuid, text, text, uuid, text, jsonb, interval), public.event_company(), public.event_quote_change(), public.event_payment(public.payments),
  public.event_payment_change(), public.event_by_hand(), public.event_refused(), public.events_tick(timestamptz), public.delivery_wait(text, int), public.deliveries_next(uuid), public.delivery_sent(uuid[], int), public.delivery_failed(uuid[], text, int, text, int),
  public.deliveries_retry(uuid, uuid[]), public.event_test(uuid, text, jsonb), public.hook_secret(uuid) from public, anon, authenticated;
grant execute on function public.event_types(), public.events_tick(timestamptz), public.delivery_wait(text, int), public.deliveries_next(uuid), public.delivery_sent(uuid[], int), public.delivery_failed(uuid[], text, int, text, int), public.deliveries_retry(uuid, uuid[]), public.event_test(uuid, text, jsonb) to service_role;
grant execute on function public.hook_secret(uuid) to authenticated;
drop function public.patch_function(regprocedure, text, text);
