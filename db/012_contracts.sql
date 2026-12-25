-- Proposals and contracts (docs/logic.md, sections 19 and 20). A quote's link shows the proposal, then the price, then the
-- contract to sign. Templates are copied when they're used: a proposal when it's picked, a contract when the quote is sent.

-- Pictures for proposals and contract PDFs, as base64. A file never changes: a new version is a new file.
create table public.files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('image', 'pdf')),
  name text not null check (length(btrim(name)) between 1 and 200),
  data text not null check (data ~ '^[A-Za-z0-9+/]+={0,2}$'),
  size int generated always as (length(data)) stored,
  sha text generated always as (encode(sha256(decode(data, 'base64')), 'hex')) stored,
  created_at timestamptz not null default now(),
  -- What it really is, from its first bytes: a JPEG or PNG, or a PDF.
  check (case kind when 'image' then (data like '/9j/%' or data like 'iVBORw0KGgo%') and length(data) <= 1400000 else data like 'JVBERi%' and length(data) <= 14000000 end),
  unique (workspace_id, id)
);
alter table public.files alter column data set storage external;
create index files_list on public.files (workspace_id, created_at);

-- A proposal's slides: {id, layout, heading, text, image, items: [{title, text, value, image}]}. src/lib/proposal.ts draws them.
create function public.slides_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) > 30 or length(p::text) > 200000 then false else (
    select coalesce(bool_and(case when jsonb_typeof(s) <> 'object' or jsonb_typeof(s -> 'items') is distinct from 'array' then false else
        coalesce(length(s ->> 'id') between 1 and 40 and s ->> 'layout' in ('cover', 'text', 'picture', 'services', 'cards', 'steps', 'timeline', 'numbers', 'quote', 'team')
        and jsonb_typeof(s -> 'heading') = 'string' and length(s ->> 'heading') <= 200 and jsonb_typeof(s -> 'text') = 'string' and length(s ->> 'text') <= 4000
        and coalesce(s ->> 'image', '') ~ '^([0-9a-f-]{36})?$' and jsonb_array_length(s -> 'items') <= 12
        and not exists (select 1 from jsonb_array_elements(s -> 'items') i where jsonb_typeof(i) <> 'object' or jsonb_typeof(i -> 'title') is distinct from 'string' or jsonb_typeof(i -> 'text') is distinct from 'string' or jsonb_typeof(i -> 'value') is distinct from 'string'
          or length(i ->> 'title') > 200 or length(i ->> 'text') > 2000 or length(i ->> 'value') > 60 or coalesce(i ->> 'image', '') !~ '^([0-9a-f-]{36})?$'), false) end), true)
      and count(distinct s ->> 'id') = count(*)
    from jsonb_array_elements(p) s) end;
$$;

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  slides jsonb not null default '[]' check (public.slides_ok(slides)),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index proposals_list on public.proposals (workspace_id, created_at);
create unique index proposals_default on public.proposals (workspace_id) where is_default;

-- Where people fill in and sign a PDF: {id, page, x, y, w, h, kind, who, required, label}, in points from the page's top left.
create function public.contract_fields_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) > 200 then false else (
    select coalesce(bool_and(case when jsonb_typeof(f) <> 'object' then false else coalesce(length(f ->> 'id') between 1 and 40 and f ->> 'page' ~ '^[1-9][0-9]{0,2}$'
        and jsonb_typeof(f -> 'x') = 'number' and jsonb_typeof(f -> 'y') = 'number' and jsonb_typeof(f -> 'w') = 'number' and jsonb_typeof(f -> 'h') = 'number'
        and (f ->> 'x')::numeric between 0 and 20000 and (f ->> 'y')::numeric between 0 and 20000 and (f ->> 'w')::numeric between 4 and 20000 and (f ->> 'h')::numeric between 4 and 20000
        and (f ->> 'who' = 'client' and f ->> 'kind' in ('signature', 'initials', 'date', 'name', 'title', 'company', 'text', 'checkbox')
          or f ->> 'who' = 'agency' and f ->> 'kind' in ('signature', 'date', 'name', 'title', 'company')
          or f ->> 'who' = 'quote' and f ->> 'kind' in ('number', 'monthly', 'once', 'start', 'term'))
        and jsonb_typeof(f -> 'required') = 'boolean' and jsonb_typeof(f -> 'label') = 'string' and length(f ->> 'label') <= 200, false) end), true)
      and count(distinct f ->> 'id') = count(*)
    from jsonb_array_elements(p) f) end;
$$;

-- A contract to send with quotes: the agency's own words, or its own PDF with fields placed on it.
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  body text not null default '' check (length(body) <= 50000),
  file_id uuid,
  pages jsonb not null default '[]' check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) <= 100),
  fields jsonb not null default '[]' check (public.contract_fields_ok(fields)),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  constraint contracts_file_fkey foreign key (workspace_id, file_id) references public.files (workspace_id, id)
);
create index contracts_list on public.contracts (workspace_id, created_at);
create unique index contracts_default on public.contracts (workspace_id) where is_default;

-- One of each is the one new quotes start with.
create function public.only_default() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_default and (tg_op = 'INSERT' or not old.is_default) then
    execute format('update public.%I set is_default = false where workspace_id = $1 and is_default and id <> $2', tg_table_name) using new.workspace_id, new.id;
  end if;
  return new;
end $$;
create trigger only_default before insert or update on public.contracts for each row execute function public.only_default();
create trigger only_default before insert or update on public.proposals for each row execute function public.only_default();
create trigger stay_put before update on public.contracts for each row execute function public.stay_put();
create trigger stay_put before update on public.proposals for each row execute function public.stay_put();

-- A signature as a picture.
create function public.mark_ok(p text) returns boolean language sql immutable set search_path = '' as $$
  select length(p) <= 200000 and p ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$';
$$;
alter table public.workspaces add column signer jsonb constraint signer_ok check (signer is null or jsonb_typeof(signer) = 'object' and signer - array['name', 'title', 'mark'] = '{}'::jsonb
  and length(btrim(signer ->> 'name')) between 2 and 200 and coalesce(length(signer ->> 'title'), 0) <= 200 and public.mark_ok(signer ->> 'mark') is not false);
grant update (signer) on public.workspaces to authenticated;

alter table public.quotes
  add column proposal jsonb not null default '[]' check (public.slides_ok(proposal)),
  add column contract_id uuid,
  -- The contract as it was sent: {name, file, pages, fields, sha, signer}. A written one keeps its words in terms.
  add column contract jsonb,
  -- The client's signature and initials, kept apart so lists of quotes stay light.
  add column marks jsonb,
  add constraint quotes_contract_fkey foreign key (workspace_id, contract_id) references public.contracts (workspace_id, id) on delete set null (contract_id);
grant insert (proposal, contract_id), update (proposal, contract_id) on public.quotes to authenticated;

-- An agency's files stay under 300 MB. Before saying no, the ones nothing uses any more go.
create function public.guard_file() returns trigger language plpgsql security definer set search_path = '' as $$
declare most bigint := 300000000;
begin
  perform pg_advisory_xact_lock(hashtextextended('files:' || new.workspace_id::text, 0));
  if (select coalesce(sum(f.size), 0) from public.files f where f.workspace_id = new.workspace_id) + length(new.data) <= most then return new; end if;
  delete from public.files f where f.workspace_id = new.workspace_id and f.created_at < now() - interval '1 day'
    and not exists (select 1 from public.contracts c where c.file_id = f.id)
    and not exists (select 1 from public.quotes q where q.workspace_id = f.workspace_id and (q.contract ->> 'file' = f.id::text or strpos(q.proposal::text, f.id::text) > 0))
    and not exists (select 1 from public.proposals p where p.workspace_id = f.workspace_id and strpos(p.slides::text, f.id::text) > 0);
  if (select coalesce(sum(f.size), 0) from public.files f where f.workspace_id = new.workspace_id) + length(new.data) > most then raise exception 'File storage is full'; end if;
  return new;
end $$;
create trigger guard before insert on public.files for each row execute function public.guard_file();

-- Who: the whole team uses templates and adds pictures. Owners and admins change templates and contracts.
alter table public.files enable row level security;
alter table public.proposals enable row level security;
alter table public.contracts enable row level security;
create policy "members read" on public.files for select to authenticated using (public.is_member(workspace_id));
create policy "members add pictures" on public.files for insert to authenticated with check (public.is_member(workspace_id) and (kind = 'image' or public.is_admin(workspace_id)));
create policy "members read" on public.proposals for select to authenticated using (public.is_member(workspace_id));
create policy "admins write" on public.proposals for all to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));
create policy "members read" on public.contracts for select to authenticated using (public.is_member(workspace_id));
create policy "admins write" on public.contracts for all to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));
grant select on public.files to authenticated;
grant insert (workspace_id, kind, name, data) on public.files to authenticated;
grant select, insert, update, delete on public.proposals, public.contracts to authenticated;
grant all on public.files, public.proposals, public.contracts to service_role;

-- The agreement from Settings becomes the agency's first contract.
insert into public.contracts (workspace_id, name, body, is_default) select w.id, 'Service agreement', w.agreement, true from public.workspaces w where btrim(w.agreement) <> '';
revoke update (agreement) on public.workspaces from authenticated;

-- What goes into a contract from its quote. src/lib/contracts/words.ts names the same ones and fills the team's preview.
create function public.contract_values(q public.quotes, p_lines jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tot jsonb := public.quote_totals(p_lines, q.tax_bp); today date := public.agency_today(q.workspace_id);
  running date := (select b.next_on from public.billing b where b.company_id = q.company_id and b.status = 'active');
begin
  return jsonb_build_object('client', (select c.name from public.companies c where c.id = q.company_id), 'signatory', coalesce((select c.name from public.contacts c where c.id = q.contact_id), ''),
    'agency', (select w.name from public.workspaces w where w.id = q.workspace_id), 'number', q.number::text,
    'monthly', public.money_words((tot ->> 'month')::bigint, q.currency), 'once', public.money_words((tot ->> 'once')::bigint, q.currency),
    'start', to_char(coalesce(running, case when q.starts = 'first' then (date_trunc('month', today) + interval '1 month')::date else today end), 'FMMonth FMDD, YYYY'),
    'term', case when q.min_months = 0 then 'No minimum' else q.min_months || ' months' end, 'date', to_char(today, 'FMMonth FMDD, YYYY'));
end $$;
-- Each {{name}} once, from the left, so a value is never read as another field.
create function public.fill_words(p text, v jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare done text := ''; rest text := p; m text[]; at int;
begin
  loop
    m := regexp_match(rest, '\{\{\s*([a-z]+)\s*\}\}');
    exit when m is null;
    at := regexp_instr(rest, '\{\{\s*[a-z]+\s*\}\}');
    done := done || left(rest, at - 1) || coalesce(v ->> m[1], '{{' || m[1] || '}}');
    rest := substr(rest, regexp_instr(rest, '\{\{\s*[a-z]+\s*\}\}', 1, 1, 1));
  end loop;
  return done || rest;
end $$;
-- Stands for exactly what the signing page showed.
create function public.contract_key(q public.quotes, v jsonb) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(q.version || '|' || q.terms || '|' || coalesce(q.contract - 'signer', '{}')::text || '|' || v::text, 'UTF8')), 'hex');
$$;
revoke execute on function public.contract_values(public.quotes, jsonb), public.contract_key(public.quotes, jsonb) from public;

-- The contract with the extras they picked, shown beside the signature.
create function public.contract_preview(p_token text, p_picked text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.quotes; v jsonb;
begin
  select * into q from public.quotes x where x.token = p_token and x.status in ('sent', 'viewed') and x.expires_on >= public.agency_today(x.workspace_id);
  if q.id is null then return null; end if;
  v := public.contract_values(q, public.quote_chosen(q, p_picked));
  return jsonb_build_object('values', v, 'terms', public.fill_words(q.terms, v), 'key', public.contract_key(q, v));
end $$;

-- The PDF behind a client's link, and a proposal's picture by its own id.
create function public.contract_file(p_token text) returns text language sql stable security definer set search_path = '' as $$
  select f.data from public.quotes q join public.files f on f.id::text = q.contract ->> 'file' and f.workspace_id = q.workspace_id
    where q.token = p_token and (q.status = 'signed' or q.status in ('sent', 'viewed') and q.expires_on >= public.agency_today(q.workspace_id));
$$;
create function public.image_open(p_id uuid) returns text language sql stable security definer set search_path = '' as $$
  select f.data from public.files f where f.id = p_id and f.kind = 'image';
$$;
-- How a quote was signed, for the last page of its PDF. Only our server asks.
create function public.quote_record(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('signature', q.signature, 'sent_at', q.sent_at, 'viewed_at', q.viewed_at, 'signed_at', q.signed_at, 'timezone', w.timezone, 'ref', q.id)
    from public.quotes q join public.workspaces w on w.id = q.workspace_id where q.token = p_token and q.status = 'signed';
$$;

-- What they agree to when they sign. A signed quote keeps the sentence it was signed with.
create or replace function public.quote_agree() returns text language sql immutable set search_path = '' as $$
  select 'I accept this quote, its terms and any contract with it. The signature here is my electronic signature.';
$$;

-- The quote's own moves, now with a proposal and a contract ----------------------------------------------------------------

create or replace function public.guard_quote() returns trigger language plpgsql security definer set search_path = '' as $$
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
    was := to_jsonb(old) - 'contract_id' - 'contact_id' - 'deal_id' - 'pay_by' - 'paid_at';
    now_ := to_jsonb(new) - 'contract_id' - 'contact_id' - 'deal_id' - 'pay_by' - 'paid_at';
    if was <> now_ or (old.paid_at is not null and (new.paid_at is distinct from old.paid_at or new.pay_by is distinct from old.pay_by)) then raise exception 'A signed quote can''t be changed'; end if;
    return new;
  end if;
  new.updated_at := now();
  return new;
end $$;
-- Drafts, and quotes that went out with the agreement, point at it, so a new version or a copy keeps it.
update public.quotes q set contract_id = c.id from public.contracts c where c.workspace_id = q.workspace_id and (q.status = 'draft' or btrim(q.terms) <> '');


create or replace function public.quote_send(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; tot jsonb; every_line jsonb; pid uuid; d public.deals; k public.contracts; w public.workspaces; deal jsonb; st public.pipeline_stages;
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
  -- The contract as it is today, with the agency's own signature on it.
  select * into k from public.contracts x where x.id = q.contract_id;
  if k.id is not null then
    select * into w from public.workspaces x where x.id = q.workspace_id;
    if k.file_id is null and btrim(k.body) = '' then raise exception 'Contract text required'; end if;
    if k.file_id is not null and not exists (select 1 from jsonb_array_elements(k.fields) f where f ->> 'kind' = 'signature' and f ->> 'who' = 'client') then raise exception 'Client signature field required on the contract'; end if;
    if exists (select 1 from jsonb_array_elements(k.fields) f where f ->> 'who' = 'agency') and (w.signer is null or w.signer ->> 'mark' is null) then raise exception 'Agency signature required for this contract'; end if;
    if public.fill_words(k.body, public.contract_values(q, q.lines)) ~ '\{\{[^{}]*\}\}' then raise exception 'Unknown field in the contract text'; end if;
    deal := jsonb_build_object('name', k.name) || case when k.file_id is null then '{}' else jsonb_build_object('file', k.file_id, 'pages', k.pages, 'fields', k.fields, 'sha', (select f.sha from public.files f where f.id = k.file_id)) end
      || case when w.signer is null then '{}' else jsonb_build_object('signer', w.signer || jsonb_build_object('on', public.agency_today(q.workspace_id))) end;
  end if;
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
    contract = deal, terms = case when k.file_id is null then coalesce(k.body, '') else '' end where id = q.id;
end $$;

create or replace function public.quote_open(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
    'expires_on', q.expires_on, 'currency', q.currency, 'terms', case when q.status = 'signed' then q.terms else public.fill_words(q.terms, public.contract_values(q, q.lines)) end,
    'proposal', q.proposal, 'sent_on', (q.sent_at at time zone (select x.timezone from public.workspaces x where x.id = q.workspace_id))::date, 'contract', case when q.contract is not null then q.contract || jsonb_build_object('values', case when q.status = 'signed' then coalesce(q.signature -> 'values', '{}') else public.contract_values(q, q.lines) end, 'filled', coalesce(q.signature -> 'fields', '{}'))
      when btrim(q.terms) <> '' then jsonb_build_object('name', 'Service agreement', 'values', '{}'::jsonb, 'filled', '{}'::jsonb) end,
    'mark', q.marks ->> 'mark', 'initials', q.marks ->> 'initials', 'agree', coalesce(q.signature ->> 'statement', public.quote_agree()), 'signed_by', q.signature ->> 'name', 'signed_on', q.signature ->> 'on',
    'pay', case when q.status = 'signed' and q.paid_at is null then public.pay_terms(q, q.lines, false) || public.pay_state(q) end,
    'receipt', case when q.paid_at is not null then public.pay_receipt(q) end);
end $$;

drop function public.quote_sign(text, int, text, text[], text);
-- p_key stands for the contract they saw (contract_preview). p_mark is their signature, as a picture.
create function public.quote_sign(p_token text, p_version int, p_name text, p_picked text[], p_consent text default null,
    p_key text default null, p_mark text default null, p_initials text default null, p_fields jsonb default '{}') returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; t jsonb; head jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb; chosen jsonb; vals jsonb; f jsonb; v text; kept jsonb := '{}';
begin
  q := public.quote_to_answer(p_token, p_version);
  if length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'Full name required'; end if;
  chosen := public.quote_chosen(q, p_picked);
  t := public.pay_terms(q, chosen, false);
  if t ->> 'mode' = 'none' and p_consent is distinct from t ->> 'statement' then raise exception 'The payment terms have changed. Please review them again.'; end if;
  if p_mark is not null and not public.mark_ok(p_mark) or p_initials is not null and not public.mark_ok(p_initials) then raise exception 'Signature could not be read. Please sign again.'; end if;
  vals := public.contract_values(q, chosen);
  if q.contract is not null or btrim(q.terms) <> '' then
    -- They sign the words they saw: the same contract with the same sums and day in it.
    if p_key is distinct from public.contract_key(q, vals) then raise exception 'The contract has changed. Please review it again.'; end if;
    for f in select * from jsonb_array_elements(coalesce(q.contract -> 'fields', '[]')) x where x ->> 'who' = 'client' loop
      if f ->> 'kind' = 'signature' and p_mark is null then raise exception 'Signature required'; end if;
      if f ->> 'kind' = 'initials' and p_initials is null then raise exception 'Initials required'; end if;
      if f ->> 'kind' in ('title', 'text', 'checkbox') then
        v := btrim(left(coalesce(p_fields ->> (f ->> 'id'), ''), 500));
        if f ->> 'kind' = 'checkbox' and v <> 'true' then v := ''; end if;
        if v = '' and (f ->> 'required')::boolean then raise exception 'Required contract field missing'; end if;
        if v <> '' then kept := kept || jsonb_build_object(f ->> 'id', v); end if;
      end if;
    end loop;
  end if;
  update public.quotes set status = 'signed', signed_at = now(), lines = chosen, terms = public.fill_words(q.terms, vals), marks = case when p_mark is null then null else jsonb_build_object('mark', p_mark, 'initials', p_initials) end, pay_by = greatest(q.expires_on, public.agency_today(q.workspace_id) + 14), viewed_at = coalesce(q.viewed_at, now()), signature = jsonb_build_object(
    'name', btrim(p_name), 'on', public.agency_today(q.workspace_id), 'statement', public.quote_agree(), 'version', q.version, 'totals', public.quote_totals(chosen, q.tax_bp),
    'client', (select c.name from public.companies c where c.id = q.company_id), 'email', (select c.email from public.contacts c where c.id = q.contact_id),
    'values', vals, 'fields', kept, 'contract', coalesce(q.contract ->> 'name', case when btrim(q.terms) <> '' then 'Service agreement' end), 'sha', q.contract ->> 'sha',
    'ip', left(head ->> 'x-forwarded-for', 200), 'browser', left(head ->> 'user-agent', 400)) where id = q.id returning * into q;
  -- A saved card and nothing due: signing is the last step.
  if t ->> 'mode' = 'none' then perform public.pay_finish(q, public.pay_attempt(q, t, false, head ->> 'x-forwarded-for', head ->> 'user-agent'), '{}'); end if;
end $$;

grant execute on function public.slides_ok(jsonb), public.contract_fields_ok(jsonb), public.mark_ok(text), public.fill_words(text, jsonb) to authenticated, service_role;
grant execute on function public.contract_preview(text, text[]), public.contract_file(text), public.quote_sign(text, int, text, text[], text, text, text, text, jsonb) to anon, authenticated, service_role;
grant execute on function public.image_open(uuid), public.quote_record(text) to service_role;
