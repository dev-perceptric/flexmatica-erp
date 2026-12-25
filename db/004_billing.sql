-- Billing that runs itself: invoices, monthly charges, failed cards, changes and refunds (docs/logic.md, sections 5 to 7).
-- As with quotes, every rule is a function here. The server only talks to Stripe (src/lib/server/billing.ts).

-- One per month and client, and one for what was paid at signing. held: more than one month was missed, or two are already
-- unpaid, so the owner decides. void: they decided not to charge it.
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  company_id uuid not null,
  number int not null default 0,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  quote_id uuid references public.quotes (id) on delete cascade,
  status text not null check (status in ('open', 'held', 'paid', 'void')),
  due_on date not null,
  period_to date,
  client text not null,
  lines jsonb not null,
  subtotal bigint not null,
  tax bigint not null,
  amount bigint not null check (amount > 0 and amount = subtotal + tax),
  currency text not null,
  method text check (method in ('card', 'transfer', 'check', 'cash')),
  -- The try that covers it now, or the one that paid it.
  collection_id uuid,
  payment_id uuid references public.payments (id) on delete set null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, number),
  check ((status = 'paid') = (paid_at is not null)),
  constraint invoices_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade
);
-- Whatever else goes wrong, nobody gets two monthly charges for one day.
create unique index invoices_month on public.invoices (company_id, due_on) where quote_id is null;
create unique index invoices_quote on public.invoices (quote_id) where quote_id is not null;
create index invoices_owed on public.invoices (company_id) where status = 'open';
create index invoices_recent on public.invoices (workspace_id, number desc);

-- One try to get what a client owes, for one or more invoices. saved: our charge to their card. page: they pay, or save a
-- new card, on Stripe's page. One can be open per client, and its id is Stripe's key, so a repeat is never a second charge.
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  account_id text not null,
  how text not null check (how in ('saved', 'page')),
  amount bigint not null check (amount >= 0),
  currency text not null,
  -- The agency's day it started on. Retries count from this.
  day date not null,
  statement text,
  ip text,
  browser text,
  session_id text,
  state text not null default 'open' check (state in ('open', 'failed', 'closed', 'done')),
  failure text,
  claimed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index collections_open on public.collections (company_id) where state = 'open';
create index collections_company on public.collections (company_id, created_at desc);
alter table public.invoices add foreign key (collection_id) references public.collections (id) on delete set null;
alter table public.payments add foreign key (collection_id) references public.collections (id) on delete set null;
create index invoices_collection on public.invoices (collection_id);

-- A higher price waits here until the client approves it. One at a time per client.
create table public.billing_changes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null references public.billing (company_id) on delete cascade,
  quote_id uuid not null references public.billing_parts (quote_id) on delete cascade,
  line text not null,
  price bigint not null check (price >= 0),
  state text not null default 'open' check (state in ('open', 'approved', 'declined', 'cancelled')),
  statement text,
  name text,
  ip text,
  browser text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create unique index billing_changes_open on public.billing_changes (company_id) where state = 'open';

create table public.refunds (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  payment_id uuid not null references public.payments (id) on delete cascade,
  amount bigint not null check (amount > 0),
  state text not null default 'open' check (state in ('open', 'done', 'failed')),
  failure text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index refunds_payment on public.refunds (payment_id);

-- The team reads. Nobody writes from a browser except through the functions below.
alter table public.invoices enable row level security;
alter table public.collections enable row level security;
alter table public.billing_changes enable row level security;
alter table public.refunds enable row level security;
create policy "members read" on public.invoices for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.collections for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.billing_changes for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.refunds for select to authenticated using (public.is_member(workspace_id));
grant select on public.invoices, public.billing_changes, public.refunds to authenticated;
grant select (id, workspace_id, company_id, how, amount, currency, day, statement, ip, state, failure, created_at) on public.collections to authenticated;
grant all on public.invoices, public.collections, public.billing_changes, public.refunds to service_role;

-- Numbers run 1001, 1002 and so on in each agency, with none used twice.
create function public.number_invoice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('invoice:' || new.workspace_id::text, 0));
  new.number := coalesce((select max(i.number) from public.invoices i where i.workspace_id = new.workspace_id), 1000) + 1;
  new.client := (select c.name from public.companies c where c.id = new.company_id);
  return new;
end $$;
create trigger number before insert on public.invoices for each row execute function public.number_invoice();

-- Small rules ----------------------------------------------------------------------------------------------------------

-- The lines of one box the client bought.
create function public.quote_bought(p_lines jsonb, p_every text) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(l order by n), '[]') from jsonb_array_elements(p_lines) with ordinality x (l, n) where l ->> 'every' = p_every and (not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean);
$$;
create function public.lines_sum(p_lines jsonb) returns bigint language sql immutable set search_path = '' as $$
  select coalesce(sum((l ->> 'qty')::bigint * (l ->> 'price')::bigint), 0)::bigint from jsonb_array_elements(p_lines) l;
$$;

-- The day we're charging for. Charges start at 9 in the morning where the agency is, so before that it's still yesterday.
create function public.billing_day(p_ws uuid, p_now timestamptz) returns date language sql stable security definer set search_path = '' as $$
  select ((p_now at time zone w.timezone) - interval '9 hours')::date from public.workspaces w where w.id = p_ws;
$$;

-- The first billing day on or after p_day.
create function public.billing_from(p_day date, p_anchor int) returns date language sql immutable set search_path = '' as $$
  select case when d >= p_day then d else public.next_month(p_day, p_anchor) end from (select least(m + p_anchor - 1, (m + interval '1 month')::date - 1) d from (select date_trunc('month', p_day)::date m) x) y;
$$;

-- A card given by the client, from any page. Whatever was failing before gets a fresh start with it.
create function public.card_save(p_company uuid, p_ws uuid, p_account text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cards (company_id, workspace_id, account_id, customer, method, brand, last4, exp_month, exp_year)
    values (p_company, p_ws, p_account, p ->> 'customer', p ->> 'method', coalesce(p ->> 'brand', 'card'), coalesce(p ->> 'last4', ''), (p ->> 'exp_month')::int, (p ->> 'exp_year')::int)
    on conflict (company_id) do update set account_id = excluded.account_id, customer = excluded.customer, method = excluded.method, brand = excluded.brand, last4 = excluded.last4, exp_month = excluded.exp_month, exp_year = excluded.exp_year, updated_at = now();
  update public.billing set needs_card = false, failed_on = null, retry_on = null, failure = null where company_id = p_company;
end $$;

-- Nothing owed any more means nothing is failing. A card that can't be used stays marked.
create function public.billing_calm(p_company uuid) returns void language sql security definer set search_path = '' as $$
  update public.billing b set failed_on = null, retry_on = null, failure = case when b.needs_card then b.failure end
    where b.company_id = p_company and b.failed_on is not null and not exists (select 1 from public.invoices i where i.company_id = p_company and i.status = 'open');
$$;

-- The invoice for what was paid at signing. The caller has just recorded the payment.
create function public.invoice_signed(q public.quotes, a public.pay_attempts, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare bought jsonb := public.quote_bought(q.lines, 'once'); today date := public.agency_today(q.workspace_id); has_month boolean := a.month > 0 and not a.joins and q.starts = 'sign'; sub bigint;
begin
  if has_month then bought := public.quote_bought(q.lines, 'month') || bought; end if;
  sub := public.lines_sum(bought);
  insert into public.invoices (workspace_id, company_id, client, quote_id, status, due_on, period_to, lines, subtotal, tax, amount, currency, method, payment_id, paid_at)
    values (q.workspace_id, q.company_id, '', q.id, 'paid', today, case when has_month then a.first_on - 1 end, bought, sub, a.due - sub, a.due, q.currency, 'card',
      (select y.id from public.payments y where y.account_id = a.account_id and y.intent = p ->> 'intent'), coalesce((p ->> 'at')::timestamptz, now()));
end $$;

-- The monthly job ------------------------------------------------------------------------------------------------------

-- Makes the invoices of one client that are due by p_day, and moves their next day on. The caller holds the billing row.
create function public.billing_invoice(b public.billing, p_day date) returns void language plpgsql security definer set search_path = '' as $$
declare d date := b.next_on; n date; owed int; now_ jsonb; sub bigint; total bigint; made boolean := false; last_one boolean := false;
begin
  select coalesce(jsonb_agg(l order by p.created_at, k), '[]'), coalesce(sum((l ->> 'qty')::bigint * (l ->> 'price')::bigint), 0) into now_, sub
    from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) with ordinality x (l, k) where p.company_id = b.company_id and p.ended_on is null;
  select sum(p.monthly) into total from public.billing_parts p where p.company_id = b.company_id and p.ended_on is null;
  if total is distinct from b.monthly then raise exception 'The services of client % don''t add up to their monthly total', b.company_id; end if;
  select count(*) into owed from public.invoices i where i.company_id = b.company_id and i.status = 'open';
  while d <= p_day and not last_one loop
    n := public.next_month(d, b.anchor);
    last_one := b.ending;
    -- After a long stop only the newest month is charged. The owner decides about the ones before it.
    insert into public.invoices (workspace_id, company_id, client, status, due_on, period_to, lines, subtotal, tax, amount, currency)
      values (b.workspace_id, b.company_id, '', case when owed >= 2 or (n <= p_day and not last_one) then 'held' else 'open' end, d, n - 1, now_, sub, total - sub, total, b.currency);
    made := made or not (owed >= 2 or (n <= p_day and not last_one));
    d := n;
  end loop;
  update public.billing set next_on = d,
    -- A new month joins what's owed, and the tries start again.
    failed_on = case when made and failed_on is not null and not needs_card then p_day else failed_on end,
    retry_on = case when made and failed_on is not null and not needs_card then p_day else retry_on end where company_id = b.company_id;
  if last_one then perform public.billing_close(b.company_id, p_day); end if;
end $$;

create function public.billing_close(p_company uuid, p_day date) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.billing set status = 'ended', ending = false where company_id = p_company;
  update public.billing_parts set ended_on = p_day where company_id = p_company and ended_on is null;
  update public.billing_changes set state = 'cancelled', answered_at = now() where company_id = p_company and state = 'open';
  update public.companies set status = 'ended' where id = p_company;
end $$;

-- Makes every invoice that's due. Two jobs at once never take the same client.
create function public.billing_tick(p_now timestamptz default now(), p_limit int default 200) returns int language plpgsql security definer set search_path = '' as $$
declare b public.billing; n int := 0;
begin
  -- One at a time. Two runs making invoices for the same agencies in another order would each wait for the other's numbers.
  perform pg_advisory_xact_lock(hashtextextended('billing_tick', 0));
  for b in select x.* from public.billing x join public.workspaces w on w.id = x.workspace_id
    where x.status = 'active' and x.next_on <= ((p_now at time zone w.timezone) - interval '9 hours')::date order by x.next_on limit p_limit for update of x skip locked
  loop
    perform public.billing_invoice(b, public.billing_day(b.workspace_id, p_now));
    n := n + 1;
  end loop;
  return n;
end $$;

-- What the server needs to charge a card, or to look at one it already asked for.
create function public.collect_wire(c public.collections) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'account', c.account_id, 'how', c.how, 'state', c.state, 'amount', c.amount, 'currency', c.currency, 'session', c.session_id, 'old', c.created_at < now() - interval '1 hour',
    'customer', k.customer, 'method', k.method, 'token', b.token,
    'about', (select case when count(*) > 1 then 'Invoices ' else 'Invoice ' end || string_agg(i.number::text, ', ' order by i.number) from public.invoices i where i.collection_id = c.id),
    'email', (select q.signature ->> 'email' from public.billing_parts p join public.quotes q on q.id = p.quote_id where p.company_id = c.company_id order by p.ended_on is not null, p.created_at desc limit 1))
  from public.billing b left join public.cards k on k.company_id = b.company_id and k.account_id = c.account_id where b.company_id = c.company_id;
$$;

-- What's owed in one charge: the oldest open invoices, up to the most a card payment can be.
create function public.owed_now(p_company uuid) returns table (id uuid, amount bigint) language sql stable security definer set search_path = '' as $$
  select s.id, s.amount from (select i.id, i.amount, sum(i.amount) over (order by i.due_on, i.number) run from public.invoices i where i.company_id = p_company and i.status = 'open') s where s.run <= 99999999;
$$;

create function public.collect_new(b public.billing, p_account text, p_how text, p_day date, p_statement text, p_ip text, p_browser text) returns public.collections language plpgsql security definer set search_path = '' as $$
declare c public.collections;
begin
  insert into public.collections (workspace_id, company_id, account_id, how, amount, currency, day, statement, ip, browser)
    values (b.workspace_id, b.company_id, p_account, p_how, (select coalesce(sum(o.amount), 0) from public.owed_now(b.company_id) o), b.currency, p_day, p_statement, left(p_ip, 200), left(p_browser, 400)) returning * into c;
  update public.invoices i set collection_id = c.id from public.owed_now(b.company_id) o where i.id = o.id;
  return c;
end $$;

-- The next client to charge, or null. One that a stopped server left open comes back after ten minutes, marked `again`.
create function public.collect_next(p_now timestamptz default now(), p_company uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.billing; c public.collections; acc text; day date;
begin
  select x.* into b from public.billing x join public.workspaces w on w.id = x.workspace_id join public.stripe_accounts s on s.workspace_id = x.workspace_id and s.charges_enabled
    left join public.cards k on k.company_id = x.company_id and k.account_id = s.account_id
    where (p_company is null or x.company_id = p_company)
      and case when exists (select 1 from public.collections o where o.company_id = x.company_id and o.state = 'open')
        then exists (select 1 from public.collections o where o.company_id = x.company_id and o.state = 'open' and o.claimed_at < now() - interval '10 minutes')
        else x.status <> 'paused' and k.company_id is not null and not x.needs_card and exists (select 1 from public.invoices i where i.company_id = x.company_id and i.status = 'open')
          and (x.failed_on is null or x.retry_on <= ((p_now at time zone w.timezone) - interval '9 hours')::date) end
    order by x.company_id limit 1 for update of x skip locked;
  if b.company_id is null then return null; end if;
  update public.collections set claimed_at = now() where company_id = b.company_id and state = 'open' and claimed_at < now() - interval '10 minutes' returning * into c;
  select s.account_id into acc from public.stripe_accounts s where s.workspace_id = b.workspace_id;
  -- One from a Stripe account the agency has since disconnected can't be asked about any more.
  if c.account_id <> acc then
    perform public.collect_close(c.id);
    return public.collect_next(p_now, b.company_id);
  end if;
  if c.id is not null then return public.collect_wire(c) || '{"again": true}'; end if;
  -- The row was locked just now, so look once more.
  if exists (select 1 from public.collections o where o.company_id = b.company_id and o.state = 'open') or not exists (select 1 from public.owed_now(b.company_id)) then return null; end if;
  day := public.billing_day(b.workspace_id, p_now);
  c := public.collect_new(b, acc, 'saved', day, null, null, null);
  return public.collect_wire(c);
end $$;

create function public.collect_session(p_id uuid, p_session text) returns void language sql security definer set search_path = '' as $$
  update public.collections set session_id = p_session where id = p_id and session_id is null;
$$;

-- What Stripe said about a try, in the same shape as pay_settle. Safe to call any number of times.
create function public.collect_settle(p_id uuid, p_account text, p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare c public.collections; b public.billing; y uuid;
begin
  select x.* into b from public.billing x join public.collections k on k.company_id = x.company_id where k.id = p_id and k.account_id = p_account for update of x;
  if b.company_id is null then return 'not ours'; end if;
  select * into c from public.collections x where x.id = p_id;
  if p ->> 'intent' is not null then
    insert into public.payments (workspace_id, company_id, collection_id, account_id, intent, amount, refunded, currency, brand, last4, receipt_url, paid_at)
      values (c.workspace_id, c.company_id, c.id, p_account, p ->> 'intent', (p ->> 'amount')::bigint, coalesce((p ->> 'refunded')::bigint, 0), upper(p ->> 'currency'), p ->> 'brand', p ->> 'last4', p ->> 'receipt_url', (p ->> 'at')::timestamptz)
      on conflict (account_id, intent) do nothing;
  end if;
  if c.state = 'done' then return 'already'; end if;
  if c.amount > 0 and (coalesce((p ->> 'amount')::bigint, 0) < c.amount or upper(p ->> 'currency') is distinct from c.currency) then raise exception 'Stripe''s amount doesn''t match collection %', c.id; end if;
  if c.how = 'page' and (p ->> 'customer' is null or p ->> 'method' is null) then raise exception 'Stripe gave no saved card for collection %', c.id; end if;
  select x.id into y from public.payments x where x.account_id = p_account and x.intent = p ->> 'intent';
  update public.invoices set status = 'paid', method = 'card', payment_id = y, paid_at = coalesce((p ->> 'at')::timestamptz, now()) where collection_id = c.id and status = 'open';
  update public.collections set state = 'done', failure = null where id = c.id;
  if c.how = 'page' then perform public.card_save(c.company_id, c.workspace_id, c.account_id, p); end if;
  perform public.billing_calm(c.company_id);
  return 'paid';
end $$;

-- A charge that was refused. p_hard: this card is never tried again. On the client's own page they just try another card.
create function public.collect_fail(p_id uuid, p_account text, p_failure text, p_hard boolean) returns void language plpgsql security definer set search_path = '' as $$
declare c public.collections; b public.billing; began date;
begin
  select x.* into b from public.billing x join public.collections k on k.company_id = x.company_id where k.id = p_id and k.account_id = p_account for update of x;
  if b.company_id is null then return; end if;
  select * into c from public.collections x where x.id = p_id;
  if c.state <> 'open' then return; end if;
  if c.how = 'page' then update public.collections set failure = left(p_failure, 300) where id = c.id; return; end if;
  update public.collections set state = 'failed', failure = left(p_failure, 300) where id = c.id;
  update public.invoices set collection_id = null where collection_id = c.id and status = 'open';
  began := coalesce(b.failed_on, c.day);
  update public.billing set failed_on = began, failure = left(p_failure, 300), needs_card = needs_card or p_hard,
    retry_on = case when p_hard then null else (select min(began + n) from unnest(array[3, 5, 7]) n where began + n > c.day) end where company_id = b.company_id;
end $$;

-- A try that ended without an answer from any bank, such as a payment page nobody finished.
create function public.collect_close(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.collections set state = 'closed' where id = p_id and state = 'open';
  if found then update public.invoices set collection_id = null where collection_id = p_id and status = 'open'; end if;
end $$;

-- The client's billing page ---------------------------------------------------------------------------------------------

-- What a new card pays now, and the sentence they agree to.
create function public.bill_terms(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('owed', owed, 'ready', coalesce((select s.charges_enabled from public.stripe_accounts s where s.workspace_id = b.workspace_id), false),
    'started', exists (select 1 from public.collections c where c.company_id = b.company_id and c.state = 'open'),
    'statement', 'I authorize ' || (select w.name from public.workspaces w where w.id = b.workspace_id) || ' to charge this card ' || concat_ws(' and ',
      case when owed > 0 then public.money_words(owed, b.currency) || ' today' end,
      case when b.status = 'ended' then null when b.ending then public.money_words(b.monthly, b.currency) || ' on ' || to_char(b.next_on, 'FMMonth FMDD, YYYY')
        else public.money_words(b.monthly, b.currency) || ' every month ' || case when b.status = 'paused' then 'once billing resumes' else 'from ' || to_char(b.next_on, 'FMMonth FMDD, YYYY') end || ' until the agreement ends' end) || '.')
  from (select coalesce(sum(o.amount), 0)::bigint owed from public.owed_now(b.company_id) o) s;
$$;

-- The lines with one price changed, or without that line when the price is null.
create function public.line_priced(p_lines jsonb, p_line text, p_price bigint) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case when l ->> 'id' = p_line then l || jsonb_build_object('price', p_price) else l end order by n), '[]') from jsonb_array_elements(p_lines) with ordinality x (l, n) where p_price is not null or l ->> 'id' <> p_line;
$$;

-- What a waiting price change would do. null when there is none.
create function public.change_terms(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', h.id, 'service', l ->> 'name', 'was', (l ->> 'price')::bigint, 'price', h.price, 'qty', (l ->> 'qty')::int, 'monthly', total,
    'statement', 'I approve a new monthly total of ' || public.money_words(total, b.currency) || case when b.status = 'paused' then ' once billing resumes' else ' from ' || to_char(b.next_on, 'FMMonth FMDD, YYYY') end || ' until the agreement ends.')
  from public.billing_changes h join public.billing_parts p on p.quote_id = h.quote_id cross join lateral jsonb_array_elements(p.lines) l
    cross join lateral (select b.monthly - p.monthly + (public.quote_totals(public.line_priced(p.lines, h.line, h.price), p.tax_bp) ->> 'month')::bigint total) t
  where h.company_id = b.company_id and h.state = 'open' and l ->> 'id' = h.line;
$$;
create function public.bill_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'mine', public.is_member(b.workspace_id), 'client', co.name, 'status', b.status, 'ending', b.ending, 'currency', b.currency, 'monthly', b.monthly, 'next_on', b.next_on,
    'failure', case when b.failed_on is not null then b.failure end, 'card', (select jsonb_build_object('brand', k.brand, 'last4', k.last4, 'exp_month', k.exp_month, 'exp_year', k.exp_year) from public.cards k where k.company_id = b.company_id),
    'terms', public.bill_terms(b), 'change', public.change_terms(b),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('name', l ->> 'name', 'qty', (l ->> 'qty')::int, 'price', (l ->> 'price')::bigint) order by p.created_at, n), '[]') from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) with ordinality x (l, n) where p.company_id = b.company_id and p.ended_on is null),
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('number', i.number, 'token', i.token, 'on', i.due_on, 'amount', i.amount, 'status', i.status) order by i.number desc), '[]') from public.invoices i where i.company_id = b.company_id and i.status in ('open', 'paid')))
  from public.billing b join public.workspaces w on w.id = b.workspace_id join public.companies co on co.id = b.company_id where b.token = p_token;
$$;

-- The client agreed to the sentence. The server then opens Stripe's page for this try.
create function public.bill_start(p_token text, p_statement text, p_ip text, p_browser text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.billing; c public.collections; t jsonb;
begin
  select * into b from public.billing x where x.token = p_token for update;
  if b.company_id is null then raise exception 'Invalid link'; end if;
  t := public.bill_terms(b);
  select * into c from public.collections x where x.company_id = b.company_id and x.state = 'open';
  if c.how = 'saved' then return '{"state": "busy"}'; end if;
  if c.id is not null and c.statement <> t ->> 'statement' then return public.collect_wire(c) || '{"state": "stale"}'; end if;
  if b.status = 'ended' and (t ->> 'owed')::bigint = 0 then raise exception 'Billing has ended'; end if;
  if not (t ->> 'ready')::boolean then raise exception 'Online payment unavailable'; end if;
  if t ->> 'statement' is distinct from p_statement then raise exception 'The payment terms have changed. Please review them again.'; end if;
  if c.id is null then c := public.collect_new(b, (select s.account_id from public.stripe_accounts s where s.workspace_id = b.workspace_id), 'page', public.agency_today(b.workspace_id), p_statement, p_ip, p_browser); end if;
  return public.collect_wire(c);
end $$;
create function public.bill_look(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.collect_wire(c) from public.collections c join public.billing b on b.company_id = c.company_id where b.token = p_token and c.state = 'open';
$$;

-- A price change takes effect with the next charge. The caller holds the billing row.
create function public.billing_apply(b public.billing, p_quote uuid, p_line text, p_price bigint) returns void language plpgsql security definer set search_path = '' as $$
declare p public.billing_parts; fresh jsonb; m bigint;
begin
  select * into p from public.billing_parts x where x.quote_id = p_quote;
  fresh := public.line_priced(p.lines, p_line, p_price);
  m := (public.quote_totals(fresh, p.tax_bp) ->> 'month')::bigint;
  if m = 0 then update public.billing_parts set ended_on = public.agency_today(b.workspace_id) where quote_id = p_quote;
  else update public.billing_parts set lines = fresh, monthly = m where quote_id = p_quote; end if;
  update public.billing set monthly = b.monthly - p.monthly + m where company_id = b.company_id;
end $$;

create function public.bill_answer(p_token text, p_change uuid, p_yes boolean, p_statement text, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; h public.billing_changes; t jsonb; head jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
begin
  select * into b from public.billing x where x.token = p_token for update;
  if b.company_id is null then raise exception 'Invalid link'; end if;
  if public.is_member(b.workspace_id) then raise exception 'Only the client can respond to this change'; end if;
  t := public.change_terms(b);
  if t is null or (t ->> 'id')::uuid <> p_change or (p_yes and t ->> 'statement' is distinct from p_statement) then raise exception 'This change was updated. Please review it again.'; end if;
  if p_yes and length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'Full name required'; end if;
  select * into h from public.billing_changes x where x.id = p_change;
  update public.billing_changes set state = case when p_yes then 'approved' else 'declined' end, answered_at = now(), statement = case when p_yes then p_statement end, name = case when p_yes then btrim(p_name) end,
    ip = left(head ->> 'x-forwarded-for', 200), browser = left(head ->> 'user-agent', 400) where id = p_change;
  if p_yes then perform public.billing_apply(b, h.quote_id, h.line, h.price); end if;
end $$;

-- What a paid quote's link shows: the payment, what comes next, and where the client finds both later.
create function public.pay_receipt(q public.quotes) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', (q.paid_at at time zone w.timezone)::date, 'amount', p.amount, 'brand', p.brand, 'last4', p.last4, 'url', p.receipt_url, 'monthly', case when a.month > 0 then b.monthly end, 'next_on', case when a.month > 0 and b.status = 'active' then b.next_on end,
    'invoice', (select i.token from public.invoices i where i.quote_id = q.id), 'bill', case when a.month > 0 then b.token end)
  from public.workspaces w
  left join lateral (select * from public.payments x where x.quote_id = q.id order by x.paid_at limit 1) p on true
  left join lateral (select * from public.pay_attempts x where x.quote_id = q.id and x.state = 'done' limit 1) a on true
  left join public.billing b on b.company_id = q.company_id
  where w.id = q.workspace_id;
$$;

-- What an invoice's link gives, for its PDF. A held or void one isn't the client's business.
create function public.invoice_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'client', i.client, 'number', i.number, 'status', i.status, 'on', i.due_on, 'period_to', i.period_to, 'lines', i.lines, 'subtotal', i.subtotal, 'tax', i.tax, 'amount', i.amount, 'currency', i.currency,
    'method', i.method, 'brand', y.brand, 'last4', y.last4, 'refunded', y.refunded >= y.amount, 'paid_on', (i.paid_at at time zone w.timezone)::date)
  from public.invoices i join public.workspaces w on w.id = i.workspace_id left join public.payments y on y.id = i.payment_id where i.token = p_token and (i.status in ('open', 'paid') or public.is_member(i.workspace_id));
$$;

-- What owners and admins do ----------------------------------------------------------------------------------------------

-- Locks a client's billing for someone allowed to change it.
create function public.billing_mine(p_company uuid) returns public.billing language plpgsql security definer set search_path = '' as $$
declare b public.billing;
begin
  select * into b from public.billing x where x.company_id = p_company for update;
  if b.company_id is null or not public.is_member(b.workspace_id) then raise exception 'Billing not found'; end if;
  if not public.is_admin(b.workspace_id) then raise exception 'Only an owner or admin can change billing'; end if;
  return b;
end $$;

create function public.billing_pause(p_company uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company);
begin
  if b.status <> 'active' then raise exception 'Only active billing can be paused'; end if;
  update public.billing set status = 'paused' where company_id = p_company;
  update public.companies set status = 'paused' where id = p_company;
end $$;

-- Months that passed while paused are never charged.
create function public.billing_resume(p_company uuid) returns date language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company); on_day date;
begin
  if b.status <> 'paused' then raise exception 'Only paused billing can be resumed'; end if;
  on_day := greatest(b.next_on, public.billing_from(public.agency_today(b.workspace_id), b.anchor));
  update public.billing set status = 'active', next_on = on_day where company_id = p_company;
  update public.companies set status = 'active' where id = p_company;
  return on_day;
end $$;

-- p_now: right away. Otherwise after the next charge. What's already owed stays owed.
create function public.billing_end(p_company uuid, p_now boolean) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company);
begin
  if b.status = 'ended' then raise exception 'Billing has ended'; end if;
  if p_now then perform public.billing_close(p_company, public.agency_today(b.workspace_id));
  else
    if b.status = 'paused' then raise exception 'Paused billing has no next charge. Please end it now.'; end if;
    update public.billing set ending = true where company_id = p_company;
  end if;
end $$;
create function public.billing_keep(p_company uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company);
begin
  update public.billing set ending = false where company_id = b.company_id;
end $$;

-- Changes one service's price, or removes it with null. A lower total starts by itself. A higher one waits for the client.
create function public.billing_price(p_quote uuid, p_line text, p_price bigint) returns text language plpgsql security definer set search_path = '' as $$
declare b public.billing; p public.billing_parts; m bigint; total bigint;
begin
  b := public.billing_mine((select x.company_id from public.billing_parts x where x.quote_id = p_quote));
  select * into p from public.billing_parts x where x.quote_id = p_quote and x.ended_on is null;
  if p.quote_id is null or not exists (select 1 from jsonb_array_elements(p.lines) l where l ->> 'id' = p_line) then raise exception 'Service not found'; end if;
  if p_price not between 0 and 99999999 then raise exception 'Invalid price'; end if;
  m := (public.quote_totals(public.line_priced(p.lines, p_line, p_price), p.tax_bp) ->> 'month')::bigint;
  total := b.monthly - p.monthly + m;
  if total = 0 then raise exception 'The last service can''t be removed. Please end billing instead.'; end if;
  if total < 50 then raise exception 'Total below the card payment minimum'; end if;
  if total > 99999999 then raise exception 'Total above the card payment limit'; end if;
  update public.billing_changes set state = 'cancelled', answered_at = now() where company_id = b.company_id and state = 'open';
  if m > p.monthly then
    insert into public.billing_changes (workspace_id, company_id, quote_id, line, price) values (b.workspace_id, b.company_id, p_quote, p_line, p_price);
    return 'approval';
  end if;
  perform public.billing_apply(b, p_quote, p_line, p_price);
  return 'changed';
end $$;
create function public.billing_price_cancel(p_company uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company);
begin
  update public.billing_changes set state = 'cancelled', answered_at = now() where company_id = b.company_id and state = 'open';
end $$;

-- transfer, check, cash: paid another way. void: not charged. charge: a held month is charged after all.
create function public.invoice_decide(p_id uuid, p_what text) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; i public.invoices;
begin
  b := public.billing_mine((select x.company_id from public.invoices x where x.id = p_id));
  select * into i from public.invoices x where x.id = p_id;
  if i.status not in ('open', 'held') then raise exception 'This invoice is already closed'; end if;
  if exists (select 1 from public.collections c where c.id = i.collection_id and c.state = 'open') then raise exception 'A payment is in progress. Please try again shortly.'; end if;
  if p_what in ('transfer', 'check', 'cash') then update public.invoices set status = 'paid', method = p_what, paid_at = now() where id = p_id;
  elsif p_what = 'void' then update public.invoices set status = 'void' where id = p_id;
  elsif p_what = 'charge' and i.status = 'held' then update public.invoices set status = 'open' where id = p_id;
  else raise exception 'Unknown action'; end if;
  perform public.billing_calm(b.company_id);
end $$;

-- "Try again" on a failing card. The server charges right after this.
create function public.billing_retry(p_company uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company);
begin
  if b.status = 'paused' then raise exception 'Billing is paused'; end if;
  if b.needs_card or not exists (select 1 from public.cards k join public.stripe_accounts s on s.workspace_id = k.workspace_id and s.account_id = k.account_id where k.company_id = p_company) then raise exception 'New card required'; end if;
  if not exists (select 1 from public.invoices i where i.company_id = p_company and i.status = 'open') then raise exception 'Nothing is owed'; end if;
  update public.billing set retry_on = '2000-01-01' where company_id = p_company and failed_on is not null;
end $$;

-- p_id comes from the dialog, so pressing twice is one refund. refund_wire gives the server what Stripe needs.
create function public.refund_start(p_id uuid, p_payment uuid, p_amount bigint) returns void language plpgsql security definer set search_path = '' as $$
declare y public.payments; r public.refunds;
begin
  select * into y from public.payments x where x.id = p_payment for update;
  if y.id is null or not public.is_member(y.workspace_id) then raise exception 'Payment not found'; end if;
  if not public.is_admin(y.workspace_id) then raise exception 'Only an owner or admin can refund'; end if;
  select * into r from public.refunds x where x.id = p_id;
  if r.id is not null then
    if r.payment_id <> p_payment or r.amount <> p_amount then raise exception 'Unknown refund'; end if;
    return;
  end if;
  if y.disputed then raise exception 'A disputed payment can''t be refunded'; end if;
  if p_amount < 1 or p_amount > y.amount - y.refunded - coalesce((select sum(x.amount) from public.refunds x where x.payment_id = p_payment and x.state = 'open'), 0) then raise exception 'Refund above the remaining amount'; end if;
  insert into public.refunds (id, workspace_id, payment_id, amount) values (p_id, y.workspace_id, p_payment, p_amount);
end $$;
create function public.refund_wire(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'account', y.account_id, 'intent', y.intent, 'amount', r.amount, 'state', r.state, 'failure', r.failure) from public.refunds r join public.payments y on y.id = r.payment_id where r.id = p_id;
$$;
create function public.refund_end(p_id uuid, p_failure text) returns void language sql security definer set search_path = '' as $$
  update public.refunds set state = case when p_failure is null then 'done' else 'failed' end, failure = left(p_failure, 300) where id = p_id and state <> 'failed';
$$;

grant execute on function public.bill_open(text), public.bill_answer(text, uuid, boolean, text, text), public.invoice_open(text) to anon, authenticated, service_role;
grant execute on function public.billing_pause(uuid), public.billing_resume(uuid), public.billing_end(uuid, boolean), public.billing_keep(uuid), public.billing_price(uuid, text, bigint), public.billing_price_cancel(uuid), public.invoice_decide(uuid, text), public.billing_retry(uuid), public.refund_start(uuid, uuid, bigint) to authenticated;
grant execute on function public.billing_tick(timestamptz, int), public.collect_next(timestamptz, uuid), public.collect_session(uuid, text), public.collect_settle(uuid, text, jsonb), public.collect_fail(uuid, text, text, boolean), public.collect_close(uuid), public.bill_start(text, text, text, text), public.bill_look(text), public.refund_wire(uuid), public.refund_end(uuid, text) to service_role;
