-- Signing by two people, and documents without a quote (docs/logic.md, sections 20 and 25).

-- What one person fills in and draws on a document: checks it and gives back the words. `p_who` is whose fields they are.
create function public.fields_taken(p_fields jsonb, p_who text, p_given jsonb, p_mark text, p_initials text) returns jsonb language plpgsql immutable set search_path = '' as $$
declare f jsonb; v text; kept jsonb := '{}';
begin
  if p_mark is not null and not public.mark_ok(p_mark) or p_initials is not null and not public.mark_ok(p_initials) then raise exception 'Signature could not be read. Please sign again.'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_fields, '[]')) x where x ->> 'who' = p_who loop
    if f ->> 'kind' = 'signature' and p_mark is null then raise exception 'Signature required'; end if;
    if f ->> 'kind' = 'initials' and p_initials is null then raise exception 'Initials required'; end if;
    if f ->> 'kind' in ('title', 'text', 'checkbox') then
      v := btrim(left(coalesce(p_given ->> (f ->> 'id'), ''), 500));
      if f ->> 'kind' = 'checkbox' and v <> 'true' then v := ''; end if;
      if v = '' and (f ->> 'required')::boolean then raise exception 'Required contract field missing'; end if;
      if v <> '' then kept := kept || jsonb_build_object(f ->> 'id', v); end if;
    end if;
  end loop;
  return kept;
end $$;

-- Who signed, when and from where. The server passes both on.
create function public.signed_as(p_name text, p_email text, p_day date, p_statement text, p_fields jsonb) returns jsonb language plpgsql stable set search_path = '' as $$
declare head jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
begin
  if length(btrim(coalesce(p_name, ''))) not between 2 and 200 then raise exception 'Full name required'; end if;
  return jsonb_build_object('name', btrim(p_name), 'email', p_email, 'on', p_day, 'at', now(), 'statement', p_statement, 'fields', p_fields, 'ip', left(head ->> 'x-forwarded-for', 200), 'browser', left(head ->> 'user-agent', 400));
end $$;

-- The second person has the same fields as the first.
select public.patch_function('public.contract_fields_ok(jsonb)', $a$f ->> 'who' = 'client' and$a$, $b$f ->> 'who' in ('client', 'second') and$b$);

-- A quote two people sign -------------------------------------------------------------------------------------------------
-- One after the other, each with a link of their own. The first picks the extras and pays, once both have signed.

alter table public.quotes
  add column second_id uuid,
  add column token2 text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- What the first one signed, while the second hasn't: {lines, terms, values, marks, consent, signature}. Nothing in it changes any more.
  add column half jsonb,
  add column signature2 jsonb,
  add column marks2 jsonb,
  add constraint quotes_second_fkey foreign key (workspace_id, second_id) references public.contacts (workspace_id, id) on delete set null (second_id),
  add constraint quotes_half_ok check (half is null or status in ('sent', 'viewed'));
grant insert (second_id), update (second_id) on public.quotes to authenticated;
select public.patch_function('public.guard_quote()', $a$was := to_jsonb(old) - 'contract_id' - 'contact_id'$a$, $b$was := to_jsonb(old) - 'contract_id' - 'second_id' - 'contact_id'$b$);
select public.patch_function('public.guard_quote()', $a$now_ := to_jsonb(new) - 'contract_id' - 'contact_id'$a$, $b$now_ := to_jsonb(new) - 'contract_id' - 'second_id' - 'contact_id'$b$);

-- The second person has to be someone else at the client, with an address.
create function public.second_ok(p_company uuid, p_first uuid, p_second uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_second = p_first then raise exception 'Second signatory must be another person'; end if;
  if not exists (select 1 from public.contacts c where c.id = p_second and c.company_id = p_company and c.email is not null) then raise exception 'Second signatory with an email address required'; end if;
end $$;
-- On a PDF, everyone who signs needs a place to sign.
create function public.places_ok(p_file uuid, p_fields jsonb, p_two boolean) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_file is null then return; end if;
  if not exists (select 1 from jsonb_array_elements(p_fields) f where f ->> 'kind' = 'signature' and f ->> 'who' = 'client') then raise exception 'Client signature field required on the contract'; end if;
  if p_two and not exists (select 1 from jsonb_array_elements(p_fields) f where f ->> 'kind' = 'signature' and f ->> 'who' = 'second') then raise exception 'Second signature field required on the contract'; end if;
  if not p_two and exists (select 1 from jsonb_array_elements(p_fields) f where f ->> 'who' = 'second') then raise exception 'Second signatory required for this contract'; end if;
end $$;

select public.patch_function('public.quote_send(uuid)', $a$then raise exception 'Signatory with an email address required'; end if;$a$,
  $b$then raise exception 'Signatory with an email address required'; end if;
  if q.second_id is not null then perform public.second_ok(q.company_id, q.contact_id, q.second_id); end if;$b$);
select public.patch_function('public.quote_send(uuid)', $a$if k.file_id is not null and not exists (select 1 from jsonb_array_elements(k.fields) f where f ->> 'kind' = 'signature' and f ->> 'who' = 'client') then raise exception 'Client signature field required on the contract'; end if;$a$,
  $b$perform public.places_ok(k.file_id, k.fields, q.second_id is not null);$b$);
select public.patch_function('public.quote_reopen(uuid)', $a$set status = 'draft',$a$, $b$set status = 'draft', half = null,$b$);

create or replace function public.quote_to_answer(p_token text, p_version int) returns public.quotes language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes x where x.token = p_token or (x.token2 = p_token and (x.second_id is not null or x.half is not null or x.signature2 is not null)) for update;
  if q.id is null then raise exception 'Invalid link'; end if;
  if public.is_member(q.workspace_id) then raise exception 'Only the client can respond to this quote'; end if;
  if q.status = 'signed' then raise exception 'This quote is already signed'; end if;
  if q.status not in ('sent', 'viewed') or q.version <> p_version then raise exception 'This quote has changed. Please review the new version.'; end if;
  if q.expires_on < public.agency_today(q.workspace_id) then raise exception 'This quote has expired'; end if;
  if q.token = p_token and q.half is not null then raise exception 'This quote is already signed'; end if;
  if q.token2 = p_token and q.half is null then raise exception 'This quote has changed. Please review the new version.'; end if;
  return q;
end $$;
select public.patch_function('public.quote_decline(text, int, text)', $a$set status = 'declined',$a$, $b$set status = 'declined', half = null,$b$);

create function public.half_key(q public.quotes) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(q.version || '|' || coalesce(q.contract - 'signer', '{}')::text || '|' || q.half::text, 'UTF8')), 'hex');
$$;

-- An email that can't be listed must never undo a signature.
create function public.quote_mail(q public.quotes, p_kind text, p_once text, p_second boolean) returns void language plpgsql security definer set search_path = '' as $$
declare c public.contacts; s jsonb := case when p_second then q.signature2 else q.signature end;
begin
  select * into c from public.contacts x where x.id = case when p_second then q.second_id else q.contact_id end;
  perform public.mail_put(q.workspace_id, p_kind, p_once || ':' || q.id || ':' || q.version, coalesce(c.email, s ->> 'email'), coalesce(c.name, s ->> 'name'), public.mail_teammate(q.workspace_id, q.created_by), q.company_id, q.id, null,
    jsonb_build_object('version', q.version) || case when p_second then '{"second": true}' else '{}' end::jsonb);
exception when others then
  raise warning 'Email % for quote % not listed: %', p_kind, q.id, sqlerrm;
end $$;

create or replace function public.quote_sign(p_token text, p_version int, p_name text, p_picked text[], p_consent text default null, p_key text default null, p_mark text default null, p_initials text default null, p_fields jsonb default '{}') returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; t jsonb; head jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb; chosen jsonb; vals jsonb; sig jsonb; marks_ jsonb; h jsonb; today date;
begin
  q := public.quote_to_answer(p_token, p_version);
  today := public.agency_today(q.workspace_id);
  marks_ := case when p_mark is not null then jsonb_build_object('mark', p_mark, 'initials', p_initials) end;
  if p_token = q.token2 then
    -- They sign what the first one signed, to the letter.
    h := q.half;
    if p_key is distinct from public.half_key(q) then raise exception 'The contract has changed. Please review it again.'; end if;
    sig := public.signed_as(p_name, (select c.email from public.contacts c where c.id = q.second_id), today, public.quote_agree(), public.fields_taken(q.contract -> 'fields', 'second', p_fields, p_mark, p_initials));
    update public.quotes set status = 'signed', signed_at = now(), half = null, lines = h -> 'lines', terms = h ->> 'terms', marks = nullif(h -> 'marks', 'null'), signature = h -> 'signature', signature2 = sig, marks2 = marks_,
      pay_by = greatest(q.expires_on, today + 14) where id = q.id returning * into q;
    t := public.pay_terms(q, q.lines, false);
    perform public.quote_mail(q, 'quote_copy', 'copy', true);
    -- A saved card and nothing due: what the first one agreed to still holds, or they confirm the new terms on the payment page.
    if t ->> 'mode' = 'none' and h ->> 'consent' = t ->> 'statement' then perform public.pay_finish(q, public.pay_attempt(q, t, false, h -> 'signature' ->> 'ip', h -> 'signature' ->> 'browser'), '{}');
    else perform public.quote_mail(q, 'quote_ready', 'ready', false); end if;
    return;
  end if;
  chosen := public.quote_chosen(q, p_picked);
  t := public.pay_terms(q, chosen, false);
  if t ->> 'mode' = 'none' and p_consent is distinct from t ->> 'statement' then raise exception 'The payment terms have changed. Please review them again.'; end if;
  vals := public.contract_values(q, chosen);
  -- They sign the words they saw: the same contract with the same sums and day in it.
  if (q.contract is not null or btrim(q.terms) <> '') and p_key is distinct from public.contract_key(q, vals) then raise exception 'The contract has changed. Please review it again.'; end if;
  sig := public.signed_as(p_name, (select c.email from public.contacts c where c.id = q.contact_id), today, public.quote_agree(), public.fields_taken(q.contract -> 'fields', 'client', p_fields, p_mark, p_initials))
    || jsonb_build_object('version', q.version, 'totals', public.quote_totals(chosen, q.tax_bp), 'client', (select c.name from public.companies c where c.id = q.company_id),
      'values', vals, 'contract', coalesce(q.contract ->> 'name', case when btrim(q.terms) <> '' then 'Service agreement' end), 'sha', q.contract ->> 'sha');
  if q.second_id is not null then
    -- The second one gets at least a week.
    update public.quotes set status = 'viewed', viewed_at = coalesce(q.viewed_at, now()), expires_on = greatest(q.expires_on, today + 7),
      half = jsonb_build_object('lines', chosen, 'terms', public.fill_words(q.terms, vals), 'values', vals, 'marks', marks_, 'consent', case when t ->> 'mode' = 'none' then p_consent end, 'signature', sig) where id = q.id returning * into q;
    perform public.quote_mail(q, 'quote', 'second', true);
    return;
  end if;
  update public.quotes set status = 'signed', signed_at = now(), lines = chosen, terms = public.fill_words(q.terms, vals), marks = marks_, pay_by = greatest(q.expires_on, today + 14), viewed_at = coalesce(q.viewed_at, now()), signature = sig where id = q.id returning * into q;
  -- A saved card and nothing due: signing is the last step.
  if t ->> 'mode' = 'none' then perform public.pay_finish(q, public.pay_attempt(q, t, false, head ->> 'x-forwarded-for', head ->> 'user-agent'), '{}'); end if;
end $$;

create or replace function public.contract_preview(p_token text, p_picked text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.quotes; v jsonb;
begin
  select * into q from public.quotes x where p_token in (x.token, x.token2) and x.status in ('sent', 'viewed') and x.expires_on >= public.agency_today(x.workspace_id);
  if q.id is null or (q.half is null) = (p_token = q.token2) then return null; end if;
  if q.half is not null then return jsonb_build_object('values', q.half -> 'values', 'terms', q.half ->> 'terms', 'key', public.half_key(q)); end if;
  v := public.contract_values(q, public.quote_chosen(q, p_picked));
  return jsonb_build_object('values', v, 'terms', public.fill_words(q.terms, v), 'key', public.contract_key(q, v));
end $$;

create or replace function public.quote_open(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.quotes; w public.workspaces; today date; two boolean; h jsonb; sig jsonb; vals jsonb;
begin
  select * into q from public.quotes x where x.token = p_token or (x.token2 = p_token and (x.second_id is not null or x.half is not null or x.signature2 is not null));
  if q.id is null then return null; end if;
  two := p_token = q.token2;
  select * into w from public.workspaces x where x.id = q.workspace_id;
  today := public.agency_today(q.workspace_id);
  if q.status = 'draft' then return jsonb_build_object('state', 'updating', 'agency', w.name, 'logo', w.logo); end if;
  if q.status = 'declined' then return jsonb_build_object('state', 'declined', 'agency', w.name, 'logo', w.logo); end if;
  if q.status <> 'signed' and q.expires_on < today then return jsonb_build_object('state', 'expired', 'agency', w.name, 'logo', w.logo, 'expires_on', q.expires_on); end if;
  h := q.half;
  -- Their turn comes after the first signature.
  if two and h is null and q.status <> 'signed' then return jsonb_build_object('state', 'waiting', 'agency', w.name, 'logo', w.logo); end if;
  sig := coalesce(q.signature, h -> 'signature');
  vals := case when sig is null then public.contract_values(q, q.lines) else coalesce(sig -> 'values', '{}') end;
  return jsonb_build_object('state', case when q.status = 'signed' then 'signed' else 'open' end, 'agency', w.name, 'logo', w.logo, 'mine', public.is_member(q.workspace_id), 'today', today,
    'client', (select c.name from public.companies c where c.id = q.company_id), 'person', (select c.name from public.contacts c where c.id = case when two then q.second_id else q.contact_id end),
    'number', q.number, 'version', q.version, 'title', q.title, 'intro', q.intro, 'lines', coalesce(h -> 'lines', q.lines), 'tax_bp', q.tax_bp, 'starts', q.starts, 'min_months', q.min_months,
    'expires_on', q.expires_on, 'currency', q.currency, 'terms', case when q.status = 'signed' then q.terms when h is not null then h ->> 'terms' else public.fill_words(q.terms, vals) end,
    'proposal', q.proposal, 'sent_on', (q.sent_at at time zone w.timezone)::date,
    'contract', case when q.contract is not null then q.contract || jsonb_build_object('values', vals, 'filled', coalesce(sig -> 'fields', '{}') || coalesce(q.signature2 -> 'fields', '{}'))
      when btrim(q.terms) <> '' then jsonb_build_object('name', 'Service agreement', 'values', '{}'::jsonb, 'filled', '{}'::jsonb) end,
    'mark', coalesce(q.marks, h -> 'marks') ->> 'mark', 'initials', coalesce(q.marks, h -> 'marks') ->> 'initials', 'agree', coalesce(sig ->> 'statement', public.quote_agree()), 'signed_by', sig ->> 'name', 'signed_on', sig ->> 'on',
    -- Who's looking, whose signature is missing, and the second person.
    'as', case when two then 'second' else 'first' end, 'turn', case when q.status = 'signed' then null when h is null then 'first' else 'second' end,
    'second', case when q.second_id is not null or h is not null or q.signature2 is not null then jsonb_build_object('person', (select c.name from public.contacts c where c.id = q.second_id), 'name', q.signature2 ->> 'name', 'on', q.signature2 ->> 'on', 'mark', q.marks2 ->> 'mark', 'initials', q.marks2 ->> 'initials') end,
    -- The first one pays, so only they see how.
    'pay', case when not two and q.status = 'signed' and q.paid_at is null then public.pay_terms(q, q.lines, false) || public.pay_state(q) end,
    'receipt', case when not two and q.paid_at is not null then public.pay_receipt(q) end);
end $$;

select public.patch_function('public.contract_file(text)', $a$where q.token = p_token and$a$, $b$where p_token in (q.token, q.token2) and$b$);
select public.patch_function('public.quote_record(text)', $a$'signature', q.signature,$a$, $b$'signature', q.signature, 'signature2', q.signature2,$b$);
select public.patch_function('public.quote_record(text)', $a$where q.token = p_token and$a$, $b$where p_token in (q.token, q.token2) and$b$);

-- Documents to sign without a quote ----------------------------------------------------------------------------------------
-- A copy of a template, or the agency's own PDF, that one or two people at the client sign.

create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null,
  contact_id uuid,
  second_id uuid,
  name text not null check (length(btrim(name)) between 1 and 200),
  body text not null default '' check (length(body) <= 50000),
  file_id uuid,
  pages jsonb not null default '[]' check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) <= 100),
  fields jsonb not null default '[]' check (public.contract_fields_ok(fields)),
  status text not null default 'draft' check (status in ('draft', 'sent', 'viewed', 'declined', 'signed')),
  version int not null default 1,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  token2 text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  expires_on date check (expires_on is not null or status = 'draft'),
  -- The agency's own signature on it, and the PDF's fingerprint, from the day it was sent.
  sent jsonb,
  -- {name, email, on, at, statement, fields, ip, browser, mark, initials, values}
  sign1 jsonb,
  sign2 jsonb,
  sent_at timestamptz,
  viewed_at timestamptz,
  signed_at timestamptz,
  declined_at timestamptz,
  decline_reason text check (length(decline_reason) <= 1000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'signed') = (signed_at is not null)),
  check (status <> 'signed' or sign1 is not null),
  constraint agreements_company_fkey foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade,
  constraint agreements_contact_fkey foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id),
  constraint agreements_second_fkey foreign key (workspace_id, second_id) references public.contacts (workspace_id, id) on delete set null (second_id),
  constraint agreements_file_fkey foreign key (workspace_id, file_id) references public.files (workspace_id, id)
);
create index agreements_recent on public.agreements (workspace_id, created_at desc);
create index agreements_company on public.agreements (workspace_id, company_id);

create function public.guard_agreement() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'signed' and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then raise exception 'A signed contract can''t be deleted'; end if;
    return old;
  end if;
  if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
  if old.status = 'signed' then
    if to_jsonb(old) - 'contact_id' - 'second_id' - 'created_by' <> to_jsonb(new) - 'contact_id' - 'second_id' - 'created_by' then raise exception 'A signed contract can''t be changed'; end if;
    return new;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard before update or delete on public.agreements for each row execute function public.guard_agreement();

alter table public.agreements enable row level security;
create policy "members read" on public.agreements for select to authenticated using (public.is_member(workspace_id));
create policy "members add" on public.agreements for insert to authenticated with check (public.is_member(workspace_id));
create policy "members edit drafts" on public.agreements for update to authenticated using (public.is_member(workspace_id) and status = 'draft') with check (public.is_member(workspace_id) and status = 'draft');
create policy "members delete unsigned" on public.agreements for delete to authenticated using (public.is_member(workspace_id) and status <> 'signed');
grant select, delete on public.agreements to authenticated;
grant insert (workspace_id, company_id, contact_id, second_id, name, body, file_id, pages, fields, expires_on), update (contact_id, second_id, name, body, fields, expires_on) on public.agreements to authenticated;
grant all on public.agreements to service_role;
select public.patch_function('public.guard_file()', $a$and not exists (select 1 from public.contracts c where c.file_id = f.id)$a$, $b$and not exists (select 1 from public.contracts c where c.file_id = f.id) and not exists (select 1 from public.agreements a where a.file_id = f.id)$b$);

alter table public.emails add column agreement_id uuid references public.agreements (id) on delete cascade, drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in ('quote', 'quote_reminder', 'quote_unpaid', 'quote_paid', 'quote_failed', 'quote_copy', 'quote_ready', 'receipt', 'processing', 'card_failed', 'price_change', 'price_lower', 'amount_notice',
  'agreement', 'agreement_reminder', 'agreement_copy', 'team_agreement', 'team_refused',
  'invoice', 'invoice_reminder', 'invoice_failed', 'team_invoice', 'team_invoice_failed',
  'meeting_booked', 'meeting_moved', 'meeting_cancelled', 'meeting_reminder', 'invite',
  'team_paid', 'team_declined', 'team_card', 'team_failed', 'team_dispute', 'team_booked', 'team_moved', 'team_cancelled', 'account_confirm', 'account_password',
  'form_request', 'form_reminder', 'form_thanks', 'team_form'));
create index emails_agreement on public.emails (agreement_id, created_at) where agreement_id is not null;
grant select (agreement_id) on public.emails to authenticated;

create function public.agreement_agree() returns text language sql immutable set search_path = '' as $$
  select 'I agree to this document. My typed name is my electronic signature.';
$$;
-- Without a quote there are four things to fill in. They stay as they were at the first signature.
create function public.agreement_values(a public.agreements) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(a.sign1 -> 'values', jsonb_build_object('client', (select c.name from public.companies c where c.id = a.company_id), 'signatory', coalesce((select c.name from public.contacts c where c.id = a.contact_id), ''),
    'agency', (select w.name from public.workspaces w where w.id = a.workspace_id), 'date', to_char(public.agency_today(a.workspace_id), 'FMMonth FMDD, YYYY')));
$$;
create function public.agreement_key(a public.agreements) returns text language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(a.version || '|' || a.name || '|' || a.body || '|' || coalesce(a.sent - 'signer', '{}')::text || '|' || a.fields::text || '|' || public.agreement_values(a)::text || '|' || coalesce(a.sign1::text, ''), 'UTF8')), 'hex');
$$;

create function public.agreement_mail(a public.agreements, p_kind text, p_once text, p_who text, p_data jsonb default '{}', p_at timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare c public.contacts; s jsonb := case when p_who = 'second' then a.sign2 else a.sign1 end; mate text := public.mail_teammate(a.workspace_id, a.created_by); once_ text := p_once || ':' || a.id || ':' || a.version;
begin
  select * into c from public.contacts x where x.id = case when p_who = 'second' then a.second_id else a.contact_id end;
  perform public.mail_put(a.workspace_id, p_kind, once_, case when p_who = 'team' then mate else coalesce(c.email, s ->> 'email') end, case when p_who <> 'team' then coalesce(c.name, s ->> 'name') end,
    case when p_who = 'team' then c.email else mate end, a.company_id, null, null, jsonb_build_object('version', a.version) || case when p_who = 'second' then '{"second": true}' else '{}' end::jsonb || p_data, p_at);
  update public.emails set agreement_id = a.id where once = once_ and agreement_id is null;
exception when others then
  raise warning 'Email % for contract % not listed: %', p_kind, a.id, sqlerrm;
end $$;

-- The team's side.
create function public.agreement_send(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a public.agreements; w public.workspaces; today date;
begin
  select * into a from public.agreements x where x.id = p_id for update;
  if a.id is null or not public.is_member(a.workspace_id) then raise exception 'Contract not found'; end if;
  if a.status <> 'draft' then raise exception 'This contract has already been sent'; end if;
  today := public.agency_today(a.workspace_id);
  if not exists (select 1 from public.contacts c where c.id = a.contact_id and c.company_id = a.company_id and c.email is not null) then raise exception 'Signatory with an email address required'; end if;
  if a.second_id is not null then perform public.second_ok(a.company_id, a.contact_id, a.second_id); end if;
  if a.expires_on < today then raise exception 'Expiry date in the past'; end if;
  if a.file_id is null and btrim(a.body) = '' then raise exception 'Contract text required'; end if;
  perform public.places_ok(a.file_id, a.fields, a.second_id is not null);
  if exists (select 1 from jsonb_array_elements(a.fields) f where f ->> 'who' = 'quote') or public.fill_words(a.body, public.agreement_values(a)) ~ '\{\{[^{}]*\}\}' then raise exception 'Quote field in a contract without a quote'; end if;
  select * into w from public.workspaces x where x.id = a.workspace_id;
  if exists (select 1 from jsonb_array_elements(a.fields) f where f ->> 'who' = 'agency') and (w.signer is null or w.signer ->> 'mark' is null) then raise exception 'Agency signature required for this contract'; end if;
  update public.agreements set status = 'sent', sent_at = now(), viewed_at = null, declined_at = null, decline_reason = null, expires_on = coalesce(a.expires_on, today + 30),
    sent = jsonb_strip_nulls(jsonb_build_object('sha', (select f.sha from public.files f where f.id = a.file_id), 'signer', case when w.signer is not null then w.signer || jsonb_build_object('on', today) end)) where id = a.id returning * into a;
  perform public.agreement_mail(a, 'agreement', 'agreement', 'first');
end $$;

create function public.agreement_reopen(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a public.agreements;
begin
  select * into a from public.agreements x where x.id = p_id for update;
  if a.id is null or not public.is_member(a.workspace_id) then raise exception 'Contract not found'; end if;
  if a.status = 'signed' then raise exception 'A signed contract can''t be changed'; end if;
  if a.status = 'draft' then return; end if;
  update public.agreements set status = 'draft', version = a.version + 1, sign1 = null, sent = null, expires_on = greatest(a.expires_on, public.agency_today(a.workspace_id) + 14) where id = a.id;
end $$;

create function public.agreement_extend(p_id uuid) returns date language plpgsql security definer set search_path = '' as $$
declare a public.agreements;
begin
  select * into a from public.agreements x where x.id = p_id for update;
  if a.id is null or not public.is_member(a.workspace_id) then raise exception 'Contract not found'; end if;
  if a.status not in ('sent', 'viewed') then raise exception 'Only an open contract can be extended'; end if;
  update public.agreements set expires_on = greatest(a.expires_on, public.agency_today(a.workspace_id)) + 14 where id = a.id returning * into a;
  return a.expires_on;
end $$;

create function public.agreement_remind(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare a public.agreements; c public.contacts;
begin
  select * into a from public.agreements x where x.id = p_id for update;
  if a.id is null or not public.is_member(a.workspace_id) then raise exception 'Contract not found'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  if a.status not in ('sent', 'viewed') or a.expires_on < public.agency_today(a.workspace_id) then raise exception 'Only an open contract can be sent again'; end if;
  select * into c from public.contacts x where x.id = case when a.sign1 is null then a.contact_id else a.second_id end;
  if c.email is null then raise exception 'Signatory with an email address required'; end if;
  if exists (select 1 from public.emails e where e.agreement_id = a.id and e.to_email = c.email and e.state in ('waiting', 'sent') and e.created_at > now() - interval '1 hour') then raise exception 'Already emailed within the last hour'; end if;
  perform public.agreement_mail(a, 'agreement_reminder', 'agreement-manual:' || gen_random_uuid(), case when a.sign1 is null then 'first' else 'second' end, '{"why": "manual"}');
  return c.email;
end $$;

-- The client's side.
create function public.agreement_by(p_token text) returns public.agreements language sql stable security definer set search_path = '' as $$
  select a from public.agreements a where a.token = p_token or (a.token2 = p_token and (a.second_id is not null or a.sign2 is not null));
$$;

create function public.agreement_open(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.agreements := public.agreement_by(p_token); w public.workspaces; two boolean; vals jsonb;
begin
  if a.id is null then return null; end if;
  two := p_token = a.token2;
  select * into w from public.workspaces x where x.id = a.workspace_id;
  if a.status in ('draft', 'declined') or (a.status <> 'signed' and a.expires_on < public.agency_today(a.workspace_id)) or (two and a.sign1 is null) then
    return jsonb_build_object('state', case a.status when 'draft' then 'updating' when 'declined' then 'declined' else case when a.expires_on < public.agency_today(a.workspace_id) then 'expired' else 'waiting' end end, 'agency', w.name, 'logo', w.logo);
  end if;
  vals := public.agreement_values(a);
  return jsonb_build_object('state', case when a.status = 'signed' then 'signed' else 'open' end, 'agency', w.name, 'logo', w.logo, 'mine', public.is_member(a.workspace_id), 'client', vals ->> 'client', 'name', a.name, 'version', a.version,
    'expires_on', a.expires_on, 'terms', public.fill_words(a.body, vals), 'key', public.agreement_key(a), 'agree', public.agreement_agree(),
    'contract', jsonb_build_object('name', a.name, 'values', vals, 'filled', coalesce(a.sign1 -> 'fields', '{}') || coalesce(a.sign2 -> 'fields', '{}')) || coalesce(a.sent, '{}') || case when a.file_id is null then '{}' else jsonb_build_object('file', a.file_id, 'pages', a.pages, 'fields', a.fields) end,
    'as', case when two then 'second' else 'first' end, 'turn', case when a.status = 'signed' then null when a.sign1 is null then 'first' else 'second' end,
    'person', (select c.name from public.contacts c where c.id = case when two then a.second_id else a.contact_id end),
    'signed_by', a.sign1 ->> 'name', 'signed_on', a.sign1 ->> 'on', 'mark', a.sign1 ->> 'mark', 'initials', a.sign1 ->> 'initials',
    'second', case when a.second_id is not null or a.sign2 is not null then jsonb_build_object('person', (select c.name from public.contacts c where c.id = a.second_id), 'name', a.sign2 ->> 'name', 'on', a.sign2 ->> 'on', 'mark', a.sign2 ->> 'mark', 'initials', a.sign2 ->> 'initials') end);
end $$;

create function public.agreement_seen(p_token text) returns void language sql security definer set search_path = '' as $$
  update public.agreements a set status = 'viewed', viewed_at = now() where a.token = p_token and a.status = 'sent' and not public.is_member(a.workspace_id);
$$;

create function public.agreement_to_answer(p_token text, p_version int) returns public.agreements language plpgsql security definer set search_path = '' as $$
declare a public.agreements;
begin
  select * into a from public.agreements x where x.id = (public.agreement_by(p_token)).id for update;
  if a.id is null then raise exception 'Invalid link'; end if;
  if public.is_member(a.workspace_id) then raise exception 'Only the client can respond to this contract'; end if;
  if a.status = 'signed' or (p_token = a.token and a.sign1 is not null) then raise exception 'This contract is already signed'; end if;
  if a.status not in ('sent', 'viewed') or a.version <> p_version or (p_token = a.token2 and a.sign1 is null) then raise exception 'This contract has changed. Please review the new version.'; end if;
  if a.expires_on < public.agency_today(a.workspace_id) then raise exception 'This contract has expired'; end if;
  return a;
end $$;

create function public.agreement_sign(p_token text, p_version int, p_name text, p_key text, p_mark text default null, p_initials text default null, p_fields jsonb default '{}') returns void language plpgsql security definer set search_path = '' as $$
declare a public.agreements; two boolean; today date; sig jsonb;
begin
  a := public.agreement_to_answer(p_token, p_version);
  two := p_token = a.token2;
  today := public.agency_today(a.workspace_id);
  if p_key is distinct from public.agreement_key(a) then raise exception 'The contract has changed. Please review it again.'; end if;
  if p_mark is null then raise exception 'Signature required'; end if;
  sig := public.signed_as(p_name, (select c.email from public.contacts c where c.id = case when two then a.second_id else a.contact_id end), today, public.agreement_agree(), public.fields_taken(a.fields, case when two then 'second' else 'client' end, p_fields, p_mark, p_initials))
    || jsonb_build_object('mark', p_mark, 'initials', p_initials);
  if two then
    update public.agreements set sign2 = sig, status = 'signed', signed_at = now() where id = a.id returning * into a;
  else
    sig := sig || jsonb_build_object('values', public.agreement_values(a));
    if a.second_id is not null then
      update public.agreements set sign1 = sig, status = 'viewed', viewed_at = coalesce(a.viewed_at, now()), expires_on = greatest(a.expires_on, today + 7) where id = a.id returning * into a;
      perform public.agreement_mail(a, 'agreement', 'agreement-second', 'second');
      return;
    end if;
    update public.agreements set sign1 = sig, status = 'signed', signed_at = now(), viewed_at = coalesce(a.viewed_at, now()) where id = a.id returning * into a;
  end if;
  perform public.agreement_mail(a, 'agreement_copy', 'agreement-copy', 'first');
  if two then perform public.agreement_mail(a, 'agreement_copy', 'agreement-copy2', 'second'); end if;
  perform public.agreement_mail(a, 'team_agreement', 'team-agreement', 'team');
end $$;

create function public.agreement_decline(p_token text, p_version int, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare a public.agreements; who text;
begin
  a := public.agreement_to_answer(p_token, p_version);
  who := (select c.name from public.contacts c where c.id = case when p_token = a.token2 then a.second_id else a.contact_id end);
  update public.agreements set status = 'declined', declined_at = now(), viewed_at = coalesce(a.viewed_at, now()), sign1 = null, decline_reason = nullif(left(btrim(p_reason), 1000), '') where id = a.id returning * into a;
  perform public.agreement_mail(a, 'team_refused', 'team-refused', 'team', jsonb_build_object('reason', a.decline_reason, 'by', who));
end $$;

create function public.agreement_file(p_token text) returns text language sql stable security definer set search_path = '' as $$
  select f.data from public.agreement_by(p_token) a join public.files f on f.id = a.file_id where a.status = 'signed' or (a.status in ('sent', 'viewed') and a.expires_on >= public.agency_today(a.workspace_id) and (p_token = a.token or a.sign1 is not null));
$$;
create function public.agreement_record(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('signature', a.sign1 - 'mark' - 'initials', 'signature2', a.sign2 - 'mark' - 'initials', 'sha', a.sent ->> 'sha', 'sent_at', a.sent_at, 'viewed_at', a.viewed_at, 'signed_at', a.signed_at, 'timezone', w.timezone, 'ref', a.id)
    from public.agreement_by(p_token) a join public.workspaces w on w.id = a.workspace_id where a.status = 'signed';
$$;

-- Emails: whoever's turn it is ---------------------------------------------------------------------------------------------

select public.patch_function('public.mail_next()', $a$'token', q.token) from public.quotes q$a$, $b$'token', case when e.data ->> 'second' = 'true' then q.token2 else q.token end) from public.quotes q$b$);
select public.patch_function('public.mail_next()', $a$'company', e.company_id,$a$,
  $b$'company', e.company_id, 'agreement', (select jsonb_build_object('id', a.id, 'name', a.name, 'version', a.version, 'token', case when e.data ->> 'second' = 'true' then a.token2 else a.token end) from public.agreements a where a.id = e.agreement_id),$b$);

select public.patch_function('public.mail_tick(timestamptz)', $a$join public.contacts c on c.id = q.contact_id
      cross join$a$, $b$join public.contacts c on c.id = case when q.half is null then q.contact_id else q.second_id end
      cross join$b$);
select public.patch_function('public.mail_tick(timestamptz)', $a$jsonb_build_object('version', q.version, 'why', split_part(y.why, ':', 1)), p_now)$a$,
  $b$jsonb_build_object('version', q.version, 'why', split_part(y.why, ':', 1)) || case when q.half is null then '{}' else '{"second": true}' end::jsonb, p_now)$b$);
select public.patch_function('public.mail_tick(timestamptz)', $a$when q.status = 'viewed' and q.viewed_at <= p_now - interval '3 days' then 'unsigned'$a$,
  $b$when q.half is not null then case when (q.half -> 'signature' ->> 'at')::timestamptz <= p_now - interval '3 days' then 'second' end
        when q.status = 'viewed' and q.viewed_at <= p_now - interval '3 days' then 'unsigned'$b$);
select public.patch_function('public.mail_tick(timestamptz)', $a$where e.quote_id = q.id and e.kind = 'quote_reminder' and$a$, $b$where e.quote_id = q.id and e.to_email = c.email and e.kind = 'quote_reminder' and$b$);
select public.patch_function('public.quote_remind(uuid)', $a$where x.id = q.contact_id$a$, $b$where x.id = case when q.half is null then q.contact_id else q.second_id end$b$);
select public.patch_function('public.quote_remind(uuid)', $a$jsonb_build_object('version', q.version, 'why', 'manual')$a$, $b$jsonb_build_object('version', q.version, 'why', 'manual') || case when q.half is null then '{}' else '{"second": true}' end::jsonb$b$);

-- The same rules as for a quote: in the agency's working hours, three at most, and never two in a day.
create function public.agreement_tick(p_now timestamptz default now()) returns void language sql security definer set search_path = '' as $$
  select public.agreement_mail(a, 'agreement_reminder', 'agreement-remind:' || y.why, case when a.sign1 is null then 'first' else 'second' end, jsonb_build_object('why', split_part(y.why, ':', 1)), p_now)
    from public.agreements a join public.workspaces w on w.id = a.workspace_id join public.contacts c on c.id = case when a.sign1 is null then a.contact_id else a.second_id end
      cross join lateral (select p_now at time zone w.timezone t) l
      cross join lateral (select case
        when a.expires_on = l.t::date + 1 and a.sent_at < p_now - interval '1 day' then 'expiring:' || a.expires_on
        when a.sign1 is not null then case when (a.sign1 ->> 'at')::timestamptz <= p_now - interval '3 days' then 'second' end
        when a.status = 'viewed' and a.viewed_at <= p_now - interval '3 days' then 'unsigned'
        when a.status = 'sent' and a.sent_at <= p_now - interval '3 days' then 'unopened' end why) y
    where (select x.is_on from public.mail_power x) and w.reminders and y.why is not null and a.status in ('sent', 'viewed') and a.expires_on >= l.t::date and l.t::time between '09:00' and '17:59'
      and not exists (select 1 from public.emails e where e.agreement_id = a.id and e.kind in ('agreement', 'agreement_reminder') and e.created_at > p_now - interval '20 hours')
      and coalesce((select e.state from public.emails e where e.workspace_id = a.workspace_id and e.to_email = c.email order by e.created_at desc limit 1), '') not in ('bounced', 'spam');
$$;

-- The look of the pages, and Home --------------------------------------------------------------------------------------------

select public.patch_function('public.brand_of(text, text)', $a$from public.quotes q where q.token = p_key)$a$, $b$from public.quotes q where p_key in (q.token, q.token2))
      when 'agreement' then (select a.workspace_id from public.agreements a where p_key in (a.token, a.token2))$b$);

select public.patch_function('public.home_needs(uuid, date)', $a$'card', m.needs_card) from mine m) x;$a$, $b$'card', m.needs_card) from mine m
    union all
    select 5, 1000 + row_number() over (order by a.sent_at), jsonb_build_object('kind', y.kind, 'company', a.company_id, 'name', c.name, 'agreement', a.id, 'title', a.name, 'token', case when a.sign1 is null then a.token else a.token2 end,
        'note', a.decline_reason, 'viewed', a.viewed_at is not null, 'day', case y.kind when 'declined' then a.declined_at when 'expired' then a.expires_on::timestamptz else coalesce(a.viewed_at, a.sent_at) end)
      from public.agreements a join public.companies c on c.id = a.company_id
        cross join lateral (select case when a.status = 'declined' then case when a.declined_at > now() - interval '30 days' then 'declined' end when a.status not in ('sent', 'viewed') then null
          when a.expires_on < p_today then case when a.expires_on >= p_today - 30 then 'expired' end
          when coalesce((a.sign1 ->> 'at')::timestamptz, a.viewed_at) < now() - interval '2 days' or (a.viewed_at is null and a.sent_at < now() - interval '3 days') or (a.expires_on <= p_today + 3 and a.sent_at < now() - interval '1 day') then 'waiting' end kind) y
      where a.workspace_id = p_ws and y.kind is not null) x;$b$);

drop function public.patch_function(regprocedure, text, text);

-- Who may call what. Nothing here is open to everyone by itself.
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'agreement\_%' or p.proname in ('guard_agreement', 'fields_taken', 'signed_as', 'second_ok', 'places_ok', 'half_key', 'quote_mail')) loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $do$;
grant execute on function public.agreement_send(uuid), public.agreement_reopen(uuid), public.agreement_extend(uuid), public.agreement_remind(uuid) to authenticated;
grant execute on function public.agreement_open(text), public.agreement_seen(text), public.agreement_sign(text, int, text, text, text, text, jsonb), public.agreement_decline(text, int, text), public.agreement_file(text) to anon, authenticated, service_role;
grant execute on function public.agreement_record(text), public.agreement_tick(timestamptz) to service_role;
