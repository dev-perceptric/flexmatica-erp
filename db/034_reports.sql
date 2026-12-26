-- Reports (docs/logic.md, section 34): monthly revenue over time, quotes, the next 12 months, what's unpaid, and clients.
-- They read what Home reads (home_agreed and scheduled), so the two can't tell different stories, and tests/live/reports.test.mjs
-- compares them. Money in another currency than the agency's is left out of sums, as it is on Home.

-- What a client was worth per month, day by day -------------------------------------------------------------------------------
-- Billing holds only today's amount. This keeps each day it changed, with the last value of that day.

create table public.revenue_days (
  company_id uuid not null references public.companies (id) on delete cascade,
  day date not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  status text not null check (status in ('active', 'paused', 'ended')),
  monthly bigint not null check (monthly >= 0),
  currency text not null,
  primary key (company_id, day)
);
create index on public.revenue_days (workspace_id, day);
alter table public.revenue_days enable row level security;
create policy "members read" on public.revenue_days for select to authenticated using (public.is_member(workspace_id));
revoke all on public.revenue_days from anon, authenticated;
grant select on public.revenue_days to authenticated;
grant all on public.revenue_days to service_role;

create function public.revenue_day() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.revenue_days (company_id, day, workspace_id, status, monthly, currency)
    values (new.company_id, public.agency_today(new.workspace_id), new.workspace_id, new.status, case when new.status = 'active' then new.monthly else 0 end, new.currency)
    on conflict (company_id, day) do update set status = excluded.status, monthly = excluded.monthly, currency = excluded.currency;
  return null;
end $$;
create trigger revenue_new after insert on public.billing for each row execute function public.revenue_day();
create trigger revenue_change after update of status, monthly, currency on public.billing for each row
  when ((new.status, new.monthly, new.currency) is distinct from (old.status, old.monthly, old.currency)) execute function public.revenue_day();

-- What's known about the days before: when each service started and ended, at its price of today.
insert into public.revenue_days (company_id, day, workspace_id, status, monthly, currency)
  select x.company_id, x.day, b.workspace_id, case when x.total > 0 then 'active' else 'ended' end, x.total, b.currency from (
    select m.company_id, m.day, greatest(sum(sum(m.amount)) over (partition by m.company_id order by m.day), 0)::bigint total from (
      select p.company_id, least(p.from_on, public.agency_today(p.workspace_id)) as day, p.monthly as amount from public.billing_parts p where not p.pending
      union all select p.company_id, least(p.ended_on, public.agency_today(p.workspace_id)), -p.monthly from public.billing_parts p where not p.pending and p.ended_on is not null) m
    group by m.company_id, m.day) x join public.billing b on b.company_id = x.company_id;
-- A pause left no date. The last day that was charged for is the closest to it.
insert into public.revenue_days (company_id, day, workspace_id, status, monthly, currency)
  select b.company_id, greatest(l.day, least(coalesce((select max(i.period_to) from public.invoices i where i.company_id = b.company_id and i.status = 'paid'), n.today), n.today)), b.workspace_id, 'paused', 0, b.currency
    from public.billing b cross join lateral (select public.agency_today(b.workspace_id) today) n cross join lateral (select coalesce(max(r.day), n.today) as day from public.revenue_days r where r.company_id = b.company_id) l where b.status = 'paused'
  on conflict (company_id, day) do update set status = 'paused', monthly = 0;

-- The reports -------------------------------------------------------------------------------------------------------------------

create function public.report_ws(p_ws uuid) returns public.workspaces language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces;
begin
  select * into w from public.workspaces x where x.id = p_ws;
  if w.id is null or not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  return w;
end $$;

-- Each client's monthly amount at the end of a month next to the month before. A pause lowers it and going on raises it again;
-- only the end of an agreement is a loss, and only a client without one is new.
create function public.report_revenue(p_ws uuid, p_months int default 12) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces := public.report_ws(p_ws); first_ date := date_trunc('month', public.agency_today(p_ws))::date - make_interval(months => least(greatest(p_months, 1), 60) - 1);
begin
  return (with months as (select (first_ + make_interval(months => k))::date as month from generate_series(-1, least(greatest(p_months, 1), 60) - 1) k),
    ends as (select c.id, c.name, m.month, coalesce(r.status, 'none') status, case when r.currency = w.currency then r.monthly else 0 end amount
      from public.companies c join (select distinct d.company_id from public.revenue_days d where d.workspace_id = p_ws) h on h.company_id = c.id cross join months m
        left join lateral (select d.status, d.monthly, d.currency from public.revenue_days d where d.company_id = c.id and d.day < (m.month + interval '1 month')::date order by d.day desc limit 1) r on true),
    steps as (select e.*, lag(e.amount) over o was, lag(e.status) over o before from ends e window o as (partition by e.id order by e.month)),
    moves as (select s.*, case when s.was = 0 then case s.before when 'paused' then 'raised' else 'new' end when s.amount = 0 then case s.status when 'paused' then 'lowered' else 'lost' end when s.amount > s.was then 'raised' else 'lowered' end kind
      from steps s where s.month >= first_ and s.amount <> s.was)
    select jsonb_build_object('currency', w.currency, 'today', public.agency_today(p_ws),
      'months', (select jsonb_agg(jsonb_build_object('month', t.month, 'total', t.total, 'clients', t.clients, 'new', v.new_, 'raised', v.raised, 'lowered', v.lowered, 'lost', v.lost) order by t.month)
        from (select m.month, coalesce(sum(e.amount), 0) total, count(*) filter (where e.amount > 0) clients from months m left join ends e on e.month = m.month where m.month >= first_ group by m.month) t
          cross join lateral (select coalesce(sum(x.amount - x.was) filter (where x.kind = 'new'), 0) new_, coalesce(sum(x.amount - x.was) filter (where x.kind = 'raised'), 0) raised,
            coalesce(sum(x.was - x.amount) filter (where x.kind = 'lowered'), 0) lowered, coalesce(sum(x.was - x.amount) filter (where x.kind = 'lost'), 0) lost from moves x where x.month = t.month) v),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('company', x.id, 'name', x.name, 'month', x.month, 'kind', x.kind, 'was', x.was, 'now', x.amount) order by x.month desc, x.name), '[]') from moves x)));
end $$;

-- Every quote sent since the first day of that month. Terms a client confirmed when they moved here were never sold, so they aren't here.
create function public.report_quotes(p_ws uuid, p_months int default 12) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces := public.report_ws(p_ws); today date := public.agency_today(p_ws); first_ date := date_trunc('month', today)::date - make_interval(months => least(greatest(p_months, 1), 60) - 1);
begin
  return jsonb_build_object('currency', w.currency, 'today', today, 'first', first_, 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'company', c.id, 'name', c.name, 'renewal', q.renews is not null, 'currency', q.currency,
        'by', (select u.email from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws and m.user_id = q.created_by),
        'services', (select coalesce(jsonb_agg(distinct l ->> 'name'), '[]') from jsonb_array_elements(q.lines) l where l ->> 'name' <> '' and (q.status <> 'signed' or not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean)),
        'sent', s.sent, 'state', case when q.status in ('signed', 'declined') then q.status when q.expires_on < today then 'expired' else 'pending' end,
        'days', case when q.status = 'signed' then greatest((q.signed_at at time zone w.timezone)::date - s.sent, 0) end,
        'monthly', (t.tot ->> 'monthly')::bigint, 'once', (t.tot ->> 'once')::bigint) order by q.sent_at desc, q.number desc), '[]')
      from public.quotes q join public.companies c on c.id = q.company_id cross join lateral (select (q.sent_at at time zone w.timezone)::date sent) s cross join lateral (select public.quote_totals(q.lines, q.tax_bp) tot) t
      where q.workspace_id = p_ws and q.status <> 'draft' and q.starts <> 'day' and s.sent >= first_));
end $$;

-- What will be charged by itself in this month and the 11 after it: the rows of `scheduled`, carried on for as long as they come back.
-- term: the client can't leave before it. open: goes on until someone ends it. once: comes one time.
create function public.report_forecast(p_ws uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces := public.report_ws(p_ws); today date := public.agency_today(p_ws); first_ date := date_trunc('month', today)::date; last_ date := (first_ + interval '12 months')::date - 1;
begin
  return (with terms as (select b.*, case when b.ending then b.next_on + 1 else greatest(b.min_until, (select max((p.from_on + make_interval(months => q.min_months))::date) from public.billing_parts p join public.quotes q on q.id = p.quote_id
        where p.company_id = b.company_id and p.pending and p.ended_on is null and q.min_months > 0)) end as until from public.billing b where b.workspace_id = p_ws and b.status = 'active' and b.currency = w.currency),
    items as (
      select t.company_id, d.day, public.billing_ahead(t.company_id, d.day) amount, case when d.day < t.until then 'term' else 'open' end kind
        from terms t cross join lateral (select public.step_day(t.next_on, t.anchor, k) as day from generate_series(0, case when t.ending then 0 else 24 end) k) d where d.day <= last_
      union all
      select u.company_id, u.charge_on, public.usage_total(u), 'once' from public.usages u join public.billing b on b.company_id = u.company_id where u.workspace_id = p_ws and u.state = 'told' and b.status <> 'paused' and u.currency = w.currency
      union all
      select s.company_id, r.day, r.amount, r.kind from public.sales s cross join lateral (
          select public.step_day(s.next_on, coalesce(s.anchor, extract(day from s.next_on)::int), k * public.every_months(s.repeat)) as day, (public.sale_charge(s, 1) ->> 'amount')::bigint amount, 'open' kind from generate_series(0, 24) k where s.repeat is not null and s.next_on is not null
          union all select p.on_, p.amount, 'once' from public.sale_parts(s) p where p.to_come) r
        where s.workspace_id = p_ws and s.status = 'sent' and s.stopped_at is null and s.currency = w.currency and (r.day is null or r.day <= last_)),
    placed as (select i.company_id, i.kind, i.amount, i.day, case when i.day is not null then greatest(date_trunc('month', i.day)::date, first_) end as month from items i where i.amount > 0)
    select jsonb_build_object('currency', w.currency, 'today', today,
      'months', (select jsonb_agg(jsonb_build_object('month', m.month, 'term', m.term, 'open', m.open_, 'once', m.once) order by m.month) from (
        select (first_ + make_interval(months => k))::date as month, coalesce(sum(p.amount) filter (where p.kind = 'term'), 0) term, coalesce(sum(p.amount) filter (where p.kind = 'open'), 0) open_, coalesce(sum(p.amount) filter (where p.kind = 'once'), 0) once
          from generate_series(0, 11) k left join placed p on p.month = (first_ + make_interval(months => k))::date group by k) m),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('company', c.id, 'name', c.name, 'total', x.total, 'term', x.term, 'open', x.open_, 'once', x.once, 'done', x.done, 'next', x.next, 'until', (select case when t.ending then t.next_on else t.until end from terms t where t.company_id = c.id and t.until > today)) order by x.total desc, c.name), '[]') from (
        select p.company_id, coalesce(sum(p.amount) filter (where p.day is not null), 0) total, coalesce(sum(p.amount) filter (where p.kind = 'term'), 0) term, coalesce(sum(p.amount) filter (where p.kind = 'open'), 0) open_,
            coalesce(sum(p.amount) filter (where p.kind = 'once' and p.day is not null), 0) once, coalesce(sum(p.amount) filter (where p.day is null), 0) done, min(p.day) as next from placed p group by p.company_id) x join public.companies c on c.id = x.company_id)));
end $$;

-- The unpaid invoices of Home, with how many days each is past its date.
create function public.report_unpaid(p_ws uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces := public.report_ws(p_ws); today date := public.agency_today(p_ws);
begin
  return jsonb_build_object('currency', w.currency, 'today', today, 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'company', c.id, 'name', c.name, 'sale', i.sale_id, 'due', i.due_on, 'late', greatest(today - i.due_on, 0), 'amount', i.amount, 'currency', i.currency,
        'failed', i.sale_id is null and b.failed_on is not null) order by i.due_on, i.number), '[]')
      from public.invoices i join public.companies c on c.id = i.company_id left join public.billing b on b.company_id = i.company_id where i.workspace_id = p_ws and i.status in ('open', 'due')));
end $$;

-- Every client who ever paid or has an agreement. Paid is counted the way Home counts a month, for all months.
create function public.report_clients(p_ws uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.workspaces := public.report_ws(p_ws); today date := public.agency_today(p_ws);
begin
  return (with money as (
      select y.company_id, y.amount - y.refunded as amount, (y.paid_at at time zone w.timezone)::date as day from public.payments y where y.workspace_id = p_ws and y.state = 'paid' and not y.disputed and y.currency = w.currency
      union all select i.company_id, i.amount, (i.paid_at at time zone w.timezone)::date from public.invoices i where i.workspace_id = p_ws and i.status = 'paid' and i.method not in ('card', 'bank') and i.currency = w.currency),
    sums as (select m.company_id, sum(m.amount) paid, min(m.day) first_, max(m.day) last_ from money m group by m.company_id)
    select jsonb_build_object('currency', w.currency, 'today', today, 'rows', coalesce(jsonb_agg(jsonb_build_object('company', c.id, 'name', c.name, 'status', c.status, 'paid', coalesce(s.paid, 0), 'last', s.last_,
        'monthly', case when b.status = 'active' and b.currency = w.currency then b.monthly else 0 end, 'since', d.since,
        -- Whole months of an agreement. Someone who only bought once isn't with the agency for a time.
        'months', case when b.company_id is not null then greatest((extract(year from age(d.till, d.since)) * 12 + extract(month from age(d.till, d.since)))::int, 0) end,
        'until', case when b.status = 'active' then case when b.ending then b.next_on when b.min_until >= today then b.min_until end end, 'final', coalesce(b.status = 'active' and b.ending, false)) order by coalesce(s.paid, 0) desc, c.name), '[]'))
      from public.companies c left join public.billing b on b.company_id = c.id left join sums s on s.company_id = c.id
        cross join lateral (select least((select min(r.day) from public.revenue_days r where r.company_id = c.id), b.started_on, s.first_) since,
          case when b.status = 'ended' then coalesce((select max(p.ended_on) from public.billing_parts p where p.company_id = c.id), today) else today end till) d
      where c.workspace_id = p_ws and (b.company_id is not null or s.company_id is not null));
end $$;

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'views_object_check');
begin
  if position('ARRAY[''delivery''::text' in d) = 0 then raise exception 'The lists with views are named another way: %', d; end if;
  alter table public.views drop constraint views_object_check;
  execute 'alter table public.views add constraint views_object_check ' || replace(d, 'ARRAY[''delivery''::text', 'ARRAY[''report_revenue''::text, ''report_quotes''::text, ''report_forecast''::text, ''report_unpaid''::text, ''report_clients''::text, ''delivery''::text');
end $$;

revoke execute on function public.revenue_day(), public.report_ws(uuid), public.report_revenue(uuid, int), public.report_quotes(uuid, int), public.report_forecast(uuid), public.report_unpaid(uuid), public.report_clients(uuid) from public, anon, authenticated;
grant execute on function public.report_revenue(uuid, int), public.report_quotes(uuid, int), public.report_forecast(uuid), public.report_unpaid(uuid), public.report_clients(uuid) to authenticated;
