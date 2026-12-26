-- Payments from US bank accounts (docs/logic.md, section 6). They use the same quotes, invoices, tries and emails as cards.
-- What's different is time: a bank takes up to four business days to answer, and can take money back weeks later. So a
-- payment can now be `processing`, `failed` or `returned`, and an invoice `processing`.

-- What the agency offers. A bank account only shows where it can work: a US account at Stripe, and a price in US dollars.
alter table public.stripe_accounts add column bank text not null default 'off' check (bank in ('off', 'inactive', 'pending', 'active'));
grant select (bank) on public.stripe_accounts to authenticated;
alter table public.workspaces add column pay_bank boolean not null default true, add column pay_card boolean not null default true,
  add constraint workspaces_pay_check check (pay_bank or pay_card);
grant update (pay_bank, pay_card) on public.workspaces to authenticated;

-- For a bank account, `brand` is the bank's name.
alter table public.cards add column kind text not null default 'card' check (kind in ('card', 'bank'));
grant select (kind) on public.cards to authenticated;

-- paid_at is when the client paid while it's processing, and when the bank confirmed after that.
alter table public.payments add column kind text not null default 'card' check (kind in ('card', 'bank')),
  add column state text not null default 'paid' check (state in ('processing', 'paid', 'failed', 'returned')),
  add column expected_on date, add column failure text,
  -- Which saved account it came from, and when we last asked Stripe about it.
  add column method text, add column looked_at timestamptz;
grant select (kind, state, expected_on, failure) on public.payments to authenticated;
create index payments_processing on public.payments (workspace_id, expected_on) where state = 'processing';
create index payments_quote on public.payments (quote_id) where quote_id is not null;

-- tries: how often a bank refused this invoice. Bank rules allow two more after the first.
alter table public.invoices add column tries int not null default 0,
  drop constraint invoices_status_check, add constraint invoices_status_check check (status in ('open', 'held', 'processing', 'paid', 'void')),
  drop constraint invoices_method_check, add constraint invoices_method_check check (method in ('card', 'bank', 'transfer', 'check', 'cash'));
create index invoices_payment on public.invoices (payment_id) where payment_id is not null;
-- One-time work whose bank payment fell through is paid again with a new invoice. The old one is cancelled.
drop index public.invoices_quote;
create unique index invoices_quote on public.invoices (quote_id) where quote_id is not null and status <> 'void';

-- What they chose on our page. Empty for our own charge to what they saved.
alter table public.pay_attempts add column way text check (way in ('card', 'bank'));
alter table public.collections add column way text check (way in ('card', 'bank')),
  drop constraint collections_state_check, add constraint collections_state_check check (state in ('open', 'processing', 'failed', 'closed', 'done'));

alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in ('quote', 'quote_reminder', 'quote_unpaid', 'quote_paid', 'quote_failed', 'receipt', 'processing', 'card_failed', 'price_change', 'price_lower', 'amount_notice',
  'meeting_booked', 'meeting_moved', 'meeting_cancelled', 'meeting_reminder', 'invite',
  'team_paid', 'team_declined', 'team_card', 'team_failed', 'team_dispute', 'team_booked', 'team_moved', 'team_cancelled', 'account_confirm', 'account_password',
  'form_request', 'form_reminder', 'form_thanks', 'team_form'));

-- Small rules ----------------------------------------------------------------------------------------------------------

-- Four business days on, when a bank has usually answered.
create function public.bank_day(p_day date) returns date language sql immutable set search_path = '' as $$
  select d::date from generate_series(p_day + 1, p_day + 8, interval '1 day') d where extract(isodow from d) < 6 order by d offset 3 limit 1;
$$;

-- How a client can pay this agency in this currency, best first. Never empty: if a bank account can't be used, a card can.
create function public.pay_ways(p_ws uuid, p_currency text) returns text[] language sql stable security definer set search_path = '' as $$
  select case when bank and w.pay_card then array['bank', 'card'] when bank then array['bank'] else array['card'] end
    from public.workspaces w cross join lateral (select w.pay_bank and p_currency = 'USD' and exists (select 1 from public.stripe_accounts s where s.workspace_id = w.id and s.bank = 'active' and coalesce(s.country, w.country) = 'US') bank) b where w.id = p_ws;
$$;

-- "to charge this card", "to debit my First Bank account ending in 6789": the start of what they agree to.
create function public.pay_verb(p_kind text, p_saved boolean, p_brand text, p_last4 text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'bank' then 'debit ' || case when p_saved then 'my ' || p_brand || ' account ending in ' || p_last4 else 'this bank account' end
    else 'charge ' || case when p_saved then 'my ' || initcap(p_brand) || ' card ending in ' || p_last4 else 'this card' end end;
$$;

-- Signing and paying ---------------------------------------------------------------------------------------------------

-- As before, with every way they can pay in `ways`. The first one also fills the rest, so a page that shows one still works.
-- mode: payment and setup open Stripe's page, card charges what they saved (a card or a bank account), none has nothing to do.
create or replace function public.pay_terms(q public.quotes, p_lines jsonb, p_new_card boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tot jsonb := public.quote_totals(p_lines, q.tax_bp); m bigint; o bigint; due bigint; b public.billing; k public.cards; acc public.stripe_accounts; today date := public.agency_today(q.workspace_id);
  first_on date; joins boolean; saved boolean; cur text := q.currency; sums text; ways jsonb;
begin
  m := (tot ->> 'month')::bigint;
  o := (tot ->> 'once')::bigint;
  select * into acc from public.stripe_accounts x where x.workspace_id = q.workspace_id;
  select * into b from public.billing x where x.company_id = q.company_id and x.status <> 'ended';
  select * into k from public.cards x where x.company_id = q.company_id and x.account_id = acc.account_id;
  joins := b.company_id is not null;
  -- One that can't be charged any more isn't offered.
  saved := joins and k.company_id is not null and not b.needs_card and not p_new_card;
  -- Someone who already pays monthly isn't charged for the new month now: it joins their next normal charge.
  due := case when joins or q.starts = 'first' then o else m + o end;
  first_on := case when m = 0 then null when joins then b.next_on when q.starts = 'first' then (date_trunc('month', today) + interval '1 month')::date else public.next_month(today, extract(day from today)::int) end;
  sums := concat_ws(' and ', case when due > 0 then public.money_words(due, cur) || ' today' end,
    case when m > 0 then case when joins then 'a new monthly total of ' || public.money_words(b.monthly + m, cur) else public.money_words(m, cur) || ' every month' end
      || case when b.status = 'paused' then ' once billing resumes' else ' from ' || to_char(first_on, 'FMMonth FMDD, YYYY') end || ' until the agreement ends' end) || '.';
  select jsonb_agg(jsonb_build_object('way', y.way, 'kind', y.kind, 'mode', case when y.way = 'saved' then case when due > 0 then 'card' else 'none' end when due > 0 then 'payment' else 'setup' end,
      'card', case when y.way = 'saved' then jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4) end,
      'statement', 'I authorize ' || (select w.name from public.workspaces w where w.id = q.workspace_id) || ' to ' || public.pay_verb(y.kind, y.way = 'saved', k.brand, k.last4) || ' ' || sums) order by y.n) into ways
    from (select 0 n, 'saved' way, k.kind where saved union all select u.n, u.way, u.way from unnest(public.pay_ways(q.workspace_id, cur)) with ordinality u (way, n)) y;
  return jsonb_build_object('due', due, 'month', m, 'monthly', case when m > 0 then m + coalesce(b.monthly, 0) else 0 end, 'first_on', case when b.status = 'paused' then null else first_on end, 'joins', joins,
    'ready', coalesce(acc.charges_enabled, false), 'ways', ways) || (ways -> 0);
end $$;

-- `failure`: why the payment they already made didn't stay. `last`: what they picked last time, for when they come back.
create or replace function public.pay_state(q public.quotes) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pay_by', q.pay_by, 'late', q.pay_by < public.agency_today(q.workspace_id), 'started', exists (select 1 from public.pay_attempts a where a.quote_id = q.id and a.state = 'open'),
    'failure', (select y.failure from public.payments y where y.quote_id = q.id and y.state in ('failed', 'returned') order by y.created_at desc limit 1),
    'last', (select coalesce(a.way, 'saved') from public.pay_attempts a where a.quote_id = q.id order by a.created_at desc limit 1));
$$;

create or replace function public.pay_attempt(q public.quotes, t jsonb, p_new_card boolean, p_ip text, p_browser text) returns public.pay_attempts language plpgsql security definer set search_path = '' as $$
declare a public.pay_attempts;
begin
  insert into public.pay_attempts (workspace_id, quote_id, account_id, mode, new_card, way, due, month, first_on, joins, currency, statement, name, ip, browser)
    values (q.workspace_id, q.id, (select x.account_id from public.stripe_accounts x where x.workspace_id = q.workspace_id), t ->> 'mode', p_new_card, nullif(t ->> 'way', 'saved'), (t ->> 'due')::bigint, (t ->> 'month')::bigint,
      -- While billing is paused there's no date yet, so the part joins from the date it stopped at.
      case when (t ->> 'month')::bigint > 0 then coalesce((t ->> 'first_on')::date, (select b.next_on from public.billing b where b.company_id = q.company_id)) end,
      (t ->> 'joins')::boolean, q.currency, t ->> 'statement', q.signature ->> 'name', left(p_ip, 200), left(p_browser, 400)) returning * into a;
  return a;
end $$;

create or replace function public.pay_wire(a public.pay_attempts) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('state', a.state, 'id', a.id, 'account', a.account_id, 'mode', a.mode, 'due', a.due, 'month', a.month, 'joins', a.joins, 'currency', a.currency, 'session', a.session_id,
    'email', q.signature ->> 'email', 'number', q.number, 'title', q.title, 'agency', w.name,
    'way', coalesce(a.way, k.kind, 'card'), 'customer', case when a.joins then k.customer end, 'method', case when a.mode = 'card' then k.method end)
  from public.quotes q join public.workspaces w on w.id = q.workspace_id left join public.cards k on k.company_id = q.company_id and k.account_id = a.account_id where q.id = a.quote_id;
$$;

-- p_way: saved, bank or card. The page has the words of each, so choosing needs no question to the server.
create function public.pay_start(p_token text, p_statement text, p_way text, p_ip text, p_browser text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.quotes; a public.pay_attempts; t jsonb; y jsonb;
begin
  select * into q from public.quotes x where x.token = p_token for update;
  if q.id is null then raise exception 'Invalid link'; end if;
  if q.status <> 'signed' then raise exception 'Signature required before payment'; end if;
  if q.paid_at is not null then return '{"state": "done"}'; end if;
  select * into a from public.pay_attempts x where x.quote_id = q.id and x.state = 'open';
  t := public.pay_terms(q, q.lines, false);
  select w into y from jsonb_array_elements(t -> 'ways') w where w ->> 'way' = p_way;
  -- One for other words, or another way to pay: the server closes it at Stripe before a new one starts.
  if a.id is not null and a.statement is distinct from y ->> 'statement' then return public.pay_wire(a) || '{"state": "stale"}'; end if;
  if not (t ->> 'ready')::boolean then raise exception 'Online payment unavailable'; end if;
  if q.pay_by < public.agency_today(q.workspace_id) then raise exception 'Payment period ended'; end if;
  if y ->> 'statement' is distinct from p_statement then raise exception 'The payment terms have changed. Please review them again.'; end if;
  if a.id is null then a := public.pay_attempt(q, t || y, p_way <> 'saved', p_ip, p_browser); end if;
  return public.pay_wire(a);
end $$;

-- p also has `kind` (card or bank) and `state` (paid or processing).
create or replace function public.card_save(p_company uuid, p_ws uuid, p_account text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cards (company_id, workspace_id, account_id, customer, method, kind, brand, last4, exp_month, exp_year)
    values (p_company, p_ws, p_account, p ->> 'customer', p ->> 'method', coalesce(p ->> 'kind', 'card'), coalesce(p ->> 'brand', 'card'), coalesce(p ->> 'last4', ''), (p ->> 'exp_month')::int, (p ->> 'exp_year')::int)
    on conflict (company_id) do update set account_id = excluded.account_id, customer = excluded.customer, method = excluded.method, kind = excluded.kind, brand = excluded.brand, last4 = excluded.last4, exp_month = excluded.exp_month, exp_year = excluded.exp_year, updated_at = now();
  update public.billing set needs_card = false, failed_on = null, retry_on = null, failure = null where company_id = p_company;
  update public.invoices set tries = 0 where company_id = p_company and status = 'open' and tries > 0;
end $$;

-- Writes down one payment as Stripe tells it, and gives it back. A bank's confirmation turns `processing` into `paid`.
create function public.payment_put(p_ws uuid, p_company uuid, p_quote uuid, p_collection uuid, p_account text, p jsonb) returns public.payments language plpgsql security definer set search_path = '' as $$
declare y public.payments; bank boolean := coalesce(p ->> 'kind' = 'bank', false); state_ text := coalesce(p ->> 'state', 'paid');
begin
  insert into public.payments (workspace_id, company_id, quote_id, collection_id, account_id, intent, amount, refunded, currency, kind, state, expected_on, method, brand, last4, receipt_url, paid_at)
    values (p_ws, p_company, p_quote, p_collection, p_account, p ->> 'intent', (p ->> 'amount')::bigint, coalesce((p ->> 'refunded')::bigint, 0), upper(p ->> 'currency'), case when bank then 'bank' else 'card' end, state_,
      case when bank then public.bank_day(public.agency_today(p_ws)) end, p ->> 'method', p ->> 'brand', p ->> 'last4', p ->> 'receipt_url',
      -- Stripe's date is when the client paid. The money counts from when the bank said yes.
      case when bank and state_ = 'paid' then now() else (p ->> 'at')::timestamptz end)
    on conflict (account_id, intent) do nothing;
  select * into y from public.payments x where x.account_id = p_account and x.intent = p ->> 'intent' for update;
  if state_ = 'paid' and y.state in ('processing', 'failed') then
    update public.payments set state = 'paid', failure = null, paid_at = now(), receipt_url = coalesce(p ->> 'receipt_url', receipt_url), refunded = greatest(refunded, coalesce((p ->> 'refunded')::bigint, 0)) where id = y.id returning * into y;
  end if;
  return y;
end $$;

create or replace function public.invoice_signed(q public.quotes, a public.pay_attempts, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare bought jsonb := public.quote_bought(q.lines, 'once'); today date := public.agency_today(q.workspace_id); has_month boolean := a.month > 0 and not a.joins and q.starts = 'sign'; sub bigint; y public.payments;
begin
  if has_month then bought := public.quote_bought(q.lines, 'month') || bought; end if;
  sub := public.lines_sum(bought);
  select * into y from public.payments x where x.account_id = a.account_id and x.intent = p ->> 'intent';
  insert into public.invoices (workspace_id, company_id, client, quote_id, status, due_on, period_to, lines, subtotal, tax, amount, currency, method, payment_id, paid_at)
    values (q.workspace_id, q.company_id, '', q.id, case when y.state = 'processing' then 'processing' else 'paid' end, today, case when has_month then a.first_on - 1 end, bought, sub, a.due - sub, a.due, q.currency, coalesce(y.kind, 'card'),
      y.id, case when y.state = 'processing' then null else coalesce(y.paid_at, (p ->> 'at')::timestamptz, now()) end);
end $$;

create or replace function public.pay_settle(p_attempt uuid, p_account text, p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare a public.pay_attempts; q public.quotes; y public.payments; was text;
begin
  select x.* into q from public.quotes x join public.pay_attempts t on t.quote_id = x.id where t.id = p_attempt and t.account_id = p_account for update of x;
  if q.id is null then return 'not ours'; end if;
  select * into a from public.pay_attempts x where x.id = p_attempt;
  -- Money that moved is always written down, even if the quote was already paid.
  if p ->> 'intent' is not null then
    select x.state into was from public.payments x where x.account_id = p_account and x.intent = p ->> 'intent';
    y := public.payment_put(q.workspace_id, q.company_id, q.id, null, p_account, p);
    -- Old news about one that has failed since.
    if y.state in ('failed', 'returned') then return 'already'; end if;
    if was = 'processing' and y.state = 'paid' then
      perform public.bank_paid(y);
      return 'paid';
    end if;
  end if;
  if q.paid_at is not null then return 'already'; end if;
  if a.due > 0 and (coalesce((p ->> 'amount')::bigint, 0) < a.due or upper(p ->> 'currency') is distinct from a.currency) then raise exception 'Stripe''s amount doesn''t match attempt %', a.id; end if;
  perform public.pay_finish(q, a, p);
  return case when y.state = 'processing' then 'processing' else 'paid' end;
end $$;

-- The bank said yes to a payment that was waiting for it.
create function public.bank_paid(y public.payments) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.invoices set status = 'paid', paid_at = y.paid_at where payment_id = y.id and status = 'processing';
  update public.collections set state = 'done', failure = null where id = y.collection_id and state = 'processing';
  if y.quote_id is not null then perform public.mail_paid(y); end if;
end $$;

-- The bank said no, or took the money back. p_state: failed or returned. inquiry: the bank only asks, so nothing changes yet.
-- Answers 'none' when this isn't a bank payment we know.
create function public.bank_end(p_account text, p_intent text, p_state text, p_failure text, p_hard boolean) returns text language plpgsql security definer set search_path = '' as $$
declare y public.payments; q public.quotes; b public.billing; today date; most int; same boolean; why text := left(p_failure, 300);
begin
  select * into y from public.payments x where x.account_id = p_account and x.intent = p_intent and x.kind = 'bank';
  if y.id is null then return 'none'; end if;
  if p_state = 'inquiry' then return 'already'; end if;
  -- The same order of locks as everywhere else: the quote or the billing first, then the payment.
  if y.quote_id is not null then select * into q from public.quotes x where x.id = y.quote_id for update; end if;
  select * into b from public.billing x where x.company_id = y.company_id for update;
  select * into y from public.payments x where x.id = y.id for update;
  if y.state in ('failed', 'returned') or (p_state = 'failed' and y.state = 'paid') then return 'already'; end if;
  update public.payments set state = p_state, failure = why where id = y.id returning * into y;
  today := public.agency_today(y.workspace_id);

  -- One-time work is paid on its quote, so the quote asks for the payment again.
  if q.id is not null and not exists (select 1 from public.billing_parts p where p.quote_id = q.id) then
    update public.invoices set status = 'void', paid_at = null, method = null where payment_id = y.id;
    update public.pay_attempts set state = 'closed', failure = why where quote_id = q.id and state = 'done';
    update public.quotes set paid_at = null, pay_by = greatest(pay_by, today + 7) where id = q.id;
    -- Their monthly payment uses the same account. If it can't be charged again, that needs a new one too.
    if p_hard or p_state = 'returned' then
      update public.billing set needs_card = true, failure = why, failed_on = coalesce(failed_on, today), retry_on = null where company_id = y.company_id and status <> 'ended' and not needs_card
        and exists (select 1 from public.cards k where k.company_id = y.company_id and k.method = y.method);
    end if;
    perform public.mail_unpaid(y);
    return p_state;
  end if;

  -- Everything else is owed again on their billing page, like a refused card.
  update public.invoices set status = 'open', method = null, paid_at = null, payment_id = null, collection_id = null, tries = tries + 1 where payment_id = y.id;
  select coalesce(max(i.tries), 0) into most from public.invoices i where i.company_id = y.company_id and i.status = 'open';
  update public.collections set state = 'failed', failure = why where id = y.collection_id and state in ('processing', 'done');
  -- They may pay another way by now. Then nothing is wrong with what they use, and we don't charge it for this without asking.
  same := exists (select 1 from public.cards k where k.company_id = y.company_id and k.method = y.method);
  update public.billing set failure = why, failed_on = case when p_state = 'returned' then today else coalesce(failed_on, today) end,
    needs_card = needs_card or (same and (p_hard or p_state = 'returned' or most > 2)),
    retry_on = case when same and not p_hard and p_state = 'failed' and most <= 2 and not needs_card then today + 3 end where company_id = y.company_id;
  return p_state;
end $$;

-- The next bank payment whose answer is due, for asking Stripe in case its message never came. Each at most every six hours.
create function public.bank_next(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare y public.payments;
begin
  update public.payments set looked_at = now() where id = (select x.id from public.payments x join public.stripe_accounts s on s.workspace_id = x.workspace_id and s.account_id = x.account_id
    where x.state = 'processing' and x.expected_on <= p_now::date and (x.looked_at is null or x.looked_at < now() - interval '6 hours') order by x.expected_on limit 1 for update of x skip locked) returning * into y;
  if y.id is null then return null; end if;
  return jsonb_build_object('account', y.account_id, 'intent', y.intent, 'collection', y.collection_id, 'attempt', (select a.id from public.pay_attempts a where a.quote_id = y.quote_id and a.state = 'done' order by a.created_at desc limit 1));
end $$;

-- What a paid quote's link shows. state: paid, processing, or unpaid when the bank refused it and it's owed on their billing page.
create or replace function public.pay_receipt(q public.quotes) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', (q.paid_at at time zone w.timezone)::date, 'amount', p.amount, 'kind', p.kind, 'brand', p.brand, 'last4', p.last4, 'url', p.receipt_url,
    'state', case i.status when 'processing' then 'processing' when 'open' then 'unpaid' else 'paid' end, 'expected_on', case when i.status = 'processing' then p.expected_on end,
    'monthly', case when a.month > 0 then b.monthly end, 'next_on', case when a.month > 0 and b.status = 'active' then b.next_on end, 'invoice', i.token, 'bill', case when a.month > 0 then b.token end)
  from public.workspaces w
  left join public.invoices i on i.quote_id = q.id and i.status <> 'void'
  left join lateral (select * from public.payments x where x.id = i.payment_id or (i.payment_id is null and x.quote_id = q.id) order by x.paid_at desc limit 1) p on true
  left join lateral (select * from public.pay_attempts x where x.quote_id = q.id and x.state = 'done' limit 1) a on true
  left join public.billing b on b.company_id = q.company_id
  where w.id = q.workspace_id;
$$;

-- Paid once, unless the bank took the money back.
create or replace function public.guard_quote() returns trigger language plpgsql security definer set search_path = '' as $$
declare was jsonb; now_ jsonb;
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('quote:' || new.workspace_id::text, 0));
    new.number := coalesce((select max(q.number) from public.quotes q where q.workspace_id = new.workspace_id), 1000) + 1;
    new.currency := (select w.currency from public.workspaces w where w.id = new.workspace_id);
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'signed' and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then raise exception 'A signed quote can''t be deleted'; end if;
    return old;
  end if;
  if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  if old.status = 'signed' then
    -- Only its links may change, when a person, deal or folder is deleted or it's filed. Paying it happens once.
    was := to_jsonb(old) - 'contract_id' - 'contact_id' - 'deal_id' - 'folder_id' - 'pay_by' - 'paid_at';
    now_ := to_jsonb(new) - 'contract_id' - 'contact_id' - 'deal_id' - 'folder_id' - 'pay_by' - 'paid_at';
    if was <> now_ or (old.paid_at is not null and (new.paid_at is distinct from old.paid_at or new.pay_by is distinct from old.pay_by)
      and not (new.paid_at is null and exists (select 1 from public.payments y where y.quote_id = old.id and y.state in ('failed', 'returned')) and not exists (select 1 from public.payments y where y.quote_id = old.id and y.state in ('processing', 'paid'))))
      then raise exception 'A signed quote can''t be changed'; end if;
    return new;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Monthly charges --------------------------------------------------------------------------------------------------------

create or replace function public.collect_wire(c public.collections) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'account', c.account_id, 'how', c.how, 'state', c.state, 'amount', c.amount, 'currency', c.currency, 'session', c.session_id, 'old', c.created_at < now() - interval '1 hour',
    'way', coalesce(c.way, k.kind, 'card'), 'customer', k.customer, 'method', k.method, 'token', b.token,
    'about', (select case when count(*) > 1 then 'Invoices ' else 'Invoice ' end || string_agg(i.number::text, ', ' order by i.number) from public.invoices i where i.collection_id = c.id),
    'email', (select q.signature ->> 'email' from public.billing_parts p join public.quotes q on q.id = p.quote_id where p.company_id = c.company_id order by p.ended_on is not null, p.created_at desc limit 1))
  from public.billing b left join public.cards k on k.company_id = b.company_id and k.account_id = c.account_id where b.company_id = c.company_id;
$$;

create or replace function public.collect_settle(p_id uuid, p_account text, p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare c public.collections; b public.billing; y public.payments; was text; waits boolean;
begin
  select x.* into b from public.billing x join public.collections k on k.company_id = x.company_id where k.id = p_id and k.account_id = p_account for update of x;
  if b.company_id is null then return 'not ours'; end if;
  select * into c from public.collections x where x.id = p_id;
  if p ->> 'intent' is not null then
    select x.state into was from public.payments x where x.account_id = p_account and x.intent = p ->> 'intent';
    y := public.payment_put(c.workspace_id, c.company_id, null, c.id, p_account, p);
    if y.state in ('failed', 'returned') then return 'already'; end if;
    if was = 'processing' and y.state = 'paid' then
      perform public.bank_paid(y);
      return 'paid';
    end if;
  end if;
  waits := coalesce(y.state = 'processing', false);
  if c.state = 'done' or (waits and c.state = 'processing') then return 'already'; end if;
  if c.amount > 0 and (coalesce((p ->> 'amount')::bigint, 0) < c.amount or upper(p ->> 'currency') is distinct from c.currency) then raise exception 'Stripe''s amount doesn''t match collection %', c.id; end if;
  if c.how = 'page' and (p ->> 'customer' is null or p ->> 'method' is null) then raise exception 'Stripe gave no saved card for collection %', c.id; end if;
  update public.invoices set status = case when waits then 'processing' else 'paid' end, method = coalesce(y.kind, 'card'), payment_id = y.id, paid_at = case when waits then null else coalesce(y.paid_at, now()) end where collection_id = c.id and status = 'open';
  update public.collections set state = case when waits then 'processing' else 'done' end, failure = null where id = c.id;
  if c.how = 'page' then perform public.card_save(c.company_id, c.workspace_id, c.account_id, p); end if;
  perform public.billing_calm(c.company_id);
  return case when waits then 'processing' else 'paid' end;
end $$;

-- A charge that was refused at once. A card is tried again on days 3, 5 and 7. A bank account at most twice, three days apart.
create or replace function public.collect_fail(p_id uuid, p_account text, p_failure text, p_hard boolean) returns void language plpgsql security definer set search_path = '' as $$
declare c public.collections; b public.billing; began date; bank boolean; most int; hard boolean := p_hard;
begin
  select x.* into b from public.billing x join public.collections k on k.company_id = x.company_id where k.id = p_id and k.account_id = p_account for update of x;
  if b.company_id is null then return; end if;
  select * into c from public.collections x where x.id = p_id;
  if c.state <> 'open' then return; end if;
  if c.how = 'page' then update public.collections set failure = left(p_failure, 300) where id = c.id; return; end if;
  bank := exists (select 1 from public.cards k where k.company_id = c.company_id and k.kind = 'bank');
  update public.collections set state = 'failed', failure = left(p_failure, 300) where id = c.id;
  update public.invoices set collection_id = null, tries = tries + bank::int where collection_id = c.id and status = 'open';
  if bank then
    select coalesce(max(i.tries), 0) into most from public.invoices i where i.company_id = c.company_id and i.status = 'open';
    hard := hard or most > 2;
  end if;
  began := coalesce(b.failed_on, c.day);
  update public.billing set failed_on = began, failure = left(p_failure, 300), needs_card = needs_card or hard,
    retry_on = case when hard then null when bank then c.day + 3 else (select min(began + n) from unnest(array[3, 5, 7]) n where began + n > c.day) end where company_id = b.company_id;
end $$;

-- The client's billing page ---------------------------------------------------------------------------------------------

create or replace function public.bill_terms(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('owed', owed, 'ready', coalesce((select s.charges_enabled from public.stripe_accounts s where s.workspace_id = b.workspace_id), false),
    'started', exists (select 1 from public.collections c where c.company_id = b.company_id and c.state = 'open'),
    'last', (select c.way from public.collections c where c.company_id = b.company_id and c.how = 'page' order by c.created_at desc limit 1), 'ways', ways, 'statement', ways -> 0 ->> 'statement')
  from (select coalesce(sum(o.amount), 0)::bigint owed from public.owed_now(b.company_id) o) s
    cross join lateral (select jsonb_agg(jsonb_build_object('way', u.way, 'kind', u.way, 'statement',
      'I authorize ' || (select w.name from public.workspaces w where w.id = b.workspace_id) || ' to ' || public.pay_verb(u.way, false, null, null) || ' ' || concat_ws(' and ',
        case when owed > 0 then public.money_words(owed, b.currency) || ' today' end,
        case when b.status = 'ended' then null when b.ending then public.money_words(b.monthly, b.currency) || ' on ' || to_char(b.next_on, 'FMMonth FMDD, YYYY')
          else public.money_words(b.monthly, b.currency) || ' every month ' || case when b.status = 'paused' then 'once billing resumes' else 'from ' || to_char(b.next_on, 'FMMonth FMDD, YYYY') end || ' until the agreement ends' end) || '.') order by u.n) ways
      from unnest(public.pay_ways(b.workspace_id, b.currency)) with ordinality u (way, n)) t;
$$;

create or replace function public.bill_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'mine', public.is_member(b.workspace_id), 'client', co.name, 'status', b.status, 'ending', b.ending, 'currency', b.currency, 'monthly', b.monthly, 'next_on', b.next_on,
    'failure', case when b.failed_on is not null then b.failure end, 'card', (select jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4, 'exp_month', k.exp_month, 'exp_year', k.exp_year) from public.cards k where k.company_id = b.company_id),
    'terms', public.bill_terms(b), 'change', public.change_terms(b),
    'processing', (select jsonb_build_object('amount', sum(y.amount), 'expected_on', max(y.expected_on)) from public.payments y where y.company_id = b.company_id and y.state = 'processing' having count(*) > 0),
    'services', (select coalesce(jsonb_agg(jsonb_build_object('name', l ->> 'name', 'qty', (l ->> 'qty')::int, 'price', (l ->> 'price')::bigint) order by p.created_at, n), '[]') from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) with ordinality x (l, n) where p.company_id = b.company_id and p.ended_on is null),
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('number', i.number, 'token', i.token, 'on', i.due_on, 'amount', i.amount, 'status', i.status) order by i.number desc), '[]') from public.invoices i where i.company_id = b.company_id and i.status in ('open', 'processing', 'paid')))
  from public.billing b join public.workspaces w on w.id = b.workspace_id join public.companies co on co.id = b.company_id where b.token = p_token;
$$;

create function public.bill_start(p_token text, p_statement text, p_way text, p_ip text, p_browser text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.billing; c public.collections; t jsonb; words text;
begin
  select * into b from public.billing x where x.token = p_token for update;
  if b.company_id is null then raise exception 'Invalid link'; end if;
  t := public.bill_terms(b);
  select w ->> 'statement' into words from jsonb_array_elements(t -> 'ways') w where w ->> 'way' = p_way;
  select * into c from public.collections x where x.company_id = b.company_id and x.state = 'open';
  if c.how = 'saved' then return '{"state": "busy"}'; end if;
  if c.id is not null and c.statement is distinct from words then return public.collect_wire(c) || '{"state": "stale"}'; end if;
  if b.status = 'ended' and (t ->> 'owed')::bigint = 0 then raise exception 'Billing has ended'; end if;
  if not (t ->> 'ready')::boolean then raise exception 'Online payment unavailable'; end if;
  if words is distinct from p_statement then raise exception 'The payment terms have changed. Please review them again.'; end if;
  if c.id is null then
    c := public.collect_new(b, (select s.account_id from public.stripe_accounts s where s.workspace_id = b.workspace_id), 'page', public.agency_today(b.workspace_id), p_statement, p_ip, p_browser);
    update public.collections set way = p_way where id = c.id returning * into c;
  end if;
  return public.collect_wire(c);
end $$;

create or replace function public.invoice_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'client', i.client, 'number', i.number, 'status', i.status, 'on', i.due_on, 'period_to', i.period_to, 'lines', i.lines, 'subtotal', i.subtotal, 'tax', i.tax, 'amount', i.amount, 'currency', i.currency,
    'method', i.method, 'kind', y.kind, 'brand', y.brand, 'last4', y.last4, 'refunded', y.refunded >= y.amount, 'paid_on', (i.paid_at at time zone w.timezone)::date)
  from public.invoices i join public.workspaces w on w.id = i.workspace_id left join public.payments y on y.id = i.payment_id where i.token = p_token and (i.status in ('open', 'processing', 'paid') or public.is_member(i.workspace_id));
$$;

-- What owners and admins do ----------------------------------------------------------------------------------------------

create or replace function public.invoice_decide(p_id uuid, p_what text) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; i public.invoices;
begin
  b := public.billing_mine((select x.company_id from public.invoices x where x.id = p_id));
  select * into i from public.invoices x where x.id = p_id;
  if i.status = 'processing' then raise exception 'A bank payment is processing'; end if;
  if i.status not in ('open', 'held') then raise exception 'This invoice is already closed'; end if;
  if exists (select 1 from public.collections c where c.id = i.collection_id and c.state = 'open') then raise exception 'A payment is in progress. Please try again shortly.'; end if;
  if p_what in ('transfer', 'check', 'cash') then update public.invoices set status = 'paid', method = p_what, paid_at = now() where id = p_id;
  elsif p_what = 'void' then update public.invoices set status = 'void' where id = p_id;
  elsif p_what = 'charge' and i.status = 'held' then update public.invoices set status = 'open' where id = p_id;
  else raise exception 'Unknown action'; end if;
  perform public.billing_calm(b.company_id);
end $$;

create or replace function public.billing_retry(p_company uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company);
begin
  if b.status = 'paused' then raise exception 'Billing is paused'; end if;
  if b.needs_card or not exists (select 1 from public.cards k join public.stripe_accounts s on s.workspace_id = k.workspace_id and s.account_id = k.account_id where k.company_id = p_company) then raise exception 'New payment method required'; end if;
  if not exists (select 1 from public.invoices i where i.company_id = p_company and i.status = 'open') then raise exception 'Nothing is owed'; end if;
  update public.billing set retry_on = '2000-01-01' where company_id = p_company and failed_on is not null;
end $$;

create or replace function public.refund_start(p_id uuid, p_payment uuid, p_amount bigint) returns void language plpgsql security definer set search_path = '' as $$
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
  if y.state <> 'paid' then raise exception 'Only a completed payment can be refunded'; end if;
  if y.disputed then raise exception 'A disputed payment can''t be refunded'; end if;
  if p_amount < 1 or p_amount > y.amount - y.refunded - coalesce((select sum(x.amount) from public.refunds x where x.payment_id = p_payment and x.state = 'open'), 0) then raise exception 'Refund above the remaining amount'; end if;
  insert into public.refunds (id, workspace_id, payment_id, amount) values (p_id, y.workspace_id, p_payment, p_amount);
end $$;

-- Emails -----------------------------------------------------------------------------------------------------------------

create or replace function public.mail_quote() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.contacts; mate text; to_ text; again bigint;
begin
  select * into c from public.contacts x where x.id = new.contact_id;
  mate := public.mail_teammate(new.workspace_id, new.created_by);
  to_ := coalesce(c.email, new.signature ->> 'email');
  if new.status = 'sent' and old.status = 'draft' then
    perform public.mail_put(new.workspace_id, 'quote', 'quote:' || new.id || ':' || new.version, to_, c.name, mate, new.company_id, new.id, null, jsonb_build_object('version', new.version));
  elsif new.status = 'declined' and old.status <> 'declined' then
    perform public.mail_put(new.workspace_id, 'team_declined', 'declined:' || new.id || ':' || new.version, mate, null, to_, new.company_id, new.id, null, jsonb_build_object('reason', new.decline_reason, 'title', new.title));
  end if;
  if new.paid_at is not null and old.paid_at is null then
    -- Paid a second time, after a bank refused the first.
    select count(*) into again from public.payments y where y.quote_id = new.id and y.state in ('failed', 'returned');
    perform public.mail_put(new.workspace_id, 'quote_paid', 'paid:' || new.id || case when again > 0 then ':' || again else '' end, to_, coalesce(c.name, new.signature ->> 'name'), mate, new.company_id, new.id, null);
    perform public.mail_put(new.workspace_id, 'team_paid', 'team-paid:' || new.id || case when again > 0 then ':' || again else '' end, mate, null, to_, new.company_id, new.id, null);
  end if;
  return null;
exception when others then
  raise warning 'Email for quote % not listed: %', new.id, sqlerrm;
  return null;
end $$;

-- The receipt of a signed quote's bank payment, once the bank has confirmed it. A card's is part of quote_paid.
create function public.mail_paid(y public.payments) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.mail_put(q.workspace_id, 'receipt', 'receipt:' || y.id, coalesce(c.email, q.signature ->> 'email'), coalesce(c.name, q.signature ->> 'name'), public.mail_teammate(q.workspace_id, q.created_by), q.company_id, q.id, null)
    from public.quotes q left join public.contacts c on c.id = q.contact_id where q.id = y.quote_id;
exception when others then
  raise warning 'Receipt for % not listed: %', y.id, sqlerrm;
end $$;
-- Its bank payment failed or was returned, and the quote is open for payment again. Both sides hear it.
create function public.mail_unpaid(y public.payments) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.mail_put(q.workspace_id, x.kind, x.kind || ':' || y.id, x.to_, x.name, x.reply, q.company_id, q.id, null, jsonb_build_object('failure', y.failure, 'amount', y.amount, 'currency', y.currency))
    from public.quotes q left join public.contacts c on c.id = q.contact_id cross join lateral (select coalesce(c.email, q.signature ->> 'email') client, public.mail_teammate(q.workspace_id, q.created_by) mate) m
      cross join lateral (values ('quote_failed', m.client, coalesce(c.name, q.signature ->> 'name'), m.mate), ('team_failed', m.mate, null, m.client)) x (kind, to_, name, reply) where q.id = y.quote_id;
exception when others then
  raise warning 'Email for payment % not listed: %', y.id, sqlerrm;
end $$;

-- One receipt per charge, whatever number of invoices it paid. A client who pays from their bank also hears that it's on its
-- way. Our own monthly charge doesn't say so: its receipt is enough.
create or replace function public.mail_receipt() returns trigger language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  if new.state = 'processing' and new.how <> 'page' then return null; end if;
  select * into p from public.mail_payer(new.company_id);
  perform public.mail_put(new.workspace_id, case new.state when 'processing' then 'processing' else 'receipt' end, case new.state when 'processing' then 'processing:' else 'receipt:' end || new.id, p.email, p.name, public.mail_teammate(new.workspace_id, null), new.company_id, null, null,
    jsonb_build_object('amount', new.amount, 'currency', new.currency, 'invoices', (select jsonb_agg(i.token order by i.number) from public.invoices i where i.collection_id = new.id and i.status in ('processing', 'paid')))
      || coalesce((select jsonb_build_object('card', jsonb_build_object('kind', y.kind, 'brand', y.brand, 'last4', y.last4), 'expected', y.expected_on) from public.payments y where y.collection_id = new.id order by y.created_at desc limit 1), '{}'));
  return null;
exception when others then
  raise warning 'Receipt for % not listed: %', new.id, sqlerrm;
  return null;
end $$;
drop trigger mail on public.collections;
create trigger mail after update of state on public.collections for each row when (new.state in ('done', 'processing') and old.state <> new.state and new.amount > 0) execute function public.mail_receipt();

-- As before. A bank can take money back while another month is already failing, which is news of its own.
create or replace function public.mail_billing() returns trigger language plpgsql security definer set search_path = '' as $$
declare p record; mate text; stopped boolean; facts jsonb;
begin
  select * into p from public.mail_payer(new.company_id);
  mate := public.mail_teammate(new.workspace_id, null);
  -- A charge was refused: the first time in a run, and again when we stop trying. In between the client already knows.
  if new.failed_on is not null and new.failure is not null and (old.failed_on is null or new.retry_on is distinct from old.retry_on or (new.failed_on > old.failed_on and new.needs_card)) then
    stopped := new.retry_on is null;
    -- The run started when it first failed, or when a new month joined, which sets both days to that month's.
    if stopped or old.failed_on is null or (old.retry_on = old.failed_on and new.retry_on > old.retry_on) then
      facts := jsonb_build_object('failure', new.failure, 'next', new.retry_on, 'card', new.needs_card, 'kind', (select k.kind from public.cards k where k.company_id = new.company_id));
      perform public.mail_put(new.workspace_id, 'card_failed', 'card:' || new.company_id || ':' || new.failed_on || case when stopped then ':last' else '' end, p.email, p.name, mate, new.company_id, null, null, facts);
      if stopped then perform public.mail_put(new.workspace_id, 'team_card', 'team-card:' || new.company_id || ':' || new.failed_on, mate, null, p.email, new.company_id, null, null, facts); end if;
    end if;
  end if;
  -- A lower total starts by itself. A few changes in a row are one email, ten minutes after the first.
  if new.monthly < old.monthly and old.status <> 'ended' and new.status <> 'ended' then
    if not exists (select 1 from public.emails e where e.company_id = new.company_id and e.kind = 'price_lower' and e.state = 'waiting' and e.claimed_at is null) then
      perform public.mail_put(new.workspace_id, 'price_lower', 'lower:' || gen_random_uuid(), p.email, p.name, mate, new.company_id, null, null, jsonb_build_object('was', old.monthly), now(), '10 minutes');
    end if;
  end if;
  return null;
exception when others then
  raise warning 'Email for billing of % not listed: %', new.company_id, sqlerrm;
  return null;
end $$;

-- Home, the client list and connected assistants ------------------------------------------------------------------------
-- The same as before, except that money counts once the bank has confirmed it.

create or replace function public.home(p_ws uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces; today date; first_ date; last_ date; fresh boolean;
begin
  select * into w from public.workspaces x where x.id = p_ws;
  if w.id is null or not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  today := public.agency_today(p_ws);
  first_ := date_trunc('month', today)::date;
  last_ := (first_ + interval '1 month')::date - 1;
  -- New until someone has paid, or has started a monthly billing with nothing due on the first day.
  fresh := not exists (select 1 from public.invoices i where i.workspace_id = p_ws and i.status in ('paid', 'processing')) and not exists (select 1 from public.billing b where b.workspace_id = p_ws);
  return jsonb_build_object('today', today,
    -- One currency per number. A client billed in an older one still has their rows below.
    'monthly', (select jsonb_build_object('amount', coalesce(sum(b.monthly), 0), 'clients', count(*)) from public.billing b where b.workspace_id = p_ws and b.status = 'active' and b.currency = w.currency),
    -- What's left after refunds. Disputed money is with the bank, so it isn't counted.
    'paid', coalesce((select sum(y.amount - y.refunded) from public.payments y where y.workspace_id = p_ws and y.state = 'paid' and not y.disputed and y.currency = w.currency and (y.paid_at at time zone w.timezone)::date between first_ and last_), 0)
      + coalesce((select sum(i.amount) from public.invoices i where i.workspace_id = p_ws and i.status = 'paid' and i.method not in ('card', 'bank') and i.currency = w.currency and (i.paid_at at time zone w.timezone)::date between first_ and last_), 0),
    'expected', (select jsonb_build_object('amount', coalesce(sum(b.monthly), 0), 'clients', count(*)) from public.billing b where b.workspace_id = p_ws and b.status = 'active' and b.currency = w.currency and b.next_on <= last_),
    'unpaid', (select jsonb_build_object('amount', coalesce(sum(i.amount), 0), 'clients', count(distinct i.company_id)) from public.invoices i where i.workspace_id = p_ws and i.status = 'open' and i.currency = w.currency),
    -- With the bank: paid by the client, and not confirmed yet.
    'processing', (select jsonb_build_object('amount', coalesce(sum(y.amount), 0), 'clients', count(distinct y.company_id)) from public.payments y where y.workspace_id = p_ws and y.state = 'processing' and y.currency = w.currency),
    'arriving', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'company', c.id, 'name', c.name, 'day', y.expected_on, 'amount', y.amount, 'currency', y.currency) order by y.expected_on, c.name)
      from (select * from public.payments p where p.workspace_id = p_ws and p.state = 'processing' order by p.expected_on limit 50) y join public.companies c on c.id = y.company_id), '[]'),
    'stripe', exists (select 1 from public.stripe_accounts a where a.workspace_id = p_ws and a.charges_enabled),
    'start', case when fresh then jsonb_build_object('logo', w.logo is not null, 'service', exists (select 1 from public.services s where s.workspace_id = p_ws),
      'hours', exists (select 1 from public.hours h where h.workspace_id = p_ws and h.saved_at is not null),
      'client', exists (select 1 from public.companies c where c.workspace_id = p_ws), 'quote', exists (select 1 from public.quotes q where q.workspace_id = p_ws and q.status <> 'draft')) end,
    'needs', public.home_needs(p_ws, today),
    -- The reader's own, from now to midnight where they work.
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'company', m.company_id, 'client', c.name, 'person', m.name, 'title', m.title, 'start', m.start_at, 'end', m.end_at, 'place', m.place, 'place_at', m.place_at, 'phone', m.phone) order by m.start_at)
      from public.meetings m join public.hours h on h.workspace_id = m.workspace_id and h.user_id = m.host_id left join public.companies c on c.id = m.company_id
      where m.workspace_id = p_ws and m.host_id = auth.uid() and m.status = 'booked' and m.end_at > now() and (m.start_at at time zone h.timezone)::date <= (now() at time zone h.timezone)::date), '[]'),
    -- Agreements about to end: a minimum term running out, or a last payment already set.
    'ending', coalesce((select jsonb_agg(x.row_ order by x.day, x.name) from (
      select d.day, c.name, jsonb_build_object('company', c.id, 'name', c.name, 'final', b.ending, 'day', d.day, 'amount', b.monthly, 'currency', b.currency) row_
        from public.billing b join public.companies c on c.id = b.company_id cross join lateral (select case when b.ending then b.next_on else b.min_until end) d (day)
        where b.workspace_id = p_ws and b.status = 'active' and (b.ending or b.min_until between today and today + 60) order by d.day, c.name limit 50) x), '[]'),
    'next', coalesce((select jsonb_agg(x.row_ order by x.next_on, x.name) from (
      select b.next_on, c.name, jsonb_build_object('company', c.id, 'name', c.name, 'day', b.next_on, 'amount', b.monthly, 'currency', b.currency) row_
        from public.billing b join public.companies c on c.id = b.company_id where b.workspace_id = p_ws and b.status = 'active' order by b.next_on, c.name limit 5) x), '[]'));
end $$;

create or replace function public.home_needs(p_ws uuid, p_today date) returns jsonb language sql stable security definer set search_path = '' as $$
  with quotes_ as (
    select q.*, c.name client, public.quote_totals(q.lines, q.tax_bp) t,
      exists (select 1 from public.quotes n where n.company_id = q.company_id and n.number > q.number) newer
      from public.quotes q join public.companies c on c.id = q.company_id
      left join public.deals d on d.id = q.deal_id left join public.pipeline_stages s on s.pipeline_id = d.pipeline_id and s.key = d.stage
      where q.workspace_id = p_ws and q.status <> 'draft' and q.paid_at is null and s.kind is distinct from 'lost'
  ), quote_rows as (
    select case when q.status = 'signed' then 'unpaid' when q.status = 'declined' then 'declined' when q.expires_on < p_today then 'expired' else 'waiting' end kind, q.*
      from quotes_ q where case
        -- They may still be on the payment page.
        when q.status = 'signed' then q.signed_at < now() - interval '1 hour' or exists (select 1 from public.payments y where y.quote_id = q.id)
        when q.status = 'declined' then not q.newer and q.declined_at > now() - interval '30 days'
        when q.expires_on < p_today then not q.newer and q.expires_on >= p_today - 30
        else q.viewed_at < now() - interval '2 days' or (q.viewed_at is null and q.sent_at < now() - interval '3 days') or (q.expires_on <= p_today + 3 and q.sent_at < now() - interval '1 day') end
  ), met as (
    -- A lead's last meeting, over for an hour, with no quote since they booked it.
    select distinct on (m.company_id) m.id, m.company_id, m.title, m.start_at, c.name client from public.meetings m join public.companies c on c.id = m.company_id
      where m.workspace_id = p_ws and m.status = 'booked' and not m.no_show and m.end_at between now() - interval '14 days' and now() - interval '1 hour' and c.status = 'lead'
        and not exists (select 1 from public.quotes q where q.company_id = m.company_id and q.created_at > m.created_at)
        and not exists (select 1 from public.meetings n where n.company_id = m.company_id and n.status = 'booked' and n.end_at > now() - interval '1 hour')
      order by m.company_id, m.start_at desc
  ), rows_ as (
    select 1 rank, 'failed' kind, b.failed_on::timestamptz at, jsonb_build_object('company', c.id, 'name', c.name, 'token', b.token, 'amount', o.amount, 'currency', b.currency, 'note', b.failure,
        'day', case when b.status <> 'paused' and not b.needs_card then b.retry_on end, 'card', b.needs_card) row_
      from public.billing b join public.companies c on c.id = b.company_id cross join lateral (select sum(i.amount) amount from public.invoices i where i.company_id = b.company_id and i.status = 'open') o
      where b.workspace_id = p_ws and b.failed_on is not null and o.amount > 0
    union all
    select 2, 'dispute', y.paid_at, jsonb_build_object('company', c.id, 'name', c.name, 'amount', y.amount, 'currency', y.currency, 'day', (y.paid_at at time zone (select w.timezone from public.workspaces w where w.id = p_ws))::date)
      from public.payments y join public.companies c on c.id = y.company_id where y.workspace_id = p_ws and y.disputed and not y.dispute_lost
    union all
    select 3, 'held', min(i.due_on)::timestamptz, jsonb_build_object('company', c.id, 'name', c.name, 'amount', sum(i.amount), 'currency', min(i.currency), 'count', count(*))
      from public.invoices i join public.companies c on c.id = i.company_id where i.workspace_id = p_ws and i.status = 'held' group by c.id, c.name
    union all
    select case q.kind when 'unpaid' then 4 when 'declined' then 5 when 'expired' then 6 else 7 end, q.kind, coalesce(q.signed_at, q.declined_at, q.expires_on::timestamptz),
        jsonb_build_object('company', q.company_id, 'name', q.client, 'quote', q.id, 'number', q.number, 'token', q.token, 'month', (q.t ->> 'month')::bigint, 'once', (q.t ->> 'once')::bigint, 'currency', q.currency,
          'note', case q.kind when 'unpaid' then (select y.failure from public.payments y where y.quote_id = q.id and y.state in ('failed', 'returned') order by y.created_at desc limit 1) else q.decline_reason end, 'late', q.kind = 'unpaid' and q.pay_by < p_today, 'viewed', q.viewed_at is not null,
          'day', case q.kind when 'unpaid' then q.signed_at when 'declined' then q.declined_at when 'expired' then q.expires_on::timestamptz else coalesce(q.viewed_at, q.sent_at) end)
      from quote_rows q
    union all
    select 4, 'met', m.start_at, jsonb_build_object('company', m.company_id, 'name', m.client, 'meeting', m.id, 'title', m.title, 'day', m.start_at) from met m
    union all
    select 8, 'approval', h.created_at, jsonb_build_object('company', c.id, 'name', c.name, 'token', b.token, 'currency', b.currency, 'day', h.created_at)
      from public.billing_changes h join public.companies c on c.id = h.company_id join public.billing b on b.company_id = h.company_id
      where h.workspace_id = p_ws and h.state = 'open' and h.created_at < now() - interval '2 days'
    union all
    -- An email that didn't arrive, until a later one to this client does.
    select 4, 'undelivered', e.at, jsonb_build_object('company', c.id, 'name', c.name, 'quote', e.quote_id, 'number', (select q.number from public.quotes q where q.id = e.quote_id), 'note', e.to_email, 'day', e.at)
      from (select distinct on (x.company_id) x.*, coalesce(x.sent_at, x.created_at) at from public.emails x where x.workspace_id = p_ws and x.company_id is not null and x.kind not like 'team%' and x.state in ('sent', 'bounced', 'failed')
        order by x.company_id, coalesce(x.sent_at, x.created_at) desc) e join public.companies c on c.id = e.company_id
      where e.state <> 'sent' and e.at > now() - interval '14 days'
    union all
    -- Only the five newest. An imported list of hundreds belongs on the Clients page.
    (select 9, 'lead', c.created_at, jsonb_build_object('company', c.id, 'name', c.name, 'day', c.created_at) from public.companies c
      where c.workspace_id = p_ws and c.status = 'lead' and not exists (select 1 from public.quotes q where q.company_id = c.id)
        -- A lead with a meeting ahead is in hand, and one after a meeting has its own row.
        and not exists (select 1 from public.meetings m where m.company_id = c.id and m.status = 'booked' and m.end_at > now() - interval '1 hour') and not exists (select 1 from met m where m.company_id = c.id)
        and (not exists (select 1 from public.deals d where d.company_id = c.id) or exists (select 1 from public.deals d join public.pipeline_stages s on s.pipeline_id = d.pipeline_id and s.key = d.stage where d.company_id = c.id and s.kind = 'open'))
      order by c.created_at desc limit 5)
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind) || x.row_ order by x.rank, x.at), '[]') from (select * from rows_ order by rank, at limit 200) x;
$$;

create or replace function public.paid_total(c public.companies) returns bigint language sql stable set search_path = '' as $$
  select coalesce((select sum(i.amount) from public.invoices i where i.company_id = c.id and i.status = 'paid' and i.currency = w.currency), 0)::bigint
       - coalesce((select sum(case when p.disputed or p.dispute_lost then p.amount else p.refunded end) from public.payments p where p.company_id = c.id and p.state = 'paid' and p.currency = w.currency), 0)::bigint
    from public.workspaces w where w.id = c.workspace_id;
$$;

create or replace function public.ask_money(p_ws uuid, p_month date) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select x.timezone zone, date_trunc('month', p_month)::date first_, (date_trunc('month', p_month) + interval '1 month')::date - 1 last_ from public.workspaces x where x.id = p_ws),
  came as (
    select y.company_id, y.currency, y.amount - y.refunded amount from public.payments y, w where y.workspace_id = p_ws and y.state = 'paid' and not y.disputed and (y.paid_at at time zone w.zone)::date between w.first_ and w.last_
    union all
    select i.company_id, i.currency, i.amount from public.invoices i, w where i.workspace_id = p_ws and i.status = 'paid' and i.method not in ('card', 'bank') and (i.paid_at at time zone w.zone)::date between w.first_ and w.last_)
  select jsonb_build_object('month', to_char(p_month, 'YYYY-MM'),
    'received', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients)) from (select c.currency, sum(c.amount)::bigint amount, count(distinct c.company_id) clients from came c group by c.currency order by 2 desc) x), '[]'),
    'bank_payments_processing_now', coalesce((select jsonb_agg(jsonb_build_object('client', k.name, 'client_id', k.id, 'amount', public.major(y.amount, y.currency), 'currency', y.currency, 'expected_on', y.expected_on) order by y.expected_on, k.name)
      from (select * from public.payments p where p.workspace_id = p_ws and p.state = 'processing' order by p.expected_on limit 50) y join public.companies k on k.id = y.company_id), '[]'),
    'received_by_client', coalesce((select jsonb_agg(jsonb_build_object('client', x.name, 'client_id', x.company_id, 'amount', public.major(x.amount, x.currency), 'currency', x.currency) order by x.amount desc) from (select c.company_id, k.name, c.currency, sum(c.amount)::bigint amount from came c join public.companies k on k.id = c.company_id group by 1, 2, 3 order by 4 desc limit 50) x), '[]'),
    'monthly_retainers_now', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients)) from (select b.currency, sum(b.monthly)::bigint amount, count(*) clients from public.billing b where b.workspace_id = p_ws and b.status = 'active' group by b.currency order by 2 desc) x), '[]'));
$$;

-- Who may call what. Functions that keep their name keep their callers.
revoke execute on function public.pay_start(text, text, text, text, text), public.payment_put(uuid, uuid, uuid, uuid, text, jsonb), public.bank_paid(public.payments), public.bank_end(text, text, text, text, boolean), public.bank_next(timestamptz),
  public.bill_start(text, text, text, text, text), public.bank_day(date), public.pay_ways(uuid, text), public.pay_verb(text, boolean, text, text), public.mail_paid(public.payments), public.mail_unpaid(public.payments) from public, anon, authenticated;
grant execute on function public.pay_start(text, text, text, text, text), public.bank_end(text, text, text, text, boolean), public.bank_next(timestamptz), public.bill_start(text, text, text, text, text) to service_role;

-- For the version before this one, which keeps running for a moment while the app updates, or longer if the new one
-- doesn't start. It only knows cards. Nothing else calls these.
create or replace function public.pay_choose(p_token text, p_new_card boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select t || coalesce((select w from jsonb_array_elements(t -> 'ways') w where w ->> 'way' = 'card'), '{}') || public.pay_state(q)
  from public.quotes q cross join lateral public.pay_terms(q, q.lines, p_new_card) t where q.token = p_token and q.status = 'signed' and q.paid_at is null;
$$;
create or replace function public.pay_start(p_token text, p_statement text, p_new_card boolean, p_ip text, p_browser text) returns jsonb language sql security definer set search_path = '' as $$
  select public.pay_start(p_token, p_statement, case when p_new_card or not exists (
    select 1 from public.quotes q, jsonb_array_elements(public.pay_terms(q, q.lines, false) -> 'ways') w where q.token = p_token and w ->> 'way' = 'saved') then 'card' else 'saved' end, p_ip, p_browser);
$$;
create or replace function public.bill_start(p_token text, p_statement text, p_ip text, p_browser text) returns jsonb language sql security definer set search_path = '' as $$
  select public.bill_start(p_token, p_statement, 'card', p_ip, p_browser);
$$;
