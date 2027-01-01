-- Clients kept tidy (docs/logic.md, sections 1, 8, 10, 13 and 21): one way to write a website, a hint when a client is already there, adding twice
-- by accident, leaving old clients out of the lists, and deals the app makes itself.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- Websites ---------------------------------------------------------------------------------------------------------------

-- "https://www.Acme.com/about" as "acme.com", as src/lib/site.ts does. A page on a shared site keeps its path, because facebook.com alone says nothing.
-- "n/a" and the like are nothing at all. What isn't a website comes back as an empty text.
create function public.clean_site(p_text text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := btrim(p_text, E' \t\r\n'); host text; path text;
begin
  if v is null or v = '' or lower(v) ~ '^(n\.?/?a\.?|none|no|nil|null|tbd|tba|unknown|no website|x|[-–—?.]+)$' then return null; end if;
  v := regexp_replace(v, '^[a-z]+://', '', 'i');
  host := regexp_replace(regexp_replace(lower(regexp_replace(v, '[/?#].*$', '')), '^www\.', ''), '\.?(:\d+)?$', '');
  if host !~ '^[^\s@,;:/]+\.(xn--[a-z0-9-]+|[^\s\d@,;:./!-]{2,})$' then return ''; end if;
  if host !~ '^((m|mobile|web|business|[a-z]{2})\.)?(facebook\.com|fb\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|tiktok\.com|youtube\.com|pinterest\.com|linktr\.ee|yelp\.com|etsy\.com|sites\.google\.com)$' then return host; end if;
  path := regexp_replace(regexp_replace(substr(v, length(regexp_replace(v, '[/?#].*$', '')) + 1), '#.*$', ''), '(/profile\.php\?id=\d+).*$', '\1');
  if path !~ '^/profile\.php\?id=\d+$' then path := regexp_replace(path, '\?.*$', ''); end if;
  return host || regexp_replace(path, '/+$', '');
end $$;
revoke execute on function public.clean_site(text) from public, anon;
grant execute on function public.clean_site(text) to authenticated, service_role;

-- Every way in saves a website the same way. A person is told when it isn't one; what comes from a form or a booking goes without.
create function public.company_site() returns trigger language plpgsql set search_path = '' as $$
begin
  new.domain := public.clean_site(new.domain);
  if new.domain = '' then
    if current_user = 'authenticated' then raise exception 'Website isn''t valid'; end if;
    new.domain := null;
  end if;
  return new;
end $$;
create trigger c_site before insert or update of domain on public.companies for each row execute function public.company_site();

-- Two clients can both have a page on Facebook.
drop index public.companies_domain;
create unique index companies_domain on public.companies (workspace_id, lower(domain)) where domain is not null
  and domain !~* '^((m|mobile|web|business|[a-z]{2})\.)?(facebook\.com|fb\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|tiktok\.com|youtube\.com|pinterest\.com|linktr\.ee|yelp\.com|etsy\.com|sites\.google\.com)(/|$)';

-- A name as it's compared: "Acmé, Inc." and "ACME" are one.
create function public.name_key(p_name text) returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(regexp_replace(w, '( and)?( (inc|incorporated|llc|ltd|limited|corp|corporation|co|company|gmbh|pty|plc|sa|sas|sarl|srl|spa|bv|nv|ab|oy|as|aps|ag|llp|lp|pllc))+$', ''), ''), w)
    from (select btrim(regexp_replace(replace(regexp_replace(lower(regexp_replace(normalize(coalesce(p_name, ''), NFKD), '[\u0300-\u036f]', '', 'g')), '[.''’]', '', 'g'), '&', ' and '), '[\s!-/:-@[-`{-~–—…·]+', ' ', 'g')) w) x;
$$;
revoke execute on function public.name_key(text) from public, anon;
grant execute on function public.name_key(text) to authenticated, service_role;

-- The clients that new ones look like, by name or website. Only a hint: both can be right. Rows are {id, name, domain}; one whose id is already saved is being sent again, and isn't its own twin.
create function public.client_twins(p_ws uuid, p_rows jsonb) returns table (n int, id uuid, name text, domain text, archived boolean) language plpgsql stable set search_path = '' as $$
begin
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Check up to 1,000 clients at a time'; end if;
  return query
    with new_ as (select x.ordinality::int i, public.name_key(x.value ->> 'name') k, nullif(public.clean_site(x.value ->> 'domain'), '') s from jsonb_array_elements(p_rows) with ordinality x where not exists (select 1 from public.companies c where c.workspace_id = p_ws and c.id::text = x.value ->> 'id')),
      old_ as materialized (select c.id, c.name, c.domain, c.archived_at, c.created_at, public.name_key(c.name) k, public.clean_site(c.domain) s from public.companies c where c.workspace_id = p_ws),
      hit as (select w.i, o.* from new_ w join old_ o on o.k = w.k and w.k <> '' union select w.i, o.* from new_ w join old_ o on o.s = w.s)
    select distinct on (h.i) h.i, h.id, h.name, h.domain, h.archived_at is not null from hit h order by h.i, h.archived_at is not null, h.created_at;
end $$;

-- Archiving --------------------------------------------------------------------------------------------------------------

-- Out of the lists and pickers, and nothing else: every page, link and report keeps working.
alter table public.companies add archived_at timestamptz;

create function public.guard_archive() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.archived_at is null or old.archived_at is not null then return new; end if;
  if exists (select 1 from public.billing b where b.company_id = new.id and b.status <> 'ended') then raise exception '% can''t be archived until their billing has ended', new.name; end if;
  if exists (select 1 from public.invoices i where i.company_id = new.id and i.status in ('open', 'due', 'held', 'processing'))
    or exists (select 1 from public.sales s where s.company_id = new.id and s.status = 'sent' and s.next_on is not null)
    or exists (select 1 from public.quotes q where q.company_id = new.id and q.status = 'signed' and q.paid_at is null and q.pay_by >= public.agency_today(new.workspace_id)) then
    raise exception '% can''t be archived while a payment is open', new.name;
  end if;
  return new;
end $$;
create trigger guard_archive before update of archived_at on public.companies for each row execute function public.guard_archive();

-- Anything new with an archived client brings them back, so nobody misses it.
create function public.client_back() returns trigger language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' and tg_table_name in ('quotes', 'agreements', 'sales') and r ->> 'status' not in ('sent', 'signed') then return null; end if;
  if tg_table_name = 'billing' and r ->> 'status' = 'ended' then return null; end if;
  update public.companies c set archived_at = null where c.id = (r ->> 'company_id')::uuid and c.archived_at is not null;
  return null;
end $$;
create trigger back after insert or update of status on public.quotes for each row execute function public.client_back();
create trigger back after insert or update of status on public.agreements for each row execute function public.client_back();
create trigger back after insert or update of status on public.sales for each row execute function public.client_back();
create trigger back after insert or update of status on public.billing for each row execute function public.client_back();
create trigger back after insert on public.meetings for each row execute function public.client_back();
create trigger back after insert or update of company_id on public.deals for each row execute function public.client_back();
create trigger back after insert or update of company_id on public.form_submissions for each row execute function public.client_back();

create function public.clients_archive(p_ids uuid[], p_on boolean) returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  if cardinality(p_ids) > 1000 then raise exception 'Archive up to 1,000 clients at a time'; end if;
  update public.companies c set archived_at = case when p_on then now() end where c.id = any (p_ids) and (c.archived_at is null) = p_on;
  get diagnostics n = row_count;
  return n;
end $$;

-- Which of these clients can't be deleted. Only names: a role without quotes or billing learns no more than that.
create function public.clients_kept(p_ids uuid[]) returns table (id uuid, name text) language sql stable security definer set search_path = '' as $$
  select c.id, c.name from public.companies c where c.id = any (p_ids) and public.may(c.workspace_id, 'clients') and (
    exists (select 1 from public.quotes q where q.company_id = c.id and q.status = 'signed') or exists (select 1 from public.agreements a where a.company_id = c.id and a.status = 'signed')
    or exists (select 1 from public.sales s where s.company_id = c.id and s.status <> 'draft')) order by c.name;
$$;
revoke execute on function public.client_twins(uuid, jsonb), public.clients_archive(uuid[], boolean), public.clients_kept(uuid[]) from public, anon;
grant execute on function public.client_twins(uuid, jsonb), public.clients_archive(uuid[], boolean), public.clients_kept(uuid[]) to authenticated;
revoke execute on function public.company_site(), public.guard_archive(), public.client_back() from public, anon, authenticated;

select public.patch_function('public.search_all(uuid, text, int)', $a$select 'client', c.id, c.name, c.domain, null$a$, $b$select 'client', c.id, c.name, nullif(concat_ws(', ', c.domain, case when c.archived_at is not null then 'archived' end), ''), null$b$);

-- Adding records -----------------------------------------------------------------------------------------------------------

-- With an id of the sender's own, sending the same record twice makes it once. A client name that two clients have is asked about, not guessed.
create or replace function public.record_new(p_ws uuid, p_type text, p_values jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
  t text := public.record_table(p_type);
  new_id uuid;
  k text;
  v jsonb := coalesce(p_values, '{}');
  own uuid := nullif(v ->> 'id', '')::uuid;
  cid uuid := nullif(v ->> 'company_id', '')::uuid;
  same uuid[];
  pid uuid;
  label text := coalesce(nullif(btrim(v ->> 'name'), ''), nullif(btrim(v ->> 'domain'), ''), nullif(btrim(v ->> 'email'), ''));
begin
  if t is null or p_type not in ('company', 'person', 'deal') then raise exception 'Unknown record type'; end if;
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if label is null then raise exception 'A name is needed'; end if;
  if own is not null then execute format('select r.id from public.%I r where r.id = $1 and r.workspace_id = $2', t) into new_id using own, p_ws; end if;
  if p_type <> 'company' and cid is null and nullif(btrim(v ->> 'company'), '') is not null then
    select array_agg(c.id) into same from public.companies c where c.workspace_id = p_ws and lower(c.name) = lower(btrim(v ->> 'company')) and c.archived_at is null;
    if cardinality(same) > 1 then raise exception '% clients are called %. Please pick one from the list.', cardinality(same), btrim(v ->> 'company'); end if;
    cid := coalesce(same[1], (select c.id from public.companies c where c.workspace_id = p_ws and lower(c.name) = lower(btrim(v ->> 'company')) order by c.created_at limit 1));
    if cid is null then insert into public.companies (workspace_id, name) values (p_ws, btrim(v ->> 'company')) returning companies.id into cid; end if;
  end if;
  own := coalesce(own, gen_random_uuid());
  if new_id is not null then
    -- Its answer got lost the first time. What was typed since then still counts.
    perform public.set_cell(p_type, new_id, 'name', to_jsonb(label));
    if p_type <> 'company' and cid is not null then perform public.set_cell(p_type, new_id, 'company_id', to_jsonb(cid)); end if;
    if p_type = 'deal' and nullif(v ->> 'stage', '') is not null then perform public.set_cell(p_type, new_id, 'stage', v -> 'stage'); end if;
  elsif p_type = 'company' then
    insert into public.companies (id, workspace_id, name) values (own, p_ws, label) returning companies.id into new_id;
  elsif p_type = 'person' then
    insert into public.contacts (id, workspace_id, name, company_id) values (own, p_ws, label, cid) returning contacts.id into new_id;
  else
    pid := coalesce(nullif(v ->> 'pipeline_id', '')::uuid, public.ensure_default_pipeline(p_ws));
    insert into public.deals (id, workspace_id, name, company_id, pipeline_id, stage)
      values (own, p_ws, label, cid, pid, coalesce(nullif(v ->> 'stage', ''), (select s.key from public.pipeline_stages s where s.pipeline_id = pid order by s.position limit 1))) returning deals.id into new_id;
  end if;
  for k in select x from jsonb_object_keys(v) x where x not in ('id', 'name', 'company', 'company_id', 'pipeline_id', 'stage') loop
    perform public.set_cell(p_type, new_id, k, v -> k);
  end loop;
  return jsonb_build_object('id', new_id);
end $$;

-- Deals the app makes itself ---------------------------------------------------------------------------------------------

-- Nobody is there to fill a stage's required fields when a quote, a form or a removed stage puts a deal in it. The deal goes in, and its next step says what to fill.
select public.patch_function('public.guard_stage()', $a$if missing is not null then raise$a$, $b$if missing is not null and current_setting('flex.stage', true) = 'on' then
    new.next_step := coalesce(nullif(btrim(new.next_step), ''), left('Fill ' || missing, 500));
    return new;
  end if;
  if missing is not null then raise$b$);
select public.patch_function('public.quote_send(uuid)', $a$pid := public.ensure_default_pipeline(q.workspace_id);$a$, $b$pid := public.ensure_default_pipeline(q.workspace_id);
    perform set_config('flex.stage', 'on', true);$b$);
select public.patch_function('public.quote_send(uuid)', $a$order by s.position limit 1)) returning * into d;$a$, $b$order by s.position limit 1)) returning * into d;
    perform set_config('flex.stage', 'off', true);$b$);
select public.patch_function('public.form_record(uuid)', $a$if stage_.key is null then return; end if;$a$, $b$if stage_.key is null then return; end if;
    perform set_config('flex.stage', 'on', true);$b$);
select public.patch_function('public.form_record(uuid)', $a$      returning id into did;$a$, $b$      returning id into did;
    perform set_config('flex.stage', 'off', true);$b$);
select public.patch_function('public.form_record(uuid)', $a$-- A first stage can ask for fields a form doesn't have. The client is there either way.$a$, $b$-- The client is there either way.$b$);
-- facebook.com/acme isn't the website of a client who has facebook.com.
select public.patch_function('public.form_record(uuid)', $a$  -- One at a time for the agency, as with bookings$a$, $b$  if site ~ '(^|\.)(facebook|fb|instagram|linkedin|twitter|x|tiktok|youtube|pinterest|yelp|etsy)\.com$|^(linktr\.ee|sites\.google\.com)$' then site := null; end if;
  -- One at a time for the agency, as with bookings$b$);
select public.patch_function('public.pipeline_stage_remove(uuid, text, text)', $a$if p_to is not null and p_to <> p_key then update public.deals set stage = p_to where pipeline_id = p_pipeline and stage = p_key; end if;$a$, $b$if p_to is not null and p_to <> p_key then
    perform set_config('flex.stage', 'on', true);
    update public.deals set stage = p_to where pipeline_id = p_pipeline and stage = p_key;
    perform set_config('flex.stage', 'off', true);
  end if;$b$);
select public.patch_function('public.pipeline_remove(uuid)', $a$update public.deals d set pipeline_id = main, stage = first_key where d.pipeline_id = p.id;$a$, $b$perform set_config('flex.stage', 'on', true);
  update public.deals d set pipeline_id = main, stage = first_key where d.pipeline_id = p.id;
  perform set_config('flex.stage', 'off', true);$b$);

-- Home ---------------------------------------------------------------------------------------------------------------------

-- Someone with a contract or an invoice is past being a lead. Left out before the five newest are counted.
select public.patch_function('public.home_needs_agreed(uuid, date)', $a$where c.workspace_id = p_ws and c.status = 'lead' and not exists (select 1 from public.quotes q where q.company_id = c.id)$a$, $b$where c.workspace_id = p_ws and c.status = 'lead' and c.archived_at is null and not exists (select 1 from public.quotes q where q.company_id = c.id)
        and not exists (select 1 from public.agreements a where a.company_id = c.id and a.status <> 'draft') and not exists (select 1 from public.sales s where s.company_id = c.id and s.status = 'sent')$b$);
select public.patch_function('public.home_needs_agreed(uuid, date)', $a$interval '1 hour' and c.status = 'lead'$a$, $b$interval '1 hour' and c.status = 'lead' and c.archived_at is null$b$);

drop function public.patch_function(text, text, text);
