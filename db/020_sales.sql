-- Invoices an agency writes itself (docs/logic.md, section 23): paid at once or as a deposit and a balance, once or again
-- every month, quarter or year. A `sale` is what they wrote. Each charge of it is a row in `invoices`, so numbers, PDFs,
-- receipts, refunds and totals work as they already do.
-- These charges are `due`, never `open`. Everything about monthly billing looks for `open`, so a client's monthly charge can't
-- take one along, and nobody pays twice.

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null,
  contact_id uuid,
  status text not null default 'draft' check (status in ('draft', 'sent', 'void')),
  -- The number of its first charge, given when it's sent, so a deleted draft never leaves a gap.
  number int check (number is not null or status = 'draft'),
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- The same lines as a quote's, all of them once and none optional.
  lines jsonb not null default '[]' check (public.quote_lines_ok(lines)),
  note text not null default '' check (length(note) <= 2000),
  tax_bp int not null default 0 check (tax_bp between 0 and 10000),
  currency text not null,
  due_days int not null default 7 check (due_days between 0 and 90),
  pay text not null default 'full' check (pay in ('full', 'deposit')),
  percent int not null default 50 check (percent between 1 and 99),
  -- When the balance is charged: when the agency marks the work complete, or on a date.
  balance text not null default 'done' check (balance in ('done', 'date')),
  balance_on date,
  repeat text check (repeat in ('month', 'quarter', 'year')),
  -- The next charge that comes by itself: the next period, or the balance's date. The day of the month repeats keep to.
  next_on date,
  anchor int check (anchor between 1 and 31),
  sent_at timestamptz,
  viewed_at timestamptz,
  completed_at timestamptz,
  -- Nothing more is charged after this: repeats ended, or the balance cancelled.
  stopped_at timestamptz,
  -- What they agreed we may charge for the rest of this one. Kept apart from what their monthly billing uses.
  account_id text,
  customer text,
  method text,
  kind text check (kind in ('card', 'bank')),
  brand text,
  last4 text,
  failed_on date,
  retry_on date,
  failure text,
  needs_card boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_repeat_full check (repeat is null or pay = 'full'),
  constraint sales_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade,
  constraint sales_contact_fkey foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id)
);
create index sales_recent on public.sales (workspace_id, created_at desc);
create index sales_company on public.sales (company_id);
create index sales_next on public.sales (next_on) where next_on is not null;

-- One try to get what's due on one sale. The same idea as `collections`: its id is Stripe's key, and one can be open at a time.
create table public.sale_tries (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  account_id text not null,
  how text not null check (how in ('saved', 'page')),
  way text not null check (way in ('card', 'bank')),
  -- Whether what they pay with is kept for the rest.
  keep boolean not null,
  amount bigint not null check (amount >= 0),
  currency text not null,
  day date not null,
  statement text,
  ip text,
  browser text,
  session_id text,
  state text not null default 'open' check (state in ('open', 'processing', 'failed', 'closed', 'done')),
  failure text,
  claimed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index sale_tries_open on public.sale_tries (sale_id) where state = 'open';
create index sale_tries_sale on public.sale_tries (sale_id, created_at desc);

alter table public.invoices add column sale_id uuid references public.sales (id) on delete cascade,
  -- 1: the full amount or the deposit. 2: the balance, under the same number.
  add column part int not null default 1 check (part in (1, 2)),
  add column sale_try uuid references public.sale_tries (id) on delete set null,
  drop constraint invoices_workspace_id_number_key, add constraint invoices_number_key unique (workspace_id, number, part),
  drop constraint invoices_status_check, add constraint invoices_status_check check (status in ('open', 'due', 'held', 'processing', 'paid', 'void')),
  add constraint invoices_sale_check check (status <> case when sale_id is null then 'due' else 'open' end);
drop index public.invoices_month;
create unique index invoices_month on public.invoices (company_id, due_on) where quote_id is null and sale_id is null;
-- Whatever else goes wrong, one balance per sale and one charge per period.
create unique index invoices_balance on public.invoices (sale_id) where part = 2 and status <> 'void';
create unique index invoices_period on public.invoices (sale_id, due_on) where sale_id is not null and period_to is not null;
create index invoices_sale on public.invoices (sale_id) where sale_id is not null;
create index invoices_try on public.invoices (sale_try) where sale_try is not null;
alter table public.payments add column sale_id uuid references public.sales (id) on delete set null, add column sale_try uuid references public.sale_tries (id) on delete set null;
create index payments_sale on public.payments (sale_id) where sale_id is not null;
grant select (sale_id) on public.payments to authenticated;

alter table public.emails add column sale_id uuid references public.sales (id) on delete cascade, drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in ('quote', 'quote_reminder', 'quote_unpaid', 'quote_paid', 'quote_failed', 'receipt', 'processing', 'card_failed', 'price_change', 'price_lower', 'amount_notice',
  'invoice', 'invoice_reminder', 'invoice_failed', 'team_invoice', 'team_invoice_failed',
  'meeting_booked', 'meeting_moved', 'meeting_cancelled', 'meeting_reminder', 'invite',
  'team_paid', 'team_declined', 'team_card', 'team_failed', 'team_dispute', 'team_booked', 'team_moved', 'team_cancelled', 'account_confirm', 'account_password',
  'form_request', 'form_reminder', 'form_thanks', 'team_form'));
create index emails_sale on public.emails (sale_id, created_at) where sale_id is not null;
grant select (sale_id) on public.emails to authenticated;

alter table public.views drop constraint views_object_check, add constraint views_object_check check (object in ('company', 'person', 'deal', 'quote', 'payment', 'invoice', 'scheduled', 'proposal', 'contract', 'proposal_template', 'contract_template', 'form', 'form_submission', 'form_template'));

-- The team edits a draft directly, as with quotes. Every other move is a function.
create function public.guard_sale() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.currency := (select w.currency from public.workspaces w where w.id = new.workspace_id);
    return new;
  end if;
  -- Its numbers and payments stay, as with a signed quote.
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then raise exception 'A sent invoice can''t be deleted'; end if;
    return old;
  end if;
  if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update or delete on public.sales for each row execute function public.guard_sale();
alter table public.sales enable row level security;
alter table public.sale_tries enable row level security;
create policy "members read" on public.sales for select to authenticated using (public.is_member(workspace_id));
create policy "members add" on public.sales for insert to authenticated with check (public.is_member(workspace_id));
create policy "members edit drafts" on public.sales for update to authenticated using (public.is_member(workspace_id) and status = 'draft') with check (public.is_member(workspace_id) and status = 'draft');
create policy "members delete drafts" on public.sales for delete to authenticated using (public.is_member(workspace_id) and status = 'draft');
grant select (id, workspace_id, company_id, contact_id, status, number, token, lines, note, tax_bp, currency, due_days, pay, percent, balance, balance_on, repeat, next_on, sent_at, viewed_at, completed_at, stopped_at,
  kind, brand, last4, failed_on, retry_on, failure, needs_card, created_by, created_at, updated_at) on public.sales to authenticated;
grant delete on public.sales to authenticated;
grant insert (workspace_id, company_id, contact_id, lines, note, tax_bp, due_days, pay, percent, balance, balance_on, repeat) on public.sales to authenticated;
grant update (company_id, contact_id, lines, note, tax_bp, due_days, pay, percent, balance, balance_on, repeat) on public.sales to authenticated;
grant all on public.sales, public.sale_tries to service_role;

-- Small rules ----------------------------------------------------------------------------------------------------------

-- A balance has its deposit's number.
create or replace function public.number_invoice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('invoice:' || new.workspace_id::text, 0));
  new.number := coalesce(case when new.part = 2 then (select s.number from public.sales s where s.id = new.sale_id) end,
    coalesce((select max(i.number) from public.invoices i where i.workspace_id = new.workspace_id), 1000) + 1);
  new.client := (select c.name from public.companies c where c.id = new.company_id);
  return new;
end $$;

-- The same day one, three or twelve months on. The 31st becomes the last day of a shorter month, and the 31st again after it.
create function public.sale_step(p_day date, p_anchor int, p_repeat text) returns date language sql immutable set search_path = '' as $$
  select least(m + p_anchor - 1, (m + interval '1 month')::date - 1)
    from (select (date_trunc('month', p_day) + make_interval(months => case p_repeat when 'month' then 1 when 'quarter' then 3 else 12 end))::date m) x;
$$;

-- What one charge of it is for. lib/sales.ts does the same sum for the page.
create function public.sale_charge(s public.sales, p_part int) returns jsonb language sql stable set search_path = '' as $$
  select case when s.pay = 'full' then jsonb_build_object('lines', s.lines, 'subtotal', a.sub, 'amount', a.total)
    else (select jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('id', 'part', 'name', case p_part when 1 then 'Deposit (' || s.percent || '%)' else 'Balance (' || 100 - s.percent || '%)' end, 'qty', 1, 'every', 'once', 'optional', false, 'picked', false,
          'price', case p_part when 1 then d.sub else a.sub - d.sub end,
          'description', (select string_agg(l ->> 'name', ', ' order by n) from jsonb_array_elements(s.lines) with ordinality x (l, n)) || '. Invoice total: ' || public.money_words(a.total, s.currency))),
        'subtotal', case p_part when 1 then d.sub else a.sub - d.sub end, 'amount', case p_part when 1 then d.total else a.total - d.total end)
      from (select (a.sub * s.percent + 50) / 100 sub, (a.total * s.percent + 50) / 100 total) d) end
  from (select public.lines_sum(s.lines) sub, (public.quote_totals(s.lines, s.tax_bp) ->> 'once')::bigint total) a;
$$;

create function public.sale_invoice(s public.sales, p_part int, p_due date, p_to date) returns public.invoices language plpgsql security definer set search_path = '' as $$
declare c jsonb := public.sale_charge(s, p_part); i public.invoices;
begin
  insert into public.invoices (workspace_id, company_id, client, sale_id, part, status, due_on, period_to, lines, subtotal, tax, amount, currency)
    values (s.workspace_id, s.company_id, '', s.id, p_part, 'due', p_due, p_to, c -> 'lines', (c ->> 'subtotal')::bigint, (c ->> 'amount')::bigint - (c ->> 'subtotal')::bigint, (c ->> 'amount')::bigint, s.currency) returning * into i;
  return i;
end $$;

-- What's due in one charge: the oldest first, up to the most a card payment can be.
create function public.sale_due(p_sale uuid) returns table (id uuid, amount bigint) language sql stable security definer set search_path = '' as $$
  select x.id, x.amount from (select i.id, i.amount, sum(i.amount) over (order by i.due_on, i.part, i.number) run from public.invoices i where i.sale_id = p_sale and i.status = 'due') x where x.run <= 99999999;
$$;
-- Whether anything is charged by itself after what's due now.
create function public.sale_more(s public.sales) returns boolean language sql stable security definer set search_path = '' as $$
  select s.status = 'sent' and s.stopped_at is null and (s.repeat is not null or (s.pay = 'deposit' and not exists (select 1 from public.invoices i where i.sale_id = s.id and i.part = 2 and i.status <> 'void')));
$$;
-- Whether we can charge what they saved.
create function public.sale_card(s public.sales) returns boolean language sql stable security definer set search_path = '' as $$
  select s.method is not null and not s.needs_card and exists (select 1 from public.stripe_accounts a where a.workspace_id = s.workspace_id and a.account_id = s.account_id and a.charges_enabled);
$$;

-- What the client sees and agrees to: what's due, and what's charged later. Worked out here and nowhere else.
create function public.sale_terms(s public.sales) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('due', due, 'keep', more, 'ready', coalesce((select a.charges_enabled from public.stripe_accounts a where a.workspace_id = s.workspace_id), false),
    'started', exists (select 1 from public.sale_tries t where t.sale_id = s.id and t.state = 'open'),
    'last', (select t.way from public.sale_tries t where t.sale_id = s.id and t.how = 'page' order by t.created_at desc limit 1),
    'later', case when more then jsonb_build_object('amount', later, 'on', on_, 'every', s.repeat) end,
    'ways', (select jsonb_agg(jsonb_build_object('way', u.way, 'kind', u.way, 'statement', 'I authorize ' || (select w.name from public.workspaces w where w.id = s.workspace_id) || ' to ' || public.pay_verb(u.way, false, null, null) || ' '
        || concat_ws(' and ', case when due > 0 then public.money_words(due, s.currency) || ' today' end, case when more then public.money_words(later, s.currency) || case
          when s.repeat is not null then case s.repeat when 'month' then ' every month' when 'quarter' then ' every three months' else ' every year' end || ' from ' || to_char(on_, 'FMMonth FMDD, YYYY') || ' until cancelled'
          when on_ is not null then ' on ' || to_char(on_, 'FMMonth FMDD, YYYY') else ' when the work is complete' end end) || '.') order by u.n)
      from unnest(public.pay_ways(s.workspace_id, s.currency)) with ordinality u (way, n)))
  from (select coalesce((select sum(d.amount) from public.sale_due(s.id) d), 0)::bigint due, public.sale_more(s) more, (public.sale_charge(s, case s.pay when 'deposit' then 2 else 1 end) ->> 'amount')::bigint later,
    case when s.repeat is not null then coalesce(s.next_on, (select public.sale_step(t, extract(day from t)::int, s.repeat) from public.agency_today(s.workspace_id) t)) else s.next_on end on_) x;
$$;

-- An email about it, to the client or to the teammate who wrote it. Like every other, it can never undo a payment.
create function public.sale_mail(p_sale uuid, p_kind text, p_once text, p_data jsonb default '{}', p_at timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales; c public.contacts; mate text; team boolean := p_kind like 'team%';
begin
  select * into s from public.sales x where x.id = p_sale;
  select * into c from public.contacts x where x.id = s.contact_id;
  mate := public.mail_teammate(s.workspace_id, s.created_by);
  perform public.mail_put(s.workspace_id, p_kind, p_once, case when team then mate else c.email end, case when team then null else c.name end, case when team then c.email else mate end, s.company_id, null, null, p_data, p_at);
  update public.emails set sale_id = s.id where once = p_once and sale_id is null;
exception when others then
  raise warning 'Email % for invoice % not listed: %', p_kind, p_sale, sqlerrm;
end $$;

-- The team's side ----------------------------------------------------------------------------------------------------

create function public.sale_send(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales; today date; i public.invoices; sums record;
begin
  select * into s from public.sales x where x.id = p_id for update;
  if s.id is null or not public.is_member(s.workspace_id) then raise exception 'Invoice not found'; end if;
  if s.status <> 'draft' then raise exception 'This invoice has already been sent'; end if;
  today := public.agency_today(s.workspace_id);
  if not exists (select 1 from public.contacts c where c.id = s.contact_id and c.company_id = s.company_id and c.email is not null) then raise exception 'Recipient with an email address required'; end if;
  if s.lines = '[]' or exists (select 1 from jsonb_array_elements(s.lines) l where btrim(l ->> 'name') = '') then raise exception 'Service name required'; end if;
  if exists (select 1 from jsonb_array_elements(s.lines) l where l ->> 'every' <> 'once' or (l ->> 'optional')::boolean) then raise exception 'Invalid service'; end if;
  select (public.sale_charge(s, 1) ->> 'amount')::bigint one, case when s.pay = 'deposit' then (public.sale_charge(s, 2) ->> 'amount')::bigint end two into sums;
  if sums.one = 0 then raise exception 'At least one service with a price required'; end if;
  if sums.one + coalesce(sums.two, 0) > 99999999 then raise exception 'Total above the card payment limit'; end if;
  if least(sums.one, sums.two) < 50 then raise exception 'Payment below the card payment minimum'; end if;
  if s.pay = 'deposit' and s.balance = 'date' and (s.balance_on is null or s.balance_on <= today + s.due_days) then raise exception 'Balance date after the deposit due date required'; end if;
  if not exists (select 1 from public.stripe_accounts a where a.workspace_id = s.workspace_id and a.charges_enabled) then raise exception 'Stripe connection required'; end if;
  i := public.sale_invoice(s, 1, today + s.due_days, null);
  update public.sales set status = 'sent', number = i.number, sent_at = now(), next_on = case when s.pay = 'deposit' and s.balance = 'date' then s.balance_on end where id = s.id;
  perform public.sale_mail(s.id, 'invoice', 'sale:' || s.id, jsonb_build_object('invoice', i.id));
end $$;

-- Locks a sent one for someone allowed to change what's charged.
create function public.sale_mine(p_id uuid) returns public.sales language plpgsql security definer set search_path = '' as $$
declare s public.sales;
begin
  select * into s from public.sales x where x.id = p_id for update;
  if s.id is null or not public.is_member(s.workspace_id) then raise exception 'Invoice not found'; end if;
  if not public.is_admin(s.workspace_id) then raise exception 'Only an owner or admin can change billing'; end if;
  if s.status <> 'sent' then raise exception 'This invoice is already closed'; end if;
  if exists (select 1 from public.sale_tries t where t.sale_id = s.id and t.state = 'open') then raise exception 'A payment is in progress. Please try again shortly.'; end if;
  return s;
end $$;

-- A charge became due by itself: charged to what they saved, or asked for by email.
create function public.sale_ask(s public.sales, i public.invoices) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.sale_card(s) then perform public.sale_mail(s.id, 'invoice', 'sale-due:' || i.id, jsonb_build_object('invoice', i.id)); end if;
end $$;

-- The work is complete, or the balance is wanted before its date. The server charges it right after this.
create function public.sale_complete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id); i public.invoices;
begin
  if s.pay <> 'deposit' or not public.sale_more(s) then raise exception 'No balance to charge'; end if;
  i := public.sale_invoice(s, 2, public.agency_today(s.workspace_id), null);
  update public.sales set completed_at = now(), next_on = null where id = s.id;
  perform public.sale_ask(s, i);
end $$;

-- Paid: repeats start from the first payment, a failing card is history, and a lead has become a client.
create function public.sale_paid(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare today date;
begin
  select public.agency_today(s.workspace_id) into today from public.sales s where s.id = p_id;
  update public.sales s set next_on = case when s.repeat is not null and s.stopped_at is null and s.next_on is null then public.sale_step(today, extract(day from today)::int, s.repeat) else s.next_on end,
      anchor = coalesce(s.anchor, case when s.repeat is not null then extract(day from today)::int end) where s.id = p_id;
  update public.sales s set failed_on = null, retry_on = null, failure = case when s.needs_card then s.failure end where s.id = p_id and s.failed_on is not null and not exists (select 1 from public.invoices i where i.sale_id = p_id and i.status = 'due');
  update public.companies set status = 'active' where id = (select s.company_id from public.sales s where s.id = p_id) and status = 'lead';
end $$;

create function public.sale_record(p_id uuid, p_what text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id);
begin
  if p_what not in ('transfer', 'check', 'cash') then raise exception 'Unknown action'; end if;
  update public.invoices set status = 'paid', method = p_what, paid_at = now() where sale_id = s.id and status = 'due';
  if not found then raise exception 'Nothing is due'; end if;
  perform public.sale_paid(s.id);
end $$;

-- No more charges by themselves. What's due stays due.
create function public.sale_stop(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id);
begin
  if s.repeat is null or s.stopped_at is not null then raise exception 'Repeat payments have ended'; end if;
  update public.sales set stopped_at = now(), next_on = null where id = s.id;
end $$;

-- What isn't paid is no longer due. With nothing paid the whole invoice is cancelled, and with a deposit paid its balance is.
-- Repeats go on unless they're stopped.
create function public.sale_cancel(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id); any_paid boolean; voided boolean;
begin
  if exists (select 1 from public.invoices i where i.sale_id = s.id and i.status = 'processing') then raise exception 'A bank payment is processing'; end if;
  any_paid := exists (select 1 from public.invoices i where i.sale_id = s.id and i.status = 'paid');
  update public.invoices set status = 'void' where sale_id = s.id and status = 'due';
  voided := found;
  if not voided and not (s.pay = 'deposit' and public.sale_more(s)) then raise exception 'Nothing is due'; end if;
  update public.sales set status = case when any_paid then 'sent' else 'void' end, stopped_at = case when any_paid and repeat is not null then stopped_at else coalesce(stopped_at, now()) end,
    next_on = case when any_paid and repeat is not null then next_on end, failed_on = null, retry_on = null, failure = case when needs_card then failure end where id = s.id;
end $$;

create function public.sale_retry(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales := public.sale_mine(p_id);
begin
  if not public.sale_card(s) then raise exception 'New payment method required'; end if;
  if not exists (select 1 from public.sale_due(s.id)) then raise exception 'Nothing is due'; end if;
  update public.sales set retry_on = '2000-01-01' where id = s.id and failed_on is not null;
end $$;

create function public.sale_remind(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare s public.sales; to_ text;
begin
  select * into s from public.sales x where x.id = p_id for update;
  if s.id is null or not public.is_member(s.workspace_id) then raise exception 'Invoice not found'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  if s.status <> 'sent' or not exists (select 1 from public.sale_due(s.id)) then raise exception 'Nothing is due'; end if;
  select c.email into to_ from public.contacts c where c.id = s.contact_id;
  if to_ is null then raise exception 'Recipient with an email address required'; end if;
  if exists (select 1 from public.emails e where e.sale_id = s.id and e.to_email = to_ and e.kind in ('invoice', 'invoice_reminder', 'invoice_failed') and e.state in ('waiting', 'sent') and e.created_at > now() - interval '1 hour') then raise exception 'Already emailed within the last hour'; end if;
  perform public.sale_mail(s.id, 'invoice_reminder', 'manual:' || gen_random_uuid(), '{"why": "manual"}');
  return to_;
end $$;

-- The client's page ------------------------------------------------------------------------------------------------------

create function public.sale_open(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('agency', w.name, 'logo', w.logo, 'mine', public.is_member(s.workspace_id), 'client', co.name, 'email', p.email, 'id', s.id, 'number', s.number, 'status', s.status, 'note', s.note, 'lines', s.lines, 'tax_bp', s.tax_bp, 'currency', s.currency,
    'sent_on', (s.sent_at at time zone w.timezone)::date, 'pay', s.pay, 'percent', s.percent, 'balance', s.balance, 'balance_on', s.balance_on, 'due_days', s.due_days, 'repeat', s.repeat, 'next_on', s.next_on, 'stopped', s.stopped_at is not null,
    'failure', case when s.failed_on is not null then s.failure end, 'needs_card', s.needs_card, 'card', case when s.method is not null then jsonb_build_object('kind', s.kind, 'brand', s.brand, 'last4', s.last4) end, 'terms', public.sale_terms(s),
    'charges', (select coalesce(jsonb_agg(jsonb_build_object('number', i.number, 'part', i.part, 'token', i.token, 'status', i.status, 'amount', i.amount, 'due_on', i.due_on, 'paid_on', (i.paid_at at time zone w.timezone)::date, 'method', i.method, 'kind', y.kind, 'brand', y.brand, 'last4', y.last4,
        'expected_on', case when i.status = 'processing' then y.expected_on end, 'refunded', coalesce(y.refunded >= y.amount, false)) order by i.number, i.part), '[]') from public.invoices i left join public.payments y on y.id = i.payment_id where i.sale_id = s.id and i.status <> 'void'))
  from public.sales s join public.workspaces w on w.id = s.workspace_id join public.companies co on co.id = s.company_id left join public.contacts p on p.id = s.contact_id where s.token = p_token and s.status <> 'draft';
$$;
create function public.sale_seen(p_token text) returns void language sql security definer set search_path = '' as $$
  update public.sales s set viewed_at = now() where s.token = p_token and s.status = 'sent' and s.viewed_at is null and not public.is_member(s.workspace_id);
$$;

-- What the server needs to charge it, in the same shape as collect_wire.
create function public.sale_wire(t public.sale_tries) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sale', true, 'id', t.id, 'account', t.account_id, 'how', t.how, 'state', t.state, 'amount', t.amount, 'currency', t.currency, 'session', t.session_id, 'old', t.created_at < now() - interval '1 hour', 'keep', t.keep,
    'way', t.way, 'customer', case when s.account_id = t.account_id then s.customer end, 'method', case when s.account_id = t.account_id then s.method end, 'token', s.token,
    'about', (select case when count(distinct i.number) > 1 then 'Invoices ' else 'Invoice ' end || coalesce(string_agg(distinct i.number::text, ', '), s.number::text) from public.invoices i where i.sale_try = t.id),
    'email', (select c.email from public.contacts c where c.id = s.contact_id))
  from public.sales s where s.id = t.sale_id;
$$;

create function public.sale_new(s public.sales, p_account text, p_how text, p_way text, p_day date, p_statement text, p_ip text, p_browser text) returns public.sale_tries language plpgsql security definer set search_path = '' as $$
declare t public.sale_tries;
begin
  insert into public.sale_tries (sale_id, account_id, how, way, keep, amount, currency, day, statement, ip, browser)
    values (s.id, p_account, p_how, p_way, public.sale_more(s), (select coalesce(sum(d.amount), 0) from public.sale_due(s.id) d), s.currency, p_day, p_statement, left(p_ip, 200), left(p_browser, 400)) returning * into t;
  update public.invoices i set sale_try = t.id from public.sale_due(s.id) d where i.id = d.id;
  return t;
end $$;

create function public.sale_start(p_token text, p_statement text, p_way text, p_ip text, p_browser text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sales; t public.sale_tries; terms jsonb; words text;
begin
  select * into s from public.sales x where x.token = p_token and x.status <> 'draft' for update;
  if s.id is null then raise exception 'Invalid link'; end if;
  if s.status = 'void' then raise exception 'Invoice cancelled'; end if;
  terms := public.sale_terms(s);
  select w ->> 'statement' into words from jsonb_array_elements(terms -> 'ways') w where w ->> 'way' = p_way;
  select * into t from public.sale_tries x where x.sale_id = s.id and x.state = 'open';
  if t.how = 'saved' then return '{"state": "busy"}'; end if;
  if t.id is not null and t.statement is distinct from words then return public.sale_wire(t) || '{"state": "stale"}'; end if;
  if (terms ->> 'due')::bigint = 0 and (not (terms ->> 'keep')::boolean or s.method is null) then raise exception 'Nothing is due'; end if;
  if not (terms ->> 'ready')::boolean then raise exception 'Online payment unavailable'; end if;
  if words is distinct from p_statement then raise exception 'The payment terms have changed. Please review them again.'; end if;
  if t.id is null then t := public.sale_new(s, (select a.account_id from public.stripe_accounts a where a.workspace_id = s.workspace_id), 'page', p_way, public.agency_today(s.workspace_id), p_statement, p_ip, p_browser); end if;
  return public.sale_wire(t);
end $$;
create function public.sale_look(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.sale_wire(t) from public.sale_tries t join public.sales s on s.id = t.sale_id where s.token = p_token and t.state = 'open';
$$;
create function public.sale_session(p_id uuid, p_session text) returns void language sql security definer set search_path = '' as $$
  update public.sale_tries set session_id = p_session where id = p_id and session_id is null;
$$;
create function public.sale_close(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.sales s join public.sale_tries t on t.sale_id = s.id where t.id = p_id for update of s;
  update public.sale_tries set state = 'closed' where id = p_id and state = 'open';
  if found then update public.invoices set sale_try = null where sale_try = p_id and status = 'due'; end if;
end $$;

-- What the server's job does ---------------------------------------------------------------------------------------------

-- Makes every balance and repeat that's due. After a long stop only the newest period is charged, and with two unpaid the next
-- one waits until they're paid.
create function public.sale_tick(p_now timestamptz default now(), p_limit int default 200) returns int language plpgsql security definer set search_path = '' as $$
declare s public.sales; day date; d date; n date; i public.invoices; done int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('sale_tick', 0));
  for s in select x.* from public.sales x join public.workspaces w on w.id = x.workspace_id
    where x.status = 'sent' and x.stopped_at is null and x.next_on <= ((p_now at time zone w.timezone) - interval '9 hours')::date and (x.repeat is null or (select count(*) from public.invoices o where o.sale_id = x.id and o.status = 'due') < 2)
    order by x.next_on limit p_limit for update of x
  loop
    day := public.billing_day(s.workspace_id, p_now);
    if s.repeat is null then
      i := public.sale_invoice(s, 2, s.next_on, null);
      update public.sales set next_on = null where id = s.id;
    else
      d := s.next_on;
      loop
        n := public.sale_step(d, s.anchor, s.repeat);
        exit when n > day;
        d := n;
      end loop;
      i := public.sale_invoice(s, 1, d, n - 1);
      -- A new period joins what's due, and the tries start again.
      update public.sales set next_on = n, failed_on = case when failed_on is not null and not needs_card then day else failed_on end, retry_on = case when failed_on is not null and not needs_card then day else retry_on end where id = s.id;
    end if;
    perform public.sale_ask(s, i);
    done := done + 1;
  end loop;
  return done;
end $$;

-- The next one to charge, or null. One that a stopped server left open comes back after ten minutes, marked `again`.
create function public.sale_next(p_now timestamptz default now(), p_sale uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.sales; t public.sale_tries;
begin
  select x.* into s from public.sales x join public.workspaces w on w.id = x.workspace_id
    where x.status = 'sent' and (p_sale is null or x.id = p_sale)
      and case when exists (select 1 from public.sale_tries o where o.sale_id = x.id and o.state = 'open')
        then exists (select 1 from public.sale_tries o where o.sale_id = x.id and o.state = 'open' and o.claimed_at < now() - interval '10 minutes')
        else x.method is not null and public.sale_card(x) and exists (select 1 from public.invoices i where i.sale_id = x.id and i.status = 'due') and (x.failed_on is null or x.retry_on <= ((p_now at time zone w.timezone) - interval '9 hours')::date) end
    order by x.id limit 1 for update of x skip locked;
  if s.id is null then return null; end if;
  update public.sale_tries set claimed_at = now() where sale_id = s.id and state = 'open' and claimed_at < now() - interval '10 minutes' returning * into t;
  if t.id is not null then
    -- One from a Stripe account the agency has since disconnected can't be asked about any more.
    if not exists (select 1 from public.stripe_accounts a where a.workspace_id = s.workspace_id and a.account_id = t.account_id) then
      perform public.sale_close(t.id);
      return public.sale_next(p_now, p_sale);
    end if;
    return public.sale_wire(t) || '{"again": true}';
  end if;
  -- The row was locked just now, so look once more.
  if exists (select 1 from public.sale_tries o where o.sale_id = s.id and o.state = 'open') or not exists (select 1 from public.sale_due(s.id)) then return null; end if;
  t := public.sale_new(s, s.account_id, 'saved', s.kind, public.billing_day(s.workspace_id, p_now), null, null, null);
  return public.sale_wire(t);
end $$;

-- A receipt, or for a bank payment first the word that it's on its way. The team hears of what a client paid themselves.
create function public.sale_receipt(t public.sale_tries, y public.payments) returns void language plpgsql security definer set search_path = '' as $$
declare waits boolean := y.state = 'processing'; facts jsonb;
begin
  if waits and t.how <> 'page' then return; end if;
  facts := jsonb_build_object('amount', y.amount, 'currency', y.currency, 'card', jsonb_build_object('kind', y.kind, 'brand', y.brand, 'last4', y.last4), 'expected', y.expected_on,
    'invoices', (select jsonb_agg(i.token order by i.number, i.part) from public.invoices i where i.payment_id = y.id));
  perform public.sale_mail(t.sale_id, case when waits then 'processing' else 'receipt' end, case when waits then 'processing:' else 'receipt:' end || t.id, facts);
  if t.how = 'page' and not waits then perform public.sale_mail(t.sale_id, 'team_invoice', 'team-invoice:' || t.id, facts); end if;
end $$;

-- What Stripe said about a try, in the same shape as collect_settle. Safe to call any number of times.
create function public.sale_settle(p_id uuid, p_account text, p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare s public.sales; t public.sale_tries; y public.payments; was text; waits boolean;
begin
  select x.* into s from public.sales x join public.sale_tries k on k.sale_id = x.id where k.id = p_id and k.account_id = p_account for update of x;
  if s.id is null then return 'not ours'; end if;
  select * into t from public.sale_tries x where x.id = p_id;
  if p ->> 'intent' is not null then
    select x.state into was from public.payments x where x.account_id = p_account and x.intent = p ->> 'intent';
    y := public.payment_put(s.workspace_id, s.company_id, null, null, p_account, p);
    update public.payments set sale_id = s.id, sale_try = t.id where id = y.id and sale_id is null returning * into y;
    if y.id is null then select * into y from public.payments x where x.account_id = p_account and x.intent = p ->> 'intent'; end if;
    -- Old news about one that has failed since.
    if y.state in ('failed', 'returned') then return 'already'; end if;
    if was = 'processing' and y.state = 'paid' then
      update public.invoices set status = 'paid', paid_at = y.paid_at where payment_id = y.id and status = 'processing';
      update public.sale_tries set state = 'done', failure = null where id = t.id and state = 'processing';
      perform public.sale_receipt(t, y);
      return 'paid';
    end if;
  end if;
  waits := coalesce(y.state = 'processing', false);
  if t.state = 'done' or (waits and t.state = 'processing') then return 'already'; end if;
  if t.amount > 0 and (coalesce((p ->> 'amount')::bigint, 0) < t.amount or upper(p ->> 'currency') is distinct from t.currency) then raise exception 'Stripe''s amount doesn''t match try %', t.id; end if;
  if t.how = 'page' and t.keep and (p ->> 'customer' is null or p ->> 'method' is null) then raise exception 'Stripe gave no saved card for try %', t.id; end if;
  update public.invoices set status = case when waits then 'processing' else 'paid' end, method = coalesce(y.kind, 'card'), payment_id = y.id, paid_at = case when waits then null else coalesce(y.paid_at, now()) end where sale_try = t.id and status = 'due';
  update public.sale_tries set state = case when waits then 'processing' else 'done' end, failure = null where id = t.id;
  if t.how = 'page' then
    -- Whatever was failing before gets a fresh start with what they pay with now.
    update public.sales set needs_card = false, failed_on = null, retry_on = null, failure = null where id = s.id;
    if t.keep then update public.sales set account_id = p_account, customer = p ->> 'customer', method = p ->> 'method', kind = coalesce(p ->> 'kind', 'card'), brand = coalesce(p ->> 'brand', 'card'), last4 = coalesce(p ->> 'last4', '') where id = s.id; end if;
    update public.invoices set tries = 0 where sale_id = s.id and status = 'due' and tries > 0;
  end if;
  if y.id is not null then
    perform public.sale_paid(s.id);
    perform public.sale_receipt(t, y);
  end if;
  return case when waits then 'processing' else 'paid' end;
end $$;

-- A charge that was refused. The same tries as monthly: a card on days 3, 5 and 7, a bank account at most twice, three days apart.
create function public.sale_fail(p_id uuid, p_account text, p_failure text, p_hard boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sales; t public.sale_tries; began date; most int; hard boolean := p_hard;
begin
  select x.* into s from public.sales x join public.sale_tries k on k.sale_id = x.id where k.id = p_id and k.account_id = p_account for update of x;
  if s.id is null then return; end if;
  select * into t from public.sale_tries x where x.id = p_id;
  if t.state <> 'open' then return; end if;
  if t.how = 'page' then update public.sale_tries set failure = left(p_failure, 300) where id = t.id; return; end if;
  update public.sale_tries set state = 'failed', failure = left(p_failure, 300) where id = t.id;
  update public.invoices set sale_try = null, tries = tries + (t.way = 'bank')::int where sale_try = t.id and status = 'due';
  if t.way = 'bank' then
    select coalesce(max(i.tries), 0) into most from public.invoices i where i.sale_id = s.id and i.status = 'due';
    hard := hard or most > 2;
  end if;
  began := coalesce(s.failed_on, t.day);
  update public.sales set failed_on = began, failure = left(p_failure, 300), needs_card = needs_card or hard,
    retry_on = case when hard then null when t.way = 'bank' then t.day + 3 else (select min(began + n) from unnest(array[3, 5, 7]) n where began + n > t.day) end where id = s.id;
end $$;

-- A bank said no to a payment that was processing, or took the money back. It's due again.
create function public.sale_bank_end(p_payment uuid, p_state text, p_failure text, p_hard boolean) returns text language plpgsql security definer set search_path = '' as $$
declare s public.sales; y public.payments; today date; most int; same boolean;
begin
  select x.* into s from public.sales x join public.payments k on k.sale_id = x.id where k.id = p_payment for update of x;
  select * into y from public.payments x where x.id = p_payment for update;
  if y.state in ('failed', 'returned') or (p_state = 'failed' and y.state = 'paid') then return 'already'; end if;
  update public.payments set state = p_state, failure = left(p_failure, 300) where id = y.id;
  today := public.agency_today(y.workspace_id);
  update public.invoices set status = 'due', method = null, paid_at = null, payment_id = null, sale_try = null, tries = tries + 1 where payment_id = y.id;
  update public.sale_tries set state = 'failed', failure = left(p_failure, 300) where id = y.sale_try and state in ('processing', 'done');
  select coalesce(max(i.tries), 0) into most from public.invoices i where i.sale_id = s.id and i.status = 'due';
  same := s.method is not distinct from y.method;
  -- Paid without keeping the account, there's nothing we may charge, so they pay again on the page.
  update public.sales set failure = left(p_failure, 300), failed_on = case when p_state = 'returned' then today else coalesce(failed_on, today) end,
    needs_card = needs_card or s.method is null or (same and (p_hard or p_state = 'returned' or most > 2)),
    retry_on = case when same and s.method is not null and not p_hard and p_state = 'failed' and most <= 2 and not needs_card then today + 3 end where id = s.id;
  return p_state;
end $$;

-- As with monthly billing: the client hears it the first time and when we stop trying, the team when we stop.
create function public.mail_sale() returns trigger language plpgsql security definer set search_path = '' as $$
declare stopped boolean := new.retry_on is null; facts jsonb;
begin
  if new.failed_on is null or new.failure is null or not (old.failed_on is null or (stopped and old.retry_on is not null) or (new.needs_card and not old.needs_card) or new.failed_on > old.failed_on and stopped) then return null; end if;
  facts := jsonb_build_object('failure', new.failure, 'next', new.retry_on, 'card', new.needs_card, 'kind', new.kind);
  perform public.sale_mail(new.id, 'invoice_failed', 'sale-failed:' || new.id || ':' || new.failed_on || case when stopped then ':last' else '' end, facts);
  if stopped then perform public.sale_mail(new.id, 'team_invoice_failed', 'team-sale-failed:' || new.id || ':' || new.failed_on, facts); end if;
  return null;
end $$;
create trigger mail after update of failed_on, retry_on, needs_card on public.sales for each row execute function public.mail_sale();

-- A day and a week after the due date, in the agency's working hours, unless we're charging a saved card ourselves.
create function public.sale_mail_tick(p_now timestamptz default now()) returns void language sql security definer set search_path = '' as $$
  select public.sale_mail(s.id, 'invoice_reminder', 'sale-late:' || i.id || ':' || n.days, '{"why": "late"}', p_now)
    from public.invoices i join public.sales s on s.id = i.sale_id join public.workspaces w on w.id = s.workspace_id join public.contacts c on c.id = s.contact_id
      cross join lateral (select p_now at time zone w.timezone t) l cross join lateral (select d days from unnest(array[7, 1]) d where l.t::date between i.due_on + d and i.due_on + d + 2 limit 1) n
    where w.reminders and i.status = 'due' and s.status = 'sent' and not public.sale_card(s) and l.t::time between '09:00' and '17:59'
      and not exists (select 1 from public.emails e where e.sale_id = s.id and e.kind in ('invoice', 'invoice_reminder', 'invoice_failed') and e.created_at > p_now - interval '20 hours')
      and coalesce((select e.state from public.emails e where e.workspace_id = s.workspace_id and e.to_email = c.email order by e.created_at desc limit 1), '') not in ('bounced', 'spam');
$$;

-- What was there before, now that a payment can be for one of these -------------------------------------------------------

alter function public.bank_end(text, text, text, text, boolean) rename to bank_end_agreed;
create function public.bank_end(p_account text, p_intent text, p_state text, p_failure text, p_hard boolean) returns text language plpgsql security definer set search_path = '' as $$
declare y public.payments;
begin
  select * into y from public.payments x where x.account_id = p_account and x.intent = p_intent and x.kind = 'bank' and x.sale_id is not null;
  if y.id is null then return public.bank_end_agreed(p_account, p_intent, p_state, p_failure, p_hard); end if;
  return case when p_state = 'inquiry' then 'already' else public.sale_bank_end(y.id, p_state, p_failure, p_hard) end;
end $$;

create or replace function public.bank_next(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = '' as $$
declare y public.payments;
begin
  update public.payments set looked_at = now() where id = (select x.id from public.payments x join public.stripe_accounts s on s.workspace_id = x.workspace_id and s.account_id = x.account_id
    where x.state = 'processing' and x.expected_on <= p_now::date and (x.looked_at is null or x.looked_at < now() - interval '6 hours') order by x.expected_on limit 1 for update of x skip locked) returning * into y;
  if y.id is null then return null; end if;
  return jsonb_build_object('account', y.account_id, 'intent', y.intent, 'collection', y.collection_id, 'sale', y.sale_try, 'attempt', (select a.id from public.pay_attempts a where a.quote_id = y.quote_id and a.state = 'done' order by a.created_at desc limit 1));
end $$;

-- A disputed payment stops what we charge by ourselves: the monthly billing, or the rest of this one invoice.
create or replace function public.payment_changed(p_account text, p_intent text, p_refunded bigint, p_dispute text default null) returns void language plpgsql security definer set search_path = '' as $$
declare y public.payments;
begin
  select * into y from public.payments x where x.account_id = p_account and x.intent = p_intent for update;
  if y.id is null then return; end if;
  update public.payments set refunded = least(coalesce(p_refunded, refunded), amount),
    disputed = case p_dispute when 'won' then false when 'open' then true when 'lost' then true else disputed end, dispute_lost = dispute_lost or coalesce(p_dispute = 'lost', false) where id = y.id;
  if p_dispute is distinct from 'open' or y.disputed then return; end if;
  if y.sale_id is not null then
    update public.sales set needs_card = true where id = y.sale_id and method is not null;
    return;
  end if;
  update public.billing set status = 'paused' where company_id = y.company_id and status = 'active';
  if found then update public.companies set status = 'paused' where id = y.company_id; end if;
end $$;

create or replace function public.brand_of(p_kind text, p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when w.brand = '{}'::jsonb then null else jsonb_build_object('colors', w.brand -> 'colors', 'fonts', w.brand -> 'fonts', 'radius', w.brand -> 'radius', 'wide', w.brand -> 'wide', 'style', w.brand -> 'style') end
    from public.workspaces w where w.id = case p_kind
      when 'quote' then (select q.workspace_id from public.quotes q where q.token = p_key)
      when 'bill' then (select b.workspace_id from public.billing b where b.token = p_key)
      when 'sale' then (select s.workspace_id from public.sales s where s.token = p_key)
      when 'invoice' then (select i.workspace_id from public.invoices i where i.token = p_key)
      when 'book' then (select t.workspace_id from public.meeting_types t where t.slug = lower(p_key) and t.active)
      when 'meeting' then (select m.workspace_id from public.meetings m where m.token = p_key)
      when 'form' then (select f.workspace_id from public.forms f where f.key = lower(p_key))
      when 'request' then (select r.workspace_id from public.form_requests r where r.token = p_key)
      when 'workspace' then (select x.id from public.workspaces x where x.id::text = p_key) end;
$$;

-- Small changes to longer functions, each checked to have found its place.
do $do$
declare f text; g text; c record;
begin
  for c in select * from (values
    -- The billing page is about the monthly services only.
    ('bill_open(text)', 'i.company_id = b.company_id and i.status in', 'i.company_id = b.company_id and i.sale_id is null and i.status in'),
    ('bill_open(text)', 'where y.company_id = b.company_id and y.state = ''processing''', 'where y.company_id = b.company_id and y.sale_id is null and y.state = ''processing'''),
    ('mail_tick(timestamptz)', 'i.company_id = b.company_id and i.quote_id is null', 'i.company_id = b.company_id and i.quote_id is null and i.sale_id is null'),
    ('invoice_open(text)', 'i.status in (''open'', ''processing'', ''paid'')', 'i.status in (''open'', ''due'', ''processing'', ''paid'')'),
    ('ask_unpaid(uuid, text)', 'b.company_id = i.company_id', 'b.company_id = i.company_id and i.sale_id is null'),
    ('ask_unpaid(uuid, text)', 'i.sale_id is null', 'i.sale_id is null left join public.sales o on o.id = i.sale_id'),
    ('ask_unpaid(uuid, text)', 'b.failure, b.retry_on, b.needs_card', 'coalesce(b.failure, o.failure) failure, coalesce(b.retry_on, o.retry_on) retry_on, coalesce(b.needs_card, o.needs_card) needs_card'),
    ('ask_unpaid(uuid, text)', 'i.status in (''open'', ''held'')', 'i.status in (''open'', ''due'', ''held'')'),
    ('mail_next()', '''company'', e.company_id,', '''company'', e.company_id, ''sale'', (select jsonb_build_object(''id'', s.id, ''number'', s.number, ''token'', s.token) from public.sales s where s.id = e.sale_id),'),
    ('home(uuid)', 'i.status = ''open'' and i.currency', 'i.status in (''open'', ''due'') and i.currency')) x (name, was, now_)
  loop
    f := pg_get_functiondef(('public.' || c.name)::regprocedure);
    g := replace(f, c.was, c.now_);
    if (length(f) - length(replace(f, c.was, ''))) / length(c.was) <> 1 then raise exception 'Not found once in %: %', c.name, c.was; end if;
    execute g;
  end loop;
end $do$;

-- Home: what these invoices need, and their part of what's coming.
alter function public.home_needs(uuid, date) rename to home_needs_agreed;
create function public.home_needs(p_ws uuid, p_today date) returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (
    select s.*, c.name client, d.amount, d.due_on from public.sales s join public.companies c on c.id = s.company_id cross join lateral (select sum(i.amount) amount, min(i.due_on) due_on from public.invoices i where i.sale_id = s.id and i.status = 'due') d
      where s.workspace_id = p_ws and s.status = 'sent' and d.amount > 0 and (s.failed_on is not null or d.due_on < p_today))
  select coalesce(jsonb_agg(x.row_ order by x.rank, x.n), '[]') from (
    select case e ->> 'kind' when 'failed' then 1 when 'dispute' then 2 when 'held' then 3 else 5 end rank, n, e row_ from jsonb_array_elements(public.home_needs_agreed(p_ws, p_today)) with ordinality x (e, n)
      -- Someone with an invoice is past being a lead.
      where e ->> 'kind' <> 'lead' or not exists (select 1 from public.sales s where s.company_id = (e ->> 'company')::uuid and s.status = 'sent')
    union all
    select case when m.failed_on is not null then 1 else 4 end, row_number() over (order by m.due_on), jsonb_build_object('kind', case when m.failed_on is not null then 'failed' else 'overdue' end, 'company', m.company_id, 'name', m.client, 'sale', m.id, 'number', m.number, 'token', m.token, 'amount', m.amount, 'currency', m.currency,
      'note', m.failure, 'day', case when m.failed_on is null then m.due_on when not m.needs_card then m.retry_on end, 'card', m.needs_card) from mine m) x;
$$;

-- Everything that will be charged: monthly services, repeats, and balances. A balance waiting for the work has no day.
create function public.scheduled(p_ws uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.row_ order by x.day nulls last, x.name), '[]') from (
    select b.next_on as day, c.name, jsonb_build_object('id', c.id, 'what', 'monthly', 'company', c.id, 'name', c.name, 'day', b.next_on, 'amount', b.monthly, 'currency', b.currency, 'last', b.ending,
        'card', (select jsonb_build_object('kind', k.kind, 'brand', k.brand, 'last4', k.last4) from public.cards k where k.company_id = b.company_id and not b.needs_card)) row_
      from public.billing b join public.companies c on c.id = b.company_id where b.workspace_id = p_ws and public.is_member(p_ws) and b.status = 'active'
    union all
    select s.next_on, c.name, jsonb_build_object('id', s.id, 'what', coalesce(s.repeat, 'balance'), 'company', c.id, 'name', c.name, 'sale', s.id, 'number', s.number, 'day', s.next_on, 'currency', s.currency,
        'amount', (public.sale_charge(s, case s.pay when 'deposit' then 2 else 1 end) ->> 'amount')::bigint, 'ready', s.repeat is null and exists (select 1 from public.invoices i where i.sale_id = s.id and i.part = 1 and i.status in ('paid', 'processing')),
        'card', case when public.sale_card(s) then jsonb_build_object('kind', s.kind, 'brand', s.brand, 'last4', s.last4) end)
      from public.sales s join public.companies c on c.id = s.company_id where s.workspace_id = p_ws and public.is_member(p_ws) and public.sale_more(s) and (s.repeat is null or s.next_on is not null)
    order by 1 nulls last, 2 limit 1000) x;
$$;

-- The same for the assistant: what's charged by itself in the coming days.
create or replace function public.ask_upcoming(p_ws uuid, p_days int) returns jsonb language sql stable security definer set search_path = '' as $$
  with rows_ as (
    select b.company_id, c.name client_name, b.next_on, b.monthly amount, b.currency, b.ending, 'monthly services' what, null::int number from public.billing b join public.companies c on c.id = b.company_id where b.workspace_id = p_ws and b.status = 'active' and b.next_on <= public.agency_today(p_ws) + p_days
    union all
    select s.company_id, c.name, s.next_on, (public.sale_charge(s, case s.pay when 'deposit' then 2 else 1 end) ->> 'amount')::bigint, s.currency, s.repeat is null, case s.repeat when 'month' then 'monthly invoice' when 'quarter' then 'quarterly invoice' when 'year' then 'yearly invoice' else 'invoice balance' end, s.number
      from public.sales s join public.companies c on c.id = s.company_id where s.workspace_id = p_ws and public.sale_more(s) and s.next_on <= public.agency_today(p_ws) + p_days)
  select jsonb_build_object('until', public.agency_today(p_ws) + p_days,
    'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', x.currency, 'amount', public.major(x.amount, x.currency), 'clients', x.clients)) from (select r.currency, sum(r.amount)::bigint amount, count(distinct r.company_id) clients from rows_ r group by r.currency order by 2 desc) x), '[]'),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('client', x.client_name, 'client_id', x.company_id, 'on', x.next_on, 'amount', public.major(x.amount, x.currency), 'currency', x.currency, 'last_one', x.ending, 'for', x.what, 'invoice', x.number) order by x.next_on, x.client_name) from (select * from rows_ order by next_on, client_name limit 100) x), '[]'));
$$;

alter function public.home(uuid) rename to home_agreed;
create function public.home(p_ws uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h jsonb := public.home_agreed(p_ws); last_ date := (date_trunc('month', (h ->> 'today')::date) + interval '1 month')::date - 1; cur text := (select w.currency from public.workspaces w where w.id = p_ws);
begin
  return h || (select jsonb_build_object(
      'expected', jsonb_build_object('amount', coalesce(sum((r ->> 'amount')::bigint) filter (where (r ->> 'day')::date <= last_ and r ->> 'currency' = cur), 0), 'clients', count(distinct r ->> 'company') filter (where (r ->> 'day')::date <= last_ and r ->> 'currency' = cur)),
      'next', coalesce(jsonb_agg(r order by n) filter (where r ->> 'day' is not null and n <= 5), '[]'))
    from jsonb_array_elements(public.scheduled(p_ws)) with ordinality x (r, n));
end $$;

-- Who may call what. Nothing here is open to everyone by itself.
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'sale\_%' or p.proname in ('scheduled', 'home', 'home_agreed', 'home_needs', 'home_needs_agreed', 'bank_end', 'bank_end_agreed', 'mail_sale', 'guard_sale')) loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $do$;
grant execute on function public.home(uuid), public.scheduled(uuid), public.sale_send(uuid), public.sale_complete(uuid), public.sale_record(uuid, text), public.sale_stop(uuid), public.sale_cancel(uuid), public.sale_retry(uuid), public.sale_remind(uuid) to authenticated;
grant execute on function public.home(uuid) to service_role;
grant execute on function public.sale_open(text), public.sale_seen(text) to anon, authenticated, service_role;
grant execute on function public.bank_end(text, text, text, text, boolean), public.sale_start(text, text, text, text, text), public.sale_look(text), public.sale_session(uuid, text), public.sale_close(uuid), public.sale_tick(timestamptz, int), public.sale_next(timestamptz, uuid),
  public.sale_settle(uuid, text, jsonb), public.sale_fail(uuid, text, text, boolean), public.sale_mail_tick(timestamptz) to service_role;
