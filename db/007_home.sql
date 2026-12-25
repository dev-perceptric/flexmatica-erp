-- Home (docs/logic.md, section 10), and the short quote for extra work. Home only reads: every number comes from the same
-- payments and invoices the other screens list, on the agency's own calendar.

create function public.home(p_ws uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces; today date; first_ date; last_ date; fresh boolean;
begin
  select * into w from public.workspaces x where x.id = p_ws;
  if w.id is null or not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  today := public.agency_today(p_ws);
  first_ := date_trunc('month', today)::date;
  last_ := (first_ + interval '1 month')::date - 1;
  -- New until someone has paid, or has started a monthly billing with nothing due on the first day.
  fresh := not exists (select 1 from public.invoices i where i.workspace_id = p_ws and i.status = 'paid') and not exists (select 1 from public.billing b where b.workspace_id = p_ws);
  return jsonb_build_object('today', today,
    -- One currency per number. A client billed in an older one still has their rows below.
    'monthly', (select jsonb_build_object('amount', coalesce(sum(b.monthly), 0), 'clients', count(*)) from public.billing b where b.workspace_id = p_ws and b.status = 'active' and b.currency = w.currency),
    -- What's left after refunds. Disputed money is with the bank, so it isn't counted.
    'paid', coalesce((select sum(y.amount - y.refunded) from public.payments y where y.workspace_id = p_ws and not y.disputed and y.currency = w.currency and (y.paid_at at time zone w.timezone)::date between first_ and last_), 0)
      + coalesce((select sum(i.amount) from public.invoices i where i.workspace_id = p_ws and i.status = 'paid' and i.method <> 'card' and i.currency = w.currency and (i.paid_at at time zone w.timezone)::date between first_ and last_), 0),
    'expected', (select jsonb_build_object('amount', coalesce(sum(b.monthly), 0), 'clients', count(*)) from public.billing b where b.workspace_id = p_ws and b.status = 'active' and b.currency = w.currency and b.next_on <= last_),
    'unpaid', (select jsonb_build_object('amount', coalesce(sum(i.amount), 0), 'clients', count(distinct i.company_id)) from public.invoices i where i.workspace_id = p_ws and i.status = 'open' and i.currency = w.currency),
    'stripe', exists (select 1 from public.stripe_accounts a where a.workspace_id = p_ws and a.charges_enabled),
    'start', case when fresh then jsonb_build_object('logo', w.logo is not null, 'service', exists (select 1 from public.services s where s.workspace_id = p_ws),
      'hours', exists (select 1 from public.hours h where h.workspace_id = p_ws and h.saved_at is not null),
      'client', exists (select 1 from public.companies c where c.workspace_id = p_ws), 'quote', exists (select 1 from public.quotes q where q.workspace_id = p_ws and q.status <> 'draft')) end,
    'needs', public.home_needs(p_ws, today),
    -- The reader's own, from now to midnight where they work.
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'company', m.company_id, 'client', c.name, 'person', m.name, 'title', m.title, 'start', m.start_at, 'end', m.end_at, 'place', m.place, 'place_at', m.place_at, 'phone', m.phone) order by m.start_at)
      from public.meetings m join public.hours h on h.workspace_id = m.workspace_id and h.user_id = m.host_id left join public.companies c on c.id = m.company_id
      where m.workspace_id = p_ws and m.host_id = auth.uid() and m.status = 'booked' and m.end_at > now() and (m.start_at at time zone h.timezone)::date <= (now() at time zone h.timezone)::date), '[]'),
    -- Agreements about to end: a minimum term running out, or a last payment already set.
    'ending', coalesce((select jsonb_agg(x.row_ order by x.day, x.name) from (
      select d.day, c.name, jsonb_build_object('company', c.id, 'name', c.name, 'final', b.ending, 'day', d.day, 'amount', b.monthly, 'currency', b.currency) row_
        from public.billing b join public.companies c on c.id = b.company_id cross join lateral (select case when b.ending then b.next_on else b.min_until end) d (day)
        where b.workspace_id = p_ws and b.status = 'active' and (b.ending or b.min_until between today and today + 60) order by d.day, c.name limit 50) x), '[]'),
    'next', coalesce((select jsonb_agg(x.row_ order by x.next_on, x.name) from (
      select b.next_on, c.name, jsonb_build_object('company', c.id, 'name', c.name, 'day', b.next_on, 'amount', b.monthly, 'currency', b.currency) row_
        from public.billing b join public.companies c on c.id = b.company_id where b.workspace_id = p_ws and b.status = 'active' order by b.next_on, c.name limit 5) x), '[]'));
end $$;

-- What someone on the team should act on, most urgent first. Everything here leaves by itself once it's dealt with, or once
-- it's too old to matter, so nothing needs dismissing.
create function public.home_needs(p_ws uuid, p_today date) returns jsonb language sql stable security definer set search_path = '' as $$
  with quotes_ as (
    select q.*, c.name client, public.quote_totals(q.lines, q.tax_bp) t,
      exists (select 1 from public.quotes n where n.company_id = q.company_id and n.number > q.number) newer
      from public.quotes q join public.companies c on c.id = q.company_id
      left join public.deals d on d.id = q.deal_id left join public.pipeline_stages s on s.pipeline_id = d.pipeline_id and s.key = d.stage
      where q.workspace_id = p_ws and q.status <> 'draft' and q.paid_at is null and s.kind is distinct from 'lost'
  ), quote_rows as (
    select case when q.status = 'signed' then 'unpaid' when q.status = 'declined' then 'declined' when q.expires_on < p_today then 'expired' else 'waiting' end kind, q.*
      from quotes_ q where case
        -- They may still be on the payment page.
        when q.status = 'signed' then q.signed_at < now() - interval '1 hour'
        when q.status = 'declined' then not q.newer and q.declined_at > now() - interval '30 days'
        when q.expires_on < p_today then not q.newer and q.expires_on >= p_today - 30
        else q.viewed_at < now() - interval '2 days' or (q.viewed_at is null and q.sent_at < now() - interval '3 days') or (q.expires_on <= p_today + 3 and q.sent_at < now() - interval '1 day') end
  ), met as (
    -- A lead's last meeting, over for an hour, with no quote since they booked it.
    select distinct on (m.company_id) m.id, m.company_id, m.title, m.start_at, c.name client from public.meetings m join public.companies c on c.id = m.company_id
      where m.workspace_id = p_ws and m.status = 'booked' and not m.no_show and m.end_at between now() - interval '14 days' and now() - interval '1 hour' and c.status = 'lead'
        and not exists (select 1 from public.quotes q where q.company_id = m.company_id and q.created_at > m.created_at)
        and not exists (select 1 from public.meetings n where n.company_id = m.company_id and n.status = 'booked' and n.end_at > now() - interval '1 hour')
      order by m.company_id, m.start_at desc
  ), rows_ as (
    select 1 rank, 'failed' kind, b.failed_on::timestamptz at, jsonb_build_object('company', c.id, 'name', c.name, 'token', b.token, 'amount', o.amount, 'currency', b.currency, 'note', b.failure,
        'day', case when b.status <> 'paused' and not b.needs_card then b.retry_on end, 'card', b.needs_card) row_
      from public.billing b join public.companies c on c.id = b.company_id cross join lateral (select sum(i.amount) amount from public.invoices i where i.company_id = b.company_id and i.status = 'open') o
      where b.workspace_id = p_ws and b.failed_on is not null and o.amount > 0
    union all
    select 2, 'dispute', y.paid_at, jsonb_build_object('company', c.id, 'name', c.name, 'amount', y.amount, 'currency', y.currency, 'day', (y.paid_at at time zone (select w.timezone from public.workspaces w where w.id = p_ws))::date)
      from public.payments y join public.companies c on c.id = y.company_id where y.workspace_id = p_ws and y.disputed and not y.dispute_lost
    union all
    select 3, 'held', min(i.due_on)::timestamptz, jsonb_build_object('company', c.id, 'name', c.name, 'amount', sum(i.amount), 'currency', min(i.currency), 'count', count(*))
      from public.invoices i join public.companies c on c.id = i.company_id where i.workspace_id = p_ws and i.status = 'held' group by c.id, c.name
    union all
    select case q.kind when 'unpaid' then 4 when 'declined' then 5 when 'expired' then 6 else 7 end, q.kind, coalesce(q.signed_at, q.declined_at, q.expires_on::timestamptz),
        jsonb_build_object('company', q.company_id, 'name', q.client, 'quote', q.id, 'number', q.number, 'token', q.token, 'month', (q.t ->> 'month')::bigint, 'once', (q.t ->> 'once')::bigint, 'currency', q.currency,
          'note', q.decline_reason, 'late', q.kind = 'unpaid' and q.pay_by < p_today, 'viewed', q.viewed_at is not null,
          'day', case q.kind when 'unpaid' then q.signed_at when 'declined' then q.declined_at when 'expired' then q.expires_on::timestamptz else coalesce(q.viewed_at, q.sent_at) end)
      from quote_rows q
    union all
    select 4, 'met', m.start_at, jsonb_build_object('company', m.company_id, 'name', m.client, 'meeting', m.id, 'title', m.title, 'day', m.start_at) from met m
    union all
    select 8, 'approval', h.created_at, jsonb_build_object('company', c.id, 'name', c.name, 'token', b.token, 'currency', b.currency, 'day', h.created_at)
      from public.billing_changes h join public.companies c on c.id = h.company_id join public.billing b on b.company_id = h.company_id
      where h.workspace_id = p_ws and h.state = 'open' and h.created_at < now() - interval '2 days'
    union all
    -- An email that didn't arrive, until a later one to this client does.
    select 4, 'undelivered', e.at, jsonb_build_object('company', c.id, 'name', c.name, 'quote', e.quote_id, 'number', (select q.number from public.quotes q where q.id = e.quote_id), 'note', e.to_email, 'day', e.at)
      from (select distinct on (x.company_id) x.*, coalesce(x.sent_at, x.created_at) at from public.emails x where x.workspace_id = p_ws and x.company_id is not null and x.kind not like 'team%' and x.state in ('sent', 'bounced', 'failed')
        order by x.company_id, coalesce(x.sent_at, x.created_at) desc) e join public.companies c on c.id = e.company_id
      where e.state <> 'sent' and e.at > now() - interval '14 days'
    union all
    -- Only the five newest. An imported list of hundreds belongs on the Clients page.
    (select 9, 'lead', c.created_at, jsonb_build_object('company', c.id, 'name', c.name, 'day', c.created_at) from public.companies c
      where c.workspace_id = p_ws and c.status = 'lead' and not exists (select 1 from public.quotes q where q.company_id = c.id)
        -- A lead with a meeting ahead is in hand, and one after a meeting has its own row.
        and not exists (select 1 from public.meetings m where m.company_id = c.id and m.status = 'booked' and m.end_at > now() - interval '1 hour') and not exists (select 1 from met m where m.company_id = c.id)
        and (not exists (select 1 from public.deals d where d.company_id = c.id) or exists (select 1 from public.deals d join public.pipeline_stages s on s.pipeline_id = d.pipeline_id and s.key = d.stage where d.company_id = c.id and s.kind = 'open'))
      order by c.created_at desc limit 5)
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind) || x.row_ order by x.rank, x.at), '[]') from (select * from rows_ order by rank, at limit 200) x;
$$;

-- Extra work for a client who already pays: one service, sent at once. It's a normal quote, so it's signed, paid and billed
-- like any other. Either all of it happens or none, so a refusal leaves no draft behind.
create function public.quote_extra(p_company uuid, p_title text, p_description text, p_price bigint, p_every text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.companies; q public.quotes; person uuid; tax int;
begin
  select * into c from public.companies x where x.id = p_company;
  if c.id is null or not public.is_member(c.workspace_id) then raise exception 'Client not found'; end if;
  if btrim(coalesce(p_title, '')) = '' then raise exception 'Title required'; end if;
  if coalesce(p_price, 0) < 1 then raise exception 'Price required'; end if;
  if p_every not in ('month', 'once') then raise exception 'Unknown billing'; end if;
  -- Whoever signed last, else the first person who can.
  select p.id into person from public.contacts p where p.company_id = c.id and p.email is not null
    order by (select max(s.signed_at) from public.quotes s where s.contact_id = p.id) desc nulls last, p.created_at limit 1;
  select x.tax_bp into tax from public.quotes x where x.company_id = c.id and x.status = 'signed' order by x.number desc limit 1;
  insert into public.quotes (workspace_id, company_id, contact_id, title, lines, tax_bp)
    values (c.workspace_id, c.id, person, btrim(p_title), jsonb_build_array(jsonb_build_object('id', 'l1', 'name', btrim(p_title), 'description', btrim(coalesce(p_description, '')), 'qty', 1, 'price', p_price, 'every', p_every, 'optional', false, 'picked', false)), coalesce(tax, 0))
    returning * into q;
  perform public.quote_send(q.id);
  return jsonb_build_object('id', q.id, 'token', q.token);
end $$;

grant execute on function public.home(uuid), public.quote_extra(uuid, text, text, bigint, text) to authenticated, service_role;
