-- Renewals and price increases (docs/logic.md, section 28).
-- What a client pays can change on a day that's still to come: an increase they approved, a renewal they signed, or a yearly
-- increase that was in their first quote. All three wait in the tables below. parts_ahead works out what a day's charge is made
-- of, and the monthly run makes it so just before it writes that day's invoice. So no month can have both prices.

create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

-- Tables -----------------------------------------------------------------------------------------------------------------

-- renews: the running services this quote replaces, by the quote each came from. renew_on: not before this day.
-- yearly_bp: how much its monthly services go up each year, in hundredths of a percent. The client agrees to it by signing.
alter table public.quotes add column renews uuid[], add column renew_on date, add column yearly_bp int not null default 0 check (yearly_bp between 0 and 2500);
grant insert (yearly_bp), update (yearly_bp) on public.quotes to authenticated;
create index quotes_renews on public.quotes (company_id) where renews is not null;

-- pending: signed, and not running until from_on. replaced_by: the quote of the renewal that ends this one on its own first day.
-- Not a foreign key: a second one to quotes would make every read of a part with its quote ask which is meant.
-- raise_on: the day of the next yearly increase. told_on: when the client was told about it.
alter table public.billing_parts add column pending boolean not null default false, add column replaced_by uuid,
  add column yearly_bp int not null default 0, add column raise_on date, add column told_on date;

-- One change can hold several services. quote_id, line and price stay the first of them.
-- from_on: not before this day, or null for the next charge. raise_id: the increase it was sent with.
alter table public.billing_changes add column items jsonb not null default '[]', add column from_on date, add column raise_id uuid, add column applied_at timestamptz;
update public.billing_changes h set applied_at = case when h.state = 'approved' then h.answered_at end,
  items = jsonb_build_array(jsonb_build_object('quote', h.quote_id, 'line', h.line, 'price', h.price) || coalesce((select jsonb_build_object('name', l ->> 'name', 'qty', (l ->> 'qty')::int, 'was', (l ->> 'price')::bigint)
    from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) l where p.quote_id = h.quote_id and l ->> 'id' = h.line), '{}'));
create index billing_changes_raise on public.billing_changes (raise_id) where raise_id is not null;
create index billing_changes_waiting on public.billing_changes (company_id) where state = 'approved' and applied_at is null;
create index billing_changes_recent on public.billing_changes (workspace_id, created_at desc);

alter table public.workspaces add column week_mail boolean not null default true;
grant update (week_mail) on public.workspaces to authenticated;

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[''quote''::text' in d) = 0 then raise exception 'The kinds of email are listed another way: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || replace(d, 'ARRAY[''quote''::text', 'ARRAY[''price_reminder''::text, ''yearly_increase''::text, ''team_week''::text, ''quote''::text');
end $$;

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'views_object_check');
begin
  if position('ARRAY[''company''::text' in d) = 0 then raise exception 'The lists with views are named another way: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || replace(d, 'ARRAY[''company''::text', 'ARRAY[''increase''::text, ''company''::text');
end $$;

-- What a day's charge is made of -------------------------------------------------------------------------------------------

-- The services a client pays for in the charge of p_day, with their prices that day. p_change is counted as if it were approved.
create function public.parts_ahead(p_company uuid, p_day date, p_change uuid default null) returns table (quote_id uuid, created_at timestamptz, lines jsonb, tax_bp int, monthly bigint, raised boolean) language sql stable security definer set search_path = '' as $$
  select p.quote_id, p.created_at, f.lines, p.tax_bp, (public.quote_totals(f.lines, p.tax_bp) ->> 'month')::bigint, y.due
  from public.billing_parts p
    cross join lateral (select coalesce(p.yearly_bp > 0 and p.raise_on <= p_day and p.told_on <= p_day - 30, false) due) y
    cross join lateral (select coalesce(jsonb_agg(case when z.price = (l ->> 'price')::bigint then l else l || jsonb_build_object('price', z.price) end order by n), '[]') lines
      from jsonb_array_elements(p.lines) with ordinality x (l, n)
        cross join lateral (select coalesce((select (i ->> 'price')::bigint from public.billing_changes h cross join lateral jsonb_array_elements(h.items) i
          where h.company_id = p_company and (h.id = p_change or (h.state = 'approved' and h.applied_at is null)) and coalesce(h.from_on, p_day) <= p_day
            and (i ->> 'quote')::uuid = p.quote_id and i ->> 'line' = l ->> 'id' order by h.created_at desc limit 1), (l ->> 'price')::bigint) price) s
        cross join lateral (select case when y.due then least((s.price * (10000 + p.yearly_bp) + 5000) / 10000, 99999999) else s.price end price) z) f
  where p.company_id = p_company and p.ended_on is null and (not p.pending or p.from_on <= p_day)
    and not exists (select 1 from public.billing_parts n where n.quote_id = p.replaced_by and n.ended_on is null and n.from_on <= p_day);
$$;
create function public.billing_ahead(p_company uuid, p_day date) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(a.monthly), 0)::bigint from public.parts_ahead(p_company, p_day) a;
$$;

-- Makes the services what they are on p_day, and gives their total. The caller holds the billing row and writes the total.
create function public.billing_turn(p_company uuid, p_day date) returns bigint language plpgsql security definer set search_path = '' as $$
declare now_ jsonb; total bigint;
begin
  select coalesce(jsonb_agg(to_jsonb(a)), '[]'), coalesce(sum(a.monthly), 0) into now_, total from public.parts_ahead(p_company, p_day) a;
  -- A term that ended with the old agreement isn't one of the new.
  update public.billing b set min_until = null where b.company_id = p_company and b.min_until <= p_day
    and exists (select 1 from public.billing_parts p join public.quotes q on q.id = p.quote_id where p.company_id = p_company and p.ended_on is null and p.pending and p.from_on <= p_day and q.min_months = 0);
  update public.billing_parts p set ended_on = p_day where p.company_id = p_company and p.ended_on is null and (not p.pending or p.from_on <= p_day) and not exists (select 1 from jsonb_array_elements(now_) a where (a ->> 'quote_id')::uuid = p.quote_id);
  update public.billing_parts p set lines = a -> 'lines', monthly = (a ->> 'monthly')::bigint, pending = false,
      raise_on = case when (a ->> 'raised')::boolean then (select min(d)::date from generate_series(p.raise_on + interval '1 year', p_day + interval '2 years', interval '1 year') d where d > p_day) else p.raise_on end,
      told_on = case when (a ->> 'raised')::boolean then null else p.told_on end
    from jsonb_array_elements(now_) a where p.quote_id = (a ->> 'quote_id')::uuid and p.ended_on is null and (a ->> 'monthly')::bigint > 0;
  update public.billing_changes h set applied_at = now() where h.company_id = p_company and h.state = 'approved' and h.applied_at is null and coalesce(h.from_on, p_day) <= p_day;
  return total;
end $$;

-- What counts from the next charge counts now. The rest waits for its day.
create function public.billing_now(p_company uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; total bigint;
begin
  select * into b from public.billing x where x.company_id = p_company for update;
  total := public.billing_turn(p_company, b.next_on);
  update public.billing set monthly = total where company_id = p_company and monthly <> total;
end $$;

-- The next day the total changes by itself, or null. { on, monthly, why }
create function public.billing_soon(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', s.day, 'monthly', public.billing_ahead(b.company_id, s.day), 'why', s.why) from (
    select greatest(b.next_on, public.billing_from(w.on_, b.anchor)) as day, w.why from (
      select h.from_on on_, 'increase' why from public.billing_changes h where h.company_id = b.company_id and h.state = 'approved' and h.applied_at is null
      union all select p.from_on, 'renewal' from public.billing_parts p where p.company_id = b.company_id and p.pending and p.ended_on is null
      union all select greatest(p.raise_on, p.told_on + 30), 'yearly' from public.billing_parts p where p.company_id = b.company_id and not p.pending and p.ended_on is null and p.yearly_bp > 0 and p.told_on is not null) w) s
  where b.status <> 'ended' and not (b.ending and s.day > b.next_on) order by s.day, s.why limit 1;
$$;

-- The monthly run --------------------------------------------------------------------------------------------------------

-- As before, but each day's services are worked out for that day, just before its invoice is written.
create or replace function public.billing_invoice(b public.billing, p_day date) returns void language plpgsql security definer set search_path = '' as $$
declare d date := b.next_on; n date; owed int; now_ jsonb; sub bigint; total bigint; made boolean := false; last_one boolean := false; hold boolean;
begin
  select sum(p.monthly) into total from public.billing_parts p where p.company_id = b.company_id and p.ended_on is null and not p.pending;
  if total is distinct from b.monthly then raise exception 'The services of client % don''t add up to their monthly total', b.company_id; end if;
  select count(*) into owed from public.invoices i where i.company_id = b.company_id and i.status = 'open';
  while d <= p_day and not last_one loop
    n := public.next_month(d, b.anchor);
    last_one := b.ending;
    total := public.billing_turn(b.company_id, d);
    select coalesce(jsonb_agg(l order by p.created_at, k), '[]'), coalesce(sum((l ->> 'qty')::bigint * (l ->> 'price')::bigint), 0) into now_, sub
      from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) with ordinality x (l, k) where p.company_id = b.company_id and p.ended_on is null and not p.pending;
    -- After a long stop only the newest month is charged. The owner decides about the ones before it.
    hold := owed >= 2 or (n <= p_day and not last_one);
    insert into public.invoices (workspace_id, company_id, client, status, due_on, period_to, lines, subtotal, tax, amount, currency)
      values (b.workspace_id, b.company_id, '', case when hold then 'held' else 'open' end, d, n - 1, now_, sub, total - sub, total, b.currency);
    made := made or not hold;
    d := n;
  end loop;
  update public.billing set next_on = d, monthly = total,
    -- A new month joins what's owed, and the tries start again.
    failed_on = case when made and failed_on is not null and not needs_card then p_day else failed_on end,
    retry_on = case when made and failed_on is not null and not needs_card then p_day else retry_on end where company_id = b.company_id;
  if last_one then perform public.billing_close(b.company_id, p_day); end if;
end $$;
select public.patch_function('public.billing_close(uuid, date)', $a$and state = 'open'$a$, $b$and (state = 'open' or (state = 'approved' and applied_at is null))$b$);

-- Price changes ------------------------------------------------------------------------------------------------------------

-- What a waiting change would do. The first service keeps the old names, for a page that was open before this.
create or replace function public.change_terms(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select (i.list -> 0) || jsonb_build_object('id', h.id, 'items', i.list, 'on', t.day, 'monthly', t.total,
    'statement', 'I approve a new monthly total of ' || public.money_words(t.total, b.currency) || case when b.status = 'paused' and t.day <= b.next_on then ' once billing resumes' else ' from ' || to_char(t.day, 'FMMonth FMDD, YYYY') end || ' until the agreement ends.')
  from public.billing_changes h
    cross join lateral (select jsonb_agg(jsonb_build_object('service', l ->> 'name', 'was', (l ->> 'price')::bigint, 'price', (x ->> 'price')::bigint, 'qty', (l ->> 'qty')::int) order by n) list
      from jsonb_array_elements(h.items) with ordinality e (x, n) join public.billing_parts p on p.quote_id = (x ->> 'quote')::uuid and p.ended_on is null and not p.pending cross join lateral jsonb_array_elements(p.lines) l where l ->> 'id' = x ->> 'line') i
    cross join lateral (select s.day, (select coalesce(sum(a.monthly), 0)::bigint from public.parts_ahead(b.company_id, s.day, h.id) a) total
      from (select case when h.from_on is null then b.next_on else greatest(b.next_on, public.billing_from(h.from_on, b.anchor)) end as day) s) t
  where h.company_id = b.company_id and h.state = 'open' and i.list is not null;
$$;
select public.patch_function('public.bill_answer(text, uuid, boolean, text, text)', $a$perform public.billing_apply(b, h.quote_id, h.line, h.price)$a$, $b$perform public.billing_now(b.company_id)$b$);

-- As before, with the increases that wait for their day.
create or replace function public.billing_price(p_quote uuid, p_line text, p_price bigint) returns text language plpgsql security definer set search_path = '' as $$
declare b public.billing; p public.billing_parts; m bigint; total bigint; l jsonb;
begin
  b := public.billing_mine((select x.company_id from public.billing_parts x where x.quote_id = p_quote));
  select * into p from public.billing_parts x where x.quote_id = p_quote and x.ended_on is null and not x.pending;
  select e into l from jsonb_array_elements(p.lines) e where e ->> 'id' = p_line;
  if l is null then raise exception 'Service not found'; end if;
  if p_price not between 0 and 99999999 then raise exception 'Invalid price'; end if;
  m := (public.quote_totals(public.line_priced(p.lines, p_line, p_price), p.tax_bp) ->> 'month')::bigint;
  total := b.monthly - p.monthly + m;
  if total = 0 then raise exception 'The last service can''t be removed. Please end billing instead.'; end if;
  if total < 50 then raise exception 'Total below the card payment minimum'; end if;
  if total > 99999999 then raise exception 'Total above the card payment limit'; end if;
  if m > p.monthly and p.replaced_by is not null then raise exception 'A signed renewal already replaces this service'; end if;
  if m > p.monthly and exists (select 1 from public.billing_changes h where h.company_id = b.company_id and h.state = 'approved' and h.applied_at is null) then raise exception 'An approved increase is already scheduled. Please cancel it first.'; end if;
  update public.billing_changes set state = 'cancelled', answered_at = now() where company_id = b.company_id and state = 'open';
  if m > p.monthly then
    insert into public.billing_changes (workspace_id, company_id, quote_id, line, price, items) values (b.workspace_id, b.company_id, p_quote, p_line, p_price,
      jsonb_build_array(jsonb_build_object('quote', p_quote, 'line', p_line, 'price', p_price, 'was', (l ->> 'price')::bigint, 'name', l ->> 'name', 'qty', (l ->> 'qty')::int)));
    return 'approval';
  end if;
  -- The newest word on a service wins: an increase of it that was still to come is dropped.
  update public.billing_changes h set items = x.rest, state = case when x.rest = '[]' then 'cancelled' else h.state end
    from (select c.id, (select coalesce(jsonb_agg(i order by n), '[]') from jsonb_array_elements(c.items) with ordinality e (i, n) where (i ->> 'quote')::uuid <> p_quote or i ->> 'line' <> p_line) rest from public.billing_changes c
      where c.company_id = b.company_id and c.state = 'approved' and c.applied_at is null) x where h.id = x.id and h.items <> x.rest;
  perform public.billing_apply(b, p_quote, p_line, p_price);
  return 'changed';
end $$;
select public.patch_function('public.billing_price_cancel(uuid)', $a$and state = 'open'$a$, $b$and (state = 'open' or (state = 'approved' and applied_at is null))$b$);

-- One increase for many clients. p_rows: [{ company, items: [{ quote, line, was, price }] }]. Each client gets their own change
-- to approve. One that can't have it is left out and named, and never stops the others. The same p_id again changes nothing.
create function public.price_raise(p_id uuid, p_ws uuid, p_from date, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; b public.billing; who text; why text; list jsonb; total bigint; left_ jsonb := '[]'; made int := 0; h uuid; today date;
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change billing'; end if;
  if p_id is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Clients required'; end if;
  today := public.agency_today(p_ws);
  if p_from < today or p_from > today + 366 then raise exception 'Start date must be within a year'; end if;
  perform pg_advisory_xact_lock(hashtextextended('price_raise:' || p_id::text, 0));
  select count(*) into made from public.billing_changes x where x.raise_id = p_id and x.workspace_id = p_ws;
  if made > 0 then return jsonb_build_object('made', made, 'left', '[]'::jsonb); end if;
  for r in select x from jsonb_array_elements(p_rows) x order by x ->> 'company' loop
    select c.name into who from public.companies c where c.id = (r ->> 'company')::uuid and c.workspace_id = p_ws;
    if who is null then continue; end if;
    select * into b from public.billing x where x.company_id = (r ->> 'company')::uuid for update;
    -- What they pay for today, for each service asked about.
    select jsonb_agg(jsonb_build_object('quote', p.quote_id, 'line', l ->> 'id', 'price', (i ->> 'price')::bigint, 'was', (l ->> 'price')::bigint, 'name', l ->> 'name', 'qty', (l ->> 'qty')::int) order by n) into list
      from jsonb_array_elements(r -> 'items') with ordinality e (i, n) join public.billing_parts p on p.quote_id = (i ->> 'quote')::uuid and p.company_id = b.company_id and p.ended_on is null and not p.pending
        cross join lateral jsonb_array_elements(p.lines) l where l ->> 'id' = i ->> 'line' and (l ->> 'price')::bigint = (i ->> 'was')::bigint;
    why := case when b.company_id is null or b.status = 'ended' then 'No monthly billing' when b.ending then 'Final payment already set'
      when exists (select 1 from public.billing_parts p where p.company_id = b.company_id and p.pending and p.ended_on is null) then 'Renewal already signed'
      when exists (select 1 from public.billing_changes x where x.company_id = b.company_id and x.state = 'open') then 'Price change already pending'
      when exists (select 1 from public.billing_changes x where x.company_id = b.company_id and x.state = 'approved' and x.applied_at is null) then 'Increase already approved'
      when list is null or jsonb_array_length(list) <> jsonb_array_length(r -> 'items') then 'Price changed since'
      when exists (select 1 from jsonb_array_elements(list) i where (i ->> 'price')::bigint not between (i ->> 'was')::bigint + 1 and 99999999) then 'New price not higher' end;
    if why is null then
      insert into public.billing_changes (workspace_id, company_id, quote_id, line, price, items, from_on, raise_id)
        values (p_ws, b.company_id, (list -> 0 ->> 'quote')::uuid, list -> 0 ->> 'line', (list -> 0 ->> 'price')::bigint, list, p_from, p_id) returning id into h;
      select (public.change_terms(b) ->> 'monthly')::bigint into total;
      if total > 99999999 then
        why := 'Total above the card payment limit';
        delete from public.billing_changes where id = h;
        delete from public.emails where once = 'change:' || h;
      end if;
    end if;
    if why is null then made := made + 1; else left_ := left_ || jsonb_build_object('company', r ->> 'company', 'name', who, 'why', why); end if;
  end loop;
  return jsonb_build_object('made', made, 'left', left_);
end $$;

-- One more email to everyone who hasn't answered. Not to someone who got one in the last 20 hours. Gives how many went.
create function public.price_remind(p_ws uuid, p_change uuid default null) returns int language plpgsql security definer set search_path = '' as $$
declare h record; p record; n int := 0;
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change billing'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  for h in select x.* from public.billing_changes x where x.workspace_id = p_ws and x.state = 'open' and (p_change is null or x.id = p_change)
      and not exists (select 1 from public.emails e where e.company_id = x.company_id and e.kind in ('price_change', 'price_reminder') and e.data ->> 'change' = x.id::text and e.created_at > now() - interval '20 hours') order by x.created_at for update of x loop
    select * into p from public.mail_payer(h.company_id);
    if p.email is null then continue; end if;
    perform public.mail_put(p_ws, 'price_reminder', 'change-again:' || gen_random_uuid(), p.email, p.name, public.mail_teammate(p_ws, auth.uid()), h.company_id, null, null, jsonb_build_object('change', h.id));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Takes a yearly increase out of what a client agreed to. It can't be put in or made higher without a new agreement.
create function public.billing_yearly_stop(p_quote uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing := public.billing_mine((select x.company_id from public.billing_parts x where x.quote_id = p_quote));
begin
  update public.billing_parts set yearly_bp = 0, raise_on = null, told_on = null where quote_id = p_quote and company_id = b.company_id;
end $$;

-- Renewals ---------------------------------------------------------------------------------------------------------------

-- What a renewal takes the place of: the services it was made from, and any other renewal of the same ones.
create function public.renewal_parts(q public.quotes) returns setof public.billing_parts language sql stable security definer set search_path = '' as $$
  select p.* from public.billing_parts p join public.quotes o on o.id = p.quote_id where p.company_id = q.company_id and p.ended_on is null and p.quote_id <> q.id and (p.quote_id = any (q.renews) or o.renews && q.renews);
$$;

-- A draft with everything the client pays for now. p_prices: [{ quote, line, price }] for the ones that change.
create function public.quote_renew(p_company uuid, p_prices jsonb default '[]', p_months int default null, p_from date default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare b public.billing; src public.quotes; made uuid; list jsonb; ids uuid[]; was int;
begin
  select * into b from public.billing x where x.company_id = p_company for update;
  if b.company_id is null or not public.is_member(b.workspace_id) then raise exception 'Billing not found'; end if;
  if b.status = 'ended' then raise exception 'Billing has ended. Please create a new quote.'; end if;
  if exists (select 1 from public.billing_parts p where p.company_id = p_company and p.pending and p.ended_on is null) then raise exception 'Renewal already signed'; end if;
  select q.number into was from public.quotes q where q.company_id = p_company and q.renews is not null and (q.status = 'draft' or (q.status in ('sent', 'viewed') and q.expires_on >= public.agency_today(q.workspace_id)) or (q.status = 'signed' and q.paid_at is null and q.pay_by >= public.agency_today(q.workspace_id))) order by q.number desc limit 1;
  if was is not null then raise exception 'Renewal already open: quote %', was; end if;
  select q.* into src from public.billing_parts p join public.quotes q on q.id = p.quote_id where p.company_id = p_company and p.ended_on is null order by p.created_at desc limit 1;
  select array_agg(p.quote_id) into ids from public.billing_parts p where p.company_id = p_company and p.ended_on is null;
  select jsonb_agg((l - 'pack') || jsonb_build_object('id', left(md5(p.quote_id::text || (l ->> 'id')), 12), 'optional', false, 'picked', false,
      'price', coalesce((select (x ->> 'price')::bigint from jsonb_array_elements(p_prices) x where (x ->> 'quote')::uuid = p.quote_id and x ->> 'line' = l ->> 'id'), (l ->> 'price')::bigint)) order by p.created_at, n) into list
    from public.billing_parts p cross join lateral jsonb_array_elements(p.lines) with ordinality e (l, n) where p.company_id = p_company and p.ended_on is null;
  insert into public.quotes (workspace_id, company_id, contact_id, second_id, contract_id, title, lines, tax_bp, starts, min_months, yearly_bp, renews, renew_on)
    values (b.workspace_id, p_company, src.contact_id, src.second_id, src.contract_id, left(case when src.renews is null then 'Renewal: ' else '' end || src.title, 200), list, src.tax_bp, 'sign', coalesce(p_months, src.min_months), src.yearly_bp, ids,
      coalesce(p_from, case when b.min_until > b.next_on then public.billing_from(b.min_until, b.anchor) end)) returning id into made;
  return made;
end $$;

-- The first charge a quote's monthly services are part of, for a client who already pays monthly.
create function public.joins_on(q public.quotes, b public.billing) returns date language sql stable security definer set search_path = '' as $$
  select case when q.renews is null or q.renew_on is null then b.next_on else greatest(b.next_on, public.billing_from(q.renew_on, b.anchor)) end;
$$;

-- The sentence they agree to: a renewal's total without what it replaces, from its own first charge.
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$later jsonb := '[]'; sub bigint;$a$, $b$later jsonb := '[]'; sub bigint; total bigint;$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$when joins then b.next_on when$a$, $b$when joins then public.joins_on(q, b) when$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$  sums := public.and_list($a$, $b$  -- What they'll pay each month from that day.
  total := m + case when joins and m > 0 then (select coalesce(sum(a.monthly), 0)::bigint from public.parts_ahead(q.company_id, first_on) a where q.renews is null or a.quote_id not in (select r.quote_id from public.renewal_parts(q) r)) else 0 end;
  sums := public.and_list($b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$public.money_words(b.monthly + m, cur)$a$, $b$public.money_words(total, cur)$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$case when b.status = 'paused' then ' once billing resumes'$a$, $b$case when b.status = 'paused' and first_on <= b.next_on then ' once billing resumes'$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$|| ' until the agreement ends' end], null)$a$, $b$|| ' until the agreement ends'
      || case when q.yearly_bp > 0 then ', with a yearly increase of ' || trim_scale(q.yearly_bp / 100.0) || '%' || case when joins and q.renews is null then ' on the services in this quote' else '' end else '' end end], null)$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$case when m > 0 then m + coalesce(b.monthly, 0) else 0 end$a$, $b$case when m > 0 then total else 0 end$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$'first_on', case when b.status = 'paused' then null$a$, $b$'first_on', case when b.status = 'paused' and first_on <= b.next_on then null$b$);

-- Paid: a renewal waits for its first charge and then takes the place of the others. Everything else joins at once, as before.
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$declare b public.billing;$a$, $b$declare swap boolean := false; b public.billing;$b$);
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$    base := case when a.joins$a$, $b$    swap := q.renews is not null and b.company_id is not null and b.status <> 'ended';
    base := case when swap then greatest(b.next_on, a.first_on) when a.joins$b$);
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$    else
      -- Work added$a$, $b$    elsif swap then
      update public.billing_changes h set state = 'cancelled', answered_at = now() where h.company_id = q.company_id and h.state = 'open';
      update public.billing_parts p set replaced_by = q.id where p.quote_id in (select r.quote_id from public.renewal_parts(q) r where not r.pending);
      update public.billing_parts p set ended_on = today where p.quote_id in (select r.quote_id from public.renewal_parts(q) r where r.pending);
      update public.billing set min_until = greatest(b.min_until, until), ending = false where company_id = q.company_id;
    else
      -- Work added$b$);
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$lines, tax_bp, monthly, from_on)$a$, $b$lines, tax_bp, monthly, from_on, pending, yearly_bp, raise_on)$b$);
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$q.tax_bp, a.month, a.first_on);$a$, $b$q.tax_bp, a.month, case when swap then base else a.first_on end, swap, q.yearly_bp, case when q.yearly_bp > 0 then (base + interval '1 year')::date end);
    if swap then perform public.billing_now(q.company_id); end if;$b$);

select public.patch_function('public.quote_open(text)', $a$'min_months', q.min_months,$a$, $b$'min_months', q.min_months, 'yearly_bp', q.yearly_bp,
    'renews', case when q.renews is not null then (select jsonb_build_object('on', public.joins_on(q, x), 'monthly', x.monthly) from public.billing x where x.company_id = q.company_id and x.status <> 'ended') end,$b$);

-- What everyone sees -------------------------------------------------------------------------------------------------------

select public.patch_function('public.bill_open(text)', $a$'monthly', b.monthly,$a$, $b$'monthly', b.monthly, 'next_amount', public.billing_ahead(b.company_id, b.next_on), 'soon', public.billing_soon(b),$b$);
select public.patch_function('public.bill_open(text)', $a$p.company_id = b.company_id and p.ended_on is null$a$, $b$p.company_id = b.company_id and p.ended_on is null and not p.pending$b$);
-- A new card is for what the next charge will be, and for the changes they already agreed to.
create or replace function public.bill_terms(b public.billing) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('owed', owed, 'ready', coalesce((select s.charges_enabled from public.stripe_accounts s where s.workspace_id = b.workspace_id), false),
    'started', exists (select 1 from public.collections c where c.company_id = b.company_id and c.state = 'open'),
    'last', (select c.way from public.collections c where c.company_id = b.company_id and c.how = 'page' order by c.created_at desc limit 1), 'ways', ways, 'statement', ways -> 0 ->> 'statement')
  from (select coalesce(sum(o.amount), 0)::bigint owed from public.owed_now(b.company_id) o) s
    cross join lateral (select public.money_words(public.billing_ahead(b.company_id, b.next_on), b.currency) monthly,
      case when exists (select 1 from public.billing_changes h where h.company_id = b.company_id and h.state = 'approved' and h.applied_at is null and h.from_on > b.next_on)
        or exists (select 1 from public.billing_parts p where p.company_id = b.company_id and p.ended_on is null and (p.yearly_bp > 0 or (p.pending and p.from_on > b.next_on))) then ', with the price changes already agreed' else '' end more) v
    cross join lateral (select jsonb_agg(jsonb_build_object('way', u.way, 'kind', u.way, 'statement',
      'I authorize ' || (select w.name from public.workspaces w where w.id = b.workspace_id) || ' to ' || public.pay_verb(u.way, false, null, null) || ' ' || concat_ws(' and ',
        case when owed > 0 then public.money_words(owed, b.currency) || ' today' end,
        case when b.status = 'ended' then null when b.ending then v.monthly || ' on ' || to_char(b.next_on, 'FMMonth FMDD, YYYY')
          else v.monthly || ' every month ' || case when b.status = 'paused' then 'once billing resumes' else 'from ' || to_char(b.next_on, 'FMMonth FMDD, YYYY') end || ' until the agreement ends' || v.more end) || '.') order by u.n) ways
      from unnest(public.pay_ways(b.workspace_id, b.currency)) with ordinality u (way, n)) t;
$$;
select public.patch_function('public.scheduled(uuid)', $a$'day', b.next_on, 'amount', b.monthly,$a$, $b$'day', b.next_on, 'amount', public.billing_ahead(b.company_id, b.next_on),$b$);

-- Ending agreements: with the renewal that's on its way, and without the ones already renewed.
select public.patch_function('public.home_agreed(uuid)', $a$'day', d.day, 'amount', b.monthly, 'currency', b.currency) row_
        from public.billing b join public.companies c on c.id = b.company_id cross join lateral (select case when b.ending$a$, $b$'day', d.day, 'amount', b.monthly, 'currency', b.currency,
          'renewal', (select jsonb_build_object('quote', q.id, 'number', q.number, 'status', q.status) from public.quotes q where q.company_id = b.company_id and q.renews is not null and q.paid_at is null and (q.status = 'draft' or (q.status in ('sent', 'viewed') and q.expires_on >= today) or (q.status = 'signed' and q.pay_by >= today)) order by q.number desc limit 1)) row_
        from public.billing b join public.companies c on c.id = b.company_id cross join lateral (select case when b.ending$b$);
select public.patch_function('public.home_agreed(uuid)', $a$b.status = 'active' and (b.ending or b.min_until between today and today + 60)$a$, $b$b.status = 'active' and (b.ending or b.min_until between today and today + 60) and not exists (select 1 from public.billing_parts p where p.company_id = b.company_id and p.pending and p.ended_on is null)$b$);
-- Increases sent together are one open item, not one for each client.
select public.patch_function('public.home_needs_agreed(uuid, date)', $a$h.state = 'open' and h.created_at < now() - interval '2 days'$a$, $b$h.state = 'open' and h.created_at < now() - interval '2 days' and not exists (select 1 from public.billing_changes o where o.raise_id = h.raise_id and o.id <> h.id and o.state = 'open')
    union all
    select 8, 'raise', min(h.created_at), jsonb_build_object('raise', h.raise_id, 'count', count(*), 'day', min(h.created_at)) from public.billing_changes h
      where h.workspace_id = p_ws and h.state = 'open' and h.raise_id is not null and h.created_at < now() - interval '2 days' group by h.raise_id having count(*) > 1$b$);

-- Emails -----------------------------------------------------------------------------------------------------------------

-- A total that went down on its own day was announced before, so it isn't news again.
select public.patch_function('public.mail_billing()', $a$if new.monthly < old.monthly and$a$, $b$if new.monthly < old.monthly and new.next_on = old.next_on and$b$);
select public.patch_function('public.mail_tick(timestamptz)', $a$  -- The next charge isn't what the last one was.$a$, $b$  perform public.increase_tick(p_now);
  perform public.week_tick(p_now);

  -- The next charge isn't what the last one was.$b$);
select public.patch_function('public.mail_tick(timestamptz)', $a$x.was <> b.monthly and$a$, $b$x.was <> public.billing_ahead(b.company_id, b.next_on) and$b$);

-- A yearly increase is announced five weeks ahead, and counts only when it was announced at least 30 days before.
create function public.increase_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare r record; p record; b public.billing; on_day date;
begin
  for r in select x.quote_id, x.company_id, x.raise_on, l.today from public.billing_parts x join public.billing g on g.company_id = x.company_id join public.workspaces w on w.id = x.workspace_id cross join lateral (select (p_now at time zone w.timezone)::date today) l
      where x.yearly_bp > 0 and x.told_on is null and x.ended_on is null and not x.pending and x.replaced_by is null and x.raise_on <= l.today + 35 and g.status = 'active' and not g.ending loop
    select * into p from public.mail_payer(r.company_id);
    if p.email is null then continue; end if;
    select * into b from public.billing x where x.company_id = r.company_id for update;
    update public.billing_parts set told_on = r.today where quote_id = r.quote_id and told_on is null;
    if not found then continue; end if;
    on_day := greatest(b.next_on, public.billing_from(greatest(r.raise_on, r.today + 30), b.anchor));
    perform public.mail_put(b.workspace_id, 'yearly_increase', 'yearly:' || r.quote_id || ':' || r.raise_on, p.email, p.name, public.mail_teammate(b.workspace_id, null), r.company_id, null, null,
      jsonb_build_object('on', on_day, 'was', b.monthly, 'monthly', public.billing_ahead(r.company_id, on_day)), p_now);
  end loop;
end $$;

-- Monday morning, to every owner, when there's something to say.
create function public.week_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare w record; facts jsonb; o record;
begin
  for w in select x.id, l.t::date today from public.workspaces x cross join lateral (select p_now at time zone x.timezone t) l where x.week_mail and extract(isodow from l.t) = 1 and l.t::time between '08:00' and '17:59'
      and not exists (select 1 from public.emails e where e.workspace_id = x.id and e.kind = 'team_week' and e.once like 'week:' || x.id || ':' || l.t::date || ':%') loop
    select jsonb_build_object(
      'ending', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'day', d.day, 'amount', b.monthly, 'currency', b.currency, 'final', b.ending) order by d.day, c.name), '[]') from public.billing b join public.companies c on c.id = b.company_id
        cross join lateral (select case when b.ending then b.next_on else b.min_until end as day) d where b.workspace_id = w.id and b.status = 'active' and (b.ending or b.min_until between w.today and w.today + 60)
          and not exists (select 1 from public.billing_parts p where p.company_id = b.company_id and p.pending and p.ended_on is null)),
      'pending', (select count(*) from public.billing_changes h where h.workspace_id = w.id and h.state = 'open'),
      'failed', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'amount', i.amount, 'currency', b.currency) order by i.amount desc), '[]') from public.billing b join public.companies c on c.id = b.company_id
        cross join lateral (select sum(v.amount) amount from public.invoices v where v.company_id = b.company_id and v.status = 'open') i where b.workspace_id = w.id and b.failed_on is not null and i.amount > 0)) into facts;
    if facts -> 'ending' = '[]' and facts -> 'failed' = '[]' and (facts ->> 'pending')::int = 0 then continue; end if;
    for o in select u.id, u.email::text email from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = w.id and m.role = 'owner' loop
      perform public.mail_put(w.id, 'team_week', 'week:' || w.id || ':' || w.today || ':' || o.id, o.email, null, null, null, null, null, facts, p_now);
    end loop;
  end loop;
end $$;

drop function public.patch_function(regprocedure, text, text);

revoke execute on function public.parts_ahead(uuid, date, uuid), public.billing_ahead(uuid, date), public.billing_turn(uuid, date), public.billing_now(uuid), public.billing_soon(public.billing), public.price_raise(uuid, uuid, date, jsonb), public.price_remind(uuid, uuid), public.billing_yearly_stop(uuid),
  public.renewal_parts(public.quotes), public.quote_renew(uuid, jsonb, int, date), public.joins_on(public.quotes, public.billing), public.increase_tick(timestamptz), public.week_tick(timestamptz) from public, anon, authenticated;
grant execute on function public.price_raise(uuid, uuid, date, jsonb), public.price_remind(uuid, uuid), public.billing_yearly_stop(uuid), public.quote_renew(uuid, jsonb, int, date) to authenticated, service_role;
