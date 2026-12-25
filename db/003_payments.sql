-- Paying a signed quote, and the monthly billing it starts (docs/logic.md, sections 3 to 5). Money is in whole cents.
-- The server (lib/server/pay.ts) talks to Stripe and tells the functions here what Stripe said. Everything a payment
-- changes happens in one function, pay_finish, so it all lands together or not at all, and only once.

-- The agency's own Stripe account. The money and Stripe's fees are theirs: we take no cut.
create table public.stripe_accounts (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  account_id text not null unique,
  charges_enabled boolean not null default false,
  details_submitted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One saved card per client. Stripe holds the card; we hold its reference and what to show.
create table public.cards (
  company_id uuid primary key,
  workspace_id uuid not null,
  account_id text not null,
  customer text not null,
  method text not null,
  brand text not null default 'card',
  last4 text not null default '',
  exp_month int,
  exp_year int,
  updated_at timestamptz not null default now(),
  -- The same columns as the link to the client, so the database API gives one card and not a list.
  unique (workspace_id, company_id),
  constraint cards_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade
);

-- One monthly charge per client. It can't be deleted while its signed quote is there (guard_quote), so "cascade" below only
-- matters when a whole workspace goes. `monthly` is what its parts come to, tax included.
create table public.billing (
  company_id uuid primary key,
  workspace_id uuid not null,
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  currency text not null,
  monthly bigint not null check (monthly > 0),
  -- The day they're charged. Shorter months use their last day.
  anchor int not null check (anchor between 1 and 31),
  next_on date not null,
  min_until date,
  started_on date not null,
  -- Ends by itself after the next charge.
  ending boolean not null default false,
  -- The client's own billing page: /b/<token>.
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- A failing card: the day it began, the day we try again (none once we've stopped), and why. needs_card: never again with this one.
  failed_on date,
  retry_on date,
  failure text,
  needs_card boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workspace_id, company_id),
  constraint billing_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade
);
create index billing_due on public.billing (next_on) where status = 'active';

-- What each signed quote adds to the monthly charge, and the first charge that includes it.
create table public.billing_parts (
  quote_id uuid primary key references public.quotes (id) on delete cascade,
  company_id uuid not null references public.billing (company_id) on delete cascade,
  workspace_id uuid not null,
  -- The quote's monthly services as they are now, and what they come to with tax.
  lines jsonb not null,
  tax_bp int not null,
  monthly bigint not null check (monthly > 0),
  from_on date not null,
  ended_on date,
  created_at timestamptz not null default now()
);
create index billing_parts_company on public.billing_parts (company_id);

-- Each time a client agrees to a payment: the words they saw, when, and from where. One can be open per quote.
create table public.pay_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  quote_id uuid not null references public.quotes (id) on delete cascade,
  account_id text not null,
  mode text not null check (mode in ('payment', 'setup', 'card', 'none')),
  new_card boolean not null,
  due bigint not null check (due >= 0),
  month bigint not null check (month >= 0),
  first_on date,
  joins boolean not null,
  currency text not null,
  statement text not null,
  name text not null,
  ip text,
  browser text,
  session_id text,
  state text not null default 'open' check (state in ('open', 'closed', 'done')),
  failure text,
  created_at timestamptz not null default now()
);
create unique index pay_attempts_open on public.pay_attempts (quote_id) where state = 'open';
create index pay_attempts_quote on public.pay_attempts (quote_id, created_at desc);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  company_id uuid not null,
  quote_id uuid references public.quotes (id) on delete cascade,
  account_id text not null,
  intent text not null,
  amount bigint not null check (amount > 0),
  refunded bigint not null default 0 check (refunded between 0 and amount),
  -- The client's bank took it back while it decides. dispute_lost: it decided for the client.
  disputed boolean not null default false,
  dispute_lost boolean not null default false,
  currency text not null,
  brand text,
  last4 text,
  receipt_url text,
  paid_at timestamptz not null,
  created_at timestamptz not null default now(),
  -- Set for a payment of monthly invoices (db/004_billing.sql).
  collection_id uuid,
  -- Stripe can tell us about one payment many times. It's recorded once.
  unique (account_id, intent),
  constraint payments_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade
);
create index payments_recent on public.payments (workspace_id, paid_at desc);
create index payments_company on public.payments (company_id, paid_at desc);

alter table public.views drop constraint views_object_check, add constraint views_object_check check (object in ('company', 'person', 'deal', 'quote', 'payment', 'invoice'));

-- Who sees what: the team reads, and nobody writes from a browser. Card and account references stay on the server.
create function public.is_owner(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = auth.uid() and m.role = 'owner');
$$;
alter table public.stripe_accounts enable row level security;
alter table public.cards enable row level security;
alter table public.billing enable row level security;
alter table public.billing_parts enable row level security;
alter table public.pay_attempts enable row level security;
alter table public.payments enable row level security;
create policy "members read" on public.stripe_accounts for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.cards for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.billing for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.billing_parts for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.pay_attempts for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.payments for select to authenticated using (public.is_member(workspace_id));
grant select (workspace_id, charges_enabled, details_submitted, created_at) on public.stripe_accounts to authenticated;
grant select (company_id, workspace_id, brand, last4, exp_month, exp_year, updated_at) on public.cards to authenticated;
grant select on public.billing, public.billing_parts to authenticated;
grant select (id, workspace_id, quote_id, mode, due, month, first_on, currency, statement, name, ip, state, failure, created_at) on public.pay_attempts to authenticated;
grant select (id, workspace_id, company_id, quote_id, collection_id, amount, refunded, disputed, dispute_lost, currency, brand, last4, receipt_url, paid_at, created_at) on public.payments to authenticated;
grant all on public.stripe_accounts, public.cards, public.billing, public.billing_parts, public.pay_attempts, public.payments to service_role;

-- A client's status follows their billing. The app works it out, so nobody sets it by hand.
create function public.guard_status() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and new.status is distinct from (case when tg_op = 'UPDATE' then old.status else 'lead' end) then raise exception 'Status follows the client''s billing'; end if;
  return new;
end $$;
create trigger guard_status before insert or update on public.companies for each row execute function public.guard_status();

-- The words and sums ---------------------------------------------------------------------------------------------------

create function public.money_words(p bigint, p_currency text) returns text language sql immutable set search_path = '' as $$
  select coalesce(case p_currency when 'USD' then '$' when 'EUR' then '€' when 'GBP' then '£' when 'CAD' then 'CA$' when 'AUD' then 'A$' when 'NZD' then 'NZ$' when 'HKD' then 'HK$' when 'MXN' then 'MX$' when 'BRL' then 'R$' when 'INR' then '₹' when 'JPY' then '¥' end, p_currency || ' ')
    || to_char(p::numeric / public.minor_units(p_currency), case public.minor_units(p_currency) when 1 then 'FM999,999,999,990' when 1000 then 'FM999,999,990.000' else 'FM999,999,990.00' end);
$$;

-- The same day next month. The 31st becomes the last day of a shorter month, and the 31st again after it.
create function public.next_month(p_day date, p_anchor int) returns date language sql immutable set search_path = '' as $$
  select least(m + p_anchor - 1, (m + interval '1 month')::date - 1) from (select (date_trunc('month', p_day) + interval '1 month')::date m) s;
$$;

-- What a client pays for a quote with these lines, and the sentence they agree to. Worked out here and nowhere else, so
-- the page, the charge and the record can't disagree. mode: payment and setup take a card on Stripe's page, card charges
-- the saved one, none has nothing to do now.
create function public.pay_terms(q public.quotes, p_lines jsonb, p_new_card boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tot jsonb := public.quote_totals(p_lines, q.tax_bp); m bigint; o bigint; due bigint; b public.billing; k public.cards; acc public.stripe_accounts; today date := public.agency_today(q.workspace_id);
  first_on date; joins boolean; saved boolean; cur text := q.currency; words text; monthly text;
begin
  m := (tot ->> 'month')::bigint;
  o := (tot ->> 'once')::bigint;
  select * into acc from public.stripe_accounts x where x.workspace_id = q.workspace_id;
  select * into b from public.billing x where x.company_id = q.company_id and x.status <> 'ended';
  select * into k from public.cards x where x.company_id = q.company_id and x.account_id = acc.account_id;
  joins := b.company_id is not null;
  saved := joins and k.company_id is not null and not p_new_card;
  -- Someone who already pays monthly isn't charged for the new month now: it joins their next normal charge.
  due := case when joins or q.starts = 'first' then o else m + o end;
  first_on := case when m = 0 then null when joins then b.next_on when q.starts = 'first' then (date_trunc('month', today) + interval '1 month')::date else public.next_month(today, extract(day from today)::int) end;
  monthly := case when m > 0 then case when joins then 'a new monthly total of ' || public.money_words(b.monthly + m, cur) else public.money_words(m, cur) || ' every month' end
    || case when b.status = 'paused' then ' once billing resumes' else ' from ' || to_char(first_on, 'FMMonth FMDD, YYYY') end || ' until the agreement ends' end;
  words := 'I authorize ' || (select w.name from public.workspaces w where w.id = q.workspace_id) || ' to charge '
    || case when saved then 'my ' || initcap(k.brand) || ' card ending in ' || k.last4 else 'this card' end || ' '
    || concat_ws(' and ', case when due > 0 then public.money_words(due, cur) || ' today' end, monthly) || '.';
  return jsonb_build_object('due', due, 'month', m, 'monthly', case when m > 0 then m + coalesce(b.monthly, 0) else 0 end, 'first_on', case when b.status = 'paused' then null else first_on end, 'joins', joins,
    'mode', case when saved then case when due > 0 then 'card' else 'none' end when due > 0 then 'payment' else 'setup' end,
    'card', case when saved then jsonb_build_object('brand', k.brand, 'last4', k.last4) end, 'statement', words, 'ready', coalesce(acc.charges_enabled, false));
end $$;

-- Where paying stands, for the client's page.
create function public.pay_state(q public.quotes) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pay_by', q.pay_by, 'late', q.pay_by < public.agency_today(q.workspace_id), 'started', exists (select 1 from public.pay_attempts a where a.quote_id = q.id and a.state = 'open'));
$$;

-- What signing would lead to with these extras, shown beside the signature.
create function public.pay_preview(p_token text, p_picked text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes x where x.token = p_token and x.status in ('sent', 'viewed');
  if q.id is null then return null; end if;
  return public.pay_terms(q, public.quote_chosen(q, p_picked), false);
end $$;

-- With a saved card the client can choose to use another one.
create function public.pay_choose(p_token text, p_new_card boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.pay_terms(q, q.lines, p_new_card) || public.pay_state(q) from public.quotes q where q.token = p_token and q.status = 'signed' and q.paid_at is null;
$$;

-- What the server calls -------------------------------------------------------------------------------------------------

create function public.pay_attempt(q public.quotes, t jsonb, p_new_card boolean, p_ip text, p_browser text) returns public.pay_attempts language plpgsql security definer set search_path = '' as $$
declare a public.pay_attempts;
begin
  insert into public.pay_attempts (workspace_id, quote_id, account_id, mode, new_card, due, month, first_on, joins, currency, statement, name, ip, browser)
    values (q.workspace_id, q.id, (select x.account_id from public.stripe_accounts x where x.workspace_id = q.workspace_id), t ->> 'mode', p_new_card, (t ->> 'due')::bigint, (t ->> 'month')::bigint,
      -- While billing is paused there's no date yet, so the part joins from the date it stopped at.
      case when (t ->> 'month')::bigint > 0 then coalesce((t ->> 'first_on')::date, (select b.next_on from public.billing b where b.company_id = q.company_id)) end,
      (t ->> 'joins')::boolean, q.currency, t ->> 'statement', q.signature ->> 'name', left(p_ip, 200), left(p_browser, 400)) returning * into a;
  return a;
end $$;

-- What the server needs to open Stripe's page or charge the card.
create function public.pay_wire(a public.pay_attempts) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('state', a.state, 'id', a.id, 'account', a.account_id, 'mode', a.mode, 'due', a.due, 'month', a.month, 'joins', a.joins, 'currency', a.currency, 'session', a.session_id,
    'email', q.signature ->> 'email', 'number', q.number, 'title', q.title, 'agency', w.name,
    'customer', case when a.joins then k.customer end, 'method', case when a.mode = 'card' then k.method end)
  from public.quotes q join public.workspaces w on w.id = q.workspace_id left join public.cards k on k.company_id = q.company_id and k.account_id = a.account_id where q.id = a.quote_id;
$$;

-- The client agrees and pays. Two presses, or two tabs, get the same attempt, so Stripe makes one payment page.
create function public.pay_start(p_token text, p_statement text, p_new_card boolean, p_ip text, p_browser text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.quotes; a public.pay_attempts; t jsonb;
begin
  select * into q from public.quotes x where x.token = p_token for update;
  if q.id is null then raise exception 'Invalid link'; end if;
  if q.status <> 'signed' then raise exception 'Signature required before payment'; end if;
  if q.paid_at is not null then return '{"state": "done"}'; end if;
  select * into a from public.pay_attempts x where x.quote_id = q.id and x.state = 'open';
  t := public.pay_terms(q, q.lines, p_new_card);
  -- One for other words, or the other card: the server closes it at Stripe before a new one starts.
  if a.id is not null and (a.statement <> t ->> 'statement' or a.new_card <> p_new_card) then return public.pay_wire(a) || '{"state": "stale"}'; end if;
  if not (t ->> 'ready')::boolean then raise exception 'Online payment unavailable'; end if;
  if q.pay_by < public.agency_today(q.workspace_id) then raise exception 'Payment period ended'; end if;
  if t ->> 'statement' is distinct from p_statement then raise exception 'The payment terms have changed. Please review them again.'; end if;
  if a.id is null then a := public.pay_attempt(q, t, p_new_card, p_ip, p_browser); end if;
  return public.pay_wire(a);
end $$;

create function public.pay_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(case when q.paid_at is not null then '{"state": "done"}'::jsonb end, (select public.pay_wire(a) from public.pay_attempts a where a.quote_id = q.id and a.state = 'open'), '{"state": "none"}') from public.quotes q where q.token = p_token;
$$;
create function public.pay_session(p_attempt uuid, p_session text) returns void language sql security definer set search_path = '' as $$
  update public.pay_attempts set session_id = p_session where id = p_attempt and session_id is null;
$$;
-- It's over without a payment. One that was paid stays done.
create function public.pay_close(p_attempt uuid, p_failure text) returns void language sql security definer set search_path = '' as $$
  update public.pay_attempts set state = 'closed', failure = coalesce(left(p_failure, 300), failure) where id = p_attempt and state = 'open';
$$;
create function public.pay_failed(p_attempt uuid, p_account text, p_failure text) returns void language sql security definer set search_path = '' as $$
  update public.pay_attempts set failure = left(p_failure, 300) where id = p_attempt and account_id = p_account and state = 'open';
$$;

-- Everything a confirmed payment changes. The caller holds the quote's lock.
create function public.pay_finish(q public.quotes, a public.pay_attempts, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; today date := public.agency_today(q.workspace_id); base date; until date;
begin
  -- Two quotes of one client paid at the same moment wait for each other here.
  perform 1 from public.companies c where c.id = q.company_id for update;
  if a.month > 0 then
    if a.mode in ('payment', 'setup') then
      if p ->> 'customer' is null or p ->> 'method' is null then raise exception 'Stripe gave no saved card for attempt %', a.id; end if;
      perform public.card_save(q.company_id, q.workspace_id, a.account_id, p);
    end if;
    select * into b from public.billing x where x.company_id = q.company_id for update;
    base := case when a.joins or q.starts = 'first' then a.first_on else today end;
    until := case when q.min_months > 0 then (base + make_interval(months => q.min_months))::date end;
    if b.company_id is null or b.status = 'ended' then
      update public.billing_parts set ended_on = today where company_id = q.company_id and ended_on is null;
      insert into public.billing (company_id, workspace_id, currency, monthly, anchor, next_on, min_until, started_on)
        values (q.company_id, q.workspace_id, q.currency, a.month, case when q.starts = 'first' then 1 else extract(day from today)::int end, a.first_on, until, base)
        on conflict (company_id) do update set status = 'active', currency = excluded.currency, monthly = excluded.monthly, anchor = excluded.anchor, next_on = excluded.next_on, min_until = excluded.min_until, started_on = excluded.started_on, ending = false;
    else
      -- Work added to billing that was about to end keeps it going.
      update public.billing set monthly = b.monthly + a.month, min_until = greatest(b.min_until, until), ending = false where company_id = q.company_id;
    end if;
    insert into public.billing_parts (quote_id, company_id, workspace_id, lines, tax_bp, monthly, from_on)
      values (q.id, q.company_id, q.workspace_id, public.quote_bought(q.lines, 'month'), q.tax_bp, a.month, a.first_on);
  end if;
  if a.due > 0 then perform public.invoice_signed(q, a, p); end if;
  update public.companies set status = case when a.month > 0 and coalesce(b.status, '') <> 'paused' then 'active' when status = 'lead' then 'active' else status end where id = q.company_id;
  update public.pay_attempts set state = 'done' where id = a.id;
  update public.quotes set paid_at = coalesce((p ->> 'at')::timestamptz, now()) where id = q.id;
  -- The deal is signed. A stage that asks for more fields first leaves it where it is.
  begin
    update public.deals d set stage = (select s.key from public.pipeline_stages s where s.pipeline_id = d.pipeline_id and s.kind = 'won' order by s.position limit 1)
      where d.id = q.deal_id and exists (select 1 from public.pipeline_stages s where s.pipeline_id = d.pipeline_id and s.kind = 'won') and not exists (select 1 from public.pipeline_stages s where s.pipeline_id = d.pipeline_id and s.key = d.stage and s.kind = 'won');
  exception when raise_exception then null;
  end;
end $$;

-- What Stripe said about an attempt: {intent, amount, currency, refunded, customer, method, brand, last4, exp_month,
-- exp_year, receipt_url, at}. Safe to call any number of times, in any order, for the same payment.
create function public.pay_settle(p_attempt uuid, p_account text, p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare a public.pay_attempts; q public.quotes;
begin
  select x.* into q from public.quotes x join public.pay_attempts y on y.quote_id = x.id where y.id = p_attempt and y.account_id = p_account for update of x;
  if q.id is null then return 'not ours'; end if;
  select * into a from public.pay_attempts x where x.id = p_attempt;
  -- Money that moved is always written down, even if the quote was already paid.
  if p ->> 'intent' is not null then
    insert into public.payments (workspace_id, company_id, quote_id, account_id, intent, amount, refunded, currency, brand, last4, receipt_url, paid_at)
      values (q.workspace_id, q.company_id, q.id, p_account, p ->> 'intent', (p ->> 'amount')::bigint, coalesce((p ->> 'refunded')::bigint, 0), upper(p ->> 'currency'), p ->> 'brand', p ->> 'last4', p ->> 'receipt_url', (p ->> 'at')::timestamptz)
      on conflict (account_id, intent) do nothing;
  end if;
  if q.paid_at is not null then return 'already'; end if;
  if a.due > 0 and (coalesce((p ->> 'amount')::bigint, 0) < a.due or upper(p ->> 'currency') is distinct from a.currency) then raise exception 'Stripe''s amount doesn''t match attempt %', a.id; end if;
  perform public.pay_finish(q, a, p);
  return 'paid';
end $$;

-- A refund or a dispute. p_refunded is all that Stripe says was given back so far, or null when that isn't the news.
-- p_dispute is open, won, lost, or null when that isn't the news. An open one pauses the client's billing until the owner looks.
create function public.payment_changed(p_account text, p_intent text, p_refunded bigint, p_dispute text default null) returns void language plpgsql security definer set search_path = '' as $$
declare y public.payments;
begin
  select * into y from public.payments x where x.account_id = p_account and x.intent = p_intent for update;
  if y.id is null then return; end if;
  update public.payments set refunded = least(coalesce(p_refunded, refunded), amount), 
    disputed = case p_dispute when 'won' then false when 'open' then true when 'lost' then true else disputed end, dispute_lost = dispute_lost or coalesce(p_dispute = 'lost', false) where id = y.id;
  if p_dispute = 'open' and not y.disputed then
    update public.billing set status = 'paused' where company_id = y.company_id and status = 'active';
    if found then update public.companies set status = 'paused' where id = y.company_id; end if;
  end if;
end $$;

grant execute on function public.is_owner(uuid), public.guard_status() to authenticated, service_role;
grant execute on function public.pay_preview(text, text[]), public.pay_choose(text, boolean) to anon, authenticated, service_role;
grant execute on function public.pay_start(text, text, boolean, text, text), public.pay_open(text), public.pay_session(uuid, text), public.pay_close(uuid, text), public.pay_failed(uuid, text, text), public.pay_settle(uuid, text, jsonb), public.payment_changed(text, text, bigint, text) to service_role;
