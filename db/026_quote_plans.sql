-- Payment plans on quotes (docs/logic.md, section 26). The client signs, agrees to every payment and pays the first. From then
-- on the one-time work is an invoice like the ones an agency writes itself, with that plan, its first payment made and what
-- they paid with saved. So later payments, dates, reminders and tries are the ones that are already there. The monthly services
-- stay on their own billing, with an invoice of their own.

create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

alter table public.quotes add column plan jsonb not null default '[]' check (public.plan_ok(plan));
grant insert (plan), update (plan) on public.quotes to authenticated;
-- The plan with its days, as they agreed to it.
alter table public.pay_attempts add column plan jsonb not null default '[]';
alter table public.sales add column quote_id uuid references public.quotes (id) on delete set null;
create unique index sales_quote on public.sales (quote_id) where quote_id is not null;
grant select (quote_id) on public.sales to authenticated;

-- Small rules ----------------------------------------------------------------------------------------------------------

-- A quote's plan with real days, counted from the day the first payment is made. One planned for a day that has passed by then
-- is charged the next day.
create function public.plan_from(p_plan jsonb, p_today date) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case when k ->> 'when' = 'date' then k || jsonb_build_object('on', greatest((k ->> 'on')::date, p_today + 1)) else k end order by n), '[]')
    from jsonb_array_elements(public.plan_days(p_plan, p_today)) with ordinality x (k, n);
$$;
-- What the later payments of a plan are, in the words of an agreement.
create function public.plan_words(p_plan jsonb, p_sub bigint, p_total bigint, p_currency text) returns text[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(public.money_words(p.amount, p_currency) || case k ->> 'when' when 'date' then ' on ' || to_char((k ->> 'on')::date, 'FMMonth FMDD, YYYY')
      when 'days' then ' ' || (k ->> 'n') || case k ->> 'n' when '1' then ' day' else ' days' end || ' after the first payment'
      when 'months' then ' ' || (k ->> 'n') || case k ->> 'n' when '1' then ' month' else ' months' end || ' after the first payment'
      else case when d.n = 1 then ' when the work is complete' else ' for “' || (k ->> 'name') || '” when that work is complete' end end order by p.part), '{}')
    from public.plan_sums(p_plan, p_sub, p_total) p, lateral (select p_plan -> (p.part - 1) k) x, (select count(*) n from jsonb_array_elements(p_plan) k where k ->> 'when' = 'done') d where p.part > 1;
$$;

-- Sending: every package has to fit the plan. Extras only add to the last payment, so what's fixed is the least there can be.
-- When all the one-time work is optional, that's the smallest of it.
select public.patch_function('public.quote_offers_ok(public.quotes)', $a$    -- The most it can come to is with every extra added.$a$, $b$    if q.plan <> '[]' then
      perform public.plan_check(q.plan, least_) from (select case when (tot ->> 'once')::bigint > 0 then (tot ->> 'once')::bigint
        else (select min((public.quote_totals(jsonb_build_array(l || '{"optional": false}'), q.tax_bp) ->> 'once')::bigint) from jsonb_array_elements(offer) l where l ->> 'every' = 'once' and (l ->> 'price')::bigint > 0) end least_) x where least_ > 0;
    end if;
    -- The most it can come to is with every extra added.$b$);
select public.patch_function('public.quote_send(uuid)', $a$  if q.expires_on < public.agency_today(q.workspace_id) then$a$, $b$  if exists (select 1 from jsonb_array_elements(q.plan) z where z ->> 'when' = 'date' and (z ->> 'on')::date <= public.agency_today(q.workspace_id)) then raise exception 'Payment date in the past'; end if;
  if q.expires_on < public.agency_today(q.workspace_id) then$b$);
select public.patch_function('public.quote_open(text)', $a$'packages', q.packages,$a$, $b$'packages', q.packages, 'plan', q.plan,$b$);

-- A field for contracts: when the one-time work is paid.
select public.patch_function('public.contract_values(public.quotes, jsonb)', $a$'start', to_char($a$, $b$'schedule', (select case when o.total = 0 then 'None' else public.and_list(array[public.money_words(coalesce((select p.amount from public.plan_sums(q.plan, o.sub, o.total) p where p.part = 1), o.total), q.currency) || ' at signing'] || public.plan_words(q.plan, o.sub, o.total, q.currency)) end
      from (select public.lines_sum(public.quote_bought(p_lines, 'once')) sub, (tot ->> 'once')::bigint total) o),
    'start', to_char($b$);

-- What they agree to -----------------------------------------------------------------------------------------------------

-- As before, but with a plan only its first payment is due today, and the sentence names every later one with its day.
create or replace function public.pay_terms(q public.quotes, p_lines jsonb, p_new_card boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tot jsonb := public.quote_totals(p_lines, q.tax_bp); m bigint; o bigint; due bigint; b public.billing; k public.cards; acc public.stripe_accounts; today date := public.agency_today(q.workspace_id);
  first_on date; joins boolean; saved boolean; cur text := q.currency; sums text; ways jsonb; plan_ jsonb := '[]'; later jsonb := '[]'; sub bigint;
begin
  m := (tot ->> 'month')::bigint;
  o := (tot ->> 'once')::bigint;
  if o > 0 and q.plan <> '[]' then
    plan_ := public.plan_from(q.plan, today);
    sub := public.lines_sum(public.quote_bought(p_lines, 'once'));
  end if;
  select * into acc from public.stripe_accounts x where x.workspace_id = q.workspace_id;
  select * into b from public.billing x where x.company_id = q.company_id and x.status <> 'ended';
  select * into k from public.cards x where x.company_id = q.company_id and x.account_id = acc.account_id;
  joins := b.company_id is not null;
  -- One that can't be charged any more isn't offered.
  saved := joins and k.company_id is not null and not b.needs_card and not p_new_card;
  due := o;
  if plan_ <> '[]' then
    select p.amount into due from public.plan_sums(plan_, sub, o) p where p.part = 1;
    select jsonb_agg(jsonb_build_object('part', p.part, 'name', plan_ -> (p.part - 1) ->> 'name', 'amount', p.amount, 'on', plan_ -> (p.part - 1) -> 'on') order by p.part) into later from public.plan_sums(plan_, sub, o) p where p.part > 1;
  end if;
  -- Someone who already pays monthly isn't charged for the new month now: it joins their next normal charge.
  due := due + case when joins or q.starts = 'first' then 0 else m end;
  first_on := case when m = 0 then null when joins then b.next_on when q.starts = 'first' then (date_trunc('month', today) + interval '1 month')::date else public.next_month(today, extract(day from today)::int) end;
  sums := public.and_list(array_remove(array[case when due > 0 then public.money_words(due, cur) || ' today' end] || public.plan_words(plan_, sub, o, cur) || array[
    case when m > 0 then case when joins then 'a new monthly total of ' || public.money_words(b.monthly + m, cur) else public.money_words(m, cur) || ' every month' end
      || case when b.status = 'paused' then ' once billing resumes' else ' from ' || to_char(first_on, 'FMMonth FMDD, YYYY') end || ' until the agreement ends' end], null)) || '.';
  select jsonb_agg(jsonb_build_object('way', y.way, 'kind', y.kind, 'mode', case when y.way = 'saved' then case when due > 0 then 'card' else 'none' end when due > 0 then 'payment' else 'setup' end,
      'card', case when y.way = 'saved' then jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4) end,
      'statement', 'I authorize ' || (select w.name from public.workspaces w where w.id = q.workspace_id) || ' to ' || public.pay_verb(y.kind, y.way = 'saved', k.brand, k.last4) || ' ' || sums) order by y.n) into ways
    from (select 0 n, 'saved' way, k.kind where saved union all select u.n, u.way, u.way from unnest(public.pay_ways(q.workspace_id, cur)) with ordinality u (way, n)) y;
  return jsonb_build_object('due', due, 'month', m, 'monthly', case when m > 0 then m + coalesce(b.monthly, 0) else 0 end, 'first_on', case when b.status = 'paused' then null else first_on end, 'joins', joins,
    'plan', later, 'ready', coalesce(acc.charges_enabled, false), 'ways', ways) || (ways -> 0);
end $$;
select public.patch_function('public.pay_attempt(public.quotes, jsonb, boolean, text, text)', $a$statement, name, ip, browser)$a$, $b$statement, name, ip, browser, plan)$b$);
select public.patch_function('public.pay_attempt(public.quotes, jsonb, boolean, text, text)', $a$left(p_ip, 200), left(p_browser, 400))$a$, $b$left(p_ip, 200), left(p_browser, 400), case when t -> 'plan' = '[]' then '[]' else public.plan_from(q.plan, public.agency_today(q.workspace_id)) end)$b$);
-- `keep`: whether what they pay with is charged again later.
select public.patch_function('public.pay_wire(public.pay_attempts)', $a$'month', a.month,$a$, $b$'month', a.month, 'keep', a.month > 0 or a.plan <> '[]',$b$);

-- Paid --------------------------------------------------------------------------------------------------------------------

-- The invoice that carries the plan on, with its first payment made.
create function public.sale_signed(q public.quotes, a public.pay_attempts, p jsonb, y public.payments) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales; k public.cards; i public.invoices; c jsonb;
begin
  -- Saved before: the card or bank account they agreed to use again. Else the one they paid with just now.
  if a.mode = 'card' then
    select * into k from public.cards x where x.company_id = q.company_id and x.account_id = a.account_id;
  elsif p ->> 'customer' is null or p ->> 'method' is null then
    raise exception 'Stripe gave no saved card for attempt %', a.id;
  end if;
  insert into public.sales (workspace_id, company_id, contact_id, quote_id, currency, lines, tax_bp, due_days, plan, account_id, customer, method, kind, brand, last4, created_by)
    values (q.workspace_id, q.company_id, q.contact_id, q.id, q.currency, (select jsonb_agg((l - 'package') || '{"optional": false, "picked": true}' order by n) from jsonb_array_elements(public.quote_bought(q.lines, 'once')) with ordinality x (l, n)),
      q.tax_bp, 0, a.plan, a.account_id, coalesce(k.customer, p ->> 'customer'), coalesce(k.method, p ->> 'method'), coalesce(k.kind, p ->> 'kind', 'card'), coalesce(k.brand, p ->> 'brand', 'card'), coalesce(k.last4, p ->> 'last4', ''), q.created_by) returning * into s;
  -- A new one gets the workspace's currency. This one has its quote's.
  update public.sales set currency = q.currency where id = s.id returning * into s;
  c := public.sale_charge(s, 1);
  insert into public.invoices (workspace_id, company_id, client, sale_id, part, status, due_on, lines, subtotal, tax, amount, currency, method, payment_id, paid_at)
    values (s.workspace_id, s.company_id, '', s.id, 1, case when y.state = 'processing' then 'processing' else 'paid' end, public.agency_today(s.workspace_id), c -> 'lines', (c ->> 'subtotal')::bigint, (c ->> 'amount')::bigint - (c ->> 'subtotal')::bigint, (c ->> 'amount')::bigint, s.currency,
      coalesce(y.kind, 'card'), y.id, case when y.state = 'processing' then null else coalesce(y.paid_at, (p ->> 'at')::timestamptz, now()) end) returning * into i;
  update public.sales set status = 'sent', number = i.number, sent_at = now() where id = s.id;
  perform public.sale_ahead(s.id);
  -- A payment for nothing else belongs to that invoice, also when the bank refuses it later.
  if a.due = i.amount then update public.payments set sale_id = s.id where id = y.id; end if;
end $$;

create or replace function public.invoice_signed(q public.quotes, a public.pay_attempts, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare bought jsonb := case when a.plan = '[]' then public.quote_bought(q.lines, 'once') else '[]' end; today date := public.agency_today(q.workspace_id); has_month boolean := a.month > 0 and not a.joins and q.starts = 'sign'; sub bigint; total bigint := a.due; y public.payments;
begin
  select * into y from public.payments x where x.account_id = a.account_id and x.intent = p ->> 'intent';
  if a.plan <> '[]' then
    perform public.sale_signed(q, a, p, y);
    if not has_month then return; end if;
    total := a.month;
  end if;
  if has_month then bought := public.quote_bought(q.lines, 'month') || bought; end if;
  sub := public.lines_sum(bought);
  insert into public.invoices (workspace_id, company_id, client, quote_id, status, due_on, period_to, lines, subtotal, tax, amount, currency, method, payment_id, paid_at)
    values (q.workspace_id, q.company_id, '', q.id, case when y.state = 'processing' then 'processing' else 'paid' end, today, case when has_month then a.first_on - 1 end, bought, sub, total - sub, total, q.currency, coalesce(y.kind, 'card'),
      y.id, case when y.state = 'processing' then null else coalesce(y.paid_at, (p ->> 'at')::timestamptz, now()) end);
end $$;

-- What a paid quote's link shows. `sale` is the page of the invoice with the rest of the plan, and `plan` where that stands.
create or replace function public.pay_receipt(q public.quotes) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', (q.paid_at at time zone w.timezone)::date, 'amount', p.amount, 'kind', p.kind, 'brand', p.brand, 'last4', p.last4, 'url', p.receipt_url,
    'state', case when 'processing' in (i.status, f.status) then 'processing' when i.status = 'open' or f.status = 'due' then 'unpaid' else 'paid' end, 'expected_on', case when 'processing' in (i.status, f.status) then p.expected_on end,
    'monthly', case when a.month > 0 then b.monthly end, 'next_on', case when a.month > 0 and b.status = 'active' then b.next_on end, 'invoice', coalesce(i.token, f.token), 'bill', case when a.month > 0 then b.token end,
    'sale', s.token, 'owed', case when i.status = 'open' then 'bill' when f.status = 'due' then 'sale' end,
    'plan', (select jsonb_agg(jsonb_build_object('part', x.part, 'name', x.name, 'amount', x.amount, 'on', x.on_, 'state', case when x.to_come then 'coming' else coalesce((select n.status from public.invoices n where n.sale_id = s.id and n.part = x.part and n.status <> 'void'), 'cancelled') end) order by x.part) from public.sale_parts(s) x))
  from public.workspaces w
  left join public.invoices i on i.quote_id = q.id and i.status <> 'void'
  left join public.sales s on s.quote_id = q.id
  left join lateral (select * from public.invoices x where x.sale_id = s.id and x.part = 1 and x.status <> 'void' limit 1) f on true
  left join lateral (select * from public.payments x where x.id = coalesce(i.payment_id, f.payment_id) or (coalesce(i.payment_id, f.payment_id) is null and x.quote_id = q.id) order by x.paid_at desc limit 1) p on true
  left join lateral (select * from public.pay_attempts x where x.quote_id = q.id and x.state = 'done' limit 1) a on true
  left join public.billing b on b.company_id = q.company_id
  where w.id = q.workspace_id;
$$;

-- A bank that says no ------------------------------------------------------------------------------------------------------

-- What a refused bank payment covered of an invoice is due again. What was paid early is to come again.
create function public.sale_bank_due(y public.payments, p_state text, p_failure text, p_hard boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales; today date := public.agency_today(y.workspace_id); most int; same boolean;
begin
  select x.* into s from public.sales x where x.id = coalesce(y.sale_id, (select i.sale_id from public.invoices i where i.payment_id = y.id and i.sale_id is not null limit 1)) for update;
  if s.id is null then return; end if;
  update public.invoices set status = case when early then 'void' else 'due' end, method = null, paid_at = null, payment_id = null, sale_try = null, tries = tries + 1 where payment_id = y.id and sale_id = s.id;
  perform public.sale_ahead(s.id);
  update public.sale_tries set state = 'failed', failure = left(p_failure, 300) where id = y.sale_try and state in ('processing', 'done');
  select coalesce(max(i.tries), 0) into most from public.invoices i where i.sale_id = s.id and i.status = 'due';
  same := s.method is not distinct from y.method;
  -- Paid without keeping the account, there's nothing we may charge, so they pay again on the page.
  update public.sales set failure = left(p_failure, 300), failed_on = case when p_state = 'returned' then today else coalesce(failed_on, today) end,
    needs_card = needs_card or s.method is null or (same and (p_hard or p_state = 'returned' or most > 2)),
    retry_on = case when same and s.method is not null and not p_hard and p_state = 'failed' and most <= 2 and not needs_card then today + 3 end where id = s.id;
end $$;
create or replace function public.sale_bank_end(p_payment uuid, p_state text, p_failure text, p_hard boolean) returns text language plpgsql security definer set search_path = '' as $$
declare y public.payments;
begin
  perform 1 from public.sales x join public.payments k on k.sale_id = x.id where k.id = p_payment for update of x;
  select * into y from public.payments x where x.id = p_payment for update;
  if y.state in ('failed', 'returned') or (p_state = 'failed' and y.state = 'paid') then return 'already'; end if;
  update public.payments set state = p_state, failure = left(p_failure, 300) where id = y.id;
  perform public.sale_bank_due(y, p_state, p_failure, p_hard);
  return p_state;
end $$;
-- One that covered the first month and the first payment of a plan is owed again in both places.
select public.patch_function('public.bank_end_agreed(text, text, text, text, boolean)', $a$  update public.invoices set status = 'open', method = null, paid_at = null, payment_id = null, collection_id = null, tries = tries + 1 where payment_id = y.id;$a$, $b$  perform public.sale_bank_due(y, p_state, why, p_hard);
  update public.invoices set status = 'open', method = null, paid_at = null, payment_id = null, collection_id = null, tries = tries + 1 where payment_id = y.id;$b$);
select public.patch_function('public.payment_changed(text, text, bigint, text)', $a$  update public.billing set status = 'paused' where company_id = y.company_id and status = 'active';$a$, $b$  update public.sales set needs_card = true where id in (select i.sale_id from public.invoices i where i.payment_id = y.id) and method is not null;
  update public.billing set status = 'paused' where company_id = y.company_id and status = 'active';$b$);

select public.patch_function('public.ask_quotes(uuid, text, text)', $a$'created_at', x.created_at,$a$, $b$'payment_plan', (select jsonb_agg(jsonb_build_object('payment', x.plan -> (p.part - 1) ->> 'name', 'amount', public.major(p.amount, x.currency)) order by p.part) from public.plan_sums(x.plan, (x.t ->> 'once')::bigint, (x.t ->> 'once')::bigint) p where (x.t ->> 'once')::bigint > 0), 'created_at', x.created_at,$b$);

revoke execute on function public.plan_from(jsonb, date), public.plan_words(jsonb, bigint, bigint, text), public.sale_signed(public.quotes, public.pay_attempts, jsonb, public.payments), public.sale_bank_due(public.payments, text, text, boolean) from public, anon, authenticated;
drop function public.patch_function(regprocedure, text, text);
