-- Renewals, price increases, reports, the accounting sync and moving clients in do what was agreed in the cases they used to
-- miss (docs/logic.md, sections 10, 28, 29, 30 and 34).

-- The few words that change in long functions, found by the words themselves.
create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- A tax rate of its own ----------------------------------------------------------------------------------------------------

-- A line can have a tax rate of its own, `tax_bp`: a renewal puts services from several quotes on one. Each rate is rounded to
-- the cent by itself, as those quotes were. Without one, every total is what it was.
create or replace function public.quote_totals(p_lines jsonb, p_tax integer) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('month', t.m, 'quarter', t.q, 'year', t.y, 'once', t.o, 'repeat', t.m + t.q + t.y, 'monthly', t.m + (t.q + 1) / 3 + (t.y + 6) / 12) from (
    select coalesce(sum(s.p) filter (where s.e = 'month'), 0)::bigint m, coalesce(sum(s.p) filter (where s.e = 'quarter'), 0)::bigint q, coalesce(sum(s.p) filter (where s.e = 'year'), 0)::bigint y, coalesce(sum(s.p) filter (where s.e = 'once'), 0)::bigint o from (
      select x.e, (sum(x.p)::bigint * (10000 + x.bp) + 5000) / 10000 p
        from (select l ->> 'every' e, coalesce((l ->> 'tax_bp')::int, p_tax) bp, (l ->> 'qty')::bigint * (l ->> 'price')::bigint p from jsonb_array_elements(p_lines) l where not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean) x group by x.e, x.bp) s) t;
$$;
select public.patch_function('public.quote_lines_ok(jsonb)', $a$and (not l ? 'rate' or$a$, $b$and (not l ? 'tax_bp' or (jsonb_typeof(l -> 'tax_bp') = 'number' and l ->> 'tax_bp' ~ '^([0-9]{1,4}|10000)$'))
        and (not l ? 'rate' or$b$);
-- What an amount above the minimum is taxed with.
select public.patch_function('public.usage_open(uuid, uuid, date, date)', $a$(l ->> 'price')::bigint, p.tax_bp, b.currency$a$, $b$(l ->> 'price')::bigint, coalesce((l ->> 'tax_bp')::int, p.tax_bp), b.currency$b$);
-- Each line of an invoice keeps the rate it was made with, for the books.
select public.patch_function('public.usage_line(public.usages)', $a$'optional', false, 'picked', false)$a$, $b$'optional', false, 'picked', false, 'tax_bp', u.tax_bp)$b$);
select public.patch_function('public.billing_invoice(public.billing, date)', $a$jsonb_agg(public.charge_line(l, b.currency, d, b.anchor) order by$a$, $b$jsonb_agg(jsonb_build_object('tax_bp', p.tax_bp) || public.charge_line(l, b.currency, d, b.anchor) order by$b$);
select public.patch_function('public.invoice_signed(public.quotes, public.pay_attempts, jsonb)', $a$sub := public.lines_sum(bought);$a$, $b$bought := (select coalesce(jsonb_agg(jsonb_build_object('tax_bp', q.tax_bp) || l order by n), '[]') from jsonb_array_elements(bought) with ordinality x (l, n));
  sub := public.lines_sum(bought);$b$);

-- Revenue is what's left without tax ---------------------------------------------------------------------------------------

-- What services are worth a month before tax.
create function public.lines_net(p_lines jsonb) returns bigint language sql immutable set search_path = '' as $$
  select (public.quote_totals((select coalesce(jsonb_agg(l - 'tax_bp'), '[]') from jsonb_array_elements(p_lines) l), 0) ->> 'monthly')::bigint;
$$;
-- `monthly` stays what the client pays, with tax: charges are checked against it. `net` is the revenue in it. `paid_to` is the
-- last day of a period that was paid as the final one.
alter table public.billing add column net bigint, add column paid_to date;
alter table public.revenue_days add column net bigint check (net >= 0);
update public.billing b set net = x.net from (select p.company_id, sum(public.lines_net(p.lines))::bigint net from public.billing_parts p where p.ended_on is null and not p.pending group by 1) x where x.company_id = b.company_id;
-- The days before this have the share of tax their services had. Without those it stays unknown, and counts as it did.
update public.revenue_days d set net = x.net from (
  select r.company_id, r.day, round(r.monthly * sum(public.lines_net(p.lines)) / sum(p.monthly))::bigint net from public.revenue_days r join public.billing_parts p on p.company_id = r.company_id and p.created_at::date <= r.day + 1 and (p.ended_on is null or p.ended_on > r.day) and not p.pending
    group by r.company_id, r.day having sum(p.monthly) > 0) x where x.company_id = d.company_id and x.day = d.day;

-- Whatever changes the services changes it. Once an agreement ended, it stays what it was for the period that is paid.
create function public.billing_net() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.billing b set net = x.net from (select coalesce(sum(public.lines_net(p.lines)), 0)::bigint net from public.billing_parts p where p.company_id = new.company_id and p.ended_on is null and not p.pending) x
    where b.company_id = new.company_id and b.status <> 'ended' and b.net is distinct from x.net;
  return null;
end $$;
create trigger net after insert or update of lines, ended_on, pending on public.billing_parts for each row execute function public.billing_net();
-- Started again after an end: what it was worth before says nothing any more.
create function public.billing_back() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.paid_to := null;
  new.net := (select coalesce(sum(public.lines_net(p.lines)), 0)::bigint from public.billing_parts p where p.company_id = new.company_id and p.ended_on is null and not p.pending);
  return new;
end $$;
create trigger back_again before update of status on public.billing for each row when (old.status = 'ended' and new.status <> 'ended') execute function public.billing_back();

create or replace function public.revenue_day() returns trigger language plpgsql security definer set search_path = '' as $$
declare day_ date := public.agency_today(new.workspace_id);
begin
  -- An agreement that ended with its last payment counts until the end of what was paid.
  if new.status = 'ended' and new.paid_to >= day_ then day_ := new.paid_to + 1;
  else delete from public.revenue_days d where d.company_id = new.company_id and d.day > day_; end if;
  insert into public.revenue_days (company_id, day, workspace_id, status, monthly, net, currency)
    values (new.company_id, day_, new.workspace_id, new.status, case when new.status = 'active' then new.monthly else 0 end, case when new.status = 'active' then coalesce(new.net, new.monthly) else 0 end, new.currency)
    on conflict (company_id, day) do update set status = excluded.status, monthly = excluded.monthly, net = excluded.net, currency = excluded.currency;
  return null;
end $$;
drop trigger revenue_change on public.billing;
create trigger revenue_change after update of status, monthly, net, currency on public.billing for each row
  when (new.status is distinct from old.status or new.monthly is distinct from old.monthly or new.net is distinct from old.net or new.currency is distinct from old.currency) execute function public.revenue_day();

select public.patch_function('public.report_revenue(uuid, integer)', $a$then r.monthly else 0 end amount$a$, $b$then coalesce(r.net, r.monthly) else 0 end amount$b$);
select public.patch_function('public.report_revenue(uuid, integer)', $a$select d.status, d.monthly, d.currency from public.revenue_days d where d.company_id = c.id and d.day <$a$, $b$select d.status, d.monthly, d.net, d.currency from public.revenue_days d where d.company_id = c.id and d.day <= public.agency_today(p_ws) and d.day <$b$);
-- A pause that the client never came back from was the loss, in the month the revenue stopped.
select public.patch_function('public.report_revenue(uuid, integer)', $a$case s.status when 'paused' then 'lowered' else 'lost' end$a$,
  $b$case when s.status = 'paused' and (select e.status from ends e where e.id = s.id and e.month > s.month and e.status <> 'paused' order by e.month limit 1) is distinct from 'ended' then 'lowered' else 'lost' end$b$);
select public.patch_function('public.report_revenue(uuid, integer)', $a$'kind', x.kind, 'was'$a$, $b$'kind', x.kind, 'paused', x.kind = 'lost' and x.status = 'paused', 'was'$b$);
select public.patch_function('public.report_clients(uuid)', $a$case when b.status = 'active' and b.currency = w.currency then b.monthly else 0 end$a$, $b$case when (b.status = 'active' or b.status = 'ended' and b.paid_to >= today) and b.currency = w.currency then coalesce(b.net, b.monthly) else 0 end$b$);
select public.patch_function('public.report_clients(uuid)', $a$'until', case when b.status = 'active' then$a$, $b$'until', case when b.status = 'ended' and b.paid_to >= today then b.paid_to when b.status = 'active' then$b$);
select public.patch_function('public.home_agreed(uuid)', $a$'monthly', (select jsonb_build_object('amount', coalesce(sum(b.monthly), 0), 'clients', count(*)) from public.billing b where b.workspace_id = p_ws and b.status = 'active' and b.currency$a$,
  $b$'monthly', (select jsonb_build_object('amount', coalesce(sum(coalesce(b.net, b.monthly)), 0), 'clients', count(*)) from public.billing b where b.workspace_id = p_ws and (b.status = 'active' or b.status = 'ended' and b.paid_to >= today) and b.currency$b$);
select public.patch_function('public.ask_money(uuid, date)', $a$sum(b.monthly)::bigint amount$a$, $b$sum(coalesce(b.net, b.monthly))::bigint amount$b$);

-- The last payment is for a period, and the client stays until that is over. Nothing is charged any more.
drop function public.billing_close(uuid, date);
create function public.billing_close(p_company uuid, p_day date, p_until date default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.billing set status = 'ended', paused_why = null, ending = false, paid_to = case when p_until >= p_day then p_until end where company_id = p_company;
  update public.billing_parts set ended_on = p_day where company_id = p_company and ended_on is null;
  update public.billing_changes set state = 'cancelled', answered_at = now() where company_id = p_company and (state = 'open' or (state = 'approved' and applied_at is null));
  update public.companies set status = 'ended' where id = p_company;
end $$;
select public.patch_function('public.billing_invoice(public.billing, date)', $a$perform public.billing_close(b.company_id, p_day);$a$, $b$perform public.billing_close(b.company_id, p_day, case when now_ is null or now_ @> '[{"every": "month"}]' then n - 1 end);$b$);

-- Renewals -----------------------------------------------------------------------------------------------------------------

-- A term signed while billing is paused starts with the first payment after the pause, and so does its year until an increase.
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$then (base + make_interval(months => q.min_months))::date end;$a$, $b$then (case when b.status = 'paused' then greatest(base, today) else base end + make_interval(months => q.min_months))::date end;$b$);
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$then (base + interval '1 year')::date end$a$, $b$then (case when b.status = 'paused' then greatest(base, today) else base end + interval '1 year')::date end$b$);
-- Only work that was never paid for yet: a pause in the middle of a term doesn't make it longer.
select public.patch_function('public.billing_resume(uuid)', $a$update public.billing set status = 'active', paused_why = null, next_on = on_day where company_id = p_company;$a$,
  $b$update public.billing x set status = 'active', paused_why = null, next_on = on_day, min_until = greatest(x.min_until, (select max((greatest(p.from_on, on_day) + make_interval(months => q.min_months))::date) from public.billing_parts p join public.quotes q on q.id = p.quote_id
    where p.company_id = p_company and p.ended_on is null and p.from_on >= b.next_on and q.min_months > 0 and not exists (select 1 from public.invoices i where i.quote_id = p.quote_id and i.period_to is not null))) where x.company_id = p_company;
  update public.billing_parts p set raise_on = (greatest(p.from_on, on_day) + interval '1 year')::date where p.company_id = p_company and p.ended_on is null and p.from_on >= b.next_on and p.yearly_bp > 0 and p.told_on is null and p.raise_on < greatest(p.from_on, on_day) + interval '1 year'
    and not exists (select 1 from public.invoices i where i.quote_id = p.quote_id and i.period_to is not null);$b$);

-- The first payment a renewal would count for.
create function public.renew_day(b public.billing, p_from date) returns date language sql stable set search_path = '' as $$
  select greatest(b.next_on, public.billing_from(coalesce(p_from, b.min_until, b.next_on), b.anchor));
$$;
-- What a renewal from that day starts with: the services at the prices agreed for it, so an increase the client approved stays.
-- `later`: one they approved for after that day, which the renewal replaces.
create function public.renew_start(p_company uuid, p_from date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b public.billing; on_ date;
begin
  select * into b from public.billing x where x.company_id = p_company;
  if b.company_id is null or not public.is_member(b.workspace_id) or public.role_blocks(b.workspace_id, 'billing') then raise exception 'Billing not found'; end if;
  on_ := public.renew_day(b, p_from);
  return jsonb_build_object('on', on_, 'parts', (select coalesce(jsonb_agg(jsonb_build_object('quote_id', a.quote_id, 'lines', a.lines, 'tax_bp', a.tax_bp, 'yearly_bp', p.yearly_bp) order by a.created_at), '[]') from public.parts_ahead(p_company, on_) a join public.billing_parts p on p.quote_id = a.quote_id),
    'later', (select min(h.from_on) from public.billing_changes h where h.company_id = p_company and h.state = 'approved' and h.applied_at is null and h.from_on > on_));
end $$;

create or replace function public.quote_renew(p_company uuid, p_prices jsonb default '[]'::jsonb, p_months integer default null::integer, p_from date default null::date) returns uuid language plpgsql security definer set search_path = '' as $$
declare b public.billing; src public.quotes; made uuid; list jsonb; ids uuid[]; was int; yearly int;
begin
  select * into b from public.billing x where x.company_id = p_company for update;
  if b.company_id is null or not public.is_member(b.workspace_id) then raise exception 'Billing not found'; end if;
  if b.status = 'ended' then raise exception 'Billing has ended. Please create a new quote.'; end if;
  if exists (select 1 from public.billing_parts p where p.company_id = p_company and p.pending and p.ended_on is null) then raise exception 'Renewal already signed'; end if;
  select q.number into was from public.quotes q where q.company_id = p_company and q.renews is not null and (q.status = 'draft' or (q.status in ('sent', 'viewed') and q.expires_on >= public.agency_today(q.workspace_id)) or (q.status = 'signed' and q.paid_at is null and q.pay_by >= public.agency_today(q.workspace_id))) order by q.number desc limit 1;
  if was is not null then raise exception 'Renewal already open: quote %', was; end if;
  select q.* into src from public.billing_parts p join public.quotes q on q.id = p.quote_id where p.company_id = p_company and p.ended_on is null order by p.created_at desc limit 1;
  -- One quote has one yearly increase. With different ones, the lowest: nobody agreed to more for the others.
  select array_agg(p.quote_id), min(p.yearly_bp) into ids, yearly from public.billing_parts p where p.company_id = p_company and p.ended_on is null;
  -- The prices agreed for that day, and each service with the tax it has now.
  select jsonb_agg((l - 'pack' - 'due' - 'tax_bp') || jsonb_build_object('id', left(md5(p.quote_id::text || (l ->> 'id')), 12), 'optional', false, 'picked', false,
      'price', coalesce((select (x ->> 'price')::bigint from jsonb_array_elements(p_prices) x where (x ->> 'quote')::uuid = p.quote_id and x ->> 'line' = l ->> 'id'), (l ->> 'price')::bigint))
      || case when coalesce((l ->> 'tax_bp')::int, p.tax_bp) <> src.tax_bp then jsonb_build_object('tax_bp', coalesce((l ->> 'tax_bp')::int, p.tax_bp)) else '{}' end order by p.created_at, n) into list
    from public.parts_ahead(p_company, public.renew_day(b, p_from)) p cross join lateral jsonb_array_elements(p.lines) with ordinality e (l, n);
  insert into public.quotes (workspace_id, company_id, contact_id, second_id, contract_id, title, lines, tax_bp, starts, min_months, yearly_bp, renews, renew_on)
    values (b.workspace_id, p_company, src.contact_id, src.second_id, src.contract_id, left(case when src.renews is null then 'Renewal: ' else '' end || src.title, 200), list, src.tax_bp, 'sign', coalesce(p_months, src.min_months), yearly, ids,
      coalesce(p_from, case when b.min_until > b.next_on then public.billing_from(b.min_until, b.anchor) end)) returning id into made;
  return made;
end $$;

-- Price increases ----------------------------------------------------------------------------------------------------------

-- `reason` is the client's, when they decline. `yearly_later`: the yearly increase moves to a year after this one.
alter table public.billing_changes add column reason text check (length(reason) <= 2000), add column yearly_later boolean not null default false;
select public.patch_function('public.price_raise(uuid, uuid, date, jsonb)', $a$price, items, from_on, raise_id)$a$, $b$price, items, from_on, raise_id, yearly_later)$b$);
select public.patch_function('public.price_raise(uuid, uuid, date, jsonb)', $a$list, p_from, p_id) returning id into h;$a$, $b$list, p_from, p_id, coalesce((r ->> 'later')::boolean, false)) returning id into h;$b$);

drop function public.bill_answer(text, uuid, boolean, text, text);
create function public.bill_answer(p_token text, p_change uuid, p_yes boolean, p_statement text, p_name text, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare b public.billing; h public.billing_changes; t jsonb; head jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb; why text := nullif(left(btrim(coalesce(p_reason, ''), E' \n\r\t'), 2000), ''); mail text;
begin
  select * into b from public.billing x where x.token = p_token for update;
  if b.company_id is null then raise exception 'Invalid link'; end if;
  if public.is_member(b.workspace_id) then raise exception 'Only the client can respond to this change'; end if;
  t := public.change_terms(b);
  if t is null or (t ->> 'id')::uuid <> p_change or (p_yes and t ->> 'statement' is distinct from p_statement) then raise exception 'This change was updated. Please review it again.'; end if;
  if p_yes and length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'Full name required'; end if;
  select * into h from public.billing_changes x where x.id = p_change;
  update public.billing_changes set state = case when p_yes then 'approved' else 'declined' end, answered_at = now(), statement = case when p_yes then p_statement end, name = case when p_yes then btrim(p_name) end, reason = case when not p_yes then why end,
    ip = left(head ->> 'x-forwarded-for', 200), browser = left(head ->> 'user-agent', 400) where id = p_change;
  if p_yes then
    -- Only ever later than it was.
    if h.yearly_later then
      update public.billing_parts p set raise_on = ((t ->> 'on')::date + interval '1 year')::date, told_on = null where p.company_id = b.company_id and p.ended_on is null and p.yearly_bp > 0 and p.raise_on < (t ->> 'on')::date + interval '1 year'
        and exists (select 1 from jsonb_array_elements(h.items) i where (i ->> 'quote')::uuid = p.quote_id);
    end if;
    perform public.billing_now(b.company_id);
    return;
  end if;
  -- A client who says no to a price is one to call.
  begin
    select p.email into mail from public.mail_payer(b.company_id) p;
    perform public.mail_put(b.workspace_id, 'team_price_declined', 'price-no:' || h.id, public.mail_teammate(b.workspace_id, h.created_by, 'billing'), null, mail, b.company_id, null, null, jsonb_build_object('reason', why, 'currency', b.currency, 'items', t -> 'items'));
  exception when others then raise warning 'Email for price change % not listed: %', h.id, sqlerrm;
  end;
end $$;
revoke execute on function public.bill_answer(text, uuid, boolean, text, text, text) from public;
grant execute on function public.bill_answer(text, uuid, boolean, text, text, text) to anon, authenticated, service_role;

select public.patch_function('public.home_needs_agreed(uuid, date)', $a$    -- An email that didn't arrive, until a later one to this client does.$a$, $b$    -- A higher price the client said no to, until there's a newer one.
    select 5, 'price_no', h.answered_at, jsonb_build_object('company', c.id, 'name', c.name, 'note', h.reason, 'day', h.answered_at)
      from public.billing_changes h join public.companies c on c.id = h.company_id join public.billing b on b.company_id = h.company_id
      where h.workspace_id = p_ws and h.state = 'declined' and h.answered_at > now() - interval '30 days' and b.status <> 'ended' and not exists (select 1 from public.billing_changes n where n.company_id = h.company_id and n.created_at > h.created_at)
    union all
    -- An email that didn't arrive, until a later one to this client does.$b$);
select public.patch_function('public.week_tick(timestamptz)', $a$and h.state = 'open'),$a$, $b$and h.state = 'open'),
      'approved', (select count(*) from public.billing_changes h where h.workspace_id = w.id and h.state = 'approved' and h.answered_at > p_now - interval '7 days' and h.answered_at <= p_now),
      'declined', (select count(*) from public.billing_changes h where h.workspace_id = w.id and h.state = 'declined' and h.answered_at > p_now - interval '7 days' and h.answered_at <= p_now),$b$);
select public.patch_function('public.week_tick(timestamptz)', $a$and (facts ->> 'numbers')::int = 0 then$a$, $b$and (facts ->> 'numbers')::int = 0 and (facts ->> 'approved')::int = 0 and (facts ->> 'declined')::int = 0 then$b$);

-- Moving clients in --------------------------------------------------------------------------------------------------------

-- What the client was before the invitation, for when it's taken back.
alter table public.moves add column was text;
-- The person at this client with this address, one without a client, or a new one. Somebody else's address stays theirs.
create or replace function public.move_person(p_ws uuid, p_company uuid, m jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare made uuid; other text;
begin
  select c.id into made from public.contacts c where c.company_id = p_company and lower(c.email) = m ->> 'email' order by c.created_at limit 1;
  if made is null then
    update public.contacts c set company_id = p_company where c.workspace_id = p_ws and c.company_id is null and lower(c.email) = m ->> 'email' returning c.id into made;
  end if;
  if made is null then
    select c.name into other from public.contacts c where c.workspace_id = p_ws and lower(c.email) = m ->> 'email' limit 1;
    if other is not null then raise exception 'Email address already used by %', other; end if;
    update public.contacts c set email = m ->> 'email' where c.id = (select x.id from public.contacts x where x.company_id = p_company and x.email is null and lower(btrim(x.name)) = lower(m ->> 'person') order by x.created_at limit 1) returning c.id into made;
  end if;
  if made is null then insert into public.contacts (workspace_id, name, email, company_id) values (p_ws, m ->> 'person', m ->> 'email', p_company) returning id into made; end if;
  return made;
end $$;
-- One row is never the reason that none of the others go.
select public.patch_function('public.moves_send(uuid, uuid, text, jsonb)', $a$exception when raise_exception or check_violation or$a$, $b$exception when raise_exception or unique_violation or check_violation or$b$);
select public.patch_function('public.moves_send(uuid, uuid, text, jsonb)', $a$today date;$a$, $b$today date; was_ text;$b$);
select public.patch_function('public.moves_send(uuid, uuid, text, jsonb)', $a$      if cid is null then insert into public.companies$a$, $b$      was_ := coalesce((select c.status from public.companies c where c.id = cid), 'lead');
      if cid is null then insert into public.companies$b$);
select public.patch_function('public.moves_send(uuid, uuid, text, jsonb)', $a$insert into public.moves (quote_id, workspace_id, company_id, batch, stop) values (made_id, p_ws, cid, p_id, p_stop);$a$, $b$insert into public.moves (quote_id, workspace_id, company_id, batch, stop, was) values (made_id, p_ws, cid, p_id, p_stop, was_);$b$);
select public.patch_function('public.moves_withdraw(uuid, uuid[])', $a$declare q public.quotes; n int := 0;$a$, $b$declare q public.quotes; n int := 0; was_ text;$b$);
select public.patch_function('public.moves_withdraw(uuid, uuid[])', $a$    if q.status = 'signed' then$a$, $b$    -- Only what the invitation itself changed.
    select v.was into was_ from public.moves v where v.quote_id = q.id;
    update public.companies c set status = was_ where c.id = q.company_id and c.status = 'active' and was_ is not null and was_ <> 'active' and not exists (select 1 from public.billing b where b.company_id = c.id and b.status <> 'ended');
    if q.status = 'signed' then$b$);

-- The books ----------------------------------------------------------------------------------------------------------------

-- A company in the books is known by its id. QuickBooks doesn't give one, so there the server looks for entries of ours when
-- someone signs in again, and gives a company where it finds none an id of its own. The name only counts without any id.
create function public.books_same(b public.books, c public.accounting_connections) returns boolean language sql immutable set search_path = '' as $$
  select b.workspace_id = c.workspace_id and b.provider = c.provider and case when b.company_id is null and c.company_id is null then b.company_name = c.company_name else b.company_id is not distinct from c.company_id end;
$$;
-- The mark on an entry comes from what it's about, so a new setup finds what an earlier one sent. Those from before keep the
-- one made from their row, and so does a second payment of one invoice after the first was undone.
alter table public.book_items add column mark text;
alter table public.books add column again boolean not null default false;
create table public.book_marks (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null,
  ref text not null,
  mark text not null,
  primary key (workspace_id, kind, ref)
);
alter table public.book_marks enable row level security;
revoke all on public.book_marks from public, anon, authenticated;
create function public.book_mark(p_ws uuid, p_kind text, p_ref text, p_n int) returns text language sql immutable set search_path = '' as $$
  select left(md5(p_ws || ':' || p_kind || ':' || p_ref || case when p_n > 0 then ':' || p_n else '' end), 14);
$$;
create function public.book_marked() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int := 0;
begin
  select m.mark into new.mark from public.book_marks m where m.workspace_id = new.workspace_id and m.kind = new.kind and m.ref = new.ref;
  while new.mark is null or exists (select 1 from public.book_items x where x.workspace_id = new.workspace_id and x.mark = new.mark) loop
    new.mark := public.book_mark(new.workspace_id, new.kind, new.ref, n);
    n := n + 1;
  end loop;
  return new;
end $$;
create index book_items_mark on public.book_items (workspace_id, mark);
create trigger mark before insert on public.book_items for each row execute function public.book_marked();

-- Every rate on an invoice, or null when that can't be said. The ones from before this have a single one, found from the sum.
create function public.invoice_rates(i public.invoices) returns int[] language sql stable security definer set search_path = '' as $$
  select case when i.tax = 0 then array[0]
    when jsonb_array_length(i.lines) > 0 and not exists (select 1 from jsonb_array_elements(i.lines) l where not l ? 'tax_bp') then (select array_agg(distinct (l ->> 'tax_bp')::int order by (l ->> 'tax_bp')::int) from jsonb_array_elements(i.lines) l)
    else (select array[r] from public.book_rate(i) r where r is not null) end;
$$;
select public.patch_function('public.books_next(uuid)', $a$was boolean; bp int; mail text;$a$, $b$was boolean; bp int; mail text; rates int[]; none int;$b$);
select public.patch_function('public.books_next(uuid)', $a$    bp := null;$a$, $b$    bp := null;
    rates := null;$b$);
select public.patch_function('public.books_next(uuid)', $a$      bp := public.book_rate(i);
      if x.kind <> 'payment' and bp is null then
        update public.book_items set state = 'failed', note = 'More than one tax rate on this invoice' where id = x.id;$a$, $b$      rates := public.invoice_rates(i);
      bp := (select max(r) from unnest(rates) r);
      -- QuickBooks in the United States has lines with and without tax, and one rate for an invoice.
      if x.kind <> 'payment' and (rates is null or b.provider = 'quickbooks' and b.country = 'US' and (select count(*) from unnest(rates) r where r > 0) > 1) then
        update public.book_items set state = 'failed', note = 'More than one tax rate on this invoice' where id = x.id;$b$);
select public.patch_function('public.books_next(uuid)', $a$      if x.kind <> 'payment' and (bp > 0 or (b.provider = 'quickbooks' and b.country is distinct from 'US')) and b.taxes -> bp::text is null then$a$,
  $b$      none := (select min(r) from unnest(rates) r where (r > 0 or (b.provider = 'quickbooks' and b.country is distinct from 'US')) and b.taxes -> r::text is null);
      if x.kind <> 'payment' and none is not null then$b$);
select public.patch_function('public.books_next(uuid)', $a$need = 'tax:' || bp, note = 'Tax rate of ' || trim(trailing '.' from trim(trailing '0' from (bp / 100.0)$a$, $b$need = 'tax:' || none, note = 'Tax rate of ' || trim(trailing '.' from trim(trailing '0' from (none / 100.0)$b$);
select public.patch_function('public.books_next(uuid)', $a$'again', was, 'day'$a$, $b$'again', was or b.again, 'day'$b$);
select public.patch_function('public.books_next(uuid)', $a$'mark', left(replace(x.id::text, '-', ''), 14),$a$, $b$'mark', coalesce(x.mark, left(replace(x.id::text, '-', ''), 14)),$b$);
select public.patch_function('public.books_next(uuid)', $a$'price', (l ->> 'price')::bigint) order by n)$a$, $b$'price', (l ->> 'price')::bigint, 'bp', case when array_length(rates, 1) > 1 then (l ->> 'tax_bp')::int else coalesce(bp, 0) end) order by n)$b$);

-- A month on hold is the owner's to decide about. It goes once it's charged or recorded, and waits again when that is undone.
select public.patch_function('public.books_tick(uuid)', $a$i.status <> 'void' and public.book_day(i, zone) >= b.start_on$a$, $b$i.status not in ('void', 'held') and public.book_day(i, zone) >= b.start_on$b$);
select public.patch_function('public.books_tick(uuid)', $a$  -- Cancelled before it was sent: it never goes. After: it's cancelled there as well.$a$, $b$  delete from public.book_items x using public.invoices i where x.workspace_id = p_ws and x.kind = 'invoice' and x.state in ('waiting', 'failed', 'needs') and not x.asked and i.id = x.invoice_id and i.status = 'held';
  -- Cancelled before it was sent: it never goes. After: it's cancelled there as well.$b$);

-- What was left out only because of an entry comes back with it, all the way down.
create or replace function public.books_retry(p_ws uuid, p_ids uuid[] default null) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  -- A customer that is gone there is looked for again.
  delete from public.book_clients c using public.book_items x where x.workspace_id = p_ws and x.company_id = c.company_id and x.state = 'failed' and x.note ~* 'customer|contact' and (p_ids is null or x.id = any (p_ids));
  with recursive back as (
    select x.id from public.book_items x where x.workspace_id = p_ws and case when p_ids is null then x.state = 'failed' else x.id = any (p_ids) and x.state in ('failed', 'needs', 'skipped', 'waiting') end
    union select x.id from public.book_items x join back a on x.after_id = a.id where x.workspace_id = p_ws and x.state = 'skipped' and x.note = 'The entry it belongs to was skipped')
  update public.book_items x set state = 'waiting', note = null, need = null, tries = 0, next_at = now() from back where x.id = back.id;
  get diagnostics n = row_count;
  return n;
end $$;

select public.patch_function('public.books_lease(uuid)', $a$c.workspace_id = b.workspace_id and c.status = 'connected' and c.provider = b.provider and c.company_id is not distinct from b.company_id and c.company_name = b.company_name$a$, $b$c.status = 'connected' and public.books_same(b, c)$b$);
select public.patch_function('public.books_save(uuid, jsonb)', $a$same boolean;$a$, $b$same boolean; before_ boolean;$b$);
select public.patch_function('public.books_save(uuid, jsonb)', $a$b.workspace_id is not null and b.provider = c.provider and b.company_id is not distinct from c.company_id and b.company_name = c.company_name;$a$, $b$b.workspace_id is not null and public.books_same(b, c);$b$);
select public.patch_function('public.books_save(uuid, jsonb)', $a$    delete from public.book_items where workspace_id = p_ws;$a$, $b$    -- These books may have been used before. What was sent is found again by its mark, so nothing goes twice.
    before_ := coalesce(b.again, false) or exists (select 1 from public.book_items x where x.workspace_id = p_ws and x.asked);
    insert into public.book_marks (workspace_id, kind, ref, mark) select p_ws, x.kind, x.ref, coalesce(x.mark, left(replace(x.id::text, '-', ''), 14)) from public.book_items x
      where x.workspace_id = p_ws and x.asked and x.mark is distinct from public.book_mark(p_ws, x.kind, x.ref, 0) on conflict (workspace_id, kind, ref) do update set mark = excluded.mark;
    delete from public.book_items where workspace_id = p_ws;$b$);
select public.patch_function('public.books_save(uuid, jsonb)', $a$manual, opening, stripe_from)$a$, $b$manual, opening, stripe_from, again)$b$);
select public.patch_function('public.books_save(uuid, jsonb)', $a$(p ->> 'start_on')::date - 1);$a$, $b$(p ->> 'start_on')::date - 1, before_);$b$);
select public.patch_function('public.books_save(uuid, jsonb)', $a$update public.books set income = p -> 'income',$a$, $b$update public.books set company_name = c.company_name, income = p -> 'income',$b$);

-- ---------------------------------------------------------------------------------------------------------------------------

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''team_price_declined''::text, ');
end $$;

drop function public.patch_function(text, text, text);
revoke execute on function public.lines_net(jsonb), public.billing_net(), public.billing_back(), public.billing_close(uuid, date, date), public.renew_day(public.billing, date), public.renew_start(uuid, date), public.books_same(public.books, public.accounting_connections),
  public.book_mark(uuid, text, text, int), public.book_marked(), public.invoice_rates(public.invoices) from public, anon, authenticated;
grant execute on function public.renew_start(uuid, date) to authenticated;
