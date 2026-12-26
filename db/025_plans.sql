-- Payment plans (docs/logic.md, section 26): an invoice paid in 2 to 12 payments. A deposit and its balance were the first plan
-- of two, so they become one here, and there's one way of doing this instead of two.
-- `plan` is the list of payments: {id, name, percent or amount, when, n, on}. One without a percent or an amount shares what
-- the others leave, and the last one always does, so a plan adds up to the total whatever is rounded.
-- when: start (the first, always), days or months (after the first), date, or done (the agency marks that work complete).
-- A payment is a row in `invoices` from the moment it's due. Its place in the plan is the row's `part`.

-- Changes one place of a function that's there already, and fails when that place isn't there exactly once.
create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

create function public.plan_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) not in (0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12) then false else (
    select coalesce(bool_and(case when jsonb_typeof(k) <> 'object' then false else
        coalesce(jsonb_typeof(k -> 'id') = 'string' and length(k ->> 'id') between 1 and 40 and jsonb_typeof(k -> 'name') = 'string' and length(k ->> 'name') <= 60
        and (not k ? 'percent' or (jsonb_typeof(k -> 'percent') = 'number' and (k ->> 'percent') ~ '^[1-9]\d?$'))
        and (not k ? 'amount' or (jsonb_typeof(k -> 'amount') = 'number' and (k ->> 'amount') ~ '^\d{1,10}$'))
        and not (k ? 'percent' and k ? 'amount') and (n < jsonb_array_length(p) or not (k ? 'percent' or k ? 'amount'))
        and (k ->> 'when' = 'start') = (n = 1) and k ->> 'when' in ('start', 'days', 'months', 'date', 'done')
        and (k ->> 'when' not in ('days', 'months') or (jsonb_typeof(k -> 'n') = 'number' and (k ->> 'n') ~ '^[1-9]\d{0,2}$'))
        and (not k ? 'on' or k -> 'on' = 'null' or (k ->> 'on') ~ '^\d{4}-\d\d-\d\d$'), false) end), true) and count(distinct k ->> 'id') = count(*)
      from jsonb_array_elements(p) with ordinality x (k, n)) end;
$$;

-- What each payment comes to. The tax is spread as the total is, and the parts of both add up to the cent.
create function public.plan_sums(p_plan jsonb, p_sub bigint, p_total bigint) returns table (part int, amount bigint, subtotal bigint) language sql immutable set search_path = '' as $$
  with p as (select n::int part, case when k ? 'percent' then (p_total * (k ->> 'percent')::int + 50) / 100 when k ? 'amount' then (k ->> 'amount')::bigint end fixed from jsonb_array_elements(p_plan) with ordinality x (k, n)),
    r as (select p_total - coalesce(sum(p.fixed), 0)::bigint rest, count(*) filter (where p.fixed is null) k, max(p.part) last_ from p),
    a as (select p.part, coalesce(p.fixed, case when p.part = r.last_ then r.rest - (2 * r.rest + r.k) / (2 * r.k) * (r.k - 1) else (2 * r.rest + r.k) / (2 * r.k) end) amount from p, r),
    c as (select a.part, a.amount, sum(a.amount) over (order by a.part) run from a),
    s as (select c.part, c.amount, case when p_total = 0 then 0 else div(2 * p_sub * c.run + p_total, 2 * p_total) end run from c)
  select s.part, s.amount, (s.run - lag(s.run, 1, 0) over (order by s.part))::bigint from s;
$$;
-- A list in words: "a, b and c".
create function public.and_list(p text[]) returns text language sql immutable set search_path = '' as $$
  select case when cardinality(p) < 2 then p[1] else array_to_string(p[:cardinality(p) - 1], ', ') || ' and ' || p[cardinality(p)] end;
$$;

-- The columns ------------------------------------------------------------------------------------------------------------

alter table public.sales add column plan jsonb not null default '[]' check (public.plan_ok(plan));
update public.sales set plan = jsonb_build_array(jsonb_build_object('id', 'p1', 'name', 'Deposit', 'percent', percent, 'when', 'start'),
    jsonb_strip_nulls(jsonb_build_object('id', 'p2', 'name', 'Balance', 'when', balance, 'on', balance_on, 'done_at', completed_at))) where pay = 'deposit';
alter table public.sales drop column pay, drop column percent, drop column balance, drop column balance_on, add constraint sales_repeat_full check (repeat is null or plan = '[]');
grant select (plan), insert (plan), update (plan) on public.sales to authenticated;
grant execute on function public.plan_ok(jsonb) to authenticated, service_role;

alter table public.invoices drop constraint invoices_part_check, add constraint invoices_part_check check (part between 1 and 12),
  -- Charged before its day, because the client paid the rest at once.
  add column early boolean not null default false,
  drop constraint invoices_number_key;
create unique index invoices_number_key on public.invoices (workspace_id, number, part) where status <> 'void';
drop index public.invoices_balance;
create unique index invoices_part on public.invoices (sale_id, part) where period_to is null and status <> 'void';
alter table public.sale_tries add column early boolean not null default false;

alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in ('quote', 'quote_reminder', 'quote_unpaid', 'quote_paid', 'quote_failed', 'quote_copy', 'quote_ready', 'receipt', 'processing', 'card_failed', 'price_change', 'price_lower', 'amount_notice',
  'agreement', 'agreement_reminder', 'agreement_copy', 'team_agreement', 'team_refused',
  'invoice', 'invoice_reminder', 'invoice_failed', 'invoice_soon', 'invoice_moved', 'team_invoice', 'team_invoice_failed',
  'meeting_booked', 'meeting_moved', 'meeting_cancelled', 'meeting_reminder', 'invite',
  'team_paid', 'team_declined', 'team_card', 'team_failed', 'team_dispute', 'team_booked', 'team_moved', 'team_cancelled', 'account_confirm', 'account_password',
  'form_request', 'form_reminder', 'form_thanks', 'team_form'));

-- Sums and words -------------------------------------------------------------------------------------------------------

-- Every payment has the first one's number.
select public.patch_function('public.number_invoice()', 'when new.part = 2 then', 'when new.part > 1 then');

-- The payments of a plan. One is still to come until it's due, and again when the bank takes back what was paid early.
create function public.sale_parts(s public.sales) returns table (part int, name text, amount bigint, subtotal bigint, kind text, on_ date, to_come boolean) language sql stable security definer set search_path = '' as $$
  select p.part, k ->> 'name', p.amount, p.subtotal, k ->> 'when', (k ->> 'on')::date, s.stopped_at is null and not exists (select 1 from public.invoices i where i.sale_id = s.id and i.part = p.part and i.status <> 'void')
    from public.plan_sums(s.plan, public.lines_sum(s.lines), (public.quote_totals(s.lines, s.tax_bp) ->> 'once')::bigint) p, lateral (select s.plan -> (p.part - 1) k) x;
$$;

create or replace function public.sale_charge(s public.sales, p_part int) returns jsonb language sql stable set search_path = '' as $$
  select case when s.plan = '[]' then jsonb_build_object('lines', s.lines, 'subtotal', a.sub, 'amount', a.total)
    else (select jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('id', 'part', 'name', (k ->> 'name') || coalesce(' (' || (k ->> 'percent') || '%)', ''), 'qty', 1, 'every', 'once', 'optional', false, 'picked', false, 'price', p.subtotal,
          'description', (select string_agg(l ->> 'name', ', ' order by n) from jsonb_array_elements(s.lines) with ordinality x (l, n)) || '. Payment ' || p_part || ' of ' || jsonb_array_length(s.plan) || '. Invoice total: ' || public.money_words(a.total, s.currency))),
        'subtotal', p.subtotal, 'amount', p.amount)
      from public.plan_sums(s.plan, a.sub, a.total) p, lateral (select s.plan -> (p.part - 1) k) x where p.part = p_part) end
  from (select public.lines_sum(s.lines) sub, (public.quote_totals(s.lines, s.tax_bp) ->> 'once')::bigint total) a;
$$;

create or replace function public.sale_more(s public.sales) returns boolean language sql stable security definer set search_path = '' as $$
  select s.status = 'sent' and s.stopped_at is null and (s.repeat is not null or exists (select 1 from public.sale_parts(s) p where p.to_come));
$$;

-- The next day something is charged by itself.
create function public.sale_ahead(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update public.sales s set next_on = (select min(p.on_) from public.sale_parts(s) p where p.to_come and p.kind = 'date') where s.id = p_id and s.plan <> '[]';
$$;

-- When repeats go on: the day that's planned, or a period after a first payment made today.
create function public.sale_first(s public.sales) returns date language sql stable security definer set search_path = '' as $$
  select coalesce(s.next_on, (select public.sale_step(t, extract(day from t)::int, s.repeat) from public.agency_today(s.workspace_id) t));
$$;

-- The sentence they agree to. With `p_early` they pay everything now, and nothing is charged after it.
create function public.sale_words(s public.sales, p_way text, p_due bigint, p_early boolean) returns text language sql stable security definer set search_path = '' as $$
  select 'I authorize ' || (select w.name from public.workspaces w where w.id = s.workspace_id) || ' to ' || public.pay_verb(p_way, false, null, null) || ' ' || public.and_list(array(
    select x.words from (
      select 0 n, 0 part, public.money_words(p_due, s.currency) || ' today' words where p_due > 0
      union all
      select 1, 0, public.money_words((public.sale_charge(s, 1) ->> 'amount')::bigint, s.currency) || case s.repeat when 'month' then ' every month' when 'quarter' then ' every three months' else ' every year' end
          || ' from ' || to_char(public.sale_first(s), 'FMMonth FMDD, YYYY') || ' until cancelled' where s.repeat is not null and public.sale_more(s)
      union all
      select 1, p.part, public.money_words(p.amount, s.currency) || case when p.kind = 'date' then ' on ' || to_char(p.on_, 'FMMonth FMDD, YYYY') when d.n = 1 then ' when the work is complete' else ' for “' || p.name || '” when that work is complete' end
        from public.sale_parts(s) p, (select count(*) n from jsonb_array_elements(s.plan) k where k ->> 'when' = 'done') d where not p_early and p.to_come and s.status = 'sent') x order by x.n, x.part)) || '.';
$$;
create or replace function public.sale_terms(s public.sales) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('due', due, 'keep', more, 'ready', coalesce((select a.charges_enabled from public.stripe_accounts a where a.workspace_id = s.workspace_id), false),
    'started', exists (select 1 from public.sale_tries t where t.sale_id = s.id and t.state = 'open'),
    'last', (select t.way from public.sale_tries t where t.sale_id = s.id and t.how = 'page' order by t.created_at desc limit 1),
    'later', case when more and s.repeat is not null then jsonb_build_object('amount', (public.sale_charge(s, 1) ->> 'amount')::bigint, 'on', public.sale_first(s), 'every', s.repeat) end,
    'plan', coalesce(c.list, '[]'),
    'ways', (select jsonb_agg(jsonb_build_object('way', u.way, 'kind', u.way, 'statement', public.sale_words(s, u.way, due, false)) order by u.n) from unnest(public.pay_ways(s.workspace_id, s.currency)) with ordinality u (way, n)),
    'early', case when c.list is not null then jsonb_build_object('due', due + c.amount,
      'ways', (select jsonb_agg(jsonb_build_object('way', u.way, 'kind', u.way, 'statement', public.sale_words(s, u.way, due + c.amount, true)) order by u.n) from unnest(public.pay_ways(s.workspace_id, s.currency)) with ordinality u (way, n))) end)
  from (select coalesce((select sum(d.amount) from public.sale_due(s.id) d), 0)::bigint due, public.sale_more(s) more) x,
    lateral (select jsonb_agg(jsonb_build_object('part', p.part, 'name', p.name, 'amount', p.amount, 'on', p.on_) order by p.part) list, sum(p.amount)::bigint amount from public.sale_parts(s) p where p.to_come and s.status = 'sent') c;
$$;

select public.patch_function('public.sale_open(text)', $a$'pay', s.pay, 'percent', s.percent, 'balance', s.balance, 'balance_on', s.balance_on,$a$, $b$'plan', s.plan,$b$);

-- The team's side --------------------------------------------------------------------------------------------------------

create or replace function public.sale_send(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales; today date; i public.invoices; total bigint;
begin
  select * into s from public.sales x where x.id = p_id for update;
  if s.id is null or not public.is_member(s.workspace_id) then raise exception 'Invoice not found'; end if;
  if s.status <> 'draft' then raise exception 'This invoice has already been sent'; end if;
  today := public.agency_today(s.workspace_id);
  if not exists (select 1 from public.contacts c where c.id = s.contact_id and c.company_id = s.company_id and c.email is not null) then raise exception 'Recipient with an email address required'; end if;
  if s.lines = '[]' or exists (select 1 from jsonb_array_elements(s.lines) l where btrim(l ->> 'name') = '') then raise exception 'Service name required'; end if;
  if exists (select 1 from jsonb_array_elements(s.lines) l where l ->> 'every' <> 'once' or (l ->> 'optional')::boolean) then raise exception 'Invalid service'; end if;
  total := (public.quote_totals(s.lines, s.tax_bp) ->> 'once')::bigint;
  if total = 0 then raise exception 'At least one service with a price required'; end if;
  if total > 99999999 then raise exception 'Total above the card payment limit'; end if;
  if total < 50 then raise exception 'Payment below the card payment minimum'; end if;
  perform public.plan_check(s.plan, total);
  -- From here on every payment has its day, or waits for the work.
  s.plan := public.plan_days(s.plan, today + s.due_days);
  if exists (select 1 from jsonb_array_elements(s.plan) k where k ->> 'when' = 'date' and (k ->> 'on')::date <= today + s.due_days) then raise exception 'Payment dates after the first payment required'; end if;
  if not exists (select 1 from public.stripe_accounts a where a.workspace_id = s.workspace_id and a.charges_enabled) then raise exception 'Stripe connection required'; end if;
  update public.sales set plan = s.plan where id = s.id;
  i := public.sale_invoice(s, 1, today + s.due_days, null);
  update public.sales set status = 'sent', number = i.number, sent_at = now() where id = s.id;
  perform public.sale_ahead(s.id);
  perform public.sale_mail(s.id, 'invoice', 'sale:' || s.id, jsonb_build_object('invoice', i.id));
end $$;
-- What a plan needs before a client can agree to it.
create function public.plan_check(p_plan jsonb, p_total bigint) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_plan = '[]' then return; end if;
  if exists (select 1 from jsonb_array_elements(p_plan) k where btrim(k ->> 'name') = '') then raise exception 'Payment name required'; end if;
  if exists (select 1 from jsonb_array_elements(p_plan) k where k ->> 'when' = 'date' and k ->> 'on' is null) then raise exception 'Payment date required'; end if;
  if exists (select 1 from public.plan_sums(p_plan, p_total, p_total) x where x.part = jsonb_array_length(p_plan) and x.amount <= 0) then raise exception 'Payments above the total'; end if;
  if exists (select 1 from public.plan_sums(p_plan, p_total, p_total) x where x.amount < 50) then raise exception 'Payment below the card payment minimum'; end if;
end $$;
-- The same day some months later, or the last day of a shorter month.
create function public.months_on(p_day date, p_n int) returns date language sql immutable set search_path = '' as $$
  select (p_day + make_interval(months => p_n))::date;
$$;
-- The same plan with real days in it, counted from the day of the first payment.
create function public.plan_days(p_plan jsonb, p_first date) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case k ->> 'when' when 'start' then k || jsonb_build_object('on', p_first) when 'done' then k - 'on' when 'date' then k
      else (k - 'n') || jsonb_build_object('when', 'date', 'on', case k ->> 'when' when 'days' then p_first + (k ->> 'n')::int else public.months_on(p_first, (k ->> 'n')::int) end) end order by n), '[]') from jsonb_array_elements(p_plan) with ordinality x (k, n);
$$;

-- The work of one payment is complete. The server charges it right after this.
drop function public.sale_complete(uuid);
create function public.sale_complete(p_id uuid, p_part int) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id); i public.invoices;
begin
  if not exists (select 1 from public.sale_parts(s) p where p.part = p_part and p.kind = 'done' and p.to_come) then raise exception 'This payment has already been charged or cancelled'; end if;
  i := public.sale_invoice(s, p_part, public.agency_today(s.workspace_id), null);
  update public.sales set completed_at = now(), plan = jsonb_set(plan, array[(p_part - 1)::text, 'done_at'], to_jsonb(now())) where id = s.id;
  perform public.sale_ask(s, i);
end $$;

-- Later, never sooner: sooner isn't what the client agreed to. They're told by email.
create function public.sale_move(p_id uuid, p_part int, p_on date) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id); was date;
begin
  select p.on_ into was from public.sale_parts(s) p where p.part = p_part and p.kind = 'date' and p.to_come;
  if was is null then raise exception 'This payment has already been charged or cancelled'; end if;
  if p_on is null or p_on <= was then raise exception 'Date after % required', to_char(was, 'FMMonth FMDD, YYYY'); end if;
  if p_on > was + 730 then raise exception 'Date within two years required'; end if;
  update public.sales set plan = jsonb_set(plan, array[(p_part - 1)::text, 'on'], to_jsonb(p_on)) where id = s.id;
  perform public.sale_ahead(s.id);
  perform public.sale_mail(s.id, 'invoice_moved', 'sale-moved:' || s.id || ':' || p_part || ':' || p_on, jsonb_build_object('part', p_part, 'was', was));
end $$;

create or replace function public.sale_cancel(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id); any_paid boolean; more boolean := public.sale_more(s); voided boolean;
begin
  if exists (select 1 from public.invoices i where i.sale_id = s.id and i.status = 'processing') then raise exception 'A bank payment is processing'; end if;
  any_paid := exists (select 1 from public.invoices i where i.sale_id = s.id and i.status = 'paid');
  update public.invoices set status = 'void' where sale_id = s.id and status = 'due';
  voided := found;
  if not voided and not (s.repeat is null and more) then raise exception 'Nothing is due'; end if;
  update public.sales set status = case when any_paid then 'sent' else 'void' end, stopped_at = case when any_paid and repeat is not null then stopped_at else coalesce(stopped_at, now()) end,
    next_on = case when any_paid and repeat is not null then next_on end, failed_on = null, retry_on = null, failure = case when needs_card then failure end where id = s.id;
end $$;

-- The client's side -------------------------------------------------------------------------------------------------------

drop function public.sale_new(public.sales, text, text, text, date, text, text, text);
create function public.sale_new(s public.sales, p_account text, p_how text, p_way text, p_day date, p_statement text, p_ip text, p_browser text, p_early boolean) returns public.sale_tries language plpgsql security definer set search_path = '' as $$
declare t public.sale_tries;
begin
  insert into public.sale_tries (sale_id, account_id, how, way, keep, early, amount, currency, day, statement, ip, browser)
    values (s.id, p_account, p_how, p_way, not p_early and public.sale_more(s), p_early, (select coalesce(sum(d.amount), 0) from public.sale_due(s.id) d) + case when p_early then (select coalesce(sum(p.amount), 0) from public.sale_parts(s) p where p.to_come) else 0 end,
      s.currency, p_day, p_statement, left(p_ip, 200), left(p_browser, 400)) returning * into t;
  update public.invoices i set sale_try = t.id from public.sale_due(s.id) d where i.id = d.id;
  return t;
end $$;
select public.patch_function('public.sale_next(timestamptz, uuid)', 'null, null, null);', 'null, null, null, false);');

drop function public.sale_start(text, text, text, text, text);
create function public.sale_start(p_token text, p_statement text, p_way text, p_ip text, p_browser text, p_early boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sales; t public.sale_tries; terms jsonb; words text;
begin
  select * into s from public.sales x where x.token = p_token and x.status <> 'draft' for update;
  if s.id is null then raise exception 'Invalid link'; end if;
  if s.status = 'void' then raise exception 'Invoice cancelled'; end if;
  terms := public.sale_terms(s);
  if p_early then
    if terms -> 'early' = 'null' then raise exception 'The payment terms have changed. Please review them again.'; end if;
    terms := terms || (terms -> 'early');
  end if;
  select w ->> 'statement' into words from jsonb_array_elements(terms -> 'ways') w where w ->> 'way' = p_way;
  select * into t from public.sale_tries x where x.sale_id = s.id and x.state = 'open';
  if t.how = 'saved' then return '{"state": "busy"}'; end if;
  if t.id is not null and t.statement is distinct from words then return public.sale_wire(t) || '{"state": "stale"}'; end if;
  if (terms ->> 'due')::bigint = 0 and (not (terms ->> 'keep')::boolean or s.method is null) then raise exception 'Nothing is due'; end if;
  if not (terms ->> 'ready')::boolean then raise exception 'Online payment unavailable'; end if;
  if words is distinct from p_statement then raise exception 'The payment terms have changed. Please review them again.'; end if;
  if t.id is null then t := public.sale_new(s, (select a.account_id from public.stripe_accounts a where a.workspace_id = s.workspace_id), 'page', p_way, public.agency_today(s.workspace_id), p_statement, p_ip, p_browser, p_early); end if;
  return public.sale_wire(t);
end $$;

-- Paid early: the payments that were still to come exist from now on, and they're paid. One that came due while the client was
-- on the payment page is among them.
select public.patch_function('public.sale_settle(uuid, text, jsonb)', $a$  update public.invoices set status = case when waits then 'processing' else 'paid' end, method$a$, $b$  if t.early and t.state <> 'processing' then
    insert into public.invoices (workspace_id, company_id, client, sale_id, part, status, due_on, lines, subtotal, tax, amount, currency, early)
      select s.workspace_id, s.company_id, '', s.id, p.part, 'due', coalesce(p.on_, public.agency_today(s.workspace_id)), public.sale_charge(s, p.part) -> 'lines', p.subtotal, p.amount - p.subtotal, p.amount, s.currency, true from public.sale_parts(s) p where p.to_come order by p.part;
    update public.invoices set sale_try = t.id where sale_id = s.id and status = 'due';
    perform public.sale_ahead(s.id);
  end if;
  update public.invoices set status = case when waits then 'processing' else 'paid' end, method$b$);

-- The bank took back what was paid early, so those payments are to come again, on the days they were planned for.
select public.patch_function('public.sale_bank_end(uuid, text, text, boolean)', $a$update public.invoices set status = 'due', method = null,$a$, $b$update public.invoices set status = case when early then 'void' else 'due' end, method = null,$b$);
select public.patch_function('public.sale_bank_end(uuid, text, text, boolean)', $a$  update public.sale_tries set state = 'failed',$a$, $b$  perform public.sale_ahead(s.id);
  update public.sale_tries set state = 'failed',$b$);

-- What the server's job does ----------------------------------------------------------------------------------------------

create or replace function public.sale_tick(p_now timestamptz default now(), p_limit int default 200) returns int language plpgsql security definer set search_path = '' as $$
declare s public.sales; day date; d date; n date; i public.invoices; p record; done int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('sale_tick', 0));
  for s in select x.* from public.sales x join public.workspaces w on w.id = x.workspace_id
    where x.status = 'sent' and x.stopped_at is null and x.next_on <= ((p_now at time zone w.timezone) - interval '9 hours')::date and (x.repeat is null or (select count(*) from public.invoices o where o.sale_id = x.id and o.status = 'due') < 2)
    order by x.next_on limit p_limit for update of x
  loop
    day := public.billing_day(s.workspace_id, p_now);
    if s.repeat is null then
      for p in select * from public.sale_parts(s) x where x.to_come and x.kind = 'date' and x.on_ <= day order by x.on_, x.part loop i := public.sale_invoice(s, p.part, p.on_, null); end loop;
      perform public.sale_ahead(s.id);
    else
      d := s.next_on;
      loop
        n := public.sale_step(d, s.anchor, s.repeat);
        exit when n > day;
        d := n;
      end loop;
      i := public.sale_invoice(s, 1, d, n - 1);
      update public.sales set next_on = n where id = s.id;
    end if;
    -- What's new joins what's due, and the tries start again.
    update public.sales set failed_on = day, retry_on = day where id = s.id and failed_on is not null and not needs_card;
    if i.id is not null then perform public.sale_ask(s, i); end if;
    done := done + 1;
  end loop;
  return done;
end $$;

-- Three days before a payment with a date, in the agency's working hours. Not when they agreed to it less than a day before that.
create function public.sale_soon_tick(p_now timestamptz default now()) returns void language sql security definer set search_path = '' as $$
  select public.sale_mail(s.id, 'invoice_soon', 'sale-soon:' || s.id || ':' || p.part || ':' || p.on_, jsonb_build_object('part', p.part), p_now)
    from public.sales s join public.workspaces w on w.id = s.workspace_id cross join lateral (select p_now at time zone w.timezone t) l cross join lateral public.sale_parts(s) p
    where s.status = 'sent' and s.repeat is null and s.next_on between l.t::date + 1 and l.t::date + 3 and p.to_come and p.kind = 'date' and p.on_ between l.t::date + 1 and l.t::date + 3
      and (s.sent_at at time zone w.timezone)::date < p.on_ - 3 and l.t::time between '09:00' and '17:59';
$$;

-- What's coming -----------------------------------------------------------------------------------------------------------

create or replace function public.scheduled(p_ws uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.row_ order by x.day nulls last, x.name, x.part), '[]') from (
    select b.next_on as day, c.name, 0 part, jsonb_build_object('id', c.id, 'what', 'monthly', 'company', c.id, 'name', c.name, 'day', b.next_on, 'amount', b.monthly, 'currency', b.currency, 'last', b.ending,
        'card', (select jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4) from public.cards k where k.company_id = b.company_id and not b.needs_card)) row_
      from public.billing b join public.companies c on c.id = b.company_id where b.workspace_id = p_ws and public.is_member(p_ws) and b.status = 'active'
    union all
    select r.day, c.name, r.part, jsonb_build_object('id', s.id || coalesce(':' || r.part, ''), 'what', coalesce(s.repeat, 'plan'), 'company', c.id, 'name', c.name, 'sale', s.id, 'number', s.number, 'day', r.day, 'currency', s.currency, 'amount', r.amount,
        'part', r.part, 'of', nullif(jsonb_array_length(s.plan), 0), 'payment', r.name, 'card', case when public.sale_card(s) then jsonb_build_object('kind', s.kind, 'brand', s.brand, 'last4', s.last4) end)
      from public.sales s join public.companies c on c.id = s.company_id cross join lateral (
        select s.next_on as day, null::int part, null::text name, (public.sale_charge(s, 1) ->> 'amount')::bigint amount where s.repeat is not null and s.next_on is not null
        union all select p.on_, p.part, p.name, p.amount from public.sale_parts(s) p where p.to_come) r
      where s.workspace_id = p_ws and public.is_member(p_ws) and s.status = 'sent' and s.stopped_at is null
    order by 1 nulls last, 2, 3 limit 1000) x;
$$;

create or replace function public.ask_upcoming(p_ws uuid, p_days int) returns jsonb language sql stable security definer set search_path = '' as $$
  with rows_ as (
    select b.company_id, c.name client_name, b.next_on, b.monthly amount, b.currency, b.ending, 'monthly services' what, null::int number from public.billing b join public.companies c on c.id = b.company_id where b.workspace_id = p_ws and b.status = 'active' and b.next_on <= public.agency_today(p_ws) + p_days
    union all
    select s.company_id, c.name, r.day, r.amount, s.currency, r.last_, r.what, s.number
      from public.sales s join public.companies c on c.id = s.company_id cross join lateral (
        select s.next_on as day, (public.sale_charge(s, 1) ->> 'amount')::bigint amount, false last_, case s.repeat when 'month' then 'monthly invoice' when 'quarter' then 'quarterly invoice' else 'yearly invoice' end what where s.repeat is not null
        union all select p.on_, p.amount, p.part = jsonb_array_length(s.plan), p.name || ', payment ' || p.part || ' of ' || jsonb_array_length(s.plan) from public.sale_parts(s) p where p.to_come) r
      where s.workspace_id = p_ws and s.status = 'sent' and s.stopped_at is null and r.day <= public.agency_today(p_ws) + p_days)
  select jsonb_build_object('until', public.agency_today(p_ws) + p_days,
    'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients)) from (select r.currency, sum(r.amount)::bigint amount, count(distinct r.company_id) clients from rows_ r group by r.currency order by 2 desc) x), '[]'),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('client', x.client_name, 'client_id', x.company_id, 'on', x.next_on, 'amount', public.major(x.amount, x.currency), 'currency', x.currency, 'last_one', x.ending, 'for', x.what, 'invoice', x.number) order by x.next_on, x.client_name) from (select * from rows_ order by next_on, client_name limit 100) x), '[]'));
$$;

revoke execute on function public.plan_ok(jsonb), public.plan_sums(jsonb, bigint, bigint), public.and_list(text[]), public.plan_check(jsonb, bigint), public.plan_days(jsonb, date), public.months_on(date, int), public.sale_parts(public.sales), public.sale_ahead(uuid), public.sale_first(public.sales),
  public.sale_words(public.sales, text, bigint, boolean), public.sale_complete(uuid, int), public.sale_move(uuid, int, date), public.sale_new(public.sales, text, text, text, date, text, text, text, boolean), public.sale_start(text, text, text, text, text, boolean), public.sale_soon_tick(timestamptz) from public, anon, authenticated;
grant execute on function public.plan_ok(jsonb) to authenticated, service_role;
grant execute on function public.sale_complete(uuid, int), public.sale_move(uuid, int, date) to authenticated;
grant execute on function public.sale_start(text, text, text, text, text, boolean), public.sale_soon_tick(timestamptz) to service_role;
drop function public.patch_function(regprocedure, text, text);
