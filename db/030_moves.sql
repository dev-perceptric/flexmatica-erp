-- Moving existing clients in (docs/logic.md, section 30).
-- An agency's clients already pay it somewhere else. Each gets one page with the services and price they have today and the day of
-- their next payment. They confirm it with their name and add a payment method. Nothing is charged before that day, and nothing at
-- all without their confirmation. Underneath it's a quote that starts on a day, so the signature, the payment method and the
-- monthly billing are the ones quotes have. It never shows on the lists of quotes.

create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

-- Tables -----------------------------------------------------------------------------------------------------------------

-- start_on: the day of the first charge, for a quote that starts on a day.
alter table public.quotes add column start_on date, drop constraint quotes_starts_check, add constraint quotes_starts_check check (starts in ('sign', 'first', 'day')), add constraint quotes_start_on check ((starts = 'day') = (start_on is not null));

-- stop: who ends the old payment. ended_at: when the agency said it's done. batch: the sheet it came with. closed_at: taken back after the client confirmed.
create table public.moves (
  quote_id uuid primary key references public.quotes (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  batch uuid not null,
  stop text not null default 'agency' check (stop in ('agency', 'client')),
  ended_at timestamptz,
  ended_by uuid,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index moves_recent on public.moves (workspace_id, created_at desc);
create index moves_company on public.moves (company_id);
create index moves_batch on public.moves (batch);
alter table public.moves enable row level security;
create policy "members read" on public.moves for select to authenticated using (public.is_member(workspace_id));
revoke all on public.moves from anon, authenticated;
grant select on public.moves to authenticated;
grant all on public.moves to service_role;

-- The first charge -------------------------------------------------------------------------------------------------------

-- The day itself while it's still ahead. After it the old system has charged that month, so it's the same day of the next one.
create function public.start_day(p_on date, p_today date) returns date language sql immutable set search_path = '' as $$
  select case when p_on > p_today then p_on else public.billing_from(p_today + 1, extract(day from p_on)::int) end;
$$;

select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$when joins or q.starts = 'first' then 0 else m end$a$, $b$when joins or q.starts <> 'sign' then 0 else m end$b$);
select public.patch_function('public.pay_terms(public.quotes, jsonb, boolean)', $a$when joins then public.joins_on(q, b) when q.starts = 'first'$a$, $b$when joins then public.joins_on(q, b) when q.starts = 'day' then public.start_day(q.start_on, today) when q.starts = 'first'$b$);
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$when a.joins or q.starts = 'first' then a.first_on$a$, $b$when a.joins or q.starts <> 'sign' then a.first_on$b$);
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$case when q.starts = 'first' then 1 else$a$, $b$case when q.starts = 'first' then 1 when q.starts = 'day' then extract(day from q.start_on)::int else$b$);
select public.patch_function('public.contract_values(public.quotes, jsonb)', $a$case when q.starts = 'first'$a$, $b$case when q.starts = 'day' then public.start_day(q.start_on, today) when q.starts = 'first'$b$);

-- What the client agrees to ------------------------------------------------------------------------------------------------

create function public.move_agree() returns text language sql immutable set search_path = '' as $$
  select 'I confirm these services, the monthly price and the date of the first payment. My name is my electronic signature.';
$$;
select public.patch_function('public.quote_sign(text, integer, text, text[], text, text, text, text, jsonb)', $a$(select c.email from public.contacts c where c.id = q.contact_id), today, public.quote_agree(),$a$, $b$(select c.email from public.contacts c where c.id = q.contact_id), today, case when q.starts = 'day' then public.move_agree() else public.quote_agree() end,$b$);
select public.patch_function('public.quote_open(text)', $a$coalesce(sig ->> 'statement', public.quote_agree())$a$, $b$coalesce(sig ->> 'statement', case when q.starts = 'day' then public.move_agree() else public.quote_agree() end)$b$);
-- Once it's running, the day is the one it began on.
select public.patch_function('public.quote_open(text)', $a$'expires_on', q.expires_on, 'currency', q.currency,$a$, $b$'expires_on', q.expires_on, 'currency', q.currency,
    'move', (select jsonb_build_object('stop', v.stop, 'on', coalesce((select p.from_on from public.billing_parts p where p.quote_id = q.id), public.start_day(q.start_on, today))) from public.moves v where v.quote_id = q.id),$b$);
-- A closed link says which kind it was.
do $$
declare s text;
begin
  foreach s in array array['declined', 'waiting'] loop
    perform public.patch_function('public.quote_open(text)', format($a$jsonb_build_object('state', '%s', 'agency', w.name, 'logo', w.logo)$a$, s), format($b$jsonb_build_object('state', '%s', 'agency', w.name, 'logo', w.logo, 'day', q.starts = 'day')$b$, s));
  end loop;
end $$;
select public.patch_function('public.quote_open(text)', $a$'state', 'expired', 'agency', w.name, 'logo', w.logo,$a$, $b$'state', 'expired', 'agency', w.name, 'logo', w.logo, 'day', q.starts = 'day',$b$);

-- Sending ------------------------------------------------------------------------------------------------------------------

-- One client's row: who confirms it, what they pay for and from when. Raises what's wrong with it.
create function public.move_read(p_ws uuid, r jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today date := public.agency_today(p_ws); on_ date := (r ->> 'on')::date; mail text := lower(btrim(coalesce(r ->> 'email', ''))); lines_ jsonb; tax int := coalesce((r ->> 'tax_bp')::int, 0); total bigint;
begin
  if mail !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(mail) > 254 then raise exception 'Email address required'; end if;
  if on_ is null then raise exception 'First payment date required'; end if;
  if on_ <= today then raise exception 'First payment date must be in the future'; end if;
  if on_ > today + 366 then raise exception 'First payment date must be within a year'; end if;
  if tax not between 0 and 10000 then raise exception 'Tax between 0%% and 100%% required'; end if;
  if jsonb_typeof(r -> 'lines') is distinct from 'array' or jsonb_array_length(r -> 'lines') not between 1 and 20 then raise exception 'Service required'; end if;
  select jsonb_agg(jsonb_build_object('id', 's' || n, 'name', left(btrim(coalesce(l ->> 'name', '')), 200), 'description', '', 'qty', 1, 'price', (l ->> 'price')::bigint, 'every', 'month', 'optional', false, 'picked', false) order by n) into lines_ from jsonb_array_elements(r -> 'lines') with ordinality x (l, n);
  if exists (select 1 from jsonb_array_elements(lines_) l where l ->> 'name' = '') then raise exception 'Service name required'; end if;
  if exists (select 1 from jsonb_array_elements(lines_) l where coalesce((l ->> 'price')::bigint, 0) <= 0) then raise exception 'Monthly price required'; end if;
  total := (public.quote_totals(lines_, tax) ->> 'month')::bigint;
  if total < 50 then raise exception 'Total below the card payment minimum'; end if;
  if total > 99999999 or exists (select 1 from jsonb_array_elements(lines_) l where (l ->> 'price')::bigint > 99999999) then raise exception 'Total above the card payment limit'; end if;
  return jsonb_build_object('email', mail, 'person', left(coalesce(nullif(btrim(coalesce(r ->> 'person', '')), ''), split_part(mail, '@', 1)), 200), 'on', on_, 'tax_bp', tax, 'lines', lines_,
    'title', left((select string_agg(l ->> 'name', ', ' order by n) from jsonb_array_elements(lines_) with ordinality x (l, n)), 200));
end $$;

-- The person at this client with this address, or a new one.
create function public.move_person(p_ws uuid, p_company uuid, m jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare made uuid;
begin
  select c.id into made from public.contacts c where c.company_id = p_company and lower(c.email) = m ->> 'email' order by c.created_at limit 1;
  if made is null then
    update public.contacts c set email = m ->> 'email' where c.id = (select x.id from public.contacts x where x.company_id = p_company and x.email is null and lower(btrim(x.name)) = lower(m ->> 'person') order by x.created_at limit 1) returning c.id into made;
  end if;
  if made is null then insert into public.contacts (workspace_id, name, email, company_id) values (p_ws, m ->> 'person', m ->> 'email', p_company) returning id into made; end if;
  return made;
end $$;

-- p_rows: [{client, person, email, on, tax_bp, lines: [{name, price}]}]. Gives back how many were sent, and why each of the others wasn't, by its place in p_rows.
-- p_id is one press of the button: a second try after a lost answer sends nothing twice.
create function public.moves_send(p_id uuid, p_ws uuid, p_stop text, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; m jsonb; i int; made int; left_ jsonb := '[]'; who text; cid uuid; made_id uuid; today date;
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change billing'; end if;
  if p_id is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Clients required'; end if;
  if p_stop is null or p_stop not in ('agency', 'client') then raise exception 'Current payments: agency or client required'; end if;
  if not exists (select 1 from public.stripe_accounts a where a.workspace_id = p_ws and a.charges_enabled) then raise exception 'Stripe connection required'; end if;
  today := public.agency_today(p_ws);
  perform pg_advisory_xact_lock(hashtextextended('moves:' || p_ws::text, 0));
  select count(*) into made from public.moves v where v.batch = p_id and v.workspace_id = p_ws;
  if made > 0 then return jsonb_build_object('made', made, 'left', '[]'::jsonb); end if;
  for r, i in select x.v, x.n::int - 1 from jsonb_array_elements(p_rows) with ordinality x (v, n) order by x.n loop
    begin
      who := btrim(coalesce(r ->> 'client', ''));
      if who = '' then raise exception 'Client name required'; end if;
      m := public.move_read(p_ws, r);
      select c.id into cid from public.companies c where c.workspace_id = p_ws and lower(btrim(c.name)) = lower(who) order by c.created_at limit 1;
      if exists (select 1 from public.billing b where b.company_id = cid and b.status <> 'ended') then raise exception 'Monthly billing already active'; end if;
      if exists (select 1 from public.moves v join public.quotes q on q.id = v.quote_id where v.company_id = cid and v.closed_at is null and q.paid_at is null) then raise exception 'Already invited'; end if;
      if cid is null then insert into public.companies (workspace_id, name, status) values (p_ws, left(who, 200), 'active') returning id into cid;
      else update public.companies set status = 'active' where id = cid and status <> 'active'; end if;
      insert into public.quotes (workspace_id, company_id, contact_id, title, lines, tax_bp, starts, start_on) values (p_ws, cid, public.move_person(p_ws, cid, m), m ->> 'title', m -> 'lines', (m ->> 'tax_bp')::int, 'day', (m ->> 'on')::date) returning id into made_id;
      insert into public.moves (quote_id, workspace_id, company_id, batch, stop) values (made_id, p_ws, cid, p_id, p_stop);
      -- Its email goes out here, the way a quote's does.
      update public.quotes set status = 'sent', sent_at = now(), expires_on = greatest(today + 60, start_on + 30) where id = made_id;
      made := made + 1;
    exception when raise_exception or check_violation or invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then
      left_ := left_ || jsonb_build_object('row', i, 'name', who, 'why', case when sqlstate = 'P0001' then sqlerrm else 'Invalid details' end);
    end;
  end loop;
  return jsonb_build_object('made', made, 'left', left_);
end $$;

-- Other services, another price, day or address, before the client has confirmed. They get the new version by email.
create function public.move_change(p_quote uuid, p_row jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; m jsonb; stop_ text := p_row ->> 'stop';
begin
  select * into q from public.quotes x where x.id = p_quote and x.starts = 'day' for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Client not found'; end if;
  if not public.is_admin(q.workspace_id) then raise exception 'Only an owner or admin can change billing'; end if;
  if q.status = 'signed' then raise exception 'Already confirmed by the client'; end if;
  m := public.move_read(q.workspace_id, p_row);
  if stop_ is not null then update public.moves set stop = stop_ where quote_id = q.id; end if;
  update public.quotes set status = 'draft', half = null, version = q.version + 1 where id = q.id;
  update public.quotes set status = 'sent', contact_id = public.move_person(q.workspace_id, q.company_id, m), title = m ->> 'title', lines = m -> 'lines', tax_bp = (m ->> 'tax_bp')::int, start_on = (m ->> 'on')::date,
    sent_at = now(), viewed_at = null, declined_at = null, decline_reason = null, expires_on = greatest(public.agency_today(q.workspace_id) + 60, (m ->> 'on')::date + 30) where id = q.id;
end $$;

-- Every client that hasn't confirmed or has no payment method yet, or those given. Never two emails in a day.
create function public.moves_remind(p_ws uuid, p_quotes uuid[] default null) returns int language plpgsql security definer set search_path = '' as $$
declare q record; n int := 0; today date;
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change billing'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  today := public.agency_today(p_ws);
  for q in select x.id, x.status, x.version, x.company_id, x.expires_on, x.pay_by, c.email, c.name from public.moves v join public.quotes x on x.id = v.quote_id join public.contacts c on c.id = x.contact_id
      where v.workspace_id = p_ws and v.closed_at is null and x.paid_at is null and x.status in ('sent', 'viewed', 'signed') and c.email is not null and (p_quotes is null or x.id = any (p_quotes))
        and not exists (select 1 from public.emails e where e.quote_id = x.id and e.kind in ('quote', 'quote_reminder', 'quote_unpaid') and e.state in ('waiting', 'sent') and e.created_at > now() - interval '20 hours') order by v.created_at for update of x loop
    -- A reminder with a closed page behind it helps no one.
    update public.quotes set expires_on = greatest(expires_on, today + 14) where id = q.id and q.status <> 'signed';
    update public.quotes set pay_by = greatest(pay_by, today + 14) where id = q.id and q.status = 'signed';
    perform public.mail_put(p_ws, case when q.status = 'signed' then 'quote_unpaid' else 'quote_reminder' end, 'manual:' || gen_random_uuid(), q.email, q.name, public.mail_teammate(p_ws, auth.uid()), q.company_id, q.id, null, jsonb_build_object('version', q.version, 'why', 'manual'));
    n := n + 1;
  end loop;
  return n;
end $$;

-- Taken back. Before the client confirmed it's gone; after that it's kept, and no payment method can be added any more.
create function public.moves_withdraw(p_ws uuid, p_quotes uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare q public.quotes; n int := 0;
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change billing'; end if;
  for q in select x.* from public.quotes x join public.moves v on v.quote_id = x.id where v.workspace_id = p_ws and v.closed_at is null and x.id = any (p_quotes) and x.paid_at is null for update of x loop
    if q.status = 'signed' then
      update public.quotes set pay_by = public.agency_today(p_ws) - 1 where id = q.id;
      update public.moves set closed_at = now() where quote_id = q.id;
    else delete from public.quotes where id = q.id; end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- The old payment has ended, or not after all. Only once the new one is in place.
create function public.moves_ended(p_ws uuid, p_quotes uuid[], p_on boolean) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change billing'; end if;
  update public.moves v set ended_at = case when p_on then now() end, ended_by = case when p_on then auth.uid() end from public.quotes q
    where q.id = v.quote_id and v.workspace_id = p_ws and v.quote_id = any (p_quotes) and q.paid_at is not null and (v.ended_at is null) = p_on;
  get diagnostics n = row_count;
  return n;
end $$;

-- What they'd like changed goes to the agency in other words than a declined quote.
select public.patch_function('public.mail_quote()', $a$jsonb_build_object('reason', new.decline_reason, 'title', new.title)$a$, $b$jsonb_build_object('reason', new.decline_reason, 'title', new.title) || case when new.starts = 'day' then '{"move": true}' else '{}' end::jsonb$b$);

-- The questions a new client gets with their first payment aren't for someone who has been one for years.
drop trigger forms on public.quotes;
create trigger forms after update of paid_at on public.quotes for each row when (new.paid_at is not null and old.paid_at is null and new.starts <> 'day') execute function public.form_first_payment();

-- Elsewhere ----------------------------------------------------------------------------------------------------------------

-- Home shows them together instead of one by one among the quotes.
select public.patch_function('public.home_needs_agreed(uuid, date)', $a$q.status <> 'draft' and q.paid_at is null and s.kind is distinct from 'lost'$a$, $b$q.status <> 'draft' and q.starts <> 'day' and q.paid_at is null and s.kind is distinct from 'lost'$b$);
select public.patch_function('public.home_needs(uuid, date)', $a$ and (t.n > 0 or coalesce(b.off_by, 0) <> 0)) x;$a$, $b$ and (t.n > 0 or coalesce(b.off_by, 0) <> 0)
    union all
    -- Two payments a month until someone ends the old one.
    select 2, 2000, jsonb_build_object('kind', 'old_payment', 'count', t.n, 'name', t.name, 'move', t.one, 'day', t.first_) from (
      select count(*) n, min(c.name) as name, case when count(*) = 1 then min(q.id::text) end one, min(p.from_on) first_ from public.moves v join public.quotes q on q.id = v.quote_id join public.companies c on c.id = v.company_id join public.billing_parts p on p.quote_id = q.id
        where v.workspace_id = p_ws and v.stop = 'agency' and v.ended_at is null and q.paid_at is not null) t where t.n > 0 and public.is_admin(p_ws)
    union all
    select 5, 3000, jsonb_build_object('kind', 'move', 'count', t.n, 'name', t.name, 'move', t.one, 'changes', t.changes, 'day', t.first_) from (
      select count(*) n, min(c.name) as name, case when count(*) = 1 then min(q.id::text) end one, count(*) filter (where q.status = 'declined') changes, min(q.start_on) first_ from public.moves v join public.quotes q on q.id = v.quote_id join public.companies c on c.id = v.company_id
        where v.workspace_id = p_ws and v.closed_at is null and q.paid_at is null and (q.status = 'declined' or q.sent_at < now() - interval '2 days')) t where t.n > 0 and public.is_admin(p_ws)) x;$b$);
-- The assistant's quotes are the ones on the list of quotes.
select public.patch_function('public.ask_quotes(uuid, text, text)', $a$where q.workspace_id = p_ws and public.sounds_like$a$, $b$where q.workspace_id = p_ws and q.starts <> 'day' and public.sounds_like$b$);

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'views_object_check');
begin
  if position('ARRAY[''book''::text' in d) = 0 then raise exception 'The lists with views are named another way: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || replace(d, 'ARRAY[''book''::text', 'ARRAY[''move''::text, ''book''::text');
end $$;

revoke execute on function public.start_day(date, date), public.move_agree(), public.move_read(uuid, jsonb), public.move_person(uuid, uuid, jsonb), public.moves_send(uuid, uuid, text, jsonb), public.move_change(uuid, jsonb), public.moves_remind(uuid, uuid[]), public.moves_withdraw(uuid, uuid[]), public.moves_ended(uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.moves_send(uuid, uuid, text, jsonb), public.move_change(uuid, jsonb), public.moves_remind(uuid, uuid[]), public.moves_withdraw(uuid, uuid[]), public.moves_ended(uuid, uuid[], boolean) to authenticated;
drop function public.patch_function(regprocedure, text, text);
