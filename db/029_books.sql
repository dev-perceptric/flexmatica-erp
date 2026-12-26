-- Invoices, payments, fees and payouts in the agency's own QuickBooks or Xero (docs/logic.md, section 29). One way only: what
-- a bookkeeper changes there never changes a client's bill. The server sends one entry at a time from book_items, and looks
-- for our own reference in the books before it tries one again, so nothing is made twice.

create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

-- How the agency's books are set up. It belongs to one company: after connecting another one nothing is sent until the owner
-- sets it up again.
create table public.books (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('quickbooks', 'xero')),
  company_id text,
  company_name text not null,
  -- QuickBooks in the United States has its own way with sales tax.
  country text,
  currency text not null,
  start_on date not null,
  active boolean not null default true,
  -- Each is {id, name}, as the app calls it. income: an item in QuickBooks, an account in Xero. taxes: by our rate, {"825": {id, name}}.
  income jsonb not null,
  taxes jsonb not null default '{}',
  clearing jsonb not null,
  fees jsonb not null,
  bank jsonb not null,
  manual jsonb not null,
  -- Who fees are paid to in Xero, once it's known there.
  payee text,
  -- What the clearing account held before the first entry.
  opening bigint not null default 0,
  -- Stripe's own list is read from here on, at most once an hour.
  stripe_from timestamptz,
  stripe_at timestamptz,
  -- One run at a time for each agency.
  leased_until timestamptz,
  -- The monthly look at the clearing account: what the books say less what we expect.
  checked_at timestamptz,
  off_by bigint,
  created_at timestamptz not null default now()
);
alter table public.books enable row level security;
create policy "admins read" on public.books for select to authenticated using (public.is_admin(workspace_id));
grant select on public.books to authenticated;
grant all on public.books to service_role;

-- Which of their customers each client is. Two that fit: nobody guesses, and a person picks.
create table public.book_clients (
  company_id uuid primary key references public.companies (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  remote_id text,
  remote_name text,
  choices jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index book_clients_workspace on public.book_clients (workspace_id);
alter table public.book_clients enable row level security;
create policy "admins read" on public.book_clients for select to authenticated using (public.is_admin(workspace_id));
grant select on public.book_clients to authenticated;
grant all on public.book_clients to service_role;

create table public.book_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- unpay: a payment that came undone, such as one a bank took back. refund_back: money of a refund or a dispute that returned.
  kind text not null check (kind in ('invoice', 'void', 'payment', 'unpay', 'refund', 'refund_back', 'fee', 'payout', 'payout_back')),
  -- What it's about, so the same thing is never listed twice.
  ref text not null,
  invoice_id uuid references public.invoices (id) on delete set null,
  payment_id uuid references public.payments (id) on delete set null,
  company_id uuid references public.companies (id) on delete set null,
  -- As they were, so the list stays readable without them.
  client text,
  -- Its invoice's number, with the part for a payment plan.
  number text,
  after_id uuid references public.book_items (id) on delete cascade,
  day date not null,
  amount bigint not null,
  currency text not null,
  -- Money that never went through Stripe.
  by_hand boolean not null default false,
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'failed', 'needs', 'skipped')),
  -- failed: the reason. sent: what isn't as it should be.
  note text,
  -- client, or tax:825. Settled by a choice, not by trying again.
  need text,
  tries int not null default 0,
  -- A request may have reached the app, so the next try looks there first.
  asked boolean not null default false,
  next_at timestamptz not null default now(),
  remote_id text,
  remote_number text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, kind, ref)
);
create index book_items_due on public.book_items (workspace_id, next_at) where state = 'waiting';
create index book_items_invoice on public.book_items (invoice_id);
create index book_items_payment on public.book_items (payment_id);
create index book_items_company on public.book_items (company_id);
create index book_items_after on public.book_items (after_id);
alter table public.book_items enable row level security;
create policy "admins read" on public.book_items for select to authenticated using (public.is_admin(workspace_id));
grant select on public.book_items to authenticated;
grant all on public.book_items to service_role;

-- Stripe's own list of what moved on the agency's account, and its payouts. Only the server reads them.
create table public.stripe_moves (
  id text primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  account_id text not null,
  type text not null,
  amount bigint not null,
  fee bigint not null,
  net bigint not null,
  currency text not null,
  -- The payment it belongs to, or the payout for a payout that failed.
  intent text,
  payout text,
  at timestamptz not null
);
create index stripe_moves_workspace on public.stripe_moves (workspace_id, at);
create index stripe_moves_payout on public.stripe_moves (payout);
create index stripe_moves_intent on public.stripe_moves (account_id, intent);
alter table public.stripe_moves enable row level security;
grant all on public.stripe_moves to service_role;
create table public.stripe_payouts (
  id text primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  account_id text not null,
  amount bigint not null,
  currency text not null,
  -- False when the agency asked for it by hand. Stripe then doesn't say which payments are in it.
  automatic boolean not null,
  arrive_on date not null,
  at timestamptz not null
);
create index stripe_payouts_workspace on public.stripe_payouts (workspace_id);
alter table public.stripe_payouts enable row level security;
grant all on public.stripe_payouts to service_role;

-- The invoice's day in the books: when it was written, or its due day if that came first.
create function public.book_day(i public.invoices, p_zone text) returns date language sql stable set search_path = '' as $$
  select least(i.due_on, (i.created_at at time zone p_zone)::date);
$$;

create function public.book_doc(i public.invoices) returns text language sql immutable set search_path = '' as $$
  select i.number || case when i.part > 1 then '-' || i.part else '' end;
$$;

-- Tax rates in use, which the owner matches with those in the books.
create function public.book_rates(p_ws uuid) returns int[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct r order by r), '{}') from (
    select q.tax_bp r from public.quotes q where q.workspace_id = p_ws and q.status in ('sent', 'viewed', 'signed')
    union all select s.tax_bp from public.sales s where s.workspace_id = p_ws
    union all select p.tax_bp from public.billing_parts p where p.workspace_id = p_ws) x where r > 0;
$$;

-- An invoice keeps its tax as an amount. Its rate is the one in use that gives that amount. Null: it has more than one.
create function public.book_rate(i public.invoices) returns int language sql stable security definer set search_path = '' as $$
  select case when i.tax = 0 then 0 else (select r from unnest(public.book_rates(i.workspace_id)) r where abs(round(i.subtotal * r / 10000.0) - i.tax) <= jsonb_array_length(i.lines) order by abs(round(i.subtotal * r / 10000.0) - i.tax), r limit 1) end;
$$;

-- Lists what isn't listed yet. Safe to run at any time.
create function public.books_tick(p_ws uuid) returns void language plpgsql security definer set search_path = '' as $$
declare b public.books; zone text; o record; po public.stripe_payouts; fees bigint; ours bigint; others bigint;
begin
  select * into b from public.books x where x.workspace_id = p_ws for update;
  if b.workspace_id is null or not b.active then return; end if;
  select w.timezone into zone from public.workspaces w where w.id = p_ws;

  insert into public.book_items (workspace_id, kind, ref, invoice_id, company_id, client, number, day, amount, currency)
    select p_ws, 'invoice', i.id::text, i.id, i.company_id, i.client, public.book_doc(i), public.book_day(i, zone), i.amount, i.currency
      from public.invoices i where i.workspace_id = p_ws and i.status <> 'void' and public.book_day(i, zone) >= b.start_on
        and not exists (select 1 from public.book_items x where x.workspace_id = p_ws and x.kind = 'invoice' and x.ref = i.id::text)
    on conflict do nothing;

  -- Cancelled before it was sent: it never goes. After: it's cancelled there as well.
  update public.book_items x set state = 'skipped', need = null, note = 'Cancelled before it was sent' from public.invoices i
    where x.workspace_id = p_ws and x.kind = 'invoice' and x.state in ('waiting', 'failed', 'needs') and not x.asked and i.id = x.invoice_id and i.status = 'void';
  insert into public.book_items (workspace_id, kind, ref, invoice_id, company_id, client, number, after_id, day, amount, currency)
    select p_ws, 'void', i.id::text, i.id, i.company_id, i.client, public.book_doc(i), x.id, greatest(public.agency_today(p_ws), x.day), i.amount, i.currency
      from public.book_items x join public.invoices i on i.id = x.invoice_id where x.workspace_id = p_ws and x.kind = 'invoice' and x.state <> 'skipped' and i.status = 'void'
    on conflict do nothing;

  insert into public.book_items (workspace_id, kind, ref, invoice_id, payment_id, company_id, client, number, after_id, day, amount, currency, by_hand)
    select p_ws, 'payment', i.id || ':' || coalesce(i.payment_id::text, 'hand'), i.id, i.payment_id, i.company_id, i.client, public.book_doc(i), x.id, greatest((i.paid_at at time zone zone)::date, x.day), i.amount, i.currency, i.payment_id is null
      from public.book_items x join public.invoices i on i.id = x.invoice_id where x.workspace_id = p_ws and x.kind = 'invoice' and x.state <> 'skipped' and i.status = 'paid'
    on conflict do nothing;

  -- A payment that isn't one any more: a bank took it back, or it was a mistake.
  for o in select x.* from public.book_items x left join public.invoices i on i.id = x.invoice_id
      where x.workspace_id = p_ws and x.kind = 'payment' and x.state <> 'skipped' and i.id is not null and (i.status <> 'paid' or i.payment_id is distinct from x.payment_id) loop
    if o.asked or o.state = 'sent' then
      insert into public.book_items (workspace_id, kind, ref, invoice_id, payment_id, company_id, client, number, after_id, day, amount, currency, by_hand)
        values (p_ws, 'unpay', o.ref, o.invoice_id, o.payment_id, o.company_id, o.client, o.number, o.id, greatest(public.agency_today(p_ws), o.day), o.amount, o.currency, o.by_hand) on conflict do nothing;
    else
      update public.book_items set state = 'skipped', need = null, note = 'Returned before it was sent' where id = o.id;
    end if;
  end loop;

  -- Refunds and disputes, from Stripe's own list. A payment a bank took back is undone above instead.
  insert into public.book_items (workspace_id, kind, ref, invoice_id, payment_id, company_id, client, number, after_id, day, amount, currency)
    select p_ws, case when m.amount < 0 then 'refund' else 'refund_back' end, m.id, x.invoice_id, y.id, x.company_id, x.client, x.number, x.id, greatest((m.at at time zone zone)::date, x.day), abs(m.amount), upper(m.currency)
      from public.stripe_moves m join public.payments y on y.account_id = m.account_id and y.intent = m.intent and y.state = 'paid'
        cross join lateral (select k.* from public.book_items k where k.workspace_id = p_ws and k.kind = 'payment' and k.payment_id = y.id and k.state <> 'skipped' order by k.amount desc, k.id limit 1) x
      where m.workspace_id = p_ws and m.amount <> 0 and m.type not in ('charge', 'payment', 'payout', 'payout_failure', 'payout_cancel', 'stripe_fee', 'payment_failure_refund', 'payment_reversal')
        -- A bank's dispute is final, and undoes the payment as well.
        and not (y.kind = 'bank' and m.type = 'adjustment')
        and not exists (select 1 from public.book_items k where k.workspace_id = p_ws and k.ref = m.id)
    on conflict do nothing;

  -- A payout: Stripe's fees out of the clearing account, and what reached the bank.
  for po in select p.* from public.stripe_payouts p where p.workspace_id = p_ws and not exists (select 1 from public.book_items x where x.workspace_id = p_ws and x.kind in ('payout', 'fee') and x.ref = p.id) loop
    if not po.automatic then
      update public.stripe_moves m set payout = po.id where m.workspace_id = p_ws and m.account_id = po.account_id and m.payout is null and m.at <= po.at and m.type not like 'payout%';
    end if;
    -- What Stripe charges the whole account for counts when all of the payout is ours.
    with moved as (
      select m.fee, m.net, m.type = 'stripe_fee' own_fee, exists (select 1 from public.payments p join public.book_items x on x.payment_id = p.id and x.workspace_id = p_ws and x.kind = 'payment' and (x.state <> 'skipped' or x.note = 'Returned before it was sent')
          where p.account_id = m.account_id and p.intent = m.intent) mine
        from public.stripe_moves m where m.payout = po.id and m.type not like 'payout%'
    ), split as (select k.*, k.mine or (k.own_fee and not exists (select 1 from moved z where not z.mine and not z.own_fee)) counts from moved k)
    select coalesce(sum(k.fee - case when k.own_fee then k.net else 0 end) filter (where k.counts), 0), coalesce(sum(k.net) filter (where k.counts), 0), coalesce(sum(k.net) filter (where not k.counts), 0) into fees, ours, others from split k;
    if not po.automatic then ours := po.amount; end if;
    -- Nothing of ours in it: it isn't about these books.
    if ours = 0 and fees = 0 then continue; end if;
    if fees <> 0 then
      insert into public.book_items (workspace_id, kind, ref, day, amount, currency) values (p_ws, 'fee', po.id, greatest(po.arrive_on, b.start_on), fees, upper(po.currency)) on conflict do nothing;
    end if;
    if ours <> 0 then
      insert into public.book_items (workspace_id, kind, ref, day, amount, currency, note) values (p_ws, 'payout', po.id, greatest(po.arrive_on, b.start_on), ours, upper(po.currency),
        case when others <> 0 then 'The payout was ' || public.money_words(po.amount, upper(po.currency)) || '. The rest is not from Flexmatica' end) on conflict do nothing;
    end if;
  end loop;
  insert into public.book_items (workspace_id, kind, ref, after_id, day, amount, currency)
    select p_ws, 'payout_back', m.id, x.id, greatest((m.at at time zone zone)::date, x.day), x.amount, x.currency from public.stripe_moves m join public.book_items x on x.workspace_id = p_ws and x.kind = 'payout' and x.ref = m.intent
      where m.workspace_id = p_ws and m.type = 'payout_failure' and x.state <> 'skipped' on conflict do nothing;

  -- What hangs on something that's left out is left out as well.
  update public.book_items x set state = 'skipped', need = null, note = 'The entry it belongs to was skipped' from public.book_items a where x.workspace_id = p_ws and a.id = x.after_id and a.state = 'skipped' and x.state in ('waiting', 'failed', 'needs');
end $$;

-- Takes the agency for one run. False: another run has it, or there's nothing to run with.
create function public.books_lease(p_ws uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.books b set leased_until = now() + interval '3 minutes' where b.workspace_id = p_ws and b.active and (b.leased_until is null or b.leased_until < now())
    and exists (select 1 from public.accounting_connections c where c.workspace_id = b.workspace_id and c.status = 'connected' and c.provider = b.provider and c.company_id is not distinct from b.company_id and c.company_name = b.company_name);
  return found;
end $$;

-- The next entry to send, with everything the server needs for it. Null when nothing is due.
create function public.books_next(p_ws uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare x public.book_items; i public.invoices; y public.payments; b public.books; c public.book_clients; was boolean; bp int; mail text;
begin
  update public.books k set leased_until = now() + interval '3 minutes' where k.workspace_id = p_ws and k.active returning * into b;
  if b.workspace_id is null then return null; end if;
  loop
    select k.* into x from public.book_items k left join public.book_items a on a.id = k.after_id
      where k.workspace_id = p_ws and k.state = 'waiting' and k.next_at <= now() and (k.after_id is null or a.state = 'sent')
      order by k.day, k.created_at, array_position(array['invoice', 'payment', 'refund', 'refund_back', 'unpay', 'void', 'fee', 'payout', 'payout_back'], k.kind), length(k.number), k.number, k.id limit 1 for update of k;
    if x.id is null then return null; end if;
    was := x.asked;
    bp := null;
    mail := null;
    select * into i from public.invoices k where k.id = x.invoice_id;
    select * into y from public.payments k where k.id = x.payment_id;
    if x.currency <> b.currency then
      update public.book_items set state = 'failed', note = 'In ' || x.currency || ', and the books are in ' || b.currency where id = x.id;
      continue;
    end if;
    if x.company_id is not null and x.kind in ('invoice', 'void', 'payment', 'refund', 'refund_back') then
      if i.id is null then
        update public.book_items set state = 'failed', note = 'The invoice was deleted' where id = x.id;
        continue;
      end if;
      bp := public.book_rate(i);
      if x.kind <> 'payment' and bp is null then
        update public.book_items set state = 'failed', note = 'More than one tax rate on this invoice' where id = x.id;
        continue;
      end if;
      if x.kind <> 'payment' and (bp > 0 or (b.provider = 'quickbooks' and b.country is distinct from 'US')) and b.taxes -> bp::text is null then
        update public.book_items set state = 'needs', need = 'tax:' || bp, note = 'Tax rate of ' || trim(trailing '.' from trim(trailing '0' from (bp / 100.0)::numeric(6, 2)::text)) || '% is not matched' where id = x.id;
        continue;
      end if;
      select * into c from public.book_clients k where k.company_id = x.company_id;
      select k.email into mail from public.contacts k where k.company_id = x.company_id and k.email is not null
        order by k.id = coalesce((select q.contact_id from public.quotes q where q.id = i.quote_id), (select s.contact_id from public.sales s where s.id = i.sale_id)) desc nulls last, k.created_at limit 1;
    end if;
    exit;
  end loop;
  update public.book_items set asked = true, tries = tries + 1 where id = x.id;
  return jsonb_build_object('id', x.id, 'kind', x.kind, 'again', was, 'day', x.day, 'amount', x.amount, 'currency', x.currency, 'number', x.number, 'byHand', x.by_hand, 'ref', x.ref,
    'mark', left(replace(x.id::text, '-', ''), 14),
    'client', case when x.company_id is not null then jsonb_build_object('id', x.company_id, 'name', x.client, 'remote', c.remote_id, 'choosing', jsonb_array_length(coalesce(c.choices, '[]')) > 0 and c.remote_id is null, 'email', mail) end,
    'invoice', case when i.id is not null then jsonb_build_object('due', greatest(i.due_on, x.day), 'subtotal', i.subtotal, 'tax', i.tax, 'amount', i.amount, 'bp', coalesce(bp, 0),
      'lines', (select jsonb_agg(jsonb_build_object('name', l ->> 'name', 'description', coalesce(l ->> 'description', ''), 'qty', (l ->> 'qty')::int, 'price', (l ->> 'price')::bigint) order by n) from jsonb_array_elements(i.lines) with ordinality z (l, n)),
      'remote', (select k.remote_id from public.book_items k where k.workspace_id = p_ws and k.kind = 'invoice' and k.ref = i.id::text)) end,
    'after', (select k.remote_id from public.book_items k where k.id = x.after_id),
    'paidWith', case when y.id is not null then case when y.kind = 'bank' then 'Bank account ending in ' else initcap(coalesce(y.brand, 'card')) || ' ending in ' end || coalesce(y.last4, '') when i.id is not null and i.method is not null then initcap(i.method) end);
end $$;

create function public.books_sent(p_id uuid, p_remote text, p_number text default null, p_note text default null) returns void language sql security definer set search_path = '' as $$
  update public.book_items set state = 'sent', remote_id = p_remote, remote_number = p_number, note = coalesce(p_note, case when kind = 'payout' then note end), need = null, sent_at = now() where id = p_id;
$$;

-- p_how: again, for something that may work later. failed, for a no. client, when a person has to pick.
create function public.books_failed(p_id uuid, p_how text, p_note text) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.book_items x set note = left(p_note, 300), need = case when p_how = 'client' then 'client' end,
    state = case when p_how = 'client' then 'needs' when p_how = 'again' and x.tries < 8 then 'waiting' else 'failed' end,
    next_at = now() + least(interval '6 hours', interval '5 minutes' * power(2, least(x.tries, 10) - 1)) where x.id = p_id;
end $$;

-- Which customer a client is. Everything that waited for it goes on.
create function public.books_client(p_ws uuid, p_company uuid, p_remote text, p_name text, p_choices jsonb default '[]') returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.book_clients (company_id, workspace_id, remote_id, remote_name, choices) select c.id, p_ws, p_remote, p_name, coalesce(p_choices, '[]') from public.companies c where c.id = p_company and c.workspace_id = p_ws
    on conflict (company_id) do update set remote_id = excluded.remote_id, remote_name = excluded.remote_name, choices = excluded.choices;
  if p_remote is not null then
    update public.book_items set state = 'waiting', need = null, note = null, tries = 0, next_at = now() where workspace_id = p_ws and company_id = p_company and state = 'needs' and need = 'client';
  end if;
end $$;

-- Trying again, and leaving out. p_ids null: everything that failed.
create function public.books_retry(p_ws uuid, p_ids uuid[] default null) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  -- A customer that is gone there is looked for again.
  delete from public.book_clients c using public.book_items x where x.workspace_id = p_ws and x.company_id = c.company_id and x.state = 'failed' and x.note ~* 'customer|contact' and (p_ids is null or x.id = any (p_ids));
  update public.book_items x set state = 'waiting', note = null, need = null, tries = 0, next_at = now()
    where x.workspace_id = p_ws and case when p_ids is null then x.state = 'failed' else x.id = any (p_ids) and x.state in ('failed', 'needs', 'skipped', 'waiting') end;
  get diagnostics n = row_count;
  return n;
end $$;
create function public.books_skip(p_ws uuid, p_ids uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  -- One that was sent and isn't as it should be: seen.
  update public.book_items set note = null where workspace_id = p_ws and id = any (p_ids) and state = 'sent';
  update public.book_items set state = 'skipped', need = null, note = 'Skipped' where workspace_id = p_ws and id = any (p_ids) and state in ('failed', 'needs', 'waiting');
  get diagnostics n = row_count;
  perform public.books_tick(p_ws);
  return n;
end $$;

-- What the clearing account should hold: everything we sent to it. Null while something is on its way.
create function public.books_held(p_ws uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.book_items x where x.workspace_id = p_ws and x.state in ('waiting', 'failed', 'needs')) then null else
    b.opening + coalesce((select sum(case x.kind when 'payment' then x.amount when 'refund_back' then x.amount when 'payout_back' then x.amount when 'unpay' then -x.amount when 'refund' then -x.amount when 'fee' then -x.amount when 'payout' then -x.amount else 0 end)
      from public.book_items x where x.workspace_id = p_ws and x.state = 'sent' and not x.by_hand), 0)::bigint end from public.books b where b.workspace_id = p_ws;
$$;

-- What the owner set up. Another company, or the first time: everything starts empty. Else the past stays as it was sent.
create function public.books_save(p_ws uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare c public.accounting_connections; b public.books; k text; same boolean;
begin
  select * into c from public.accounting_connections x where x.workspace_id = p_ws and x.status = 'connected' for update;
  if c.workspace_id is null then raise exception 'Connect accounting first'; end if;
  select * into b from public.books x where x.workspace_id = p_ws for update;
  foreach k in array array['income', 'clearing', 'fees', 'bank', 'manual'] loop
    if coalesce(p -> k ->> 'id', '') = '' or coalesce(p -> k ->> 'name', '') = '' then raise exception 'Every account is required'; end if;
  end loop;
  if p -> 'clearing' ->> 'id' in (p -> 'bank' ->> 'id', p -> 'manual' ->> 'id') then raise exception 'The Stripe account must differ from the bank account'; end if;
  if (p ->> 'currency') is distinct from (select w.currency from public.workspaces w where w.id = p_ws) then raise exception 'The books are in %, and this agency bills in %', p ->> 'currency', (select w.currency from public.workspaces w where w.id = p_ws); end if;
  same := b.workspace_id is not null and b.provider = c.provider and b.company_id is not distinct from c.company_id and b.company_name = c.company_name;
  if not same then
    if (p ->> 'start_on')::date is null or (p ->> 'start_on')::date not between public.agency_today(p_ws) - 366 and public.agency_today(p_ws) + 366 then raise exception 'Start date must be within a year'; end if;
    delete from public.book_items where workspace_id = p_ws;
    delete from public.book_clients where workspace_id = p_ws;
    delete from public.books where workspace_id = p_ws;
    insert into public.books (workspace_id, provider, company_id, company_name, country, currency, start_on, income, taxes, clearing, fees, bank, manual, opening, stripe_from)
      values (p_ws, c.provider, c.company_id, c.company_name, p ->> 'country', p ->> 'currency', (p ->> 'start_on')::date, p -> 'income', coalesce(p -> 'taxes', '{}'), p -> 'clearing', p -> 'fees', p -> 'bank', p -> 'manual', coalesce((p ->> 'opening')::bigint, 0), (p ->> 'start_on')::date - 1);
  else
    -- Another clearing account starts with what it holds, less what we already sent to the one before.
    update public.books set income = p -> 'income', taxes = coalesce(p -> 'taxes', '{}'), clearing = p -> 'clearing', fees = p -> 'fees', bank = p -> 'bank', manual = p -> 'manual',
      opening = case when b.clearing ->> 'id' = p -> 'clearing' ->> 'id' then b.opening else coalesce((p ->> 'opening')::bigint, 0) - coalesce(public.books_held(p_ws) - b.opening, 0) end, off_by = null where workspace_id = p_ws;
    update public.book_items set state = 'waiting', need = null, note = null, tries = 0, next_at = now() where workspace_id = p_ws and state = 'needs' and need like 'tax:%';
  end if;
end $$;

-- On Home, for those who can do something about it.
select public.patch_function('public.home_needs(uuid, date)', $a$      where a.workspace_id = p_ws and y.kind is not null) x;$a$, $b$      where a.workspace_id = p_ws and y.kind is not null
    union all
    select 4, 2000, jsonb_build_object('kind', 'books', 'app', b.provider, 'count', t.n, 'off', b.off_by <> 0, 'day', t.since) from public.books b
      cross join lateral (select count(*) n, min(i.created_at) as since from public.book_items i where i.workspace_id = b.workspace_id and i.state in ('failed', 'needs')) t
      where b.workspace_id = p_ws and b.active and public.is_admin(p_ws) and (t.n > 0 or coalesce(b.off_by, 0) <> 0)) x;$b$);

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'views_object_check');
begin
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || replace(d, 'ARRAY[''increase''::text', 'ARRAY[''book''::text, ''increase''::text');
end $$;

revoke execute on function public.book_day(public.invoices, text), public.book_doc(public.invoices), public.book_rates(uuid), public.book_rate(public.invoices), public.books_tick(uuid), public.books_lease(uuid), public.books_next(uuid), public.books_sent(uuid, text, text, text), public.books_failed(uuid, text, text),
  public.books_client(uuid, uuid, text, text, jsonb), public.books_retry(uuid, uuid[]), public.books_skip(uuid, uuid[]), public.books_held(uuid), public.books_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.book_day(public.invoices, text), public.book_doc(public.invoices), public.book_rates(uuid), public.book_rate(public.invoices), public.books_tick(uuid), public.books_lease(uuid), public.books_next(uuid), public.books_sent(uuid, text, text, text), public.books_failed(uuid, text, text),
  public.books_client(uuid, uuid, text, text, jsonb), public.books_retry(uuid, uuid[]), public.books_skip(uuid, uuid[]), public.books_held(uuid), public.books_save(uuid, jsonb) to service_role;
grant execute on function public.agency_today(uuid) to service_role;
drop function public.patch_function(regprocedure, text, text);
