-- Services, quotes and the client's link to one quote (docs/logic.md, sections 2 to 4). Money is in whole cents.

alter table public.workspaces
  add column agreement text not null default '' check (length(agreement) <= 20000),
  -- A small picture for the client's page, made smaller in the browser first.
  add column logo text check (logo ~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' and length(logo) <= 300000);
grant update (agreement, logo) on public.workspaces to authenticated;
alter table public.views drop constraint views_object_check, add constraint views_object_check check (object in ('company', 'person', 'deal', 'quote'));

-- What the agency sells. A quote copies a service, so changing one never changes a quote.
create table public.services (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  description text not null default '' check (length(description) <= 4000),
  price bigint not null check (price between 1 and 99999999),
  every text not null check (every in ('month', 'once')),
  created_at timestamptz not null default now()
);
create index services_list on public.services (workspace_id, created_at);

-- A line: {id, name, description, qty, price, every: month or once, optional, picked}. The client picks the optional ones.
create function public.quote_lines_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) > 50 then false else (
    select coalesce(bool_and(case when jsonb_typeof(l) <> 'object' then false else
        coalesce(jsonb_typeof(l -> 'id') = 'string' and length(l ->> 'id') between 1 and 40
        and jsonb_typeof(l -> 'name') = 'string' and length(l ->> 'name') <= 200
        and jsonb_typeof(l -> 'description') = 'string' and length(l ->> 'description') <= 4000
        and l ->> 'every' in ('month', 'once')
        and jsonb_typeof(l -> 'optional') = 'boolean' and jsonb_typeof(l -> 'picked') = 'boolean'
        and l ->> 'qty' ~ '^[0-9]{1,4}$' and jsonb_typeof(l -> 'qty') = 'number' and (l ->> 'qty')::int >= 1
        and l ->> 'price' ~ '^[0-9]{1,8}$' and jsonb_typeof(l -> 'price') = 'number', false) end), true)
      and count(distinct l ->> 'id') = count(*)
    from jsonb_array_elements(p) l) end;
$$;

-- What a quote comes to each month and once, tax included. lib/quotes.ts does the same sum for the page.
create function public.quote_totals(p_lines jsonb, p_tax int) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('month', (m * (10000 + p_tax) + 5000) / 10000, 'once', (o * (10000 + p_tax) + 5000) / 10000) from (
    select coalesce(sum((l ->> 'qty')::bigint * (l ->> 'price')::bigint) filter (where l ->> 'every' = 'month'), 0)::bigint m,
           coalesce(sum((l ->> 'qty')::bigint * (l ->> 'price')::bigint) filter (where l ->> 'every' = 'once'), 0)::bigint o
    from jsonb_array_elements(p_lines) l where not (l ->> 'optional')::boolean or (l ->> 'picked')::boolean) s;
$$;

-- Smallest units in one of a currency: 100 cents in a dollar, 1 yen in a yen.
create function public.minor_units(p_currency text) returns int language sql immutable set search_path = '' as $$
  select case when p_currency in ('JPY', 'KRW', 'VND', 'CLP', 'ISK') then 1 when p_currency in ('KWD', 'BHD', 'JOD', 'OMR', 'TND') then 1000 else 100 end;
$$;

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  number int not null,
  company_id uuid not null,
  contact_id uuid,
  deal_id uuid,
  status text not null default 'draft' check (status in ('draft', 'sent', 'viewed', 'declined', 'signed')),
  version int not null default 1,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  title text not null default '' check (length(title) <= 200),
  intro text not null default '' check (length(intro) <= 4000),
  lines jsonb not null default '[]' check (public.quote_lines_ok(lines)),
  tax_bp int not null default 0 check (tax_bp between 0 and 10000),
  starts text not null default 'sign' check (starts in ('sign', 'first')),
  min_months int not null default 0 check (min_months in (0, 3, 6, 12)),
  -- Empty on a draft means 30 days after it's sent.
  expires_on date check (expires_on is not null or status = 'draft'),
  currency text not null,
  terms text not null default '',
  sent_at timestamptz,
  viewed_at timestamptz,
  declined_at timestamptz,
  decline_reason text check (length(decline_reason) <= 1000),
  signed_at timestamptz,
  signature jsonb,
  -- Signed holds the price until pay_by. Only Stripe's confirmation fills paid_at (db/003_payments.sql).
  pay_by date,
  paid_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, number),
  check ((status = 'signed') = (signature is not null)),
  constraint quotes_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade,
  constraint quotes_contact_fkey foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id),
  constraint quotes_deal_fkey foreign key (workspace_id, deal_id) references public.deals (workspace_id, id) on delete set null (deal_id)
);
create index quotes_recent on public.quotes (workspace_id, created_at desc);
create index quotes_company on public.quotes (workspace_id, company_id);

-- Numbers run 1001, 1002 and so on in each agency, with none used twice even when two are made at the same moment.
create function public.guard_quote() returns trigger language plpgsql security definer set search_path = '' as $$
declare was jsonb; now_ jsonb;
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('quote:' || new.workspace_id::text, 0));
    new.number := coalesce((select max(q.number) from public.quotes q where q.workspace_id = new.workspace_id), 1000) + 1;
    new.currency := (select w.currency from public.workspaces w where w.id = new.workspace_id);
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'signed' and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then raise exception 'A signed quote can''t be deleted'; end if;
    return old;
  end if;
  if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  if old.status = 'signed' then
    -- Only its links may empty, when a person or deal is deleted. Paying it happens once.
    was := to_jsonb(old) - 'contact_id' - 'deal_id' - 'pay_by' - 'paid_at';
    now_ := to_jsonb(new) - 'contact_id' - 'deal_id' - 'pay_by' - 'paid_at';
    if was <> now_ or (old.paid_at is not null and (new.paid_at is distinct from old.paid_at or new.pay_by is distinct from old.pay_by)) then raise exception 'A signed quote can''t be changed'; end if;
    return new;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard before insert or update or delete on public.quotes for each row execute function public.guard_quote();
create trigger stay_put before update on public.services for each row execute function public.stay_put();

-- Who sees what: the team edits a draft directly. Every other move goes through a function below.
alter table public.services enable row level security;
alter table public.quotes enable row level security;
create policy "members read" on public.services for select to authenticated using (public.is_member(workspace_id));
create policy "admins write" on public.services for all to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));
create policy "members read" on public.quotes for select to authenticated using (public.is_member(workspace_id));
create policy "members add" on public.quotes for insert to authenticated with check (public.is_member(workspace_id));
create policy "members edit drafts" on public.quotes for update to authenticated using (public.is_member(workspace_id) and status = 'draft') with check (public.is_member(workspace_id) and status = 'draft');
create policy "members delete drafts" on public.quotes for delete to authenticated using (public.is_member(workspace_id) and status = 'draft');
grant select, insert, update, delete on public.services to authenticated;
grant select, delete on public.quotes to authenticated;
grant insert (workspace_id, company_id, contact_id, deal_id, title, intro, lines, tax_bp, starts, min_months, expires_on) on public.quotes to authenticated;
grant update (company_id, contact_id, title, intro, lines, tax_bp, starts, min_months, expires_on) on public.quotes to authenticated;
grant all on public.services, public.quotes to service_role;

create function public.agency_today(p_ws uuid) returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone w.timezone)::date from public.workspaces w where w.id = p_ws;
$$;

-- The team's side ----------------------------------------------------------------------------------------------------

create function public.quote_send(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; tot jsonb; every_line jsonb; pid uuid; d public.deals; st public.pipeline_stages;
begin
  select * into q from public.quotes x where x.id = p_id for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.status <> 'draft' then raise exception 'This quote has already been sent'; end if;
  if exists (select 1 from public.billing b where b.company_id = q.company_id and b.failed_on is not null) then raise exception 'Unpaid invoice on this client'; end if;
  if btrim(q.title) = '' then raise exception 'Quote title required'; end if;
  if not exists (select 1 from public.contacts c where c.id = q.contact_id and c.company_id = q.company_id and c.email is not null) then raise exception 'Signatory with an email address required'; end if;
  if exists (select 1 from jsonb_array_elements(q.lines) l where btrim(l ->> 'name') = '') then raise exception 'Service name required'; end if;
  if not exists (select 1 from jsonb_array_elements(q.lines) l where not (l ->> 'optional')::boolean and (l ->> 'price')::bigint > 0) then raise exception 'At least one included service with a price required'; end if;
  if q.expires_on < public.agency_today(q.workspace_id) then raise exception 'Expiry date in the past'; end if;
  -- The most it can come to is with every extra added. Stripe takes at most 999,999.99 in one payment.
  select jsonb_agg(l || '{"optional": false}') into every_line from jsonb_array_elements(q.lines) l;
  tot := public.quote_totals(every_line, q.tax_bp);
  if (tot ->> 'month')::bigint + (tot ->> 'once')::bigint > 99999999 then raise exception 'Total above the card payment limit'; end if;
  tot := public.quote_totals((select jsonb_agg(l || '{"picked": false}') from jsonb_array_elements(q.lines) l), q.tax_bp);
  if (tot ->> 'month')::bigint between 1 and 49 or (tot ->> 'once')::bigint between 1 and 49 then raise exception 'Total below the card payment minimum'; end if;
  if exists (select 1 from public.billing b where b.company_id = q.company_id and b.status <> 'ended' and b.currency <> q.currency) then raise exception 'Client already billed in another currency'; end if;
  if not exists (select 1 from public.stripe_accounts a where a.workspace_id = q.workspace_id and a.charges_enabled) then raise exception 'Stripe connection required'; end if;
  -- Its deal: the one it's for, else the client's newest open one, else a new one.
  tot := public.quote_totals(q.lines, q.tax_bp);
  select x.* into d from public.deals x join public.pipeline_stages s on s.pipeline_id = x.pipeline_id and s.key = x.stage
    where x.workspace_id = q.workspace_id and x.company_id = q.company_id and (x.id = q.deal_id or (q.deal_id is null and s.kind = 'open')) order by x.created_at desc limit 1;
  if d.id is null then
    pid := public.ensure_default_pipeline(q.workspace_id);
    insert into public.deals (workspace_id, company_id, contact_id, pipeline_id, name, stage)
      values (q.workspace_id, q.company_id, q.contact_id, pid, q.title, (select s.key from public.pipeline_stages s where s.pipeline_id = pid order by s.position limit 1)) returning * into d;
  end if;
  update public.deals set monthly = nullif((tot ->> 'month')::numeric / public.minor_units(q.currency), 0), amount = nullif((tot ->> 'once')::numeric / public.minor_units(q.currency), 0) where id = d.id;
  -- Forward only. A stage that asks for more fields first leaves the deal where it is, and the quote still goes.
  select s.* into st from public.pipeline_stages s join public.pipeline_stages cur on cur.pipeline_id = s.pipeline_id and cur.key = d.stage
    where s.pipeline_id = d.pipeline_id and s.key = 'proposal' and (cur.kind = 'lost' or (cur.kind = 'open' and cur.position < s.position));
  if st.id is not null then
    begin
      update public.deals set stage = st.key where id = d.id;
    exception when raise_exception then null;
    end;
  end if;
  update public.quotes set status = 'sent', sent_at = now(), expires_on = coalesce(q.expires_on, public.agency_today(q.workspace_id) + 30), viewed_at = null, declined_at = null, decline_reason = null, deal_id = d.id,
    terms = (select w.agreement from public.workspaces w where w.id = q.workspace_id) where id = q.id;
end $$;

-- Back to a draft, as a new version on the same link. The link says it's being updated until it's sent again.
create function public.quote_reopen(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes x where x.id = p_id for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.status = 'signed' then raise exception 'A signed quote can''t be changed'; end if;
  if q.status = 'draft' then return; end if;
  update public.quotes set status = 'draft', version = q.version + 1, expires_on = greatest(q.expires_on, public.agency_today(q.workspace_id) + 14) where id = q.id;
end $$;

create function public.quote_extend(p_id uuid) returns date language plpgsql security definer set search_path = '' as $$
declare q public.quotes; until date;
begin
  select * into q from public.quotes x where x.id = p_id for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.status = 'signed' and q.paid_at is null then
    until := greatest(q.pay_by, public.agency_today(q.workspace_id) + 14);
    update public.quotes set pay_by = until where id = q.id;
    return until;
  end if;
  if q.status not in ('sent', 'viewed') then raise exception 'Only an open quote can be extended'; end if;
  until := greatest(q.expires_on, public.agency_today(q.workspace_id) + 14);
  update public.quotes set expires_on = until where id = q.id;
  return until;
end $$;

-- The client's side ---------------------------------------------------------------------------------------------------
-- The link's token is the only way in, and it only ever opens its own quote.

create function public.quote_agree() returns text language sql immutable set search_path = '' as $$
  select 'I accept this quote and its terms. My typed name is my electronic signature.';
$$;

create function public.quote_open(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.quotes; w public.workspaces; today date;
begin
  select * into q from public.quotes x where x.token = p_token;
  if q.id is null then return null; end if;
  select * into w from public.workspaces x where x.id = q.workspace_id;
  today := public.agency_today(q.workspace_id);
  if q.status = 'draft' then return jsonb_build_object('state', 'updating', 'agency', w.name, 'logo', w.logo); end if;
  if q.status = 'declined' then return jsonb_build_object('state', 'declined', 'agency', w.name, 'logo', w.logo); end if;
  if q.status <> 'signed' and q.expires_on < today then return jsonb_build_object('state', 'expired', 'agency', w.name, 'logo', w.logo, 'expires_on', q.expires_on); end if;
  return jsonb_build_object('state', case when q.status = 'signed' then 'signed' else 'open' end, 'agency', w.name, 'logo', w.logo, 'mine', public.is_member(q.workspace_id), 'today', today,
    'client', (select c.name from public.companies c where c.id = q.company_id), 'person', (select c.name from public.contacts c where c.id = q.contact_id),
    'number', q.number, 'version', q.version, 'title', q.title, 'intro', q.intro, 'lines', q.lines, 'tax_bp', q.tax_bp, 'starts', q.starts, 'min_months', q.min_months,
    'expires_on', q.expires_on, 'currency', q.currency, 'terms', q.terms, 'agree', public.quote_agree(), 'signed_by', q.signature ->> 'name', 'signed_on', q.signature ->> 'on',
    'pay', case when q.status = 'signed' and q.paid_at is null then public.pay_terms(q, q.lines, false) || public.pay_state(q) end,
    'receipt', case when q.paid_at is not null then public.pay_receipt(q) end);
end $$;

-- Called by the page once it's really on someone's screen. A teammate looking doesn't count.
create function public.quote_seen(p_token text) returns void language sql security definer set search_path = '' as $$
  update public.quotes q set status = 'viewed', viewed_at = now() where q.token = p_token and q.status = 'sent' and not public.is_member(q.workspace_id);
$$;

-- An open quote the caller may answer, locked so two answers can't both land.
create function public.quote_to_answer(p_token text, p_version int) returns public.quotes language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes x where x.token = p_token for update;
  if q.id is null then raise exception 'Invalid link'; end if;
  if public.is_member(q.workspace_id) then raise exception 'Only the client can respond to this quote'; end if;
  if q.status = 'signed' then raise exception 'This quote is already signed'; end if;
  if q.status not in ('sent', 'viewed') or q.version <> p_version then raise exception 'This quote has changed. Please review the new version.'; end if;
  if q.expires_on < public.agency_today(q.workspace_id) then raise exception 'This quote has expired'; end if;
  return q;
end $$;

-- The lines as the client left them: only the extras they picked, and only ones that are on the quote.
create function public.quote_chosen(q public.quotes, p_picked text[]) returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if exists (select 1 from unnest(p_picked) k where not exists (select 1 from jsonb_array_elements(q.lines) l where l ->> 'id' = k and (l ->> 'optional')::boolean)) then raise exception 'This quote has changed. Please review the new version.'; end if;
  return (select jsonb_agg(l || jsonb_build_object('picked', (l ->> 'optional')::boolean and l ->> 'id' = any (coalesce(p_picked, '{}'))) order by n) from jsonb_array_elements(q.lines) with ordinality x (l, n));
end $$;

-- p_consent is the sentence about their saved card, for a client who has nothing to pay now. It must be the one we'd show today.
create function public.quote_sign(p_token text, p_version int, p_name text, p_picked text[], p_consent text default null) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; t jsonb; head jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb; chosen jsonb;
begin
  q := public.quote_to_answer(p_token, p_version);
  if length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'Full name required'; end if;
  chosen := public.quote_chosen(q, p_picked);
  t := public.pay_terms(q, chosen, false);
  if t ->> 'mode' = 'none' and p_consent is distinct from t ->> 'statement' then raise exception 'The payment terms have changed. Please review them again.'; end if;
  update public.quotes set status = 'signed', signed_at = now(), lines = chosen, pay_by = greatest(q.expires_on, public.agency_today(q.workspace_id) + 14), viewed_at = coalesce(q.viewed_at, now()), signature = jsonb_build_object(
    'name', btrim(p_name), 'on', public.agency_today(q.workspace_id), 'statement', public.quote_agree(), 'version', q.version, 'totals', public.quote_totals(chosen, q.tax_bp),
    'client', (select c.name from public.companies c where c.id = q.company_id), 'email', (select c.email from public.contacts c where c.id = q.contact_id),
    'ip', left(head ->> 'x-forwarded-for', 200), 'browser', left(head ->> 'user-agent', 400)) where id = q.id returning * into q;
  -- A saved card and nothing due: signing is the last step.
  if t ->> 'mode' = 'none' then perform public.pay_finish(q, public.pay_attempt(q, t, false, head ->> 'x-forwarded-for', head ->> 'user-agent'), '{}'); end if;
end $$;

create function public.quote_decline(p_token text, p_version int, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  q := public.quote_to_answer(p_token, p_version);
  update public.quotes set status = 'declined', declined_at = now(), viewed_at = coalesce(q.viewed_at, now()), decline_reason = nullif(left(btrim(p_reason), 1000), '') where id = q.id;
end $$;

grant execute on function public.quote_lines_ok(jsonb), public.quote_totals(jsonb, int), public.guard_quote(), public.quote_send(uuid), public.quote_reopen(uuid), public.quote_extend(uuid) to authenticated, service_role;
grant execute on function public.quote_open(text), public.quote_seen(text), public.quote_sign(text, int, text, text[], text), public.quote_decline(text, int, text) to anon, authenticated, service_role;
