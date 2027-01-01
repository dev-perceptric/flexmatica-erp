-- Contracts and signatures that hold up later: a signed document stays as it was signed, who was asked stays on it, and a
-- signature that no longer counts leaves a trace (docs/logic.md, sections 4, 20 and 24).

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- asked: {first, second}, each {name, email, at}: who the link went to. kept: {client, agency, logo, brand} as they were at the
-- last signature. withdrawn: the signatures that no longer count. lost_contract: the name of a template that was deleted while a
-- draft used it. Documents from before this have none of them, and every reader falls back to what it did then.
alter table public.quotes add column asked jsonb, add column kept jsonb, add column withdrawn jsonb not null default '[]', add column viewed2_at timestamptz, add column lost_contract text check (length(lost_contract) <= 200);
alter table public.agreements add column asked jsonb, add column kept jsonb, add column withdrawn jsonb not null default '[]', add column viewed2_at timestamptz;
grant update (lost_contract) on public.quotes to authenticated;

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''quote_signed''::text, ''team_signed''::text, ');
end $$;

-- ---- Who was asked ----

-- Who one of the two links went to. Before that was kept, the person's details of today. 
create function public.asked_of(p_asked jsonb, p_who text, p_contact uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(p_asked -> p_who, (select jsonb_build_object('name', c.name, 'email', c.email) from public.contacts c where c.id = p_contact));
$$;
-- The people a document goes to now, as they are now. 
create function public.asked_now(p_first uuid, p_second uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_object_agg(case when c.id = p_first then 'first' else 'second' end, jsonb_build_object('name', c.name, 'email', c.email, 'at', now())) from public.contacts c where c.id in (p_first, p_second)), '{}');
$$;
-- The same with one of them written down again: at the second one's turn, or after a reminder to a corrected address. 
create function public.asked_again(p_asked jsonb, p_who text, p_contact uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(p_asked, '{}') || coalesce((select jsonb_build_object(p_who, jsonb_build_object('name', c.name, 'email', c.email, 'at', now())) from public.contacts c where c.id = p_contact and c.email is not null), '{}');
$$;
-- Who reminders about a quote go to: whoever has to sign. Once it's signed, the first one pays, wherever they can be reached today. 
create function public.quote_person(q public.quotes) returns table (name text, email text) language sql stable security definer set search_path = '' as $$
  select x.p ->> 'name', x.p ->> 'email' from (select case when q.status = 'signed' then coalesce((select jsonb_build_object('name', c.name, 'email', c.email) from public.contacts c where c.id = q.contact_id and c.email is not null), q.signature)
    when q.half is null then public.asked_of(q.asked, 'first', q.contact_id) else public.asked_of(q.asked, 'second', q.second_id) end p) x;
$$;

-- ---- What a signature stands for ----

-- What was checked at the signature: the key of everything that was shown, and the fingerprint of a written contract's words. 
create function public.sealed(p_key text, p_words text) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('key', p_key, 'words', case when btrim(coalesce(p_words, '')) <> '' then encode(sha256(convert_to(p_words, 'UTF8')), 'hex') end));
$$;
-- A whole PNG: it starts with its size and ends with its last mark. mark_ok stays as it is, because what was saved under it must stay valid. 
create function public.mark_whole(p text) returns boolean language plpgsql immutable set search_path = '' as $$
declare b bytea;
begin
  if not public.mark_ok(p) then return false; end if;
  b := decode(split_part(p, ',', 2), 'base64');
  return length(b) > 45 and encode(substring(b from 9 for 8), 'hex') = '0000000d49484452' and encode(substring(b from length(b) - 11), 'hex') = '0000000049454e44ae426082';
exception when others then return false;
end $$;
select public.patch_function('public.fields_taken(jsonb, text, jsonb, text, text)', 'if p_mark is not null and not public.mark_ok(p_mark) or p_initials is not null and not public.mark_ok(p_initials)', 'if p_mark is not null and not public.mark_whole(p_mark) or p_initials is not null and not public.mark_whole(p_initials)');

-- The last signature keeps the names and looks of that day. One that no longer counts is written down.
create function public.keep_signed() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb := to_jsonb(old); n jsonb := to_jsonb(new); was jsonb; sig jsonb;
begin
  if new.status = 'signed' and old.status <> 'signed' then
    sig := case when tg_table_name = 'quotes' then n -> 'signature' else n -> 'sign1' end;
    new.kept := (select jsonb_build_object('client', coalesce(sig -> 'values' ->> 'client', sig ->> 'client', (select c.name from public.companies c where c.id = new.company_id)), 'agency', coalesce(sig -> 'values' ->> 'agency', w.name), 'logo', w.logo,
      'brand', case when w.brand <> '{}'::jsonb then jsonb_build_object('colors', w.brand -> 'colors', 'fonts', w.brand -> 'fonts', 'radius', w.brand -> 'radius', 'wide', w.brand -> 'wide', 'style', w.brand -> 'style') end) from public.workspaces w where w.id = new.workspace_id);
    return new;
  end if;
  was := case when tg_table_name = 'quotes' then o -> 'half' -> 'signature' else nullif(o -> 'sign1', 'null') end;
  if was is not null and coalesce(case when tg_table_name = 'quotes' then n -> 'half' else n -> 'sign1' end, 'null') = 'null' then
    new.withdrawn := old.withdrawn || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('version', old.version, 'name', was ->> 'name', 'email', was ->> 'email', 'at', was ->> 'at', 'ip', was ->> 'ip', 'off', now(), 'why', case when new.status = 'declined' then 'declined' else 'edited' end,
      'by', (select u.email from auth.users u where u.id = auth.uid()))));
    new.viewed2_at := null;
  end if;
  -- A draft is asked of nobody, until it's sent again.
  if new.status = 'draft' then new.asked := null; end if;
  return new;
end $$;
create trigger keep before update of status on public.quotes for each row execute function public.keep_signed();
create trigger keep before update of status on public.agreements for each row execute function public.keep_signed();

-- ---- Sending ----

select public.patch_function('public.quote_send(uuid)', '  if btrim(q.title) = '''' then', '  if q.lost_contract is not null and q.contract_id is null then raise exception ''The contract template “%” was deleted. Please choose a contract, or None.'', q.lost_contract; end if;
  if btrim(q.title) = '''' then');
select public.patch_function('public.quote_send(uuid)', 'contract = deal, terms =', 'asked = public.asked_now(q.contact_id, q.second_id), viewed2_at = null, lost_contract = null, contract = deal, terms =');
select public.patch_function('public.agreement_send(uuid)', 'expires_on = coalesce(a.expires_on, today + 30),', 'expires_on = coalesce(a.expires_on, today + 30), asked = public.asked_now(a.contact_id, a.second_id), viewed2_at = null,');

-- A draft whose template is deleted says so, and isn't sent without a contract by accident.
create function public.contract_lost() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.quotes set lost_contract = old.name where contract_id = old.id and status = 'draft';
  return old;
end $$;
create trigger b_lost before delete on public.contracts for each row execute function public.contract_lost();
create function public.contract_found() returns trigger language plpgsql set search_path = '' as $$
begin
  new.lost_contract := null;
  return new;
end $$;
create trigger found before update of contract_id on public.quotes for each row when (new.contract_id is not null) execute function public.contract_found();

-- ---- Signing ----

select public.patch_function('public.quote_sign(text, integer, text, text[], text, text, text, text, jsonb)', '(select c.email from public.contacts c where c.id = q.second_id), today, public.quote_agree(), public.fields_taken(q.contract -> ''fields'', ''second'', p_fields, p_mark, p_initials));',
  'public.asked_of(q.asked, ''second'', q.second_id) ->> ''email'', today, public.quote_agree(), public.fields_taken(q.contract -> ''fields'', ''second'', p_fields, p_mark, p_initials)) || public.sealed(p_key, h ->> ''terms'');');
select public.patch_function('public.quote_sign(text, integer, text, text[], text, text, text, text, jsonb)', '(select c.email from public.contacts c where c.id = q.contact_id)', 'public.asked_of(q.asked, ''first'', q.contact_id) ->> ''email''');
select public.patch_function('public.quote_sign(text, integer, text, text[], text, text, text, text, jsonb)', '''sha'', q.contract ->> ''sha'');', '''sha'', q.contract ->> ''sha'') || public.sealed(p_key, public.fill_words(q.terms, vals));');
-- Two were asked, so two sign, whatever happened to the second one's record since.
select public.patch_function('public.quote_sign(text, integer, text, text[], text, text, text, text, jsonb)', '  if q.second_id is not null then', '  if q.second_id is not null or q.asked ? ''second'' then');
select public.patch_function('public.quote_sign(text, integer, text, text[], text, text, text, text, jsonb)', 'expires_on = greatest(q.expires_on, today + 7),', 'expires_on = greatest(q.expires_on, today + 7), asked = public.asked_again(q.asked, ''second'', q.second_id), viewed2_at = null,');

select public.patch_function('public.agreement_sign(text, integer, text, text, text, text, jsonb)', '(select c.email from public.contacts c where c.id = case when two then a.second_id else a.contact_id end)', 'public.asked_of(a.asked, case when two then ''second'' else ''first'' end, case when two then a.second_id else a.contact_id end) ->> ''email''');
select public.patch_function('public.agreement_sign(text, integer, text, text, text, text, jsonb)', '|| jsonb_build_object(''mark'', p_mark, ''initials'', p_initials);', '|| jsonb_build_object(''mark'', p_mark, ''initials'', p_initials) || public.sealed(p_key, public.fill_words(a.body, public.agreement_values(a)));');
select public.patch_function('public.agreement_sign(text, integer, text, text, text, text, jsonb)', '    if a.second_id is not null then', '    if a.second_id is not null or a.asked ? ''second'' then');
select public.patch_function('public.agreement_sign(text, integer, text, text, text, text, jsonb)', 'expires_on = greatest(a.expires_on, today + 7)', 'expires_on = greatest(a.expires_on, today + 7), asked = public.asked_again(a.asked, ''second'', a.second_id), viewed2_at = null');
select public.patch_function('public.agreement_by(text)', '(a.second_id is not null or a.sign2 is not null)', '(a.second_id is not null or a.sign2 is not null or a.asked ? ''second'')');
select public.patch_function('public.agreement_decline(text, integer, text)', '(select c.name from public.contacts c where c.id = case when p_token = a.token2 then a.second_id else a.contact_id end)', 'public.asked_of(a.asked, case when p_token = a.token2 then ''second'' else ''first'' end, case when p_token = a.token2 then a.second_id else a.contact_id end) ->> ''name''');

-- The contract names whoever was asked, also when that person's record is changed or gone.
select public.patch_function('public.contract_values(public.quotes, jsonb)', '(select c.name from public.contacts c where c.id = q.contact_id)', 'public.asked_of(q.asked, ''first'', q.contact_id) ->> ''name''');
select public.patch_function('public.agreement_values(public.agreements)', '(select c.name from public.contacts c where c.id = a.contact_id)', 'public.asked_of(a.asked, ''first'', a.contact_id) ->> ''name''');

-- The second link is seen on its own. Only on their turn, and never by the team.
create or replace function public.quote_seen(p_token text) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.quotes q set status = 'viewed', viewed_at = now() where q.token = p_token and q.status = 'sent' and not public.is_member(q.workspace_id);
  update public.quotes q set viewed2_at = now() where q.token2 = p_token and q.half is not null and q.viewed2_at is null and q.status in ('sent', 'viewed') and not public.is_member(q.workspace_id);
end $$;
create or replace function public.agreement_seen(p_token text) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.agreements a set status = 'viewed', viewed_at = now() where a.token = p_token and a.status = 'sent' and not public.is_member(a.workspace_id);
  update public.agreements a set viewed2_at = now() where a.token2 = p_token and a.sign1 is not null and a.viewed2_at is null and a.status in ('sent', 'viewed') and not public.is_member(a.workspace_id);
end $$;

-- ---- What a link shows ----

-- The version a signature was taken back from, when this one replaces it: {name, on}. 
create function public.replaced(p_withdrawn jsonb, p_version int) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('name', x ->> 'name', 'at', x ->> 'at') from jsonb_array_elements(p_withdrawn) x where x ->> 'why' = 'edited' and (x ->> 'version')::int = p_version - 1 order by x ->> 'off' desc limit 1;
$$;

select public.patch_function('public.quote_open(text)', '''open'' end, ''agency'', w.name, ''logo'', w.logo, ''mine''', '''open'' end, ''agency'', coalesce(q.kept ->> ''agency'', sig -> ''values'' ->> ''agency'', w.name), ''logo'', case when q.kept is not null then q.kept ->> ''logo'' else w.logo end,
    ''replaced'', case when sig is null then public.replaced(q.withdrawn, q.version) end, ''opened'', case when two then q.viewed2_at is not null else q.viewed_at is not null end, ''mine''');
select public.patch_function('public.quote_open(text)', '''client'', (select c.name from public.companies c where c.id = q.company_id), ''person'', (select c.name from public.contacts c where c.id = case when two then q.second_id else q.contact_id end)',
  '''client'', coalesce(q.kept ->> ''client'', sig -> ''values'' ->> ''client'', sig ->> ''client'', (select c.name from public.companies c where c.id = q.company_id)), ''person'', public.asked_of(q.asked, case when two then ''second'' else ''first'' end, case when two then q.second_id else q.contact_id end) ->> ''name''');
select public.patch_function('public.quote_open(text)', 'q.second_id is not null or h is not null or q.signature2 is not null then jsonb_build_object(''person'', (select c.name from public.contacts c where c.id = q.second_id)', 'q.second_id is not null or h is not null or q.signature2 is not null or q.asked ? ''second'' then jsonb_build_object(''person'', public.asked_of(q.asked, ''second'', q.second_id) ->> ''name''');
select public.patch_function('public.agreement_open(text)', '''open'' end, ''agency'', w.name, ''logo'', w.logo, ''mine''', '''open'' end, ''agency'', coalesce(a.kept ->> ''agency'', a.sign1 -> ''values'' ->> ''agency'', w.name), ''logo'', case when a.kept is not null then a.kept ->> ''logo'' else w.logo end,
    ''replaced'', case when a.sign1 is null then public.replaced(a.withdrawn, a.version) end, ''opened'', case when two then a.viewed2_at is not null else a.viewed_at is not null end, ''mine''');
select public.patch_function('public.agreement_open(text)', '(select c.name from public.contacts c where c.id = case when two then a.second_id else a.contact_id end)', 'public.asked_of(a.asked, case when two then ''second'' else ''first'' end, case when two then a.second_id else a.contact_id end) ->> ''name''');
select public.patch_function('public.agreement_open(text)', 'a.second_id is not null or a.sign2 is not null then jsonb_build_object(''person'', (select c.name from public.contacts c where c.id = a.second_id)', 'a.second_id is not null or a.sign2 is not null or a.asked ? ''second'' then jsonb_build_object(''person'', public.asked_of(a.asked, ''second'', a.second_id) ->> ''name''');

-- The names and looks a signed document keeps, by either of its links. Null before that, and for one signed before they were kept. 
create function public.kept_of(p_kind text, p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case p_kind when 'quote' then (select q.kept from public.quotes q where p_token in (q.token, q.token2)) when 'agreement' then (select a.kept from public.agreements a where p_token in (a.token, a.token2)) end;
$$;
select public.patch_function('public.brand_of(text, text)', '  select case when w.brand =', '  select case when public.kept_of(p_kind, p_key) is not null then nullif(public.kept_of(p_kind, p_key) -> ''brand'', ''null'') when w.brand =');

-- Every email that took the link to someone who signs. 
create function public.asked_mails(p_quote uuid, p_agreement uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('to', e.to_email, 'at', coalesce(e.sent_at, e.created_at), 'again', e.kind in ('quote_reminder', 'agreement_reminder'), 'second', e.data ->> 'second' = 'true') order by coalesce(e.sent_at, e.created_at)), '[]')
    from public.emails e where (e.quote_id = p_quote or e.agreement_id = p_agreement) and e.kind in ('quote', 'quote_reminder', 'agreement', 'agreement_reminder') and e.state = 'sent';
$$;
select public.patch_function('public.quote_record(text)', '''sent_at'', q.sent_at,', '''sent_at'', q.sent_at, ''viewed2_at'', q.viewed2_at, ''mails'', public.asked_mails(q.id, null),');
select public.patch_function('public.agreement_record(text)', '''sent_at'', a.sent_at,', '''sent_at'', a.sent_at, ''viewed2_at'', a.viewed2_at, ''mails'', public.asked_mails(null, a.id),');

-- ---- The signed copy ----

-- The PDF of a document that's signed for good, as it was first made. The same file is given out from then on, with its
-- fingerprint. It's a copy we keep, not a seal from a certificate authority. Only documents with `kept` have one.
create table public.signed_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  quote_id uuid unique references public.quotes (id) on delete cascade,
  agreement_id uuid unique references public.agreements (id) on delete cascade,
  data text not null check (length(data) <= 14000000),
  sha text not null generated always as (encode(sha256(decode(data, 'base64')), 'hex')) stored,
  created_at timestamptz not null default now(),
  check (num_nonnulls(quote_id, agreement_id) = 1)
);
alter table public.signed_files alter column data set storage external;
create index signed_files_workspace on public.signed_files (workspace_id);
alter table public.signed_files enable row level security;
revoke all on public.signed_files from public, anon, authenticated;
grant all on public.signed_files to service_role;

-- The copy kept for a link, or null: {data, sha}. 
create function public.signed_file(p_kind text, p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('data', f.data, 'sha', f.sha) from public.signed_files f
    where f.quote_id = (select q.id from public.quotes q where p_kind = 'quote' and p_token in (q.token, q.token2) and q.status = 'signed')
      or f.agreement_id = (select a.id from public.agreements a where p_kind = 'agreement' and p_token in (a.token, a.token2) and a.status = 'signed');
$$;
-- Keeps a copy just made. Of two made at once the first stays, and both get that one. 
create function public.signed_keep(p_kind text, p_token text, p_data text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'quote' then
    insert into public.signed_files (workspace_id, quote_id, data) select q.workspace_id, q.id, p_data from public.quotes q where p_token in (q.token, q.token2) and q.status = 'signed' and q.kept is not null on conflict (quote_id) do nothing;
  else
    insert into public.signed_files (workspace_id, agreement_id, data) select a.workspace_id, a.id, p_data from public.agreements a where p_token in (a.token, a.token2) and a.status = 'signed' and a.kept is not null on conflict (agreement_id) do nothing;
  end if;
  return public.signed_file(p_kind, p_token);
end $$;

-- ---- Emails ----

-- To whoever was asked or signed, never to an address that was only written down later.
create or replace function public.quote_mail(q public.quotes, p_kind text, p_once text, p_second boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s jsonb := case when p_second then q.signature2 else q.signature end; p jsonb := public.asked_of(q.asked, case when p_second then 'second' else 'first' end, case when p_second then q.second_id else q.contact_id end);
begin
  perform public.mail_put(q.workspace_id, p_kind, p_once || ':' || q.id || ':' || q.version, coalesce(s ->> 'email', p ->> 'email'), coalesce(p ->> 'name', s ->> 'name'), public.mail_teammate(q.workspace_id, q.created_by), q.company_id, q.id, null,
    jsonb_build_object('version', q.version) || case when p_second then '{"second": true}' else '{}' end::jsonb);
exception when others then
  raise warning 'Email % for quote % not listed: %', p_kind, q.id, sqlerrm;
end $$;
create or replace function public.agreement_mail(a public.agreements, p_kind text, p_once text, p_who text, p_data jsonb default '{}', p_at timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare p jsonb := public.asked_of(a.asked, case when p_who = 'second' then 'second' else 'first' end, case when p_who = 'second' then a.second_id else a.contact_id end); s jsonb := case when p_who = 'second' then a.sign2 else a.sign1 end;
  mate text := public.mail_teammate(a.workspace_id, a.created_by); once_ text := p_once || ':' || a.id || ':' || a.version; to_ text := coalesce(s ->> 'email', p ->> 'email');
begin
  perform public.mail_put(a.workspace_id, p_kind, once_, case when p_who = 'team' then mate else to_ end, case when p_who <> 'team' then coalesce(p ->> 'name', s ->> 'name') end,
    case when p_who = 'team' then to_ else mate end, a.company_id, null, null, jsonb_build_object('version', a.version) || case when p_who = 'second' then '{"second": true}' else '{}' end::jsonb || p_data, p_at);
  update public.emails set agreement_id = a.id where once = once_ and agreement_id is null;
exception when others then
  raise warning 'Email % for contract % not listed: %', p_kind, a.id, sqlerrm;
end $$;

-- The signed copy goes to the address that signed. One who signs and doesn't pay within half an hour gets theirs too, and the
-- teammate hears of it. Paid by then, neither goes.
select public.patch_function('public.mail_quote()', 'to_ := coalesce(c.email, new.signature ->> ''email'');', 'to_ := coalesce(new.signature ->> ''email'', c.email);');
select public.patch_function('public.mail_quote()', '  if new.paid_at is not null and old.paid_at is null then', '  if new.status = ''signed'' and old.status <> ''signed'' and new.paid_at is null and new.starts <> ''day'' then
    if new.signature2 is null then
      perform public.mail_put(new.workspace_id, ''quote_signed'', ''signed:'' || new.id || '':'' || new.version, to_, coalesce(c.name, new.signature ->> ''name''), mate, new.company_id, new.id, null, jsonb_build_object(''version'', new.version), now(), interval ''30 minutes'');
    end if;
    perform public.mail_put(new.workspace_id, ''team_signed'', ''team-signed:'' || new.id || '':'' || new.version, mate, null, to_, new.company_id, new.id, null, jsonb_build_object(''version'', new.version), now(), interval ''30 minutes'');
  end if;
  if new.paid_at is not null and old.paid_at is null then
    delete from public.emails e where e.quote_id = new.id and e.kind in (''quote_signed'', ''team_signed'') and e.state = ''waiting'' and e.tries = 0;');

select public.patch_function('public.mail_tick(timestamptz)', 'join public.contacts c on c.id = case when q.half is null then q.contact_id else q.second_id end', 'cross join lateral public.quote_person(q) c');
select public.patch_function('public.mail_tick(timestamptz)', 'where w.reminders and y.why is not null and l.t::time', 'where w.reminders and y.why is not null and c.email is not null and l.t::time');
select public.patch_function('public.agreement_tick(timestamptz)', 'join public.contacts c on c.id = case when a.sign1 is null then a.contact_id else a.second_id end', 'cross join lateral (select public.asked_of(a.asked, case when a.sign1 is null then ''first'' else ''second'' end, case when a.sign1 is null then a.contact_id else a.second_id end) ->> ''email'' email) c');
select public.patch_function('public.agreement_tick(timestamptz)', 'and y.why is not null and a.status', 'and y.why is not null and c.email is not null and a.status');

-- "Send reminder" goes to the address of today, because that's how a wrong one is put right, and that's then who was asked.
select public.patch_function('public.quote_remind(uuid)', '  if c.email is null then', '  if c.email is null then select p.name, p.email into c.name, c.email from public.quote_person(q) p; end if;
  if c.email is null then');
select public.patch_function('public.quote_remind(uuid)', '  return c.email;', '  if q.status <> ''signed'' then update public.quotes set asked = public.asked_again(q.asked, case when q.half is null then ''first'' else ''second'' end, c.id) where id = q.id; end if;
  return c.email;');
select public.patch_function('public.agreement_remind(uuid)', '  if c.email is null then', '  if c.email is null then c.email := public.asked_of(a.asked, case when a.sign1 is null then ''first'' else ''second'' end, null) ->> ''email''; end if;
  if c.email is null then');
select public.patch_function('public.agreement_remind(uuid)', '  perform public.agreement_mail(', '  update public.agreements set asked = public.asked_again(a.asked, case when a.sign1 is null then ''first'' else ''second'' end, c.id) where id = a.id returning * into a;
  perform public.agreement_mail(');

-- ---- People who still have to sign ----

create function public.signer_kept() returns trigger language plpgsql security definer set search_path = '' as $$
declare what text;
begin
  -- Their whole client, or the whole agency, is going.
  if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) or old.company_id is not null and not exists (select 1 from public.companies c where c.id = old.company_id) then return old; end if;
  -- An expired one can stay as it is: who was asked is written on it.
  select x.what into what from (
    select 'quote ' || q.number what, q.sent_at from public.quotes q where q.workspace_id = old.workspace_id and q.status in ('sent', 'viewed') and (q.asked is null or q.expires_on >= public.agency_today(q.workspace_id)) and old.id in (q.contact_id, q.second_id)
    union all select 'the contract “' || a.name || '”', a.sent_at from public.agreements a where a.workspace_id = old.workspace_id and a.status in ('sent', 'viewed') and (a.asked is null or a.expires_on >= public.agency_today(a.workspace_id)) and old.id in (a.contact_id, a.second_id)) x order by x.sent_at desc limit 1;
  if what is not null then raise exception '% is asked to sign %, so they can''t be deleted. Please change the signatory first.', left(old.name, 100), left(what, 120); end if;
  return old;
end $$;
create trigger c_signs before delete on public.contacts for each row execute function public.signer_kept();

-- Another second person, while the first signature stays: nothing they signed changes. The old link closes, and the new person is
-- asked at once when it's their turn.
create function public.second_change(p_kind text, p_id uuid, p_contact uuid) returns text language plpgsql security definer set search_path = '' as $$
declare q public.quotes; a public.agreements; c public.contacts; turn boolean; link text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if p_kind = 'quote' then select * into q from public.quotes x where x.id = p_id for update;
  else select * into a from public.agreements x where x.id = p_id for update; end if;
  if coalesce(q.id, a.id) is null or not public.may_sell(coalesce(q.workspace_id, a.workspace_id)) then raise exception 'Document not found'; end if;
  if coalesce(q.status, a.status) not in ('sent', 'viewed') or not (coalesce(q.second_id, a.second_id) is not null or coalesce(q.asked, a.asked, '{}') ? 'second' or q.half is not null or a.sign1 is not null) then
    raise exception 'Only the second signatory of an open document can be changed'; end if;
  perform public.second_ok(coalesce(q.company_id, a.company_id), coalesce(q.contact_id, a.contact_id), p_contact);
  select * into c from public.contacts x where x.id = p_contact;
  if p_contact is not distinct from coalesce(q.second_id, a.second_id) then return c.name; end if;
  -- An email still on its way to the last one would take the new link to them.
  update public.emails e set state = 'skipped' where e.state = 'waiting' and e.data ->> 'second' = 'true' and (e.quote_id = q.id or e.agreement_id = a.id);
  if p_kind = 'quote' then
    turn := q.half is not null;
    update public.quotes set second_id = p_contact, token2 = link, viewed2_at = null, asked = public.asked_again(q.asked, 'second', p_contact) where id = q.id returning * into q;
    if turn then perform public.quote_mail(q, 'quote', 'second-' || gen_random_uuid(), true); end if;
  else
    turn := a.sign1 is not null;
    update public.agreements set second_id = p_contact, token2 = link, viewed2_at = null, asked = public.asked_again(a.asked, 'second', p_contact) where id = a.id returning * into a;
    if turn then perform public.agreement_mail(a, 'agreement', 'agreement-second-' || gen_random_uuid(), 'second'); end if;
  end if;
  return c.name;
end $$;

-- A contract someone has signed isn't deleted while the signature counts.
select public.patch_function('public.guard_agreement()', '    return old;', '    if old.sign1 is not null and exists (select 1 from public.companies c where c.id = old.company_id) then raise exception ''% has signed this contract, so it can''''t be deleted'', left(old.sign1 ->> ''name'', 100); end if;
    return old;');
create trigger z_log after delete on public.agreements for each row execute function public.log_change('contract', 'name,version');
create trigger z_log_off after update on public.agreements for each row when (old.withdrawn is distinct from new.withdrawn) execute function public.log_change('contract', 'status,version');
create trigger z_log_off after update on public.quotes for each row when (old.withdrawn is distinct from new.withdrawn) execute function public.log_change('quote', 'status,version');

-- ---- Room for files ----

create index files_sha on public.files (workspace_id, sha);
-- What counts towards an agency's room, in bytes as the files really are. 
create function public.files_used(p_ws uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select (select coalesce(sum(f.size::bigint), 0) from public.files f where f.workspace_id = p_ws) / 4 * 3 + (select coalesce(sum(x.size), 0) from public.task_files x where x.workspace_id = p_ws) + (select coalesce(sum(x.size), 0) from public.project_files x where x.workspace_id = p_ws);
$$;
create or replace function public.guard_file() returns trigger language plpgsql security definer set search_path = '' as $$
declare most bigint := 300000000; more bigint := length(new.data)::bigint / 4 * 3;
begin
  perform pg_advisory_xact_lock(hashtextextended('files:' || new.workspace_id::text, 0));
  if public.files_used(new.workspace_id) + more <= most then return new; end if;
  -- Before saying no, the ones nothing uses any more go. One that a template, a draft, or anything sent or signed uses never does.
  delete from public.files f where f.workspace_id = new.workspace_id and f.created_at < now() - interval '1 day'
    and not exists (select 1 from public.contracts c where c.file_id = f.id) and not exists (select 1 from public.agreements a where a.file_id = f.id)
    and not exists (select 1 from public.quotes q where q.workspace_id = f.workspace_id and (q.contract ->> 'file' = f.id::text or strpos(q.proposal::text, f.id::text) > 0))
    and not exists (select 1 from public.proposals p where p.workspace_id = f.workspace_id and strpos(p.slides::text, f.id::text) > 0);
  if public.files_used(new.workspace_id) + more > most then raise exception 'File storage is full (300 MB). Please delete contract templates and drafts you no longer use, or contact us.'; end if;
  return new;
end $$;
select public.patch_function('public.storage_used(uuid)', '(select sum(x.size) from public.files x where x.workspace_id = p_ws)', '(select sum(x.size::bigint) / 4 * 3 from public.files x where x.workspace_id = p_ws)');
-- How full an agency's storage is, in percent. 
create function public.files_full(p_ws uuid) returns int language sql stable security definer set search_path = '' as $$
  select case when public.is_member(p_ws) then (public.files_used(p_ws) / 3000000)::int end;
$$;

drop function public.patch_function(text, text, text);
revoke execute on function public.asked_of(jsonb, text, uuid), public.asked_now(uuid, uuid), public.asked_again(jsonb, text, uuid), public.quote_person(public.quotes), public.sealed(text, text), public.mark_whole(text), public.keep_signed(), public.contract_lost(), public.contract_found(),
  public.replaced(jsonb, int), public.kept_of(text, text), public.asked_mails(uuid, uuid), public.signed_file(text, text), public.signed_keep(text, text, text), public.signer_kept(), public.second_change(text, uuid, uuid), public.files_used(uuid), public.files_full(uuid) from public, anon, authenticated;
grant execute on function public.second_change(text, uuid, uuid), public.files_full(uuid) to authenticated;
grant execute on function public.signed_file(text, text), public.signed_keep(text, text, text) to service_role;
