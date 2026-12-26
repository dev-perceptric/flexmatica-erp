-- Variable prices (docs/logic.md, section 31).
-- A monthly service can have a price per unit, a range, or a share of something like the ad spend. Its line keeps the least it costs
-- as its `price`, so every total, the monthly revenue and what is charged in advance count that and nothing else. `rate` holds the
-- rule and the most it can cost. After each month the agency enters the number. What it comes to above the least is announced to
-- the client two days before it's charged. Above the most, the client has to approve.

create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

-- The rule of a price ------------------------------------------------------------------------------------------------------

-- {kind: unit, unit, each, most} | {kind: range, most} | {kind: share, of, bp, most}. A draft may be unfinished: quote_offers_ok
-- has the last word when it's sent.
create function public.rate_ok(r jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(r) = 'object' and jsonb_typeof(r -> 'most') = 'number' and r ->> 'most' ~ '^[0-9]{1,8}$' and case r ->> 'kind'
    when 'unit' then r - '{kind,unit,each,most}'::text[] = '{}' and jsonb_typeof(r -> 'unit') = 'string' and length(r ->> 'unit') <= 40 and jsonb_typeof(r -> 'each') = 'number' and r ->> 'each' ~ '^[0-9]{1,8}$'
    when 'share' then r - '{kind,of,bp,most}'::text[] = '{}' and jsonb_typeof(r -> 'of') = 'string' and length(r ->> 'of') <= 60 and jsonb_typeof(r -> 'bp') = 'number' and r ->> 'bp' ~ '^[0-9]{1,5}$' and (r ->> 'bp')::int <= 10000
    when 'range' then r - '{kind,most}'::text[] = '{}' else false end, false);
$$;
create function public.rate_words(l jsonb, p_currency text) returns text language sql immutable set search_path = '' as $$
  select case l -> 'rate' ->> 'kind'
    when 'unit' then public.money_words((l -> 'rate' ->> 'each')::bigint, p_currency) || ' per ' || btrim(l -> 'rate' ->> 'unit') || ', at least ' || b.least || ' and at most ' || b.most || ' a month'
    when 'share' then trim_scale((l -> 'rate' ->> 'bp')::numeric / 100) || '% of ' || btrim(l -> 'rate' ->> 'of') || ', at least ' || b.least || ' and at most ' || b.most || ' a month'
    when 'range' then b.least || ' to ' || b.most || ' a month' end
  from (select public.money_words((l ->> 'price')::bigint, p_currency) least, public.money_words((l -> 'rate' ->> 'most')::bigint, p_currency) most) b;
$$;
create function public.has_rate(p_lines jsonb) returns boolean language sql immutable set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(p_lines) l where l ? 'rate' and (not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean));
$$;
-- The lines at the most they can cost.
create function public.lines_most(p_lines jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case when l ? 'rate' then l || jsonb_build_object('price', greatest((l ->> 'price')::bigint, (l -> 'rate' ->> 'most')::bigint)) else l end order by n), '[]') from jsonb_array_elements(p_lines) with ordinality x (l, n);
$$;
-- How much a month can come to above its monthly total, with tax.
create function public.rate_room(p_lines jsonb, p_tax int) returns bigint language sql immutable set search_path = '' as $$
  select (public.quote_totals(public.lines_most(p_lines), p_tax) ->> 'month')::bigint - (public.quote_totals(p_lines, p_tax) ->> 'month')::bigint;
$$;
create function public.room_words(p_room bigint, p_currency text) returns text language sql immutable set search_path = '' as $$
  select case when p_room > 0 then ', plus up to ' || public.money_words(p_room, p_currency) || ' a month for variable prices, announced two days before each charge' else '' end;
$$;

create or replace function public.quote_lines_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $_$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) > 50 then false else (
    select coalesce(bool_and(case when jsonb_typeof(l) <> 'object' then false else
        coalesce(jsonb_typeof(l -> 'id') = 'string' and length(l ->> 'id') between 1 and 40
        and jsonb_typeof(l -> 'name') = 'string' and length(l ->> 'name') <= 200
        and jsonb_typeof(l -> 'description') = 'string' and length(l ->> 'description') <= 4000
        and l ->> 'every' in ('month', 'once')
        and jsonb_typeof(l -> 'optional') = 'boolean' and jsonb_typeof(l -> 'picked') = 'boolean'
        and l ->> 'qty' ~ '^[0-9]{1,4}$' and jsonb_typeof(l -> 'qty') = 'number' and (l ->> 'qty')::int >= 1
        and l ->> 'price' ~ '^[0-9]{1,8}$' and jsonb_typeof(l -> 'price') = 'number'
        and (not l ? 'rate' or (l ->> 'every' = 'month' and l ->> 'qty' = '1' and public.rate_ok(l -> 'rate'))), false) end), true)
      and count(distinct l ->> 'id') = count(*)
    from jsonb_array_elements(p) l) end;
$_$;
-- An invoice is written once its amounts are known.
alter table public.sales add constraint sales_no_rate check (not jsonb_path_exists(lines, '$[*].rate'));
alter table public.services add column rate jsonb, add constraint services_rate_check check (rate is null or (every = 'month' and public.rate_ok(rate) and (rate ->> 'most')::bigint > price));

select public.patch_function('public.quote_offers_ok(public.quotes)', $a$  for k in select x from$a$, $b$  for k in select l from jsonb_array_elements(q.lines) l where l ? 'rate' loop
    if (k ->> 'price')::bigint = 0 then raise exception 'Monthly minimum required for %', k ->> 'name'; end if;
    if btrim(coalesce(k -> 'rate' ->> 'unit', k -> 'rate' ->> 'of', '-')) = '' or coalesce((k -> 'rate' ->> 'each')::int, (k -> 'rate' ->> 'bp')::int, 1) = 0 then raise exception 'Variable price required for %', k ->> 'name'; end if;
    if (k -> 'rate' ->> 'most')::bigint <= (k ->> 'price')::bigint then raise exception 'Maximum above the minimum required for %', k ->> 'name'; end if;
  end loop;
  if q.yearly_bp > 0 and not exists (select 1 from jsonb_array_elements(q.lines) l where l ->> 'every' = 'month' and not l ? 'rate') and exists (select 1 from jsonb_array_elements(q.lines) l where l ? 'rate') then raise exception 'A yearly increase needs a fixed monthly price'; end if;
  for k in select x from$b$);
-- The most an offer can come to is what one payment has to be able to take.
select public.patch_function('public.quote_offers_ok(public.quotes)', $a$tot := public.quote_totals((select jsonb_agg(l || '{"optional": false}') from jsonb_array_elements(offer) l), q.tax_bp);$a$, $b$tot := public.quote_totals(public.lines_most((select jsonb_agg(l || '{"optional": false}') from jsonb_array_elements(offer) l)), q.tax_bp);$b$);

-- What the client agrees to ------------------------------------------------------------------------------------------------

select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$|| '%' || case when joins and q.renews is null$a$, $b$|| '%' || case when public.has_rate(p_lines) then ' on the fixed prices in this quote' when joins and q.renews is null$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$else '' end else '' end end], null)) || '.';$a$, $b$else '' end else '' end || public.room_words(public.rate_room(p_lines, q.tax_bp), cur) end], null)) || '.';$b$);
select public.patch_function('public.contract_values(public.quotes, jsonb)', $a$'monthly', public.money_words((tot ->> 'month')::bigint, q.currency),$a$, $b$'monthly', public.money_words((tot ->> 'month')::bigint, q.currency) || public.room_words(public.rate_room(p_lines, q.tax_bp), q.currency),$b$);
-- The same for someone who changes their card or approves a new price while variable prices run.
create function public.billing_room(p_company uuid) returns text language sql stable security definer set search_path = '' as $$
  select public.room_words(coalesce(sum(public.rate_room(p.lines, p.tax_bp)), 0)::bigint, (select b.currency from public.billing b where b.company_id = p_company))
    from public.billing_parts p where p.company_id = p_company and p.ended_on is null and not p.pending;
$$;
select public.patch_function('public.bill_terms(public.billing)', $a$' until the agreement ends' || v.more end$a$, $b$' until the agreement ends' || v.more || public.billing_room(b.company_id) end$b$);
select public.patch_function('public.change_terms(public.billing)', $a$|| ' until the agreement ends.')$a$, $b$|| ' until the agreement ends' || public.billing_room(b.company_id) || '.')$b$);

-- The number of each month ---------------------------------------------------------------------------------------------------

-- One row for each variable service and month whose least was charged.
--   open     the number is missing
--   asked    above the most, waiting for the client
--   told     the client knows the amount and the day
--   charged  on an invoice
--   none     nothing above the least
create table public.usages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  company_id uuid not null references public.companies on delete cascade,
  -- The invoice that charged the least of this month, and the one with the rest.
  invoice_id uuid not null references public.invoices on delete cascade,
  charged_id uuid references public.invoices on delete set null,
  quote_id uuid not null references public.quotes on delete cascade,
  line text not null,
  name text not null,
  rate jsonb not null,
  least bigint not null,
  tax_bp int not null,
  currency text not null,
  from_on date not null,
  to_on date not null,
  -- Units, or the ad spend in cents, or the amount itself for a range.
  count numeric(16, 2),
  amount bigint,
  extra bigint,
  state text not null default 'open' check (state in ('open', 'asked', 'told', 'charged', 'none')),
  charge_on date,
  entered_by uuid references auth.users on delete set null,
  entered_at timestamptz,
  -- Their answer to an amount above the most.
  answer text check (answer in ('approved', 'declined')),
  answered_at timestamptz,
  statement text,
  signed_name text,
  ip text,
  browser text,
  created_at timestamptz not null default now(),
  unique (invoice_id, quote_id, line),
  check ((state = 'open') = (count is null)),
  check ((state in ('told', 'charged')) = (charge_on is not null)),
  check (state not in ('told', 'charged') or extra > 0)
);
create index usages_company on public.usages (company_id, from_on);
create index usages_waiting on public.usages (workspace_id, to_on) where state in ('open', 'asked', 'told');
create index usages_charged on public.usages (charged_id);
create index usages_quote on public.usages (quote_id);
create index usages_person on public.usages (entered_by);
alter table public.usages enable row level security;
create policy "members read" on public.usages for select to authenticated using (public.is_member(workspace_id));
revoke all on public.usages from anon, authenticated;
grant select on public.usages to authenticated;
grant all on public.usages to service_role;
do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[''price_reminder''::text' in d) = 0 then raise exception 'The kinds of email are listed another way: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || replace(d, 'ARRAY[''price_reminder''::text', 'ARRAY[''usage_told''::text, ''usage_ask''::text, ''team_usage''::text, ''price_reminder''::text');
end $$;

create function public.usage_open(p_company uuid, p_invoice uuid, p_from date, p_to date) returns void language sql security definer set search_path = '' as $$
  insert into public.usages (workspace_id, company_id, invoice_id, quote_id, line, name, rate, least, tax_bp, currency, from_on, to_on)
    select p.workspace_id, p.company_id, p_invoice, p.quote_id, l ->> 'id', l ->> 'name', l -> 'rate', (l ->> 'price')::bigint, p.tax_bp, b.currency, p_from, p_to
      from public.billing_parts p join public.billing b on b.company_id = p.company_id cross join lateral jsonb_array_elements(p.lines) l
      where p.company_id = p_company and p.ended_on is null and not p.pending and l ? 'rate'
    on conflict do nothing;
$$;
create function public.usage_amount(r jsonb, p_count numeric) returns bigint language sql immutable set search_path = '' as $$
  select case r ->> 'kind' when 'unit' then round(p_count * (r ->> 'each')::bigint) when 'share' then round(p_count * (r ->> 'bp')::int / 10000) else p_count end::bigint;
$$;
-- "10% of $24,000.00 ad spend = $2,400.00"
create function public.usage_words(u public.usages) returns text language sql immutable set search_path = '' as $$
  select case u.rate ->> 'kind' when 'unit' then trim_scale(u.count) || ' × ' || public.money_words((u.rate ->> 'each')::bigint, u.currency) || ' per ' || btrim(u.rate ->> 'unit') || ' = '
      when 'share' then trim_scale((u.rate ->> 'bp')::numeric / 100) || '% of ' || public.money_words(u.count::bigint, u.currency) || ' ' || btrim(u.rate ->> 'of') || ' = ' else '' end || public.money_words(u.amount, u.currency);
$$;
create function public.usage_days(u public.usages) returns text language sql immutable set search_path = '' as $$
  select to_char(u.from_on, 'FMMonth FMDD') || ' to ' || to_char(u.to_on, 'FMMonth FMDD, YYYY');
$$;
-- All of it, with what it was cut to and what was charged in advance.
create function public.usage_note(u public.usages) returns text language sql immutable set search_path = '' as $$
  select public.usage_words(u) || case when u.extra + u.least < u.amount then ', agreed maximum ' || public.money_words((u.rate ->> 'most')::bigint, u.currency) else '' end || ', minimum of ' || public.money_words(u.least, u.currency) || ' already charged';
$$;
create function public.usage_total(u public.usages) returns bigint language sql immutable set search_path = '' as $$
  select (u.extra * (10000 + u.tax_bp) + 5000) / 10000;
$$;
-- A line as an invoice keeps it: words instead of the rule.
create function public.rate_line(l jsonb, p_currency text) returns jsonb language sql immutable set search_path = '' as $$
  select case when l ? 'rate' then (l - 'rate') || jsonb_build_object('description', concat_ws(E'\n', nullif(btrim(l ->> 'description'), ''), 'Monthly minimum. ' || public.rate_words(l, p_currency))) else l end;
$$;
create function public.usage_line(u public.usages) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', 'u-' || left(u.id::text, 8), 'name', left(u.name, 150) || ', ' || public.usage_days(u), 'description', public.usage_note(u), 'qty', 1, 'price', u.extra, 'every', 'month', 'optional', false, 'picked', false);
$$;

-- With the next monthly payment when that's the one right after the month and the client still gets two days, else by itself.
create function public.usage_day(b public.billing, u public.usages, p_wait int) returns date language sql stable security definer set search_path = '' as $$
  select case when b.status = 'active' and b.next_on = u.to_on + 1 and b.next_on >= t.day + p_wait then b.next_on else t.day + p_wait end from (select public.agency_today(b.workspace_id) as day) t;
$$;

-- What each client is told, in one email for one day.
create function public.usage_tell(p_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare r record; p record;
begin
  for r in select u.company_id, u.workspace_id, u.charge_on, u.currency, sum(public.usage_total(u))::bigint total, min(u.id::text) one,
      jsonb_agg(jsonb_build_object('name', u.name, 'days', public.usage_days(u), 'note', public.usage_note(u), 'amount', public.usage_total(u)) order by u.from_on, u.name) items
      from public.usages u where u.id = any (p_ids) and u.state = 'told' group by u.company_id, u.workspace_id, u.charge_on, u.currency loop
    select * into p from public.mail_payer(r.company_id);
    perform public.mail_put(r.workspace_id, 'usage_told', 'usage:' || r.one || ':' || r.charge_on, p.email, p.name, public.mail_teammate(r.workspace_id, auth.uid()), r.company_id, null, null,
      jsonb_build_object('on', r.charge_on, 'amount', r.total, 'currency', r.currency, 'items', r.items));
  end loop;
end $$;

-- The numbers of many clients at once: [{id, count, ask}]. `ask` asks the client to pay more than the most. Without it, the most is charged.
create function public.usages_enter(p_ws uuid, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; u public.usages; b public.billing; c numeric; full_ bigint; most bigint; mail record; why text; left_ jsonb := '[]'; told uuid[] := '{}'; asked int := 0; none_ int := 0; on_ boolean := (select x.is_on from public.mail_power x);
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change billing'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Amounts required'; end if;
  for r in select x from jsonb_array_elements(p_rows) x join public.usages v on v.id = (x ->> 'id')::uuid and v.workspace_id = p_ws order by v.company_id, v.from_on, v.id loop
    select x.* into b from public.billing x join public.usages v on v.company_id = x.company_id where v.id = (r ->> 'id')::uuid for update of x;
    select * into u from public.usages v where v.id = (r ->> 'id')::uuid for update;
    c := case when jsonb_typeof(r -> 'count') = 'number' then (r ->> 'count')::numeric end;
    why := case when u.state <> 'open' then 'Already sent' when b.status = 'paused' then 'Billing is paused'
      when c is null or c < 0 or c > 99999999999 or c <> round(c, case when u.rate ->> 'kind' = 'unit' then 2 else 0 end) then 'Invalid number'
      when exists (select 1 from public.invoices i where i.id = u.invoice_id and i.status in ('void', 'held')) then 'This month was not charged' end;
    if why is null then
      most := (u.rate ->> 'most')::bigint;
      full_ := public.usage_amount(u.rate, c);
      if full_ > 99999999 then why := 'Total above the card payment limit'; end if;
    end if;
    if why is null and on_ and full_ > u.least then
      select * into mail from public.mail_payer(u.company_id);
      if mail.email is null then why := 'Email address required'; end if;
    end if;
    if why is not null then
      left_ := left_ || jsonb_build_object('id', u.id, 'why', why);
      continue;
    end if;
    u.count := c; u.amount := full_; u.extra := greatest(least(full_, most) - u.least, 0);
    if full_ > most and (r ->> 'ask')::boolean then
      update public.usages set count = c, amount = full_, extra = full_ - u.least, state = 'asked', entered_by = auth.uid(), entered_at = now() where id = u.id;
      perform public.mail_put(p_ws, 'usage_ask', 'usage-ask:' || u.id, mail.email, mail.name, public.mail_teammate(p_ws, auth.uid()), u.company_id, null, null, jsonb_build_object('usage', u.id));
      asked := asked + 1;
    elsif public.usage_total(u) < 50 then
      -- Nothing above the least, or less than a payment can be.
      update public.usages set count = c, amount = full_, extra = 0, state = 'none', entered_by = auth.uid(), entered_at = now() where id = u.id;
      none_ := none_ + 1;
    else
      update public.usages set count = c, amount = full_, extra = u.extra, state = 'told', charge_on = public.usage_day(b, u, 2), entered_by = auth.uid(), entered_at = now() where id = u.id;
      told := told || u.id;
    end if;
  end loop;
  perform public.usage_tell(told);
  return jsonb_build_object('told', cardinality(told), 'asked', asked, 'none', none_, 'left', left_);
end $$;

-- What they are asked to approve, in the words they agree to.
create function public.usage_asks(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'days', public.usage_days(u), 'words', public.usage_words(u), 'most', (u.rate ->> 'most')::bigint, 'amount', u.amount, 'least', u.least, 'total', public.usage_total(u), 'tax_bp', u.tax_bp,
      'statement', 'I approve a charge of ' || public.money_words(public.usage_total(u), u.currency) || ' for ' || u.name || ', ' || public.usage_days(u) || ', above the agreed maximum of ' || public.money_words((u.rate ->> 'most')::bigint, u.currency) || '.') order by u.from_on, u.name), '[]')
    from public.usages u where u.company_id = b.company_id and u.state = 'asked';
$$;
-- The most instead of the full amount: after a no, or when the agency doesn't want to wait.
create function public.usage_most(u public.usages, b public.billing) returns void language plpgsql security definer set search_path = '' as $$
begin
  u.extra := (u.rate ->> 'most')::bigint - u.least;
  update public.usages set extra = u.extra, state = case when public.usage_total(u) < 50 then 'none' else 'told' end, charge_on = case when public.usage_total(u) < 50 then null else public.usage_day(b, u, 2) end where id = u.id;
  perform public.usage_tell(array[u.id]);
end $$;
create function public.usage_cap(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; u public.usages;
begin
  b := public.billing_mine((select x.company_id from public.usages x where x.id = p_id));
  select * into u from public.usages x where x.id = p_id for update;
  if u.state <> 'asked' then raise exception 'No approval pending'; end if;
  perform public.usage_most(u, b);
end $$;
create function public.usage_remind(p_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare b public.billing; p record; u public.usages;
begin
  b := public.billing_mine((select x.company_id from public.usages x where x.id = p_id));
  select * into u from public.usages x where x.id = p_id;
  if u.state <> 'asked' then raise exception 'No approval pending'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  if exists (select 1 from public.emails e where e.company_id = b.company_id and e.kind = 'usage_ask' and e.data ->> 'usage' = u.id::text and e.created_at > now() - interval '20 hours') then return false; end if;
  select * into p from public.mail_payer(b.company_id);
  perform public.mail_put(b.workspace_id, 'usage_ask', 'usage-ask:' || gen_random_uuid(), p.email, p.name, public.mail_teammate(b.workspace_id, auth.uid()), b.company_id, null, null, jsonb_build_object('usage', u.id, 'again', true));
  return p.email is not null;
end $$;
create function public.usage_answer(p_token text, p_id uuid, p_yes boolean, p_statement text, p_name text) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; u public.usages; head jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb; words text;
begin
  select * into b from public.billing x where x.token = p_token for update;
  if b.company_id is null then raise exception 'Invalid link'; end if;
  if public.is_member(b.workspace_id) then raise exception 'Only the client can respond to this change'; end if;
  select * into u from public.usages x where x.id = p_id and x.company_id = b.company_id and x.state = 'asked' for update;
  select a ->> 'statement' into words from jsonb_array_elements(public.usage_asks(b)) a where (a ->> 'id')::uuid = p_id;
  if u.id is null or (p_yes and words is distinct from p_statement) then raise exception 'This change was updated. Please review it again.'; end if;
  if p_yes and length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'Full name required'; end if;
  update public.usages set answer = case when p_yes then 'approved' else 'declined' end, answered_at = now(), statement = case when p_yes then p_statement end, signed_name = case when p_yes then btrim(p_name) end,
    ip = left(head ->> 'x-forwarded-for', 200), browser = left(head ->> 'user-agent', 400) where id = u.id;
  -- They know the amount, so nothing has to be announced again.
  if p_yes then update public.usages set state = 'told', charge_on = public.usage_day(b, u, 0) where id = u.id;
  else perform public.usage_most(u, b); end if;
  perform public.mail_put(b.workspace_id, 'team_usage', 'usage-answer:' || u.id, (select x.email::text from auth.users x join public.workspace_members m on m.user_id = x.id and m.workspace_id = b.workspace_id where x.id = u.entered_by), null, null, b.company_id, null, null,
    jsonb_build_object('yes', p_yes, 'name', u.name, 'days', public.usage_days(u), 'amount', case when p_yes then u.amount else (u.rate ->> 'most')::bigint end, 'currency', u.currency));
end $$;

-- On the invoices ------------------------------------------------------------------------------------------------------------

create or replace function public.billing_invoice(b public.billing, p_day date) returns void language plpgsql security definer set search_path = '' as $$
declare d date := b.next_on; n date; owed int; now_ jsonb; sub bigint; total bigint; made boolean := false; last_one boolean := false; hold boolean; more jsonb; more_sub bigint; more_total bigint; inv uuid;
begin
  select sum(p.monthly) into total from public.billing_parts p where p.company_id = b.company_id and p.ended_on is null and not p.pending;
  if total is distinct from b.monthly then raise exception 'The services of client % don''t add up to their monthly total', b.company_id; end if;
  select count(*) into owed from public.invoices i where i.company_id = b.company_id and i.status = 'open';
  while d <= p_day and not last_one loop
    n := public.next_month(d, b.anchor);
    last_one := b.ending;
    total := public.billing_turn(b.company_id, d);
    select coalesce(jsonb_agg(public.rate_line(l, b.currency) order by p.created_at, k), '[]'), coalesce(sum((l ->> 'qty')::bigint * (l ->> 'price')::bigint), 0) into now_, sub
      from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) with ordinality x (l, k) where p.company_id = b.company_id and p.ended_on is null and not p.pending;
    -- After a long stop only the newest month is charged. The owner decides about the ones before it.
    hold := owed >= 2 or (n <= p_day and not last_one);
    -- What was announced for this day.
    select coalesce(jsonb_agg(public.usage_line(u) order by u.from_on, u.name), '[]'), coalesce(sum(u.extra), 0), coalesce(sum(public.usage_total(u)), 0) into more, more_sub, more_total
      from public.usages u where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= d and not hold;
    insert into public.invoices (workspace_id, company_id, client, status, due_on, period_to, lines, subtotal, tax, amount, currency)
      values (b.workspace_id, b.company_id, '', case when hold then 'held' else 'open' end, d, n - 1, now_ || more, sub + more_sub, total + more_total - sub - more_sub, total + more_total, b.currency) returning id into inv;
    if more <> '[]' then update public.usages u set state = 'charged', charged_id = inv where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= d; end if;
    perform public.usage_open(b.company_id, inv, d, n - 1);
    made := made or not hold;
    d := n;
  end loop;
  update public.billing set next_on = d, monthly = total,
    -- A new month joins what's owed, and the tries start again.
    failed_on = case when made and failed_on is not null and not needs_card then p_day else failed_on end,
    retry_on = case when made and failed_on is not null and not needs_card then p_day else retry_on end where company_id = b.company_id;
  if last_one then perform public.billing_close(b.company_id, p_day); end if;
end $$;

-- What was announced for a day without a monthly payment gets an invoice of its own.
create function public.usage_tick(p_now timestamptz, p_limit int) returns int language plpgsql security definer set search_path = '' as $$
declare r record; b public.billing; inv uuid; n int := 0;
begin
  for r in select distinct u.company_id, y.day from public.usages u join public.billing x on x.company_id = u.company_id cross join lateral (select public.billing_day(u.workspace_id, p_now) as day) y
      where u.state = 'told' and u.charge_on <= y.day and x.status <> 'paused' and not (x.status = 'active' and x.next_on <= y.day) limit p_limit loop
    select * into b from public.billing x where x.company_id = r.company_id for update skip locked;
    if b.company_id is null then continue; end if;
    insert into public.invoices (workspace_id, company_id, client, status, due_on, lines, subtotal, tax, amount, currency)
      select b.workspace_id, b.company_id, '', 'open', r.day, jsonb_agg(public.usage_line(u) order by u.from_on, u.name), sum(u.extra), sum(public.usage_total(u)) - sum(u.extra), sum(public.usage_total(u)), b.currency
        from public.usages u where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= r.day having count(*) > 0 returning id into inv;
    if inv is null then continue; end if;
    update public.usages u set state = 'charged', charged_id = inv where u.company_id = b.company_id and u.state = 'told' and u.charge_on <= r.day;
    n := n + 1;
  end loop;
  return n;
end $$;
select public.patch_function('public.billing_tick(timestamptz, integer)', $a$  return n;$a$, $b$  return n + public.usage_tick(p_now, p_limit);$b$);

create or replace function public.invoice_signed(q public.quotes, a public.pay_attempts, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare bought jsonb := case when a.plan = '[]' then public.quote_bought(q.lines, 'once') else '[]' end; today date := public.agency_today(q.workspace_id); has_month boolean := a.month > 0 and not a.joins and q.starts = 'sign'; sub bigint; total bigint := a.due; y public.payments; inv uuid;
begin
  select * into y from public.payments x where x.account_id = a.account_id and x.intent = p ->> 'intent';
  if a.plan <> '[]' then
    perform public.sale_signed(q, a, p, y);
    if not has_month then return; end if;
    total := a.month;
  end if;
  if has_month then bought := (select jsonb_agg(public.rate_line(l, q.currency) order by n) from jsonb_array_elements(public.quote_bought(q.lines, 'month')) with ordinality x (l, n)) || bought; end if;
  sub := public.lines_sum(bought);
  insert into public.invoices (workspace_id, company_id, client, quote_id, status, due_on, period_to, lines, subtotal, tax, amount, currency, method, payment_id, paid_at)
    values (q.workspace_id, q.company_id, '', q.id, case when y.state = 'processing' then 'processing' else 'paid' end, today, case when has_month then a.first_on - 1 end, bought, sub, total - sub, total, q.currency, coalesce(y.kind, 'card'),
      y.id, case when y.state = 'processing' then null else coalesce(y.paid_at, (p ->> 'at')::timestamptz, now()) end) returning id into inv;
  if has_month then perform public.usage_open(q.company_id, inv, today, a.first_on - 1); end if;
end $$;

-- Prices that change -----------------------------------------------------------------------------------------------------------

-- A yearly increase is one of the fixed prices.
select public.patch_function('public.parts_ahead(uuid, date, uuid)', $a$select case when y.due then$a$, $b$select case when y.due and not l ? 'rate' then$b$);
select public.patch_function('public.billing_price(uuid, text, bigint)', $a$  if p_price not between 0$a$, $b$  if l ? 'rate' and p_price is not null then raise exception 'A variable price changes with a renewal'; end if;
  if p_price not between 0$b$);
select public.patch_function('public.price_raise(uuid, uuid, date, jsonb)', $a$      when list is null or$a$, $b$      when exists (select 1 from jsonb_array_elements(r -> 'items') i join public.billing_parts p on p.quote_id = (i ->> 'quote')::uuid and p.company_id = b.company_id cross join lateral jsonb_array_elements(p.lines) l where l ->> 'id' = i ->> 'line' and l ? 'rate') then 'Variable price'
      when list is null or$b$);

-- What the client and the agency see ------------------------------------------------------------------------------------------

select public.patch_function('public.bill_open(text)', $a$'price', (l ->> 'price')::bigint) order by p.created_at, n), '[]')$a$, $b$'price', (l ->> 'price')::bigint, 'rule', public.rate_words(l, b.currency)) order by p.created_at, n), '[]')$b$);
select public.patch_function('public.bill_open(text)', $a$'terms', public.bill_terms(b),$a$, $b$'terms', public.bill_terms(b), 'asks', public.usage_asks(b),
    'extras', (select coalesce(jsonb_agg(jsonb_build_object('name', u.name, 'days', public.usage_days(u), 'note', public.usage_note(u), 'amount', public.usage_total(u), 'on', u.charge_on) order by u.charge_on, u.name), '[]') from public.usages u where u.company_id = b.company_id and u.state = 'told'),$b$);

-- Three days before the payment after the month, or once billing has ended.
create function public.usage_due(p_ws uuid, p_today date) returns setof public.usages language sql stable security definer set search_path = '' as $$
  select u.* from public.usages u join public.billing b on b.company_id = u.company_id join public.invoices i on i.id = u.invoice_id
    where u.workspace_id = p_ws and u.state = 'open' and b.status <> 'paused' and i.status not in ('void', 'held') and (u.to_on - 2 <= p_today or b.status = 'ended');
$$;
select public.patch_function('public.home_needs(uuid, date)', $a$    union all
    select 4, 2000, jsonb_build_object('kind', 'books'$a$, $b$    union all
    select 2, 3000, jsonb_build_object('kind', 'usage', 'count', t.n, 'clients', t.c, 'name', t.name, 'company', t.one, 'day', t.day, 'title', t.title) from (
      select count(*) n, count(distinct u.company_id) c, min(c.name) as name, case when count(distinct u.company_id) = 1 then min(u.company_id::text) end one, min(u.to_on) + 1 as day, case when count(*) = 1 then min(u.name) end title from public.usage_due(p_ws, p_today) u join public.companies c on c.id = u.company_id) t where t.n > 0 and public.is_admin(p_ws)
    union all
    select 5, 3000, jsonb_build_object('kind', 'over', 'count', t.n, 'clients', t.c, 'name', t.name, 'company', t.one, 'day', t.day, 'title', t.title) from (
      select count(*) n, count(distinct u.company_id) c, min(c.name) as name, case when count(distinct u.company_id) = 1 then min(u.company_id::text) end one, min(u.entered_at) as day, case when count(*) = 1 then min(u.name) end title from public.usages u join public.companies c on c.id = u.company_id where u.workspace_id = p_ws and u.state = 'asked') t where t.n > 0
    union all
    select 4, 2000, jsonb_build_object('kind', 'books'$b$);
-- What was announced shows among the scheduled payments, on its own row.
select public.patch_function('public.scheduled(uuid)', $a$b.status = 'active'
    union all$a$, $b$b.status = 'active'
    union all
    select u.charge_on, c.name, 0, jsonb_build_object('id', c.id || ':' || u.charge_on, 'what', 'usage', 'company', c.id, 'name', c.name, 'day', u.charge_on, 'amount', sum(public.usage_total(u)), 'currency', u.currency, 'payment', string_agg(u.name, ', ' order by u.name),
        'card', (select jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4) from public.cards k where k.company_id = c.id and not b.needs_card))
      from public.usages u join public.companies c on c.id = u.company_id join public.billing b on b.company_id = c.id where u.workspace_id = p_ws and public.is_member(p_ws) and u.state = 'told' and b.status <> 'paused' group by c.id, c.name, u.charge_on, u.currency, b.needs_card
    union all$b$);
select public.patch_function('public.week_tick(timestamptz)', $a$      'failed', (select$a$, $b$      'numbers', (select count(*) from public.usage_due(w.id, w.today + 4)),
      'failed', (select$b$);
select public.patch_function('public.week_tick(timestamptz)', $a$(facts ->> 'pending')::int = 0 then$a$, $b$(facts ->> 'pending')::int = 0 and (facts ->> 'numbers')::int = 0 then$b$);

revoke execute on function public.usage_open(uuid, uuid, date, date), public.usage_day(public.billing, public.usages, int), public.usage_tell(uuid[]), public.usages_enter(uuid, jsonb), public.usage_asks(public.billing), public.usage_most(public.usages, public.billing), public.usage_cap(uuid), public.usage_remind(uuid),
  public.usage_answer(text, uuid, boolean, text, text), public.usage_tick(timestamptz, int), public.usage_due(uuid, date), public.billing_room(uuid) from public, anon, authenticated;
grant execute on function public.usages_enter(uuid, jsonb), public.usage_cap(uuid), public.usage_remind(uuid) to authenticated;
-- Used by the checks on tables people write to themselves.
grant execute on function public.rate_ok(jsonb) to authenticated, service_role;
grant execute on function public.usage_answer(text, uuid, boolean, text, text) to anon, authenticated;
drop function public.patch_function(regprocedure, text, text);
