-- Billing that one odd client can't stop, and money that is never taken twice (docs/logic.md, sections 3, 5 to 7, 10, 16 and 23).

-- Each pair is what a function holds once, and what comes in its place.
create function public.patch_function(p_name regprocedure, variadic p text[]) returns void language plpgsql set search_path = '' as $$
declare now_ text := pg_get_functiondef(p_name);
begin
  for i in 1 .. cardinality(p) by 2 loop
    if length(now_) - length(replace(now_, p[i], '')) <> length(p[i]) then raise exception '% does not hold this once: %', p_name, p[i]; end if;
    now_ := replace(now_, p[i], p[i + 1]);
  end loop;
  execute now_;
end $$;

-- After a backup was put back ----------------------------------------------------------------------------------------------

-- A row here keeps the server from charging and emailing. deploy/backup.sh writes it into a backup before that goes live,
-- because what was charged and sent since the backup isn't in it. A person takes it away with `./backup.sh resume`.
create table if not exists ops.hold (one boolean primary key default true check (one), since timestamptz not null default now());
create function public.on_hold() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from ops.hold) $$;

-- One client's trouble stays theirs -----------------------------------------------------------------------------------------

-- What went wrong when their invoice was made or charged, in the database's own words, and when. The job leaves them alone
-- for an hour and then tries again. Home and /api/version show it for as long as it keeps happening.
alter table public.billing add column problem text, add column problem_at timestamptz;
alter table public.sales add column problem text, add column problem_at timestamptz;
create function public.trouble_rests(p_at timestamptz) returns boolean language sql stable set search_path = '' as $$ select coalesce(p_at > now() - interval '1 hour', false) $$;
create function public.billing_trouble(p_company uuid, p_problem text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_problem is not null then raise warning 'Billing of client %: %', p_company, p_problem; end if;
  update public.billing set problem = left(p_problem, 300), problem_at = case when p_problem is not null then clock_timestamp() end where company_id = p_company and (p_problem is not null or problem is not null);
end $$;
create function public.sale_trouble(p_sale uuid, p_problem text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_problem is not null then raise warning 'Invoice %: %', p_sale, p_problem; end if;
  update public.sales set problem = left(p_problem, 300), problem_at = case when p_problem is not null then clock_timestamp() end where id = p_sale and (p_problem is not null or problem is not null);
end $$;
-- The same from the server, for a try that couldn't be settled.
create function public.try_trouble(p_door text, p_id uuid, p_problem text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_door = 'sale' then perform public.sale_trouble((select t.sale_id from public.sale_tries t where t.id = p_id), p_problem);
  else perform public.billing_trouble((select c.company_id from public.collections c where c.id = p_id), p_problem); end if;
end $$;

-- One that failed counts as handled, so the caller's "until nothing is left" ends. Two runs in each other's way is no
-- trouble of the client's: the next run simply takes them again.
create or replace function public.billing_tick(p_now timestamptz default now(), p_limit int default 200) returns int language plpgsql security definer set search_path = '' as $$
declare b public.billing; n int := 0;
begin
  if public.on_hold() then return 0; end if;
  -- One at a time. Two runs making invoices for the same agencies in another order would each wait for the other's numbers.
  perform pg_advisory_xact_lock(hashtextextended('billing_tick', 0));
  for b in select x.* from public.billing x join public.workspaces w on w.id = x.workspace_id
    where x.status = 'active' and not public.trouble_rests(x.problem_at) and x.next_on <= ((p_now at time zone w.timezone) - interval '9 hours')::date order by x.next_on limit p_limit for update of x skip locked
  loop
    begin
      perform public.billing_invoice(b, public.billing_day(b.workspace_id, p_now));
      perform public.billing_trouble(b.company_id, null);
      n := n + 1;
    exception when deadlock_detected or serialization_failure or lock_not_available then null;
      when others then
        perform public.billing_trouble(b.company_id, sqlerrm);
        n := n + 1;
    end;
  end loop;
  return n + public.usage_tick(p_now, p_limit);
end $$;

-- An amount that was announced for a day, or approved after that day's invoice was made, has an invoice of its own. It isn't
-- the month's, so both can have the same date.
alter table public.invoices add column extra boolean not null default false;
drop index public.invoices_month;
create unique index invoices_month on public.invoices (company_id, due_on) where quote_id is null and sale_id is null and not extra;

create or replace function public.usage_tick(p_now timestamptz, p_limit int) returns int language plpgsql security definer set search_path = '' as $$
declare r record; b public.billing; inv uuid; n int := 0;
begin
  for r in select distinct u.company_id, y.day from public.usages u join public.billing x on x.company_id = u.company_id cross join lateral (select public.billing_day(u.workspace_id, p_now) as day) y
      where u.state = 'told' and u.charge_on <= y.day and x.status <> 'paused' and not public.trouble_rests(x.problem_at) and not (x.status = 'active' and x.next_on <= y.day) limit p_limit loop
    select * into b from public.billing x where x.company_id = r.company_id for update skip locked;
    if b.company_id is null then continue; end if;
    begin
      insert into public.invoices (workspace_id, company_id, client, status, due_on, lines, subtotal, tax, amount, currency, extra)
        select b.workspace_id, b.company_id, '', 'open', r.day, jsonb_agg(public.usage_line(u) order by u.from_on, u.name), sum(u.extra), sum(public.usage_total(u)) - sum(u.extra), sum(public.usage_total(u)), b.currency, true
          from public.usages u where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= r.day having count(*) > 0 returning id into inv;
      if inv is null then continue; end if;
      update public.usages u set state = 'charged', charged_id = inv where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= r.day;
      perform public.billing_trouble(b.company_id, null);
      n := n + 1;
    exception when deadlock_detected or serialization_failure or lock_not_available then null;
      when others then
        perform public.billing_trouble(b.company_id, sqlerrm);
        n := n + 1;
    end;
  end loop;
  return n;
end $$;

select public.patch_function('public.sale_tick(timestamptz, int)', $a$begin
  perform pg_advisory_xact_lock($a$, $b$begin
  if public.on_hold() then return 0; end if;
  perform pg_advisory_xact_lock($b$,
  $a$x.stopped_at is null and x.next_on <=$a$, $b$x.stopped_at is null and not public.trouble_rests(x.problem_at) and x.next_on <=$b$,
  $a$  loop
    day := $a$, $b$  loop begin
    i := null;
    day := $b$,
  $a$    done := done + 1;
$a$, $b$    perform public.sale_trouble(s.id, null);
    done := done + 1;
  exception when deadlock_detected or serialization_failure or lock_not_available then null;
    when others then
      perform public.sale_trouble(s.id, sqlerrm);
      done := done + 1;
  end;
$b$);

-- The emails that look ahead, and the news for other apps: one client that can't be worked out doesn't keep the others waiting.
do $$
declare f text;
begin
  foreach f in array array['public.increase_tick(timestamptz)', 'public.year_tick(timestamptz)'] loop
    perform public.patch_function(f::regprocedure, e' loop\n    select * into p from public.mail_payer(r.company_id);', e' loop begin\n    select * into p from public.mail_payer(r.company_id);',
      e'\n  end loop;', e'\n  exception when others then raise warning ''% for client %: %'', ''' || split_part(split_part(f, '.', 2), '(', 1) || e''', r.company_id, sqlerrm;\n  end; end loop;');
  end loop;
  perform public.patch_function('public.week_tick(timestamptz)', e' loop\n    select jsonb_build_object(', e' loop begin\n    select jsonb_build_object(',
    e'\n    end loop;\n  end loop;', e'\n    end loop;\n  exception when others then raise warning ''The week of agency %: %'', w.id, sqlerrm;\n  end; end loop;');
  perform public.patch_function('public.events_tick(timestamptz)', e' loop\n    perform public.event_put(', e' loop begin\n    perform public.event_put(',
    e'\n  end loop;', e'\n  exception when others then raise warning ''The agreement of client %: %'', r.company_id, sqlerrm;\n  end; end loop;');
end $$;

-- A month with nothing to pay, such as a free service beside a yearly one, moves the day on without an invoice. And a day
-- that already has its invoice is never charged again, whatever set the date back.
select public.patch_function('public.billing_invoice(public.billing, date)', $a$    last_one := b.ending;
$a$, $b$    last_one := b.ending;
    if exists (select 1 from public.invoices i where i.company_id = b.company_id and i.due_on = d and i.quote_id is null and i.sale_id is null and not i.extra) then
      d := n;
      b.next_on := n;
      update public.billing set next_on = n where company_id = b.company_id;
      continue;
    end if;
$b$);
select public.patch_function('public.billing_invoice(public.billing, date)', $a$if now_ = '[]' and more = '[]' then d := next_; continue; end if;$a$, $b$if charge + more_total = 0 then d := next_; continue; end if;$b$);

-- A day with nothing to pay isn't a payment to look forward to.
select public.patch_function('public.scheduled(uuid)', $a$b.status = 'active'
    union all
    select (g ->> 'on')::date$a$, $b$b.status = 'active' and public.billing_ahead(b.company_id, b.next_on) > 0
    union all
    select (g ->> 'on')::date$b$);

-- What was agreed on the payment page ---------------------------------------------------------------------------------------

-- The day it was agreed, in the agency's time zone. A page opened on the 31st and paid on the 1st is still the 31st's: the
-- statement they agreed to names the dates.
alter table public.pay_attempts add column day date;
create function public.attempt_day(a public.pay_attempts) returns date language sql stable security definer set search_path = '' as $$
  select coalesce(a.day, (a.created_at at time zone (select w.timezone from public.workspaces w where w.id = a.workspace_id))::date);
$$;
select public.patch_function('public.pay_attempt(public.quotes, jsonb, boolean, text, text)', $a$ip, browser, plan)$a$, $b$ip, browser, plan, day)$b$);
select public.patch_function('public.pay_attempt(public.quotes, jsonb, boolean, text, text)', $a$public.agency_today(q.workspace_id)) end) returning$a$, $b$public.agency_today(q.workspace_id)) end, public.agency_today(q.workspace_id)) returning$b$);

-- The day new work joins billing that runs. They agreed to one on the page. When that day has been charged in the meantime,
-- it joins the next payment that hasn't. Agreed as a first purchase while another one started billing: it waits for the
-- first payment after the days they paid for.
create function public.work_joins(q public.quotes, a public.pay_attempts, b public.billing) returns date language sql stable security definer set search_path = '' as $$
  select case when a.joins and b.status = 'active' and a.first_on between public.attempt_day(a) and b.next_on
      -- Nothing monthly yet: their day comes round in between, and nothing was charged on it.
      and not exists (select 1 from public.billing_parts p where p.company_id = b.company_id and p.ended_on is null and p.lines @> '[{"every": "month"}]')
      and not exists (select 1 from public.invoices i where i.company_id = b.company_id and i.due_on >= a.first_on and i.quote_id is null and i.sale_id is null and not i.extra) then a.first_on
    else greatest(public.joins_on(q, b), case when a.joins then a.first_on else public.billing_from(a.first_on, b.anchor) end) end;
$$;
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)',
  'base date; until date;', 'base date; until date; agreed date := public.attempt_day(a); from_ date := a.first_on; adds boolean := false; later boolean := false;',
  $a$    base := case when swap$a$, $b$    adds := b.company_id is not null and b.status <> 'ended' and not swap;
    if adds then
      from_ := public.work_joins(q, a, b);
      later := from_ > b.next_on;
    end if;
    base := case when swap$b$,
  $a$when a.joins or q.starts <> 'sign' then a.first_on else today end;$a$, $b$when a.joins or q.starts <> 'sign' then from_ else agreed end;$b$,
  -- Billing they agreed to join has ended since. Its day is the one they read.
  $a$worth, case when q.starts = 'first' then 1$a$, $b$worth, case when a.joins and b.company_id is not null then b.anchor when q.starts = 'first' then 1$b$,
  $a$else extract(day from today)::int end, a.first_on, until, base)$a$, $b$else extract(day from agreed)::int end, a.first_on, until, base)$b$,
  $a$set monthly = b.monthly + worth, min_until$a$, $b$set monthly = b.monthly + case when later then 0 else worth end, min_until$b$,
  $a$case when a.joins or q.starts <> 'sign' then public.quote_dues(q, q.lines, case when swap then base else a.first_on end, day_, false) else public.quote_dues(q, q.lines, today, day_, true) end$a$,
    $b$case when a.joins or q.starts <> 'sign' then public.quote_dues(q, q.lines, case when swap then base else from_ end, day_, false) else public.paid_dues(q, agreed, day_) end$b$,
  $a$worth, case when swap then base else a.first_on end, swap, q.yearly_bp$a$, $b$worth, case when swap then base else from_ end, swap or later, q.yearly_bp$b$,
  $a$least(x.next_on, case when swap then base else a.first_on end)$a$, $b$least(x.next_on, case when swap then base else from_ end)$b$);
-- What was paid at signing comes again a period after that day, or on the first payment day after it when billing runs on another day.
create function public.paid_dues(q public.quotes, p_day date, p_anchor int) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(case when l ? 'due' then l || jsonb_build_object('due', public.billing_from((l ->> 'due')::date, p_anchor)) else l end order by n), '[]')
    from jsonb_array_elements(public.quote_dues(q, q.lines, p_day, extract(day from p_day)::int, true)) with ordinality x (l, n);
$$;
select public.patch_function('public.invoice_signed(public.quotes, public.pay_attempts, jsonb)', $a$today date := public.agency_today(q.workspace_id); has_first$a$, $b$today date := case when a.month > 0 and not a.joins and q.starts = 'sign' then public.attempt_day(a) else public.agency_today(q.workspace_id) end; has_first$b$);

select public.patch_function('public.sale_signed(public.quotes, public.pay_attempts, jsonb, public.payments)', $a$public.agency_today(s.workspace_id), c -> 'lines'$a$, $b$public.attempt_day(a), c -> 'lines'$b$);

-- Charging -----------------------------------------------------------------------------------------------------------------

-- While billing is paused an open try is only looked up at Stripe: `look` closes it instead of charging (src/lib/server/billing.ts).
-- When someone presses "Try again", a message from Stripe may hold the row for a moment. That press waits for it, where the
-- job goes on to the next client.
select public.patch_function('public.collect_next(timestamptz, uuid)',
  $a$begin
  select x.* into b$a$, $b$begin
  if public.on_hold() then return null; end if;
  if p_company is not null then perform 1 from public.billing x where x.company_id = p_company for update; end if;
  select x.* into b$b$,
  $a$(p_company is null or x.company_id = p_company)$a$, $b$(p_company is null and not public.trouble_rests(x.problem_at) or x.company_id = p_company)$b$,
  $a$|| '{"again": true}'$a$, $b$|| jsonb_build_object('again', true, 'look', b.status = 'paused')$b$);
select public.patch_function('public.sale_next(timestamptz, uuid)',
  $a$begin
  select x.* into s$a$, $b$begin
  if public.on_hold() then return null; end if;
  if p_sale is not null then perform 1 from public.sales x where x.id = p_sale for update; end if;
  select x.* into s$b$,
  $a$(p_sale is null or x.id = p_sale)$a$, $b$(p_sale is null and not public.trouble_rests(x.problem_at) or x.id = p_sale)$b$);

-- After a restore the database doesn't know what was charged since the backup, but Stripe does. Before a first charge the
-- server gives what it found there for this client, and gets back what isn't written down here.
create function public.intents_unknown(p_account text, p_intents text[]) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(i order by n), '{}') from unnest(p_intents) with ordinality x (i, n) where not exists (select 1 from public.payments y where y.account_id = p_account and y.intent = i);
$$;
-- A payment of theirs we never wrote down, and not for exactly what is charged now. It's written down, and a person decides
-- about what was going to be charged: monthly invoices go on hold, and an invoice of the agency's own isn't charged by itself.
create function public.payment_found(p_door text, p_id uuid, p_account text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare c public.collections; t public.sale_tries; s public.sales; y public.payments;
begin
  if p_door = 'sale' then
    select * into t from public.sale_tries x where x.id = p_id;
    select * into s from public.sales x where x.id = t.sale_id for update;
    if s.id is null then return; end if;
    y := public.payment_put(s.workspace_id, s.company_id, null, null, p_account, p);
    update public.payments set sale_id = s.id where id = y.id and sale_id is null;
    perform public.sale_close(t.id);
    update public.sales set failed_on = t.day, retry_on = null, failure = null, needs_card = true where id = s.id and exists (select 1 from public.invoices i where i.sale_id = s.id and i.status = 'due');
  else
    select * into c from public.collections x where x.id = p_id;
    perform 1 from public.billing b where b.company_id = c.company_id for update;
    if not found then return; end if;
    perform public.payment_put(c.workspace_id, c.company_id, null, null, p_account, p);
    update public.invoices set status = 'held', collection_id = null where collection_id = c.id and status = 'open';
    perform public.collect_close(c.id);
  end if;
end $$;

select public.patch_function('public.pay_start(text, text, text, text, text)', $a$if not (t ->> 'ready')::boolean then$a$, $b$if public.on_hold() or not (t ->> 'ready')::boolean then$b$);
select public.patch_function('public.bill_start(text, text, text, text, text)', $a$if not (t ->> 'ready')::boolean then$a$, $b$if public.on_hold() or not (t ->> 'ready')::boolean then$b$);
select public.patch_function('public.sale_start(text, text, text, text, text, boolean)', $a$if not (terms ->> 'ready')::boolean then$a$, $b$if public.on_hold() or not (terms ->> 'ready')::boolean then$b$);
select public.patch_function('public.mail_next()', $a$x.state = 'waiting' and x.due_at <= now()$a$, $b$x.state = 'waiting' and (x.workspace_id is null or not public.on_hold()) and x.due_at <= now()$b$);
select public.patch_function('public.books_lease(uuid)', $a$b.workspace_id = p_ws and b.active and$a$, $b$b.workspace_id = p_ws and b.active and not public.on_hold() and$b$);
-- A person has looked. Emails that were already in the list at the backup have most likely gone out since, so they don't go again.
create function ops.resume() returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  update public.emails e set state = 'skipped', problem = 'Listed before a backup was put back' from ops.hold h where e.state = 'waiting' and e.workspace_id is not null and e.created_at < h.since;
  get diagnostics n = row_count;
  delete from ops.hold;
  return n;
end $$;
create or replace function public.server_state() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('applied', (select max(m.name) from ops.migrations m), 'backup', (select max(b.at) from ops.backups b), 'backup_away', (select max(b.at) from ops.backups b where b.away), 'held', (select h.since from ops.hold h),
    'troubles', (select count(*) from public.billing b where b.problem_at > now() - interval '1 day') + (select count(*) from public.sales s where s.problem_at > now() - interval '1 day'));
$$;

-- Another Stripe account -----------------------------------------------------------------------------------------------------

-- The account an agency had before they cut the connection at Stripe, so the same one is tried first. Only the server reads it.
create table public.stripe_before (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  account_id text not null,
  country text,
  at timestamptz not null default now()
);
alter table public.stripe_before enable row level security;
revoke all on public.stripe_before from anon, authenticated;
grant all on public.stripe_before to service_role;

-- What clients saved belongs to the Stripe account it was saved on. Once another one can take payments, each of them is asked
-- for a card again, once. The reason is set by itself, after the rest, because the emails about a refused card go by that.
create function public.cards_moved() returns int language plpgsql security definer set search_path = '' as $$
declare b record; s record; p record; n int := 0; words constant text := 'The agency''s payment account changed';
begin
  if public.on_hold() then return 0; end if;
  for b in select x.company_id, x.workspace_id, x.token, a.account_id, x.failed_on, exists (select 1 from public.invoices i where i.company_id = x.company_id and i.status = 'open') owes
      from public.billing x join public.stripe_accounts a on a.workspace_id = x.workspace_id and a.charges_enabled join public.cards k on k.company_id = x.company_id and k.account_id <> a.account_id
      where not x.needs_card and (x.status <> 'ended' or exists (select 1 from public.invoices i where i.company_id = x.company_id and i.status = 'open'))
        and not exists (select 1 from public.collections c where c.company_id = x.company_id and c.state = 'open') for update of x skip locked loop
    update public.billing set needs_card = true, failure = null, retry_on = null, failed_on = case when b.owes then coalesce(b.failed_on, public.agency_today(b.workspace_id)) end where company_id = b.company_id;
    update public.billing set failure = words where company_id = b.company_id;
    select * into p from public.mail_payer(b.company_id);
    perform public.mail_put(b.workspace_id, 'card_failed', 'account:' || b.company_id || ':' || b.account_id, p.email, p.name, public.mail_teammate(b.workspace_id, null), b.company_id, null, null, '{"why": "account", "card": true}');
    n := n + 1;
  end loop;
  for s in select x.id, x.workspace_id, a.account_id, x.failed_on, exists (select 1 from public.invoices i where i.sale_id = x.id and i.status = 'due') owes
      from public.sales x join public.stripe_accounts a on a.workspace_id = x.workspace_id and a.charges_enabled
      where x.status = 'sent' and x.method is not null and not x.needs_card and x.account_id <> a.account_id and (public.sale_more(x) or exists (select 1 from public.invoices i where i.sale_id = x.id and i.status = 'due'))
        and not exists (select 1 from public.sale_tries t where t.sale_id = x.id and t.state = 'open') for update of x skip locked loop
    update public.sales set needs_card = true, failure = null, retry_on = null, failed_on = case when s.owes then coalesce(s.failed_on, public.agency_today(s.workspace_id)) end where id = s.id;
    update public.sales set failure = words where id = s.id;
    perform public.sale_mail(s.id, 'invoice_failed', 'account:' || s.id || ':' || s.account_id, '{"why": "account", "card": true}');
    n := n + 1;
  end loop;
  return n;
end $$;
-- A month that joins while there's no card to charge: nobody would hear about it otherwise.
select public.patch_function('public.billing_invoice(public.billing, date)', $a$    failed_on = case when made and failed_on is not null and not needs_card then p_day else failed_on end,$a$,
  $b$    failed_on = case when made and (failed_on is null) = needs_card then p_day else failed_on end, failure = case when made and needs_card then coalesce(failure, 'New payment method required') else failure end,$b$);

-- The client was deleted in the agency's Stripe account. What was saved went with them, and the next page starts without it.
create function public.try_forget(p_door text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  if p_door = 'sale' then
    update public.sales set customer = null, needs_card = true where id = (select t.sale_id from public.sale_tries t where t.id = p_id) and customer is not null;
    perform public.sale_close(p_id);
    return;
  end if;
  c := case when p_door = 'attempt' then (select q.company_id from public.pay_attempts a join public.quotes q on q.id = a.quote_id where a.id = p_id) else (select x.company_id from public.collections x where x.id = p_id) end;
  delete from public.cards where company_id = c;
  update public.billing set needs_card = true, failure = coalesce(failure, 'New payment method required') where company_id = c and not needs_card;
  if p_door = 'attempt' then perform public.pay_close(p_id, null); else perform public.collect_close(p_id); end if;
end $$;

-- Refunds ------------------------------------------------------------------------------------------------------------------

alter table public.refunds add column claimed_at timestamptz;
-- One whose answer from Stripe never came. The server asks what became of it.
create function public.refund_next() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r uuid;
begin
  if public.on_hold() then return null; end if;
  update public.refunds set claimed_at = now() where id = (select x.id from public.refunds x join public.payments y on y.id = x.payment_id join public.stripe_accounts a on a.workspace_id = x.workspace_id and a.account_id = y.account_id
    where x.state = 'open' and coalesce(x.claimed_at, x.created_at) < now() - interval '10 minutes' order by x.created_at limit 1 for update of x skip locked) returning id into r;
  return case when r is not null then public.refund_wire(r) end;
end $$;

-- When it last gave money back. Refunds from before this have no date.
alter table public.payments add column refunded_at timestamptz;
grant select (refunded_at) on public.payments to authenticated;
create function public.refund_day() returns trigger language plpgsql security definer set search_path = '' as $$ begin new.refunded_at := now(); return new; end $$;
create trigger refunded before update of refunded on public.payments for each row when (new.refunded > old.refunded) execute function public.refund_day();
-- The client hears about every refund, wherever it was made.
create function public.mail_refund() returns trigger language plpgsql security definer set search_path = '' as $$
declare facts jsonb; p record; once_ text := 'refund:' || new.id || ':' || new.refunded;
begin
  facts := jsonb_build_object('amount', new.refunded - old.refunded, 'currency', new.currency, 'paid', new.amount, 'back', new.refunded, 'method', jsonb_build_object('kind', new.kind, 'brand', new.brand, 'last4', new.last4),
    'numbers', (select coalesce(jsonb_agg(distinct i.number), '[]') from public.invoices i where i.payment_id = new.id));
  if new.sale_id is not null then perform public.sale_mail(new.sale_id, 'refund', once_, facts);
  else
    select coalesce(c.email, q.signature ->> 'email') email, coalesce(c.name, q.signature ->> 'name') name into p from public.quotes q left join public.contacts c on c.id = q.contact_id where q.id = new.quote_id;
    if p.email is null then select * into p from public.mail_payer(new.company_id); end if;
    perform public.mail_put(new.workspace_id, 'refund', once_, p.email, p.name, public.mail_teammate(new.workspace_id, null), new.company_id, null, null, facts);
  end if;
  return null;
exception when others then
  raise warning 'Email for the refund of % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger mail_back after update of refunded on public.payments for each row when (new.refunded > old.refunded and new.state = 'paid') execute function public.mail_refund();

create function public.paid_back(y public.payments, p_zone text) returns jsonb language sql immutable set search_path = '' as $$
  select case when y.refunded > 0 then jsonb_build_object('amount', y.refunded, 'of', y.amount, 'on', (y.refunded_at at time zone p_zone)::date) end;
$$;
select public.patch_function('public.invoice_open(text)', $a$'refunded', y.refunded >= y.amount,$a$, $b$'refunded', y.refunded >= y.amount, 'back', public.paid_back(y, w.timezone),$b$);
select public.patch_function('public.bill_open(text)', $a$'amount', i.amount, 'status', i.status) order by i.number desc), '[]') from public.invoices i where$a$,
  $b$'amount', i.amount, 'status', i.status, 'back', public.paid_back(y, w.timezone)) order by i.number desc), '[]') from public.invoices i left join public.payments y on y.id = i.payment_id where$b$,
  $a$'failure', case when b.failed_on is not null then b.failure end,$a$, $b$'failure', case when b.failed_on is not null then b.failure end, 'needs_card', b.needs_card,$b$);

select public.patch_function('public.sale_open(text)', $a$'refunded', coalesce(y.refunded >= y.amount, false)$a$, $b$'refunded', coalesce(y.refunded >= y.amount, false), 'back', public.paid_back(y, w.timezone)$b$);

-- Ending, pausing and disputes ------------------------------------------------------------------------------------------------

-- keep: what is unpaid is still charged, as it was owed before the end. cancel: nothing more is charged.
drop function public.billing_end(uuid, boolean);
create function public.billing_end(p_company uuid, p_now boolean, p_unpaid text default 'keep') returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine(p_company);
begin
  if b.status = 'ended' then raise exception 'Billing has ended'; end if;
  if p_unpaid not in ('keep', 'cancel') then raise exception 'Unknown action'; end if;
  if p_now then
    if p_unpaid = 'cancel' then
      if exists (select 1 from public.collections c where c.company_id = p_company and c.state = 'open') then raise exception 'A payment is in progress. Please try again shortly.'; end if;
      update public.invoices set status = 'void' where company_id = p_company and status in ('open', 'held');
      update public.usages set state = 'none', charge_on = null where company_id = p_company and state = 'told';
      perform public.billing_calm(p_company);
    end if;
    perform public.billing_close(p_company, public.agency_today(b.workspace_id));
  else
    if b.status = 'paused' then raise exception 'Paused billing has no next charge. Please end it now.'; end if;
    update public.billing set ending = true where company_id = p_company;
    if public.billing_ahead(p_company, b.next_on) = 0 then raise exception 'The next payment starts a new period. Please end billing now.'; end if;
  end if;
end $$;

-- Why billing is paused, when it wasn't a person who paused it.
alter table public.billing add column paused_why text check (paused_why in ('dispute'));
select public.patch_function('public.payment_changed(text, text, bigint, text)', $a$update public.billing set status = 'paused' where$a$, $b$update public.billing set status = 'paused', paused_why = 'dispute' where$b$);
select public.patch_function('public.billing_resume(uuid)', $a$set status = 'active', next_on = on_day$a$, $b$set status = 'active', paused_why = null, next_on = on_day$b$);
select public.patch_function('public.billing_close(uuid, date)', $a$set status = 'ended', ending = false$a$, $b$set status = 'ended', paused_why = null, ending = false$b$);
create function public.mail_dispute_end() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.mail_put(new.workspace_id, 'team_dispute_end', 'dispute-end:' || new.id || ':' || new.dispute_lost, public.mail_teammate(new.workspace_id, null), null, null, new.company_id, null, null,
    jsonb_build_object('amount', new.amount, 'currency', new.currency, 'on', (new.paid_at at time zone (select w.timezone from public.workspaces w where w.id = new.workspace_id))::date, 'lost', new.dispute_lost,
      'paused', exists (select 1 from public.billing b where b.company_id = new.company_id and b.status = 'paused' and b.paused_why = 'dispute')));
  return null;
exception when others then
  raise warning 'Email for dispute of % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger mail_end after update of disputed, dispute_lost on public.payments for each row when (old.disputed and not old.dispute_lost and (new.dispute_lost or not new.disputed)) execute function public.mail_dispute_end();

-- Payments recorded by hand -----------------------------------------------------------------------------------------------------

-- The moment a payment counts from: now, or the middle of an earlier day it was received on.
create function public.received_at(p_ws uuid, p_on date) returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare today date := public.agency_today(p_ws);
begin
  if p_on is null or p_on = today then return now(); end if;
  if p_on > today then raise exception 'Date received in the future'; end if;
  if p_on < today - 3660 then raise exception 'Date received required'; end if;
  return (p_on + time '12:00') at time zone (select w.timezone from public.workspaces w where w.id = p_ws);
end $$;
drop function public.invoice_decide(uuid, text);
create function public.invoice_decide(p_id uuid, p_what text, p_on date default null) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; i public.invoices;
begin
  b := public.billing_mine((select x.company_id from public.invoices x where x.id = p_id));
  select * into i from public.invoices x where x.id = p_id;
  if i.status = 'processing' then raise exception 'A bank payment is processing'; end if;
  if i.status not in ('open', 'held') then raise exception 'This invoice is already closed'; end if;
  if exists (select 1 from public.collections c where c.id = i.collection_id and c.state = 'open') then raise exception 'A payment is in progress. Please try again shortly.'; end if;
  if p_what in ('transfer', 'check', 'cash') then update public.invoices set status = 'paid', method = p_what, paid_at = public.received_at(i.workspace_id, p_on) where id = p_id;
  elsif p_what = 'void' then update public.invoices set status = 'void' where id = p_id;
  elsif p_what = 'charge' and i.status = 'held' then update public.invoices set status = 'open' where id = p_id;
  else raise exception 'Unknown action'; end if;
  perform public.billing_calm(b.company_id);
end $$;
drop function public.sale_record(uuid, text);
create function public.sale_record(p_id uuid, p_what text, p_on date default null) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id);
begin
  if p_what not in ('transfer', 'check', 'cash') then raise exception 'Unknown action'; end if;
  update public.invoices set status = 'paid', method = p_what, paid_at = public.received_at(s.workspace_id, p_on) where sale_id = s.id and status = 'due';
  if not found then raise exception 'Nothing is due'; end if;
  perform public.sale_paid(s.id);
end $$;
-- A payment recorded by mistake. Nothing is charged by itself after this: a monthly invoice waits on hold for the owner, and an
-- invoice of the agency's own is due again without an automatic charge.
create function public.invoice_undo(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices; s public.sales; k public.book_items; ref_ text;
begin
  select * into i from public.invoices x where x.id = p_id;
  if i.sale_id is not null then s := public.sale_mine(i.sale_id); else perform public.billing_mine(i.company_id); end if;
  select * into i from public.invoices x where x.id = p_id for update;
  if i.status <> 'paid' or i.payment_id is not null or i.method not in ('transfer', 'check', 'cash') then raise exception 'Only a payment recorded by hand can be undone'; end if;
  -- The books: taken back when it was sent, left out when it wasn't. Its name is freed for the next payment of this invoice.
  ref_ := i.id || ':hand:' || left(gen_random_uuid()::text, 8);
  update public.book_items x set ref = ref_, state = case when x.asked or x.state = 'sent' then x.state else 'skipped' end, need = case when x.asked or x.state = 'sent' then x.need end, note = case when x.asked or x.state = 'sent' then x.note else 'Undone before it was sent' end
    where x.workspace_id = i.workspace_id and x.kind = 'payment' and x.ref = i.id || ':hand' returning * into k;
  if k.id is not null and k.state <> 'skipped' then
    insert into public.book_items (workspace_id, kind, ref, invoice_id, company_id, client, number, after_id, day, amount, currency, by_hand)
      values (k.workspace_id, 'unpay', k.ref, k.invoice_id, k.company_id, k.client, k.number, k.id, greatest(public.agency_today(k.workspace_id), k.day), k.amount, k.currency, true) on conflict do nothing;
  end if;
  update public.invoices set status = case when i.sale_id is not null then 'due' else 'held' end, method = null, paid_at = null, collection_id = null, sale_try = null where id = p_id;
  if s.id is null then return; end if;
  update public.sales x set failed_on = public.agency_today(s.workspace_id), retry_on = null, failure = null where x.id = s.id and public.sale_card(s);
  -- The repeats begin with the first payment, and there is none now.
  update public.sales x set next_on = null, anchor = null where x.id = s.id and x.repeat is not null and x.stopped_at is null and not exists (select 1 from public.invoices o where o.sale_id = s.id and o.id <> p_id and o.status <> 'void');
end $$;

-- Who an invoice goes to ----------------------------------------------------------------------------------------------------------

-- Its recipient, or someone else of that client with an email when the recipient is gone.
create function public.sale_to(s public.sales) returns setof public.contacts language sql stable security definer set search_path = '' as $$
  select c.* from public.contacts c where c.workspace_id = s.workspace_id and (c.id = s.contact_id or c.company_id = s.company_id) and c.email is not null order by coalesce(c.id = s.contact_id, false) desc, c.created_at, c.id limit 1;
$$;
select public.patch_function('public.sale_mail(uuid, text, text, jsonb, timestamptz)', $a$from public.contacts x where x.id = s.contact_id$a$, $b$from public.sale_to(s)$b$);
select public.patch_function('public.sale_remind(uuid)', $a$from public.contacts c where c.id = s.contact_id$a$, $b$from public.sale_to(s) c$b$);
select public.patch_function('public.sale_mail_tick(timestamptz)', $a$join public.contacts c on c.id = s.contact_id$a$, $b$cross join lateral public.sale_to(s) c$b$);
select public.patch_function('public.sale_open(text)', $a$left join public.contacts p on p.id = s.contact_id$a$, $b$left join lateral public.sale_to(s) p on true$b$);
select public.patch_function('public.sale_wire(public.sale_tries)', $a$from public.contacts c where c.id = s.contact_id$a$, $b$from public.sale_to(s) c$b$);
create function public.sale_recipient(p_id uuid, p_contact uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales;
begin
  select * into s from public.sales x where x.id = p_id for update;
  if s.id is null or not public.may_bill(s.workspace_id) then raise exception 'Invoice not found'; end if;
  if s.status <> 'sent' then raise exception 'This invoice is already closed'; end if;
  if not exists (select 1 from public.contacts c where c.id = p_contact and c.workspace_id = s.workspace_id and c.company_id = s.company_id and c.email is not null) then raise exception 'Recipient with an email address required'; end if;
  update public.sales set contact_id = p_contact where id = p_id;
end $$;

-- The least Stripe takes in each currency -----------------------------------------------------------------------------------------------

create function public.least_pay(p_currency text) returns int language sql immutable set search_path = '' as $$
  select case p_currency when 'SEK' then 300 when 'NOK' then 300 when 'DKK' then 250 when 'PLN' then 200 when 'AED' then 200 when 'HKD' then 400 when 'MXN' then 1000 else 50 end;
$$;
create function public.plan_check(p_plan jsonb, p_total bigint, p_currency text) returns void language plpgsql immutable set search_path = '' as $$
begin
  perform public.plan_check(p_plan, p_total);
  if exists (select 1 from public.plan_sums(p_plan, p_total, p_total) x where x.amount < public.least_pay(p_currency)) then raise exception 'Payment below the card payment minimum'; end if;
end $$;
select public.patch_function('public.sale_send(uuid)', 'if total < 50 then', 'if total < public.least_pay(s.currency) then', 'public.plan_check(s.plan, total)', 'public.plan_check(s.plan, total, s.currency)');
select public.patch_function('public.quote_offers_ok(public.quotes)', '(tot ->> e)::bigint between 1 and 49', '(tot ->> e)::bigint between 1 and public.least_pay(q.currency) - 1', 'public.plan_check(q.plan, least_)', 'public.plan_check(q.plan, least_, q.currency)');
select public.patch_function('public.billing_price(uuid, text, bigint)', 'if total < 50 then', 'if total < public.least_pay(b.currency) then', '->> e.k)::bigint between 1 and 49', '->> e.k)::bigint between 1 and public.least_pay(b.currency) - 1');
select public.patch_function('public.move_read(uuid, jsonb)', 'if total < 50 then', 'if total < public.least_pay((select w.currency from public.workspaces w where w.id = p_ws)) then');
select public.patch_function('public.usages_enter(uuid, jsonb)', 'public.usage_total(u) < 50', 'public.usage_total(u) < public.least_pay(u.currency)');
select public.patch_function('public.usage_most(public.usages, public.billing)', $a$state = case when public.usage_total(u) < 50 then 'none'$a$, $b$state = case when public.usage_total(u) < public.least_pay(u.currency) then 'none'$b$,
  'charge_on = case when public.usage_total(u) < 50 then null', 'charge_on = case when public.usage_total(u) < public.least_pay(u.currency) then null');

-- Reminders about what is owed ------------------------------------------------------------------------------------------------------------

-- We have stopped trying, and a new month joins, or 7 or 14 days went by. In the agency's working hours, never two emails about it
-- in a day, and never to an address that refused the last one. A third month goes on hold, so it stops by itself.
create function public.owed_tick(p_now timestamptz) returns void language sql security definer set search_path = '' as $$
  select public.mail_put(b.workspace_id, 'card_failed', 'owed:' || b.company_id || ':' || y.why, p.email, p.name, public.mail_teammate(b.workspace_id, null), b.company_id, null, null,
      jsonb_build_object('why', 'late', 'card', b.needs_card, 'kind', (select k.kind from public.cards k where k.company_id = b.company_id)), p_now)
    from public.billing b join public.workspaces w on w.id = b.workspace_id cross join lateral public.mail_payer(b.company_id) p cross join lateral (select p_now at time zone w.timezone t) l
      cross join lateral (select greatest(b.failed_on, (select max(c.day) from public.collections c where c.company_id = b.company_id and c.how = 'saved' and c.state = 'failed')) as day) s
      cross join lateral (select coalesce((select 'month:' || max(i.due_on) from public.invoices i where i.company_id = b.company_id and i.status = 'open' and not i.extra and i.due_on > s.day and i.due_on between l.t::date - 2 and l.t::date),
        (select 'late:' || s.day || ':' || d from unnest(array[14, 7]) d where l.t::date between s.day + d and s.day + d + 2 limit 1)) why) y
    where w.reminders and b.status <> 'paused' and b.failed_on is not null and b.retry_on is null and b.failure is not null and y.why is not null and l.t::time between '09:00' and '17:59'
      and exists (select 1 from public.invoices i where i.company_id = b.company_id and i.status = 'open') and not exists (select 1 from public.collections c where c.company_id = b.company_id and c.state = 'open')
      and not exists (select 1 from public.emails e where e.company_id = b.company_id and e.kind = 'card_failed' and e.created_at > p_now - interval '20 hours')
      and coalesce((select e.state from public.emails e where e.workspace_id = b.workspace_id and e.to_email = p.email order by e.created_at desc limit 1), '') not in ('bounced', 'spam');
$$;
select public.patch_function('public.mail_tick(timestamptz)', -- Each by itself: one that fails doesn't take the others with it.
  $a$  perform public.increase_tick(p_now);
  perform public.year_tick(p_now);
  perform public.week_tick(p_now);

$a$, $b$  begin perform public.increase_tick(p_now); exception when others then raise warning 'increase_tick: %', sqlerrm; end;
  begin perform public.year_tick(p_now); exception when others then raise warning 'year_tick: %', sqlerrm; end;
  begin perform public.week_tick(p_now); exception when others then raise warning 'week_tick: %', sqlerrm; end;
  begin perform public.owed_tick(p_now); exception when others then raise warning 'owed_tick: %', sqlerrm; end;

  begin
$b$,
  $a$(p_now at time zone w.timezone)::date + 3;
$a$, $b$(p_now at time zone w.timezone)::date + 3;
  exception when others then raise warning 'Amounts that change: %', sqlerrm; end;
$b$,
  -- An amount that had an invoice of its own isn't what a month was.
  $a$i.company_id = b.company_id and i.quote_id is null and i.sale_id is null order by$a$, $b$i.company_id = b.company_id and i.quote_id is null and i.sale_id is null and not i.extra order by$b$);

-- "Send reminder" beside the payment link, with the limit an invoice's reminder has.
create function public.billing_remind(p_company uuid) returns text language plpgsql security definer set search_path = '' as $$
declare b public.billing; p record;
begin
  select * into b from public.billing x where x.company_id = p_company for update;
  if b.company_id is null or not public.may_bill(b.workspace_id) then raise exception 'Billing not found'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  if b.failed_on is null or b.failure is null or not exists (select 1 from public.invoices i where i.company_id = p_company and i.status = 'open') then raise exception 'Nothing is owed'; end if;
  select * into p from public.mail_payer(p_company);
  if p.email is null then raise exception 'Recipient with an email address required'; end if;
  if exists (select 1 from public.emails e where e.company_id = p_company and e.to_email = p.email and e.kind = 'card_failed' and e.state in ('waiting', 'sent') and e.created_at > now() - interval '1 hour') then raise exception 'Already emailed within the last hour'; end if;
  perform public.mail_put(b.workspace_id, 'card_failed', 'manual:' || gen_random_uuid(), p.email, p.name, public.mail_teammate(b.workspace_id, null), p_company, null, null,
    jsonb_build_object('why', 'late', 'next', b.retry_on, 'card', b.needs_card, 'kind', (select k.kind from public.cards k where k.company_id = p_company)));
  return p.email;
end $$;

-- Home -------------------------------------------------------------------------------------------------------------------------------

-- trouble: an invoice couldn't be made or charged. cards: nothing is owed yet, and there's nothing to charge the next time.
-- paused: the dispute that paused it is over, and nobody has decided what comes next.
create function public.billing_needs(p_ws uuid) returns table (rank int, n bigint, row_ jsonb) language sql stable security definer set search_path = '' as $$
  select 0, 0, jsonb_build_object('kind', 'trouble', 'count', t.n, 'name', t.name, 'company', t.one, 'day', t.day) from (
      select count(distinct x.company_id) n, min(c.name) as name, case when count(distinct x.company_id) = 1 then min(x.company_id::text) end one, min(x.problem_at) as day
        from (select b.company_id, b.problem_at from public.billing b where b.workspace_id = p_ws and b.problem_at > now() - interval '1 day' union all select s.company_id, s.problem_at from public.sales s where s.workspace_id = p_ws and s.problem_at > now() - interval '1 day') x
          join public.companies c on c.id = x.company_id) t where t.n > 0 and public.is_admin(p_ws)
  union all
  select 1, 1000, jsonb_build_object('kind', 'cards', 'count', t.n, 'name', t.name, 'company', t.one) from (
      select count(*) n, min(c.name) as name, case when count(*) = 1 then min(b.company_id::text) end one from public.billing b join public.companies c on c.id = b.company_id
        where b.workspace_id = p_ws and b.status = 'active' and b.needs_card and b.failed_on is null) t where t.n > 0 and public.is_admin(p_ws)
  union all
  select 2, 1000 + row_number() over (order by c.name), jsonb_build_object('kind', 'paused', 'company', c.id, 'name', c.name, 'amount', b.monthly, 'currency', b.currency) from public.billing b join public.companies c on c.id = b.company_id
    where b.workspace_id = p_ws and b.status = 'paused' and b.paused_why = 'dispute' and public.is_admin(p_ws) and not exists (select 1 from public.payments y where y.company_id = b.company_id and y.disputed and not y.dispute_lost);
$$;
select public.patch_function('public.home_needs(uuid, date)', $a$    select 4, 2100, jsonb_build_object('kind', 'hook'$a$, $b$    select o.rank, o.n, o.row_ from public.billing_needs(p_ws) o
    union all
    select 4, 2100, jsonb_build_object('kind', 'hook'$b$);

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''refund''::text, ''team_dispute_end''::text, ');
end $$;

drop function public.patch_function(regprocedure, text[]);
revoke execute on function public.on_hold(), public.trouble_rests(timestamptz), public.billing_trouble(uuid, text), public.sale_trouble(uuid, text), public.try_trouble(text, uuid, text), public.attempt_day(public.pay_attempts),
  public.work_joins(public.quotes, public.pay_attempts, public.billing), public.paid_dues(public.quotes, date, int), public.intents_unknown(text, text[]), public.payment_found(text, uuid, text, jsonb), public.cards_moved(), public.try_forget(text, uuid),
  public.refund_next(), public.refund_day(), public.mail_refund(), public.paid_back(public.payments, text), public.billing_end(uuid, boolean, text), public.mail_dispute_end(), public.received_at(uuid, date), public.invoice_decide(uuid, text, date),
  public.sale_record(uuid, text, date), public.invoice_undo(uuid), public.sale_to(public.sales), public.sale_recipient(uuid, uuid), public.least_pay(text), public.plan_check(jsonb, bigint, text), public.owed_tick(timestamptz), public.billing_remind(uuid),
  public.billing_needs(uuid) from public, anon, authenticated;
revoke execute on function ops.resume() from public;
grant execute on function public.billing_end(uuid, boolean, text), public.invoice_decide(uuid, text, date), public.sale_record(uuid, text, date), public.invoice_undo(uuid), public.sale_recipient(uuid, uuid), public.billing_remind(uuid) to authenticated;
grant execute on function public.try_trouble(text, uuid, text), public.intents_unknown(text, text[]), public.payment_found(text, uuid, text, jsonb), public.cards_moved(), public.try_forget(text, uuid), public.refund_next() to service_role;
