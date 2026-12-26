-- Quarterly and yearly services on quotes (docs/logic.md, section 32).
-- Billing keeps its one monthly clock. A quarterly or yearly service carries the day it's next `due` on its own line, so what falls
-- on a day is one invoice: the month, and any quarter or year that starts with it. `monthly` on billing and its parts is what a
-- month is worth: a quarter counts as a third and a year as a twelfth. What is charged on a day is `billing_ahead`.

create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

-- The lines of a quote -----------------------------------------------------------------------------------------------------

alter table public.services drop constraint services_every_check, add constraint services_every_check check (every in ('month', 'quarter', 'year', 'once'));
select public.patch_function('public.quote_lines_ok(jsonb)', $a$l ->> 'every' in ('month', 'once')$a$, $b$l ->> 'every' in ('month', 'quarter', 'year', 'once')$b$);

-- One total for each way of billing, with its own tax. `repeat` is all that comes back, and `monthly` what that is worth a month.
create or replace function public.quote_totals(p_lines jsonb, p_tax int) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('month', t.m, 'quarter', t.q, 'year', t.y, 'once', t.o, 'repeat', t.m + t.q + t.y, 'monthly', t.m + (t.q + 1) / 3 + (t.y + 6) / 12) from (
    select (s.m * (10000 + p_tax) + 5000) / 10000 m, (s.q * (10000 + p_tax) + 5000) / 10000 q, (s.y * (10000 + p_tax) + 5000) / 10000 y, (s.o * (10000 + p_tax) + 5000) / 10000 o from (
      select coalesce(sum(p) filter (where e = 'month'), 0)::bigint m, coalesce(sum(p) filter (where e = 'quarter'), 0)::bigint q, coalesce(sum(p) filter (where e = 'year'), 0)::bigint y, coalesce(sum(p) filter (where e = 'once'), 0)::bigint o
      from (select l ->> 'every' e, (l ->> 'qty')::bigint * (l ->> 'price')::bigint p from jsonb_array_elements(p_lines) l where not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean) x) s) t;
$$;

select public.patch_function('public.quote_offers_ok(public.quotes)', $a$l ->> 'every' = 'month' and not l ? 'rate') and exists$a$, $b$l ->> 'every' <> 'once' and not l ? 'rate') and exists$b$);
select public.patch_function('public.quote_offers_ok(public.quotes)', 'A yearly increase needs a fixed monthly price', 'A yearly increase needs a fixed recurring price');
select public.patch_function('public.quote_offers_ok(public.quotes)', $a$if (tot ->> 'month')::bigint between 1 and 49 or (tot ->> 'once')::bigint between 1 and 49 then$a$,
  $b$if exists (select 1 from unnest(array['month', 'quarter', 'year', 'once']) e where (tot ->> e)::bigint between 1 and 49) then$b$);
select public.patch_function('public.quote_offers_ok(public.quotes)', $a$(tot ->> 'month')::bigint + (tot ->> 'once')::bigint > 99999999$a$, $b$(tot ->> 'repeat')::bigint + (tot ->> 'once')::bigint > 99999999$b$);
select public.patch_function('public.quote_extra(uuid, text, text, bigint, text)', $a$p_every not in ('month', 'once')$a$, $b$p_every not in ('month', 'quarter', 'year', 'once')$b$);
select public.patch_function('public.quote_send(uuid)', $a$nullif((tot ->> 'month')::numeric$a$, $b$nullif((tot ->> 'monthly')::numeric$b$);
-- The day a service was due on belongs to the agreement that ran, not to the next quote.
select public.patch_function('public.quote_renew(uuid, jsonb, integer, date)', $a$(l - 'pack')$a$, $b$(l - 'pack' - 'due')$b$);

-- When a service is due ----------------------------------------------------------------------------------------------------

create function public.every_months(p_every text) returns int language sql immutable set search_path = '' as $$
  select case p_every when 'month' then 1 when 'quarter' then 3 when 'year' then 12 end;
$$;
-- The billing day some months later. The 31st is the last day of a shorter month, and the 31st again after it.
create function public.step_day(p_day date, p_anchor int, p_months int) returns date language sql immutable set search_path = '' as $$
  select least(m + p_anchor - 1, (m + interval '1 month')::date - 1) from (select (date_trunc('month', p_day) + make_interval(months => p_months))::date m) s;
$$;
-- The first day from p_from on that a line is charged. p_next is the first day anything can be: while billing is paused a due day
-- goes by, and the line is then charged with the first payment after it.
create function public.line_next(l jsonb, p_next date, p_from date, p_anchor int) returns date language sql immutable set search_path = '' as $$
  select case when l ->> 'every' = 'month' or not l ? 'due' then p_from when b.day >= p_from then b.day
      else public.step_day(b.day, p_anchor, (((extract(year from p_from) * 12 + extract(month from p_from) - extract(year from b.day) * 12 - extract(month from b.day))::int + e.n - 1) / e.n) * e.n) end
    from (select greatest((l ->> 'due')::date, p_next) as day) b, (select public.every_months(l ->> 'every') n) e;
$$;
-- The lines after some of them were charged on a day.
create function public.lines_charged(p_lines jsonb, p_next date, p_day date, p_anchor int) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case when l ? 'due' and public.line_next(l, p_next, p_day, p_anchor) = p_day then l || jsonb_build_object('due', public.step_day(p_day, p_anchor, public.every_months(l ->> 'every'))) else l end order by n), '[]')
    from jsonb_array_elements(p_lines) with ordinality x (l, n);
$$;
-- How a line reads on an invoice: a quarter or a year says which one.
create function public.charge_line(l jsonb, p_currency text, p_day date, p_anchor int) returns jsonb language sql immutable set search_path = '' as $$
  select case when l ->> 'every' in ('quarter', 'year') then (l - 'due') || jsonb_build_object('description', concat_ws(E'\n', to_char(p_day, 'FMMonth FMDD, YYYY') || ' to ' || to_char(public.step_day(p_day, p_anchor, public.every_months(l ->> 'every')) - 1, 'FMMonth FMDD, YYYY'), nullif(btrim(l ->> 'description'), '')))
    else public.rate_line(l, p_currency) end;
$$;

-- What the agreement holds on a day, as before, and what is charged on it. A last payment starts no new quarter or year.
drop function public.parts_ahead(uuid, date, uuid);

create function public.parts_ahead(p_company uuid, p_day date, p_change uuid DEFAULT NULL::uuid) returns TABLE(quote_id uuid, created_at timestamp with time zone, lines jsonb, tax_bp integer, monthly bigint, raised boolean, due bigint) language sql stable security definer set search_path = '' as $$
  select p.quote_id, p.created_at, f.lines, p.tax_bp, (public.quote_totals(f.lines, p.tax_bp) ->> 'monthly')::bigint, y.due,
    (public.quote_totals((select coalesce(jsonb_agg(l), '[]') from jsonb_array_elements(f.lines) l where public.line_next(l, b.next_on, p_day, b.anchor) = p_day and (l ->> 'every' = 'month' or not b.ending)), p.tax_bp) ->> 'repeat')::bigint
  from public.billing_parts p join public.billing b on b.company_id = p.company_id
    cross join lateral (select coalesce(p.yearly_bp > 0 and p.raise_on <= p_day and p.told_on <= p_day - 30, false) due) y
    cross join lateral (select coalesce(jsonb_agg(case when z.price = (l ->> 'price')::bigint then l else l || jsonb_build_object('price', z.price) end order by n), '[]') lines
      from jsonb_array_elements(p.lines) with ordinality x (l, n)
        cross join lateral (select coalesce((select (i ->> 'price')::bigint from public.billing_changes h cross join lateral jsonb_array_elements(h.items) i
          where h.company_id = p_company and (h.id = p_change or (h.state = 'approved' and h.applied_at is null)) and coalesce(h.from_on, p_day) <= p_day
            and (i ->> 'quote')::uuid = p.quote_id and i ->> 'line' = l ->> 'id' order by h.created_at desc limit 1), (l ->> 'price')::bigint) price) s
        cross join lateral (select case when y.due and not l ? 'rate' then least((s.price * (10000 + p.yearly_bp) + 5000) / 10000, 99999999) else s.price end price) z) f
  where p.company_id = p_company and p.ended_on is null and (not p.pending or p.from_on <= p_day)
    and not exists (select 1 from public.billing_parts n where n.quote_id = p.replaced_by and n.ended_on is null and n.from_on <= p_day);
$$;

create or replace function public.billing_ahead(p_company uuid, p_day date) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(a.due), 0)::bigint from public.parts_ahead(p_company, p_day) a;
$$;
-- The payments that come back, from a day on: [{every, amount, on}], with the first day of each. p_lines: only the ones these lines are in.
create function public.repeats_ahead(p_company uuid, p_day date, p_change uuid default null, p_only text[] default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('every', g.every, 'amount', g.amount, 'on', g.day) order by public.every_months(g.every), g.day), '[]') from (
    select x.every, x.day, sum(x.amount)::bigint amount, bool_or(x.mine) mine from (
      select a.quote_id, l ->> 'every' as every, public.line_next(l, b.next_on, p_day, b.anchor) as day, (public.quote_totals(jsonb_agg(l), a.tax_bp) ->> 'repeat')::bigint amount, bool_or(p_only is null or a.quote_id || ':' || (l ->> 'id') = any (p_only)) mine
        from public.billing b cross join lateral public.parts_ahead(p_company, p_day, p_change) a cross join lateral jsonb_array_elements(a.lines) l where b.company_id = p_company group by 1, 2, 3, a.tax_bp) x
      group by x.every, x.day) g where g.mine and g.amount > 0;
$$;
-- The next day with something to charge, from p_from on.
create function public.billing_next(p_company uuid, p_from date) returns date language sql stable security definer set search_path = '' as $$
  select coalesce(min(public.line_next(l, p_from, case when p.pending then greatest(p_from, p.from_on) else p_from end, b.anchor)), p_from)
    from public.billing b join public.billing_parts p on p.company_id = b.company_id cross join lateral jsonb_array_elements(p.lines) l where b.company_id = p_company and p.ended_on is null;
$$;
create function public.every_words(p_every text) returns text language sql immutable set search_path = '' as $$
  select case p_every when 'month' then 'every month' when 'quarter' then 'every three months' when 'year' then 'every year' end;
$$;
create function public.total_words(p_every text) returns text language sql immutable set search_path = '' as $$
  select 'a new ' || case p_every when 'month' then 'monthly' when 'quarter' then 'quarterly' when 'year' then 'yearly' end || ' total of ';
$$;

-- What repeats in a quote's lines, each with the day it's due: p_first, or one period later when that day is paid for at signing.
-- A renewal takes over the days of the services it renews, so nobody pays for the same year twice.
create function public.quote_dues(q public.quotes, p_lines jsonb, p_first date, p_anchor int, p_paid boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(case when l ->> 'every' = 'month' then l - 'due' else l || jsonb_build_object('due', case when p_paid then public.step_day(p_first, p_anchor, public.every_months(l ->> 'every')) else coalesce(
      (select public.line_next(o, b.next_on, p_first, b.anchor) from public.renewal_parts(q) r join public.billing b on b.company_id = r.company_id cross join lateral jsonb_array_elements(r.lines) o
        where o ? 'due' and o ->> 'every' = l ->> 'every' and left(md5(r.quote_id::text || (o ->> 'id')), 12) = l ->> 'id' limit 1), p_first) end) end order by n), '[]')
    from jsonb_array_elements(p_lines) with ordinality x (l, n) where l ->> 'every' <> 'once' and (not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean);
$$;
-- Added to billing with nothing monthly in it, new work starts on the next billing day and doesn't wait for next year.
create or replace function public.joins_on(q public.quotes, b public.billing) returns date language sql stable security definer set search_path = '' as $$
  select case when q.renews is null or q.renew_on is null then f.day else greatest(f.day, public.billing_from(q.renew_on, b.anchor)) end
    from (select case when b.status = 'active' and not exists (select 1 from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) l where p.company_id = b.company_id and p.ended_on is null and l ->> 'every' = 'month')
      then least(b.next_on, public.billing_from(public.agency_today(b.workspace_id) + 1, b.anchor)) else b.next_on end as day) f;
$$;

-- Signing and paying -------------------------------------------------------------------------------------------------------

create or replace function public.pay_terms(q quotes, p_lines jsonb, p_new_card boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tot jsonb := public.quote_totals(p_lines, q.tax_bp); m bigint; o bigint; due bigint; b public.billing; k public.cards; acc public.stripe_accounts; today date := public.agency_today(q.workspace_id);
  first_on date; joins boolean; saved boolean; cur text := q.currency; sums text; ways jsonb; plan_ jsonb := '[]'; later jsonb := '[]'; sub bigint; total bigint; dues jsonb; list jsonb := '[]';
begin
  m := (tot ->> 'repeat')::bigint;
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
  -- Someone who already pays monthly isn't charged for the new services now: they join their next normal charge.
  due := due + case when joins or q.starts <> 'sign' then 0 else m end;
  first_on := case when m = 0 then null when joins then public.joins_on(q, b) when q.starts = 'day' then public.start_day(q.start_on, today) when q.starts = 'first' then (date_trunc('month', today) + interval '1 month')::date else public.next_month(today, extract(day from today)::int) end;
  -- What comes back, and from when. The month is their whole month, with what they already pay.
  if m > 0 then
    dues := case when joins or q.starts <> 'sign' then public.quote_dues(q, p_lines, first_on, coalesce(b.anchor, extract(day from first_on)::int), false) else public.quote_dues(q, p_lines, today, extract(day from today)::int, true) end;
    total := (tot ->> 'month')::bigint;
    if joins and total > 0 then total := total + (select coalesce(sum((public.quote_totals(a.lines, a.tax_bp) ->> 'month')::bigint), 0)::bigint from public.parts_ahead(q.company_id, first_on) a where q.renews is null or a.quote_id not in (select r.quote_id from public.renewal_parts(q) r)); end if;
    select jsonb_agg(jsonb_build_object('every', g.every, 'amount', case when g.every = 'month' then total else g.amount end, 'on', case when b.status = 'paused' and g.day <= b.next_on then null else g.day end) order by public.every_months(g.every), g.day) into list
      from (select l ->> 'every' as every, coalesce((l ->> 'due')::date, first_on) as day, (public.quote_totals(jsonb_agg(l), q.tax_bp) ->> 'repeat')::bigint amount from jsonb_array_elements(dues) l group by 1, 2) g where g.amount > 0;
  end if;
  sums := public.and_list(array_remove(array[case when due > 0 then public.money_words(due, cur) || ' today' end] || public.plan_words(plan_, sub, o, cur)
      || (select coalesce(array_agg(case when joins and g ->> 'every' = 'month' then public.total_words('month') || public.money_words((g ->> 'amount')::bigint, cur) else public.money_words((g ->> 'amount')::bigint, cur) || ' ' || public.every_words(g ->> 'every') end
        || case when g ->> 'on' is null then ' once billing resumes' else ' from ' || to_char((g ->> 'on')::date, 'FMMonth FMDD, YYYY') end order by n), '{}') from jsonb_array_elements(list) with ordinality x (g, n)), null))
    || case when m > 0 then ' until the agreement ends'
      || case when q.yearly_bp > 0 then ', with a yearly increase of ' || trim_scale(q.yearly_bp / 100.0) || '%' || case when public.has_rate(p_lines) then ' on the fixed prices in this quote' when joins and q.renews is null then ' on the services in this quote' else '' end else '' end || public.room_words(public.rate_room(p_lines, q.tax_bp), cur) else '' end || '.';
  select jsonb_agg(jsonb_build_object('way', y.way, 'kind', y.kind, 'mode', case when y.way = 'saved' then case when due > 0 then 'card' else 'none' end when due > 0 then 'payment' else 'setup' end,
      'card', case when y.way = 'saved' then jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4) end,
      'statement', 'I authorize ' || (select w.name from public.workspaces w where w.id = q.workspace_id) || ' to ' || public.pay_verb(y.kind, y.way = 'saved', k.brand, k.last4) || ' ' || sums) order by y.n) into ways
    from (select 0 n, 'saved' way, k.kind where saved union all select u.n, u.way, u.way from unnest(public.pay_ways(q.workspace_id, cur)) with ordinality u (way, n)) y;
  return jsonb_build_object('due', due, 'month', m, 'monthly', coalesce(total, 0), 'repeats', list, 'first_on', case when b.status = 'paused' and first_on <= b.next_on then null else first_on end, 'joins', joins,
    'plan', later, 'ready', coalesce(acc.charges_enabled, false), 'ways', ways) || (ways -> 0);
end $$;

create or replace function public.pay_finish(q quotes, a pay_attempts, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare swap boolean := false; worth bigint := (public.quote_totals(q.lines, q.tax_bp) ->> 'monthly')::bigint; day_ int; b public.billing; today date := public.agency_today(q.workspace_id); base date; until date;
begin
  -- Two quotes of one client paid at the same moment wait for each other here.
  perform 1 from public.companies c where c.id = q.company_id for update;
  if a.month > 0 then
    if a.mode in ('payment', 'setup') then
      if p ->> 'customer' is null or p ->> 'method' is null then raise exception 'Stripe gave no saved card for attempt %', a.id; end if;
      perform public.card_save(q.company_id, q.workspace_id, a.account_id, p);
    end if;
    select * into b from public.billing x where x.company_id = q.company_id for update;
    swap := q.renews is not null and b.company_id is not null and b.status <> 'ended';
    base := case when swap then greatest(public.joins_on(q, b), a.first_on) when a.joins or q.starts <> 'sign' then a.first_on else today end;
    until := case when q.min_months > 0 then (base + make_interval(months => q.min_months))::date end;
    if b.company_id is null or b.status = 'ended' then
      update public.billing_parts set ended_on = today where company_id = q.company_id and ended_on is null;
      insert into public.billing (company_id, workspace_id, currency, monthly, anchor, next_on, min_until, started_on)
        values (q.company_id, q.workspace_id, q.currency, worth, case when q.starts = 'first' then 1 when q.starts = 'day' then extract(day from q.start_on)::int else extract(day from today)::int end, a.first_on, until, base)
        on conflict (company_id) do update set status = 'active', currency = excluded.currency, monthly = excluded.monthly, anchor = excluded.anchor, next_on = excluded.next_on, min_until = excluded.min_until, started_on = excluded.started_on, ending = false;
    elsif swap then
      update public.billing_changes h set state = 'cancelled', answered_at = now() where h.company_id = q.company_id and h.state = 'open';
      update public.billing_parts p set replaced_by = q.id where p.quote_id in (select r.quote_id from public.renewal_parts(q) r where not r.pending);
      update public.billing_parts p set ended_on = today where p.quote_id in (select r.quote_id from public.renewal_parts(q) r where r.pending);
      update public.billing set min_until = greatest(b.min_until, until), ending = false where company_id = q.company_id;
    else
      -- Work added to billing that was about to end keeps it going.
      update public.billing set monthly = b.monthly + worth, min_until = greatest(b.min_until, until), ending = false where company_id = q.company_id;
    end if;
    select x.anchor into day_ from public.billing x where x.company_id = q.company_id;
    insert into public.billing_parts (quote_id, company_id, workspace_id, lines, tax_bp, monthly, from_on, pending, yearly_bp, raise_on)
      values (q.id, q.company_id, q.workspace_id, case when a.joins or q.starts <> 'sign' then public.quote_dues(q, q.lines, case when swap then base else a.first_on end, day_, false) else public.quote_dues(q, q.lines, today, day_, true) end, q.tax_bp, worth, case when swap then base else a.first_on end, swap, q.yearly_bp, case when q.yearly_bp > 0 then (base + interval '1 year')::date end);
    -- The first day with something to pay. Nothing monthly was in it before: the new work may come sooner.
    update public.billing x set next_on = public.billing_next(q.company_id, least(x.next_on, case when swap then base else a.first_on end)) where x.company_id = q.company_id and x.status <> 'ended';
    if swap then perform public.billing_now(q.company_id); end if;
  end if;
  if a.due > 0 then perform public.invoice_signed(q, a, p); end if;
  update public.companies set status = case when a.month > 0 and coalesce(b.status, '') <> 'paused' then 'active' when status = 'lead' then 'active' else status end where id = q.company_id;
  update public.pay_attempts set state = 'done' where id = a.id;
  update public.quotes set paid_at = coalesce((p ->> 'at')::timestamptz, now()) where id = q.id;
  -- The deal is signed. A stage that asks for more fields first leaves it where it is.
  begin
    update public.deals set monthly = nullif(worth::numeric / public.minor_units(q.currency), 0), amount = nullif((public.quote_totals(q.lines, q.tax_bp) ->> 'once')::numeric / public.minor_units(q.currency), 0) where id = q.deal_id;
  exception when others then
    raise warning 'Deal of quote % not updated: %', q.id, sqlerrm;
  end;
  begin
    update public.deals d set stage = (select s.key from public.pipeline_stages s where s.pipeline_id = d.pipeline_id and s.kind = 'won' order by s.position limit 1)
      where d.id = q.deal_id and exists (select 1 from public.pipeline_stages s where s.pipeline_id = d.pipeline_id and s.kind = 'won') and not exists (select 1 from public.pipeline_stages s where s.pipeline_id = d.pipeline_id and s.key = d.stage and s.kind = 'won');
  exception when raise_exception then null;
  end;
end $$;

create or replace function public.invoice_signed(q quotes, a pay_attempts, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare bought jsonb := case when a.plan = '[]' then public.quote_bought(q.lines, 'once') else '[]' end; today date := public.agency_today(q.workspace_id); has_first boolean := a.month > 0 and not a.joins and q.starts = 'sign'; sub bigint; total bigint := a.due; y public.payments; inv uuid;
begin
  select * into y from public.payments x where x.account_id = a.account_id and x.intent = p ->> 'intent';
  if a.plan <> '[]' then
    perform public.sale_signed(q, a, p, y);
    if not has_first then return; end if;
    total := a.month;
  end if;
  if has_first then bought := (select jsonb_agg(public.charge_line(l, q.currency, today, extract(day from today)::int) order by public.every_months(l ->> 'every'), n) from jsonb_array_elements(q.lines) with ordinality x (l, n) where l ->> 'every' <> 'once' and (not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean)) || bought; end if;
  sub := public.lines_sum(bought);
  insert into public.invoices (workspace_id, company_id, client, quote_id, status, due_on, period_to, lines, subtotal, tax, amount, currency, method, payment_id, paid_at)
    values (q.workspace_id, q.company_id, '', q.id, case when y.state = 'processing' then 'processing' else 'paid' end, today, case when has_first and bought @> '[{"every": "month"}]' then a.first_on - 1 end, bought, sub, total - sub, total, q.currency, coalesce(y.kind, 'card'),
      y.id, case when y.state = 'processing' then null else coalesce(y.paid_at, (p ->> 'at')::timestamptz, now()) end) returning id into inv;
  if has_first then perform public.usage_open(q.company_id, inv, today, a.first_on - 1); end if;
end $$;

select public.patch_function('public.pay_receipt(public.quotes)', $a$'monthly', case when a.month > 0 then b.monthly end$a$, $b$'monthly', case when a.month > 0 then public.billing_ahead(b.company_id, b.next_on) end$b$);
select public.patch_function('public.contract_values(public.quotes, jsonb)', $a$'once', public.money_words($a$, $b$'quarterly', public.money_words((tot ->> 'quarter')::bigint, q.currency), 'yearly', public.money_words((tot ->> 'year')::bigint, q.currency), 'once', public.money_words($b$);
select public.patch_function('public.contract_fields_ok(jsonb)', $a$('number', 'monthly', 'once',$a$, $b$('number', 'monthly', 'quarterly', 'yearly', 'once',$b$);

-- Billing ------------------------------------------------------------------------------------------------------------------

create or replace function public.billing_invoice(b billing, p_day date) returns void language plpgsql security definer set search_path = '' as $$
declare d date := b.next_on; n date; owed int; now_ jsonb; sub bigint; total bigint; made boolean := false; last_one boolean := false; hold boolean; more jsonb; more_sub bigint; more_total bigint; inv uuid; next_ date; charge bigint;
begin
  select sum(p.monthly) into total from public.billing_parts p where p.company_id = b.company_id and p.ended_on is null and not p.pending;
  if total is distinct from b.monthly then raise exception 'The services of client % don''t add up to their monthly total', b.company_id; end if;
  select count(*) into owed from public.invoices i where i.company_id = b.company_id and i.status = 'open';
  while d <= p_day and not last_one loop
    n := public.step_day(d, b.anchor, 1);
    last_one := b.ending;
    total := public.billing_turn(b.company_id, d);
    charge := public.billing_ahead(b.company_id, d);
    select coalesce(jsonb_agg(public.charge_line(l, b.currency, d, b.anchor) order by public.every_months(l ->> 'every'), p.created_at, k), '[]'), coalesce(sum((l ->> 'qty')::bigint * (l ->> 'price')::bigint), 0) into now_, sub
      from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) with ordinality x (l, k) where p.company_id = b.company_id and p.ended_on is null and not p.pending and public.line_next(l, b.next_on, d, b.anchor) = d and (l ->> 'every' = 'month' or not last_one);
    update public.billing_parts p set lines = public.lines_charged(p.lines, b.next_on, d, b.anchor) where p.company_id = b.company_id and p.ended_on is null and not p.pending and p.lines @? '$[*].due';
    next_ := case when last_one then n else public.billing_next(b.company_id, n) end;
    -- After a long stop only the newest month is charged. The owner decides about the ones before it.
    hold := owed >= 2 or (next_ <= p_day and not last_one);
    -- What was announced for this day.
    select coalesce(jsonb_agg(public.usage_line(u) order by u.from_on, u.name), '[]'), coalesce(sum(u.extra), 0), coalesce(sum(public.usage_total(u)), 0) into more, more_sub, more_total
      from public.usages u where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= d and not hold;
    if now_ = '[]' and more = '[]' then d := next_; continue; end if;
    insert into public.invoices (workspace_id, company_id, client, status, due_on, period_to, lines, subtotal, tax, amount, currency)
      values (b.workspace_id, b.company_id, '', case when hold then 'held' else 'open' end, d, case when now_ @> '[{"every": "month"}]' then n - 1 end, now_ || more, sub + more_sub, charge + more_total - sub - more_sub, charge + more_total, b.currency) returning id into inv;
    if more <> '[]' then update public.usages u set state = 'charged', charged_id = inv where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= d; end if;
    perform public.usage_open(b.company_id, inv, d, n - 1);
    made := made or not hold;
    d := next_;
  end loop;
  update public.billing set next_on = d, monthly = total,
    -- A new month joins what's owed, and the tries start again.
    failed_on = case when made and failed_on is not null and not needs_card then p_day else failed_on end,
    retry_on = case when made and failed_on is not null and not needs_card then p_day else retry_on end where company_id = b.company_id;
  if last_one then perform public.billing_close(b.company_id, p_day); end if;
end $$;

-- Changed, resumed or renewed: the next day with something to pay may be another one.
select public.patch_function('public.billing_now(uuid)', $a$ where company_id = p_company and monthly <> total;$a$, $b$ where company_id = p_company and monthly <> total;
  update public.billing x set next_on = public.billing_next(p_company, b.next_on) where x.company_id = p_company and x.status <> 'ended' and x.next_on <> public.billing_next(p_company, b.next_on);$b$);
select public.patch_function('public.billing_apply(public.billing, uuid, text, bigint)', $a$->> 'month')::bigint;$a$, $b$->> 'monthly')::bigint;$b$);
select public.patch_function('public.billing_apply(public.billing, uuid, text, bigint)', $a$monthly = b.monthly - p.monthly + m where company_id = b.company_id;$a$, $b$monthly = b.monthly - p.monthly + m where company_id = b.company_id;
  update public.billing x set next_on = public.billing_next(b.company_id, b.next_on) where x.company_id = b.company_id and x.status <> 'ended' and x.next_on <> public.billing_next(b.company_id, b.next_on);$b$);
select public.patch_function('public.billing_resume(uuid)', $a$  update public.billing set status$a$, $b$  on_day := public.billing_next(p_company, on_day);
  update public.billing set status$b$);
select public.patch_function('public.billing_end(uuid, boolean)', $a$ending = true where company_id = p_company;$a$, $b$ending = true where company_id = p_company;
    if public.billing_ahead(p_company, b.next_on) = 0 then raise exception 'The next payment starts a new period. Please end billing now.'; end if;$b$);

create or replace function public.billing_price(p_quote uuid, p_line text, p_price bigint) returns text language plpgsql security definer set search_path = '' as $$
declare b public.billing; p public.billing_parts; m bigint; total bigint; l jsonb; was bigint;
begin
  b := public.billing_mine((select x.company_id from public.billing_parts x where x.quote_id = p_quote));
  select * into p from public.billing_parts x where x.quote_id = p_quote and x.ended_on is null and not x.pending;
  select e into l from jsonb_array_elements(p.lines) e where e ->> 'id' = p_line;
  if l is null then raise exception 'Service not found'; end if;
  if l ? 'rate' and p_price is not null then raise exception 'A variable price changes with a renewal'; end if;
  if p_price not between 0 and 99999999 then raise exception 'Invalid price'; end if;
  m := (public.quote_totals(public.line_priced(p.lines, p_line, p_price), p.tax_bp) ->> 'repeat')::bigint;
  -- Compared by what is charged: a cent more a year is an increase too.
  was := (public.quote_totals(p.lines, p.tax_bp) ->> 'repeat')::bigint;
  total := (select sum((public.quote_totals(x.lines, x.tax_bp) ->> 'repeat')::bigint) from public.billing_parts x where x.company_id = b.company_id and x.ended_on is null and not x.pending) - was + m;
  if total = 0 then raise exception 'The last service can''t be removed. Please end billing instead.'; end if;
  if total < 50 then raise exception 'Total below the card payment minimum'; end if;
  if total > 99999999 then raise exception 'Total above the card payment limit'; end if;
  if m > was and p.replaced_by is not null then raise exception 'A signed renewal already replaces this service'; end if;
  if m > was and exists (select 1 from public.billing_changes h where h.company_id = b.company_id and h.state = 'approved' and h.applied_at is null) then raise exception 'An approved increase is already scheduled. Please cancel it first.'; end if;
  if exists (select 1 from (values ('month'), ('quarter'), ('year')) e (k) where (public.quote_totals(public.line_priced(p.lines, p_line, p_price), p.tax_bp) ->> e.k)::bigint between 1 and 49) then raise exception 'Total below the card payment minimum'; end if;
  update public.billing_changes set state = 'cancelled', answered_at = now() where company_id = b.company_id and state = 'open';
  if m > was then
    insert into public.billing_changes (workspace_id, company_id, quote_id, line, price, items) values (b.workspace_id, b.company_id, p_quote, p_line, p_price,
      jsonb_build_array(jsonb_build_object('quote', p_quote, 'line', p_line, 'price', p_price, 'was', (l ->> 'price')::bigint, 'name', l ->> 'name', 'qty', (l ->> 'qty')::int, 'every', l ->> 'every')));
    return 'approval';
  end if;
  -- The newest word on a service wins: an increase of it that was still to come is dropped.
  update public.billing_changes h set items = x.rest, state = case when x.rest = '[]' then 'cancelled' else h.state end
    from (select c.id, (select coalesce(jsonb_agg(i order by n), '[]') from jsonb_array_elements(c.items) with ordinality e (i, n) where (i ->> 'quote')::uuid <> p_quote or i ->> 'line' <> p_line) rest from public.billing_changes c
      where c.company_id = b.company_id and c.state = 'approved' and c.applied_at is null) x where h.id = x.id and h.items <> x.rest;
  perform public.billing_apply(b, p_quote, p_line, p_price);
  return 'changed';
end $$;

select public.patch_function('public.price_raise(uuid, uuid, date, jsonb)', $a$'qty', (l ->> 'qty')::int) order by n)$a$, $b$'qty', (l ->> 'qty')::int, 'every', l ->> 'every') order by n)$b$);
select public.patch_function('public.price_raise(uuid, uuid, date, jsonb)', $a$select (public.change_terms(b) ->> 'monthly')::bigint into total;$a$, $b$select sum((g ->> 'amount')::bigint) into total from jsonb_array_elements(public.repeats_ahead(b.company_id, p_from, h)) g;$b$);
select public.patch_function('public.price_raise(uuid, uuid, date, jsonb)', 'No monthly billing', 'No recurring billing');

create or replace function public.change_terms(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select (i.list -> 0) || jsonb_build_object('id', h.id, 'items', i.list, 'on', t.day, 'monthly', (select sum((g ->> 'amount')::bigint) from jsonb_array_elements(t.list) g where g ->> 'every' = 'month'), 'repeats', t.list,
    'statement', 'I approve ' || public.and_list((select array_agg(public.total_words(g ->> 'every') || public.money_words((g ->> 'amount')::bigint, b.currency)
      || case when b.status = 'paused' and (g ->> 'on')::date <= b.next_on then ' once billing resumes' else ' from ' || to_char((g ->> 'on')::date, 'FMMonth FMDD, YYYY') end order by n) from jsonb_array_elements(t.list) with ordinality x (g, n))) || ' until the agreement ends' || public.billing_room(b.company_id) || '.')
  from public.billing_changes h
    cross join lateral (select jsonb_agg(jsonb_build_object('service', l ->> 'name', 'was', (l ->> 'price')::bigint, 'price', (x ->> 'price')::bigint, 'qty', (l ->> 'qty')::int, 'every', l ->> 'every') order by n) list
      from jsonb_array_elements(h.items) with ordinality e (x, n) join public.billing_parts p on p.quote_id = (x ->> 'quote')::uuid and p.ended_on is null and not p.pending cross join lateral jsonb_array_elements(p.lines) l where l ->> 'id' = x ->> 'line') i
    -- Only the totals that change.
    cross join lateral (select s.day, public.repeats_ahead(b.company_id, s.day, h.id, (select array_agg((x ->> 'quote') || ':' || (x ->> 'line')) from jsonb_array_elements(h.items) x)) list
      from (select case when h.from_on is null then b.next_on else greatest(b.next_on, public.billing_from(h.from_on, b.anchor)) end as day) s) t
  where h.company_id = b.company_id and h.state = 'open' and i.list is not null;
$$;

create or replace function public.billing_soon(b billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', s.day, 'monthly', public.billing_ahead(b.company_id, s.day), 'repeats', public.repeats_ahead(b.company_id, s.day), 'why', s.why) from (
    select greatest(b.next_on, public.billing_from(w.on_, b.anchor)) as day, w.why from (
      select h.from_on on_, 'increase' why from public.billing_changes h where h.company_id = b.company_id and h.state = 'approved' and h.applied_at is null
      union all select p.from_on, 'renewal' from public.billing_parts p where p.company_id = b.company_id and p.pending and p.ended_on is null
      union all select greatest(p.raise_on, p.told_on + 30), 'yearly' from public.billing_parts p where p.company_id = b.company_id and not p.pending and p.ended_on is null and p.yearly_bp > 0 and p.told_on is not null) w) s
  where b.status <> 'ended' and not (b.ending and s.day > b.next_on) order by s.day, s.why limit 1;
$$;

create or replace function public.bill_terms(b billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('owed', owed, 'ready', coalesce((select s.charges_enabled from public.stripe_accounts s where s.workspace_id = b.workspace_id), false),
    'started', exists (select 1 from public.collections c where c.company_id = b.company_id and c.state = 'open'),
    'last', (select c.way from public.collections c where c.company_id = b.company_id and c.how = 'page' order by c.created_at desc limit 1), 'ways', ways, 'statement', ways -> 0 ->> 'statement')
  from (select coalesce(sum(o.amount), 0)::bigint owed from public.owed_now(b.company_id) o) s
    cross join lateral (select public.money_words(public.billing_ahead(b.company_id, b.next_on), b.currency) final,
      -- Paused: whatever is due by then comes with the first payment.
      (select coalesce(array_agg(public.money_words((g ->> 'amount')::bigint, b.currency) || ' ' || public.every_words(g ->> 'every') || case when b.status = 'paused' and (g ->> 'on')::date <= b.next_on then ' once billing resumes' else ' from ' || to_char((g ->> 'on')::date, 'FMMonth FMDD, YYYY') end order by n), '{}') from jsonb_array_elements(public.repeats_ahead(b.company_id, b.next_on)) with ordinality x (g, n)) list,
      case when exists (select 1 from public.billing_changes h where h.company_id = b.company_id and h.state = 'approved' and h.applied_at is null and h.from_on > b.next_on)
        or exists (select 1 from public.billing_parts p where p.company_id = b.company_id and p.ended_on is null and (p.yearly_bp > 0 or (p.pending and p.from_on > b.next_on))) then ', with the price changes already agreed' else '' end more) v
    cross join lateral (select jsonb_agg(jsonb_build_object('way', u.way, 'kind', u.way, 'statement',
      'I authorize ' || (select w.name from public.workspaces w where w.id = b.workspace_id) || ' to ' || public.pay_verb(u.way, false, null, null) || ' ' || public.and_list(array_remove(array[case when owed > 0 then public.money_words(owed, b.currency) || ' today' end]
        || case when b.status = 'ended' then '{}' when b.ending then array[v.final || ' on ' || to_char(b.next_on, 'FMMonth FMDD, YYYY')] else v.list end, null)) || case when b.status = 'ended' or b.ending then '' else ' until the agreement ends' || v.more || public.billing_room(b.company_id) end || '.') order by u.n) ways
      from unnest(public.pay_ways(b.workspace_id, b.currency)) with ordinality u (way, n)) t;
$$;

select public.patch_function('public.bill_open(text)', $a$'monthly', b.monthly,$a$, $b$'monthly', b.monthly, 'repeats', public.repeats_ahead(b.company_id, b.next_on),$b$);
select public.patch_function('public.bill_open(text)', $a$'rule', public.rate_words(l, b.currency)$a$, $b$'every', l ->> 'every', 'rule', public.rate_words(l, b.currency)$b$);

-- Emails -------------------------------------------------------------------------------------------------------------------

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[''usage_told''::text' in d) = 0 then raise exception 'Unknown list of emails: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || replace(d, 'ARRAY[''usage_told''::text', 'ARRAY[''year_ahead''::text, ''usage_told''::text');
end $$;
select public.patch_function('public.increase_tick(timestamptz)', $a$'monthly', public.billing_ahead(r.company_id, on_day))$a$, $b$'monthly', (select a.total from (select sum(x.monthly) total from public.parts_ahead(r.company_id, on_day) x) a), 'repeats', public.repeats_ahead(r.company_id, on_day))$b$);
-- A yearly payment is announced 30 days ahead. Not when they signed for it less than that long ago.
create function public.year_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare r record; p record;
begin
  for r in select distinct b.company_id, b.workspace_id, d.day from public.billing b join public.workspaces w on w.id = b.workspace_id join public.billing_parts x on x.company_id = b.company_id and x.ended_on is null cross join lateral jsonb_array_elements(x.lines) l
        cross join lateral (select public.line_next(l, b.next_on, case when x.pending then greatest(b.next_on, x.from_on) else b.next_on end, b.anchor) as day, (p_now at time zone w.timezone)::date today) d
      where x.lines @> '[{"every": "year"}]' and l ->> 'every' = 'year' and b.status = 'active' and not b.ending and d.day between d.today + 1 and d.today + 30 and x.created_at < d.day - 30
        and not exists (select 1 from public.emails e where e.workspace_id = b.workspace_id and e.once = 'year:' || b.company_id || ':' || d.day) loop
    select * into p from public.mail_payer(r.company_id);
    if p.email is null then continue; end if;
    perform public.mail_put(r.workspace_id, 'year_ahead', 'year:' || r.company_id || ':' || r.day, p.email, p.name, public.mail_teammate(r.workspace_id, null), r.company_id, null, null,
      (select jsonb_build_object('on', r.day, 'amount', sum((public.quote_totals(y.lines, a.tax_bp) ->> 'repeat')::bigint), 'names', jsonb_agg(y.names)) from public.billing b cross join lateral public.parts_ahead(r.company_id, r.day) a
        cross join lateral (select jsonb_agg(l) lines, string_agg(l ->> 'name', ', ' order by n) names from jsonb_array_elements(a.lines) with ordinality e (l, n) where l ->> 'every' = 'year' and public.line_next(l, b.next_on, r.day, b.anchor) = r.day) y where b.company_id = r.company_id and y.lines is not null), p_now);
  end loop;
end $$;
select public.patch_function('public.mail_tick(timestamptz)', $a$  perform public.week_tick(p_now);$a$, $b$  perform public.year_tick(p_now);
  perform public.week_tick(p_now);$b$);
-- Less than the last payment because a quarter or a year was in it isn't news.
select public.patch_function('public.mail_tick(timestamptz)', $a$ and b.next_on between (p_now$a$, $b$ and (x.was < public.billing_ahead(b.company_id, b.next_on) or not exists (select 1 from public.billing_parts y where y.company_id = b.company_id and y.lines @? '$[*].due')) and b.next_on between (p_now$b$);

-- Home, the lists and the assistant ----------------------------------------------------------------------------------------

select public.patch_function('public.home_agreed(uuid)', $a$'final', b.ending, 'day', d.day, 'amount', b.monthly,$a$, $b$'final', b.ending, 'day', d.day, 'amount', case when b.ending then public.billing_ahead(b.company_id, b.next_on) else b.monthly end,$b$);
select public.patch_function('public.week_tick(timestamptz)', $a$'day', d.day, 'amount', b.monthly,$a$, $b$'day', d.day, 'amount', case when b.ending then public.billing_ahead(b.company_id, b.next_on) else b.monthly end,$b$);
select public.patch_function('public.home_needs_agreed(uuid, date)', $a$'once', (q.t ->> 'once')::bigint,$a$, $b$'quarter', (q.t ->> 'quarter')::bigint, 'year', (q.t ->> 'year')::bigint, 'once', (q.t ->> 'once')::bigint,$b$);
select public.patch_function('public.ask_attention(uuid)', $a$'month' - 'once')$a$, $b$'month' - 'quarter' - 'year' - 'once')$b$);
select public.patch_function('public.ask_attention(uuid)', $a$'once', public.major((x ->> 'once')::bigint, x ->> 'currency')$a$, $b$'quarter', public.major((x ->> 'quarter')::bigint, x ->> 'currency'), 'year', public.major((x ->> 'year')::bigint, x ->> 'currency'), 'once', public.major((x ->> 'once')::bigint, x ->> 'currency')$b$);
select public.patch_function('public.ask_client(uuid, uuid)', $a$'next_charge_on', case when b.status = 'active' then b.next_on end,$a$, $b$'next_charge_on', case when b.status = 'active' then b.next_on end, 'next_charge', case when b.status = 'active' then public.major(public.billing_ahead(b.company_id, b.next_on), b.currency) end,$b$);
select public.patch_function('public.ask_upcoming(uuid, integer)', $a$b.next_on, b.monthly amount, b.currency, b.ending, 'monthly services' what$a$, $b$b.next_on, public.billing_ahead(b.company_id, b.next_on) amount, b.currency, b.ending, 'services' what$b$);
select public.patch_function('public.ask_quotes(uuid, text, text)', $a$'one_time', public.major(($a$, $b$'quarterly', public.major((x.t ->> 'quarter')::bigint, x.currency), 'yearly', public.major((x.t ->> 'year')::bigint, x.currency), 'one_time', public.major(($b$);
select public.patch_function('public.ask_quotes(uuid, text, text)', $a$when 'month' then 'monthly' else$a$, $b$when 'month' then 'monthly' when 'quarter' then 'quarterly' when 'year' then 'yearly' else$b$);
select public.patch_function('public.ask_unpaid(uuid, text)', $a$'one_time', public.major(($a$, $b$'quarterly', public.major((x.t ->> 'quarter')::bigint, x.currency), 'yearly', public.major((x.t ->> 'year')::bigint, x.currency), 'one_time', public.major(($b$);
select public.patch_function('public.proposal_start(uuid, text, text, text, jsonb)', $a$when 'month' then 'monthly' else$a$, $b$when 'month' then 'monthly' when 'quarter' then 'quarterly' when 'year' then 'yearly' else$b$);

-- A quarter or a year that falls later than the next payment has a row of its own among what's still to come.
select public.patch_function('public.scheduled(uuid)', $a$and public.is_member(p_ws) and b.status = 'active'
    union all$a$, $b$and public.is_member(p_ws) and b.status = 'active'
    union all
    select (g ->> 'on')::date, c.name, 0, jsonb_build_object('id', c.id || ':' || (g ->> 'every') || ':' || (g ->> 'on'), 'what', 'later', 'company', c.id, 'name', c.name, 'day', g ->> 'on', 'amount', (g ->> 'amount')::bigint, 'currency', b.currency,
        'payment', case g ->> 'every' when 'quarter' then 'Quarterly services' else 'Yearly services' end,
        'card', (select jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4) from public.cards k where k.company_id = b.company_id and not b.needs_card))
      from public.billing b join public.companies c on c.id = b.company_id cross join lateral jsonb_array_elements(public.repeats_ahead(b.company_id, b.next_on)) g
      where b.workspace_id = p_ws and public.is_member(p_ws) and b.status = 'active' and not b.ending and g ->> 'every' <> 'month' and (g ->> 'on')::date > b.next_on
    union all$b$);
select public.patch_function('public.ask_upcoming(uuid, integer)', $a$    union all
    select s.company_id,$a$, $b$    union all
    select b.company_id, c.name, (g ->> 'on')::date, (g ->> 'amount')::bigint, b.currency, false, case g ->> 'every' when 'quarter' then 'quarterly services' else 'yearly services' end, null
      from public.billing b join public.companies c on c.id = b.company_id cross join lateral jsonb_array_elements(public.repeats_ahead(b.company_id, b.next_on)) g
      where b.workspace_id = p_ws and b.status = 'active' and not b.ending and g ->> 'every' <> 'month' and (g ->> 'on')::date > b.next_on and (g ->> 'on')::date <= public.agency_today(p_ws) + p_days
    union all
    select s.company_id,$b$);

-- Payouts in the books: each fee once -----------------------------------------------------------------------------------------

-- A payout asked for by hand has no list at Stripe, so it takes what was there before it. The next automatic one can list the
-- same payments again: their fees are already in the books, and what reached the bank is what the payout says.
alter table public.stripe_moves add column fee_ref text;
update public.stripe_moves m set fee_ref = m.payout where exists (select 1 from public.book_items x where x.workspace_id = m.workspace_id and x.kind = 'fee' and x.ref = m.payout);
select public.patch_function('public.books_tick(uuid)', $a$  for po in select p.* from public.stripe_payouts p where$a$, $b$  update public.stripe_moves m set fee_ref = null where m.workspace_id = p_ws and m.fee_ref is not null and not exists (select 1 from public.book_items x where x.workspace_id = p_ws and x.kind = 'fee' and x.ref = m.fee_ref);
  for po in select p.* from public.stripe_payouts p where$b$);
select public.patch_function('public.books_tick(uuid)', $a$ and x.ref = p.id) loop$a$, $b$ and x.ref = p.id) order by p.at, p.automatic, p.id loop$b$);
select public.patch_function('public.books_tick(uuid)', $a$      select m.fee, m.net, m.type = 'stripe_fee' own_fee,$a$, $b$      select case when m.fee_ref is null then m.fee else 0 end fee, case when m.type = 'stripe_fee' and m.fee_ref is not null then 0 else m.net end net, m.type = 'stripe_fee' own_fee,$b$);
select public.patch_function('public.books_tick(uuid)', $a$    if not po.automatic then ours := po.amount; end if;$a$, $b$    if not po.automatic then ours := po.amount; elsif ours <> 0 or fees <> 0 then ours := po.amount - others; end if;$b$);
select public.patch_function('public.books_tick(uuid)', $a$fees, upper(po.currency)) on conflict do nothing;$a$, $b$fees, upper(po.currency)) on conflict do nothing;
      update public.stripe_moves m set fee_ref = po.id where m.payout = po.id and m.fee_ref is null and m.type not like 'payout%';$b$);

revoke execute on function public.every_months(text), public.step_day(date, int, int), public.line_next(jsonb, date, date, int), public.lines_charged(jsonb, date, date, int), public.charge_line(jsonb, text, date, int), public.parts_ahead(uuid, date, uuid),
  public.repeats_ahead(uuid, date, uuid, text[]), public.billing_next(uuid, date), public.every_words(text), public.total_words(text), public.quote_dues(public.quotes, jsonb, date, int, boolean), public.year_tick(timestamptz) from public, anon, authenticated;
drop function public.patch_function(regprocedure, text, text);
