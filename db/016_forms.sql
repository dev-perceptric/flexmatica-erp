-- Forms (docs/logic.md, section 21). A lead form is open to anyone with its link and becomes a client, a person and a deal.
-- A client form goes to one client by a private link, by itself after their first payment. What a form can hold is in
-- src/lib/forms/schema.ts; the server checks every answer with it before anything here runs.

create function public.form_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p -> 'steps') is distinct from 'array' or length(p::text) > 200000 then false else
    jsonb_array_length(p -> 'steps') between 1 and 20 and not exists (select 1 from jsonb_array_elements(p -> 'steps') s
      where jsonb_typeof(s) <> 'object' or jsonb_typeof(s -> 'fields') is distinct from 'array' or case when jsonb_typeof(s -> 'fields') = 'array' then jsonb_array_length(s -> 'fields') > 60 end) end;
$$;

create table public.forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- The end of its public address.
  key text not null unique check (key ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  kind text not null default 'lead' check (kind in ('lead', 'client')),
  -- What's being edited, and what visitors get.
  draft jsonb not null check (public.form_ok(draft)),
  live jsonb,
  version int not null default 0,
  published_at timestamptz,
  changed boolean generated always as (live is distinct from draft) stored,
  is_template boolean not null default false,
  paused boolean not null default false,
  opens_on date,
  closes_on date,
  most int check (most between 1 and 100000),
  -- An email to the owner for every submission, and one to whoever sent it.
  notify boolean not null default true,
  thanks boolean not null default false,
  deal boolean not null default true,
  -- A client form that goes out by itself after a client's first payment.
  auto_send boolean not null default false,
  owner_id uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  check (closes_on is null or opens_on is null or closes_on >= opens_on)
);
create index forms_list on public.forms (workspace_id, created_at);

-- A form sent to one client: its private link, and the answers so far, so they can stop and go on later.
create table public.form_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  form_id uuid not null,
  company_id uuid not null,
  contact_id uuid,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object' and length(answers::text) <= 200000),
  sent_at timestamptz not null default now(),
  -- False while emails aren't set up, or when there was no address: the link has to be sent by hand.
  emailed boolean not null default false,
  opened_at timestamptz,
  answered_at timestamptz,
  foreign key (workspace_id, form_id) references public.forms (workspace_id, id) on delete cascade,
  foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade,
  foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id)
);
create unique index form_requests_open on public.form_requests (form_id, company_id) where answered_at is null;
create index form_requests_company on public.form_requests (company_id, sent_at desc);

create table public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- The form's name stays when the form is deleted.
  form_id uuid,
  form_name text not null,
  kind text not null,
  request_id uuid references public.form_requests (id) on delete set null,
  -- As they were asked and answered: [{id, type, label, value}]. Editing the form later changes nothing here.
  answers jsonb not null check (jsonb_typeof(answers) = 'array'),
  name text,
  email text,
  phone text,
  title text,
  company text,
  website text,
  company_id uuid,
  contact_id uuid,
  deal_id uuid,
  -- Where they came from: {page, referrer, way, utm_source, utm_medium, utm_campaign, utm_term, utm_content}.
  source jsonb not null default '{}',
  -- Why it was held back. Null for a real one.
  spam text check (spam in ('hidden', 'fast')),
  once text not null unique,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, form_id) references public.forms (workspace_id, id) on delete set null (form_id),
  foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete set null (company_id),
  foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id),
  foreign key (workspace_id, deal_id) references public.deals (workspace_id, id) on delete set null (deal_id)
);
create index form_submissions_list on public.form_submissions (workspace_id, created_at desc);
create index form_submissions_form on public.form_submissions (form_id, created_at desc);
create index form_submissions_company on public.form_submissions (company_id, created_at desc);

-- What people upload, as base64. It waits without a submission until the form is sent, and goes after a day if it never is.
create table public.form_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  form_id uuid references public.forms (id) on delete set null,
  submission_id uuid references public.form_submissions (id) on delete cascade,
  -- A client's unfinished answers keep their files.
  request_id uuid references public.form_requests (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  type text not null check (length(type) <= 120),
  data text not null check (data ~ '^[A-Za-z0-9+/]+={0,2}$' and length(data) <= 14000000),
  size int generated always as (length(data) / 4 * 3) stored,
  created_at timestamptz not null default now()
);
alter table public.form_files alter column data set storage external;
create index form_files_submission on public.form_files (submission_id);
create index form_files_workspace on public.form_files (workspace_id);

-- How many people saw the form and each of its pages, by day. Counts only: nothing about who.
create table public.form_counts (
  form_id uuid not null references public.forms (id) on delete cascade,
  day date not null,
  step text not null check (length(step) between 1 and 40),
  n int not null default 1,
  primary key (form_id, day, step)
);
-- Where submissions and uploads came from, for a day.
create table public.form_ips (ip text not null, what text not null, at timestamptz not null default now());
create index form_ips_ip on public.form_ips (ip, what, at);

alter table public.workspaces add column forms_ready boolean not null default false;
alter table public.views drop constraint views_object_check, add constraint views_object_check check (object in ('company', 'person', 'deal', 'quote', 'payment', 'invoice', 'proposal', 'contract', 'proposal_template', 'contract_template', 'form', 'form_submission', 'form_template'));
alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in ('quote', 'quote_reminder', 'quote_unpaid', 'quote_paid', 'receipt', 'card_failed', 'price_change', 'price_lower', 'amount_notice',
  'meeting_booked', 'meeting_moved', 'meeting_cancelled', 'meeting_reminder', 'invite',
  'team_paid', 'team_declined', 'team_card', 'team_dispute', 'team_booked', 'team_moved', 'team_cancelled', 'account_confirm', 'account_password',
  'form_request', 'form_reminder', 'form_thanks', 'team_form'));

-- Who sees what: the whole team works with forms. Submissions only come in through the server.
alter table public.forms enable row level security;
alter table public.form_requests enable row level security;
alter table public.form_submissions enable row level security;
alter table public.form_files enable row level security;
alter table public.form_counts enable row level security;
alter table public.form_ips enable row level security;
create policy "members all" on public.forms for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
create policy "members read" on public.form_requests for select to authenticated using (public.is_member(workspace_id));
create policy "members drop" on public.form_requests for delete to authenticated using (public.is_member(workspace_id) and answered_at is null);
create policy "members read" on public.form_submissions for select to authenticated using (public.is_member(workspace_id));
create policy "members drop" on public.form_submissions for delete to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.form_files for select to authenticated using (public.is_member(workspace_id));
create policy "members read" on public.form_counts for select to authenticated using (exists (select 1 from public.forms f where f.id = form_id));
grant select, delete on public.forms, public.form_requests, public.form_submissions to authenticated;
grant insert (workspace_id, key, name, kind, draft, is_template, notify, thanks, deal, auto_send) on public.forms to authenticated;
grant update (key, name, draft, paused, opens_on, closes_on, most, notify, thanks, deal, auto_send, owner_id) on public.forms to authenticated;
grant select on public.form_files, public.form_counts to authenticated;
grant all on public.forms, public.form_requests, public.form_submissions, public.form_files, public.form_counts, public.form_ips to service_role;

create function public.guard_form() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.workspace_id <> old.workspace_id then raise exception 'A record stays in its workspace'; end if;
    new.updated_at := now();
  end if;
  if new.owner_id is not null and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) and not public.on_team(new.workspace_id, new.owner_id) then raise exception 'Pick someone on your team'; end if;
  return new;
end $$;
create trigger guard before insert or update on public.forms for each row execute function public.guard_form();

-- The team's side -------------------------------------------------------------------------------------------------------

-- Visitors get what's in the draft from now on. The app has checked it for anything unfinished.
create function public.form_publish(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.forms f set live = f.draft, version = f.version + 1, published_at = now() where f.id = p_id and not f.is_template and public.is_member(f.workspace_id);
  if not found then raise exception 'Form not found'; end if;
end $$;

-- The first look at Forms: the starters, already live. It only happens once, so a form someone deletes stays deleted.
create function public.forms_setup(p_ws uuid, p_forms jsonb) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member(p_ws) then raise exception 'Workspace not found'; end if;
  update public.workspaces w set forms_ready = true where w.id = p_ws and not w.forms_ready;
  if not found then return false; end if;
  insert into public.forms (workspace_id, key, name, kind, draft, live, version, published_at, auto_send)
    select p_ws, x.key || case when exists (select 1 from public.forms f where f.key = x.key) then '-' || substr(md5(random()::text), 1, 5) else '' end, x.name, x.kind, x.draft, x.draft, 1, now(), x.kind = 'client'
      from jsonb_to_recordset(p_forms) x (key text, name text, kind text, draft jsonb);
  return true;
end $$;

-- A form for one client, by email when there's an address. While they haven't answered, it's the same link again.
create function public.form_give(p_form uuid, p_company uuid, p_contact uuid, p_by uuid) returns public.form_requests language plpgsql security definer set search_path = '' as $$
declare f public.forms; r public.form_requests; c public.contacts; able boolean;
begin
  select * into f from public.forms x where x.id = p_form and x.kind = 'client' and x.live is not null;
  if f.id is null then raise exception 'Published client form required'; end if;
  if not exists (select 1 from public.companies x where x.id = p_company and x.workspace_id = f.workspace_id) then raise exception 'Client not found'; end if;
  -- The person asked for, else whoever signed last, else the first with an address.
  select * into c from public.contacts p where p.company_id = p_company and p.workspace_id = f.workspace_id and (p_contact is null or p.id = p_contact)
    order by p.email is null, (select max(q.signed_at) from public.quotes q where q.contact_id = p.id) desc nulls last, p.created_at limit 1;
  if p_contact is not null and c.id is null then raise exception 'Person not found'; end if;
  insert into public.form_requests (workspace_id, form_id, company_id, contact_id) values (f.workspace_id, f.id, p_company, c.id)
    on conflict (form_id, company_id) where answered_at is null do update set contact_id = excluded.contact_id returning * into r;
  able := c.email is not null and (select x.is_on from public.mail_power x);
  if able and not exists (select 1 from public.emails e where e.once like 'form:' || r.id || ':%' and e.to_email = c.email and e.state in ('waiting', 'sent') and e.created_at > now() - interval '1 hour') then
    perform public.mail_put(f.workspace_id, 'form_request', 'form:' || r.id || ':' || gen_random_uuid(), c.email, c.name, public.mail_teammate(f.workspace_id, coalesce(p_by, f.owner_id)), p_company, null, null, jsonb_build_object('request', r.token));
    update public.form_requests x set sent_at = now() where x.id = r.id returning * into r;
  end if;
  update public.form_requests x set emailed = able where x.id = r.id returning * into r;
  return r;
end $$;
create function public.form_send(p_form uuid, p_company uuid, p_contact uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.form_requests;
begin
  if not exists (select 1 from public.forms f where f.id = p_form and public.is_member(f.workspace_id)) then raise exception 'Form not found'; end if;
  r := public.form_give(p_form, p_company, p_contact, auth.uid());
  return jsonb_build_object('token', r.token, 'emailed', r.emailed, 'email', (select c.email from public.contacts c where c.id = r.contact_id));
end $$;

-- After a client's first payment, their questions go out by themselves. It can't undo the payment.
create function public.form_first_payment() returns trigger language plpgsql security definer set search_path = '' as $$
declare f record;
begin
  if exists (select 1 from public.quotes q where q.company_id = new.company_id and q.id <> new.id and q.paid_at is not null) then return null; end if;
  for f in select x.id from public.forms x where x.workspace_id = new.workspace_id and x.kind = 'client' and x.auto_send and x.live is not null and not x.paused
      and not exists (select 1 from public.form_requests r where r.form_id = x.id and r.company_id = new.company_id) loop
    perform public.form_give(f.id, new.company_id, new.contact_id, new.created_by);
  end loop;
  return null;
exception when others then
  raise warning 'Form for client % not sent: %', new.company_id, sqlerrm;
  return null;
end $$;
create trigger forms after update of paid_at on public.quotes for each row when (new.paid_at is not null and old.paid_at is null) execute function public.form_first_payment();

-- What a visitor sees ---------------------------------------------------------------------------------------------------

create function public.form_state(f public.forms) returns text language sql stable security definer set search_path = '' as $$
  select case when f.live is null then 'closed' when f.paused then 'paused' when f.opens_on > public.agency_today(f.workspace_id) then 'early' when f.closes_on < public.agency_today(f.workspace_id) then 'closed'
    when f.most <= (select count(*) from public.form_submissions s where s.form_id = f.id and s.spam is null) then 'full' else 'open' end;
$$;

-- The page behind a form's link, or behind one client's private link. Only the server asks.
create function public.form_open(p_key text, p_token text default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', f.id, 'workspace', w.id, 'key', f.key, 'name', f.name, 'kind', f.kind, 'version', f.version, 'body', f.live, 'opens_on', f.opens_on, 'agency', w.name, 'logo', w.logo,
      -- A client who has the form can finish it, whatever happens to the form.
      'state', case when r.answered_at is not null then 'answered' when r.id is not null then 'open' else public.form_state(f) end,
      'client', c.name, 'person', p.name, 'answers', case when r.answered_at is null then r.answers end,
      'files', (select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name)) from public.form_files x where x.request_id = r.id),
      -- The booking link, while it still works.
      'meeting', (select t.slug from public.meeting_types t where t.workspace_id = w.id and t.active and t.id::text = f.live #>> '{after,meeting}'))
    from public.forms f join public.workspaces w on w.id = f.workspace_id
      left join public.form_requests r on r.token = p_token and r.form_id = f.id
      left join public.companies c on c.id = r.company_id left join public.contacts p on p.id = r.contact_id
    where f.live is not null and not f.is_template and case when p_token is null then f.key = lower(p_key) and f.kind = 'lead' else r.id is not null end;
$$;

-- One more view of the form or a page of it.
create function public.form_seen(p_form uuid, p_step text, p_token text default null) returns void language sql security definer set search_path = '' as $$
  insert into public.form_counts (form_id, day, step) select f.id, public.agency_today(f.workspace_id), p_step from public.forms f
    where f.id = p_form and (p_step = 'view' or exists (select 1 from jsonb_array_elements(f.live -> 'steps') s where s ->> 'id' = p_step))
    on conflict (form_id, day, step) do update set n = form_counts.n + 1;
  update public.form_requests r set opened_at = now() where r.token = p_token and r.form_id = p_form and r.opened_at is null;
$$;

-- Keeps a client's answers while they're still filling it in.
create function public.form_keep(p_token text, p_answers jsonb) returns void language sql security definer set search_path = '' as $$
  update public.form_requests r set answers = p_answers, opened_at = coalesce(r.opened_at, now()) where r.token = p_token and r.answered_at is null;
$$;

create function public.form_limit(p_ip text, p_what text, p_most int) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.form_ips i where i.at < now() - interval '1 day';
  if p_ip is null then return; end if;
  if (select count(*) from public.form_ips i where i.ip = p_ip and i.what = p_what) >= p_most then raise exception 'Daily limit reached. Please try again tomorrow'; end if;
  insert into public.form_ips (ip, what) values (p_ip, p_what);
end $$;

create function public.form_upload(p_form uuid, p_token text, p_name text, p_type text, p_data text, p_ip text) returns uuid language plpgsql security definer set search_path = '' as $$
declare f public.forms; r public.form_requests; made uuid;
begin
  select * into f from public.forms x where x.id = p_form;
  if p_token is not null then select * into r from public.form_requests x where x.token = p_token and x.form_id = p_form and x.answered_at is null; end if;
  if f.id is null or (r.id is null and (f.kind = 'client' or public.form_state(f) <> 'open')) then raise exception 'This form is closed'; end if;
  perform public.form_limit(p_ip, 'file', 40);
  perform pg_advisory_xact_lock(hashtextextended('form-files:' || f.workspace_id::text, 0));
  delete from public.form_files x where x.workspace_id = f.workspace_id and x.submission_id is null and x.request_id is null and x.created_at < now() - interval '1 day';
  if (select coalesce(sum(x.size), 0) from public.form_files x where x.workspace_id = f.workspace_id) + length(p_data) / 4 * 3 > 300000000 then raise exception 'File storage is full'; end if;
  insert into public.form_files (workspace_id, form_id, request_id, name, type, data) values (f.workspace_id, f.id, r.id, p_name, p_type, p_data) returning id into made;
  return made;
end $$;

-- Someone who filled in a lead form becomes a client, a person and a deal, or is found among them.
create function public.form_record(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.form_submissions; f public.forms; person public.contacts; cid uuid; did uuid; boss uuid; dom text; site text; stage_ record;
begin
  select * into s from public.form_submissions x where x.id = p_id;
  select * into f from public.forms x where x.id = s.form_id;
  if s.kind <> 'lead' or s.email is null then return; end if;
  select m.user_id into boss from public.workspace_members m where m.workspace_id = s.workspace_id and (m.user_id = f.owner_id or m.role = 'owner') order by (m.user_id = f.owner_id) desc nulls last, m.created_at limit 1;
  dom := split_part(s.email, '@', 2);
  if public.free_email(dom) then dom := null; end if;
  site := nullif(split_part(regexp_replace(lower(coalesce(s.website, '')), '^(https?://)?(www\.)?', ''), '/', 1), '');
  -- One at a time for the agency, as with bookings, so the same new address never makes two clients.
  perform pg_advisory_xact_lock(hashtextextended('booker:' || s.workspace_id::text, 0));
  select * into person from public.contacts c where c.workspace_id = s.workspace_id and lower(c.email) = s.email;
  cid := person.company_id;
  if cid is null then
    select c.id into cid from public.companies c where c.workspace_id = s.workspace_id and split_part(regexp_replace(lower(c.domain), '^(https?://)?(www\.)?', ''), '/', 1) in (site, dom) order by c.created_at limit 1;
  end if;
  if cid is null then
    insert into public.companies (workspace_id, name, domain, owner_id) values (s.workspace_id, left(coalesce(s.company, site, dom, s.name, s.email), 200), coalesce(site, dom), boss) returning id into cid;
  end if;
  if person.id is null then
    insert into public.contacts (workspace_id, name, email, phone, title, company_id, owner_id) values (s.workspace_id, coalesce(s.name, split_part(s.email, '@', 1)), s.email, s.phone, s.title, cid, boss) returning * into person;
  else
    -- Only what's empty is filled in. A stranger typing someone's email can't rename them.
    update public.contacts c set company_id = coalesce(c.company_id, cid), phone = coalesce(c.phone, s.phone), title = coalesce(c.title, s.title) where c.id = person.id;
  end if;
  update public.form_submissions x set company_id = cid, contact_id = person.id where x.id = p_id;
  if not f.deal or exists (select 1 from public.deals d join public.pipeline_stages g on g.pipeline_id = d.pipeline_id and g.key = d.stage where d.company_id = cid and g.kind = 'open') then return; end if;
  begin
    select p.id pipeline, g.key into stage_ from public.pipelines p join public.pipeline_stages g on g.pipeline_id = p.id where p.workspace_id = s.workspace_id and g.kind = 'open' order by p.is_default desc, p.position, g.position limit 1;
    if stage_.key is null then return; end if;
    insert into public.deals (workspace_id, company_id, contact_id, pipeline_id, stage, name, owner_id, fields)
      values (s.workspace_id, cid, person.id, stage_.pipeline, stage_.key, (select c.name from public.companies c where c.id = cid), boss,
        case when exists (select 1 from public.attributes a where a.workspace_id = s.workspace_id and a.object = 'deal' and a.key = 'source' and a.active and a.options ? 'Website') then '{"source": "Website"}'::jsonb else '{}' end)
      returning id into did;
    update public.form_submissions x set deal_id = did where x.id = p_id;
  exception when others then
    -- A first stage can ask for fields a form doesn't have. The client is there either way.
    raise warning 'Deal for submission % not made: %', p_id, sqlerrm;
  end;
end $$;

create function public.form_tell(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.form_submissions; f public.forms; mate text;
begin
  select * into s from public.form_submissions x where x.id = p_id;
  select * into f from public.forms x where x.id = s.form_id;
  mate := public.mail_teammate(s.workspace_id, f.owner_id);
  if f.notify then
    perform public.mail_put(s.workspace_id, 'team_form', 'team-form:' || s.id, mate, null, s.email, s.company_id, null, null, jsonb_build_object('submission', s.id));
  end if;
  -- Nobody can use a form to fill a stranger's inbox: one a day to an address.
  if f.thanks and s.email is not null and not exists (select 1 from public.emails e where e.workspace_id = s.workspace_id and e.kind = 'form_thanks' and e.to_email = s.email and e.created_at > now() - interval '1 day') then
    perform public.mail_put(s.workspace_id, 'form_thanks', 'form-thanks:' || s.id, s.email, s.name, mate, s.company_id, null, null, jsonb_build_object('form', f.name));
  end if;
exception when others then
  raise warning 'Emails for submission % not listed: %', p_id, sqlerrm;
end $$;

-- Takes a form the server has checked. The submission is saved first; whatever comes of it can't lose it.
-- p: {once, answers, who: {name, email, phone, title, company, website}, files: [id], source, spam}
create function public.form_submit(p_form uuid, p_token text, p jsonb, p_ip text) returns uuid language plpgsql security definer set search_path = '' as $$
declare f public.forms; r public.form_requests; c public.contacts; made uuid; who jsonb := coalesce(p -> 'who', '{}');
begin
  select x.id into made from public.form_submissions x where x.once = p ->> 'once';
  if made is not null then return made; end if;
  select * into f from public.forms x where x.id = p_form;
  if p_token is not null then
    select * into r from public.form_requests x where x.token = p_token and x.form_id = p_form for update;
    if r.id is null then raise exception 'Form not found'; end if;
    if r.answered_at is not null then raise exception 'This form was already submitted'; end if;
    select * into c from public.contacts x where x.id = r.contact_id;
  elsif f.id is null or f.kind = 'client' or public.form_state(f) <> 'open' then raise exception 'This form is closed';
  end if;
  perform public.form_limit(p_ip, 'form', 20);
  insert into public.form_submissions (workspace_id, form_id, form_name, kind, request_id, answers, name, email, phone, title, company, website, company_id, contact_id, source, spam, once)
    values (f.workspace_id, f.id, f.name, f.kind, r.id, p -> 'answers', coalesce(nullif(who ->> 'name', ''), c.name), coalesce(nullif(lower(who ->> 'email'), ''), c.email), left(nullif(who ->> 'phone', ''), 40), left(nullif(who ->> 'title', ''), 120),
      left(nullif(who ->> 'company', ''), 200), left(nullif(who ->> 'website', ''), 1000), r.company_id, r.contact_id, coalesce(p -> 'source', '{}'), p ->> 'spam', p ->> 'once')
    on conflict (once) do nothing returning id into made;
  if made is null then return (select x.id from public.form_submissions x where x.once = p ->> 'once'); end if;
  update public.form_files x set submission_id = made, request_id = null where x.form_id = f.id and x.submission_id is null and x.id::text in (select jsonb_array_elements_text(coalesce(p -> 'files', '[]')));
  if r.id is not null then
    delete from public.form_files x where x.request_id = r.id;
    update public.form_requests x set answered_at = now(), opened_at = coalesce(x.opened_at, now()), answers = '{}' where x.id = r.id;
  end if;
  if p ->> 'spam' is not null then return made; end if;
  begin
    perform public.form_record(made);
  exception when others then raise warning 'Client for submission % not made: %', made, sqlerrm;
  end;
  perform public.form_tell(made);
  return made;
end $$;

-- "Not spam": it becomes what it would have been.
create function public.form_unspam(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.form_submissions s set spam = null where s.id = p_id and s.spam is not null and public.is_member(s.workspace_id);
  if not found then raise exception 'Submission not found'; end if;
  perform public.form_record(p_id);
end $$;

-- Reminders for clients who haven't answered: after three days and after a week, in working hours. Safe to run twice.
create function public.form_tick(p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select x.is_on from public.mail_power x) then return; end if;
  perform public.mail_put(r.workspace_id, 'form_reminder', 'form-remind:' || r.id || ':' || y.why, c.email, c.name, public.mail_teammate(r.workspace_id, f.owner_id), r.company_id, null, null, jsonb_build_object('request', r.token), p_now)
    from public.form_requests r join public.forms f on f.id = r.form_id join public.workspaces w on w.id = r.workspace_id join public.contacts c on c.id = r.contact_id
      cross join lateral (select case when p_now >= r.sent_at + interval '14 days' then null when p_now >= r.sent_at + interval '7 days' then 'week' when p_now >= r.sent_at + interval '3 days' then 'days' end why) y
    where w.reminders and r.emailed and r.answered_at is null and not f.paused and y.why is not null and (p_now at time zone w.timezone)::time between '09:00' and '17:59' and c.email is not null
      and coalesce((select e.state from public.emails e where e.workspace_id = r.workspace_id and e.to_email = c.email order by e.created_at desc limit 1), '') not in ('bounced', 'spam');
end $$;

-- What an email about a form says, looked up when it goes. Null once it's no longer true.
create function public.form_mail(p_request text, p_submission uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_request is not null then (select jsonb_build_object('form', f.name, 'token', r.token, 'intro', f.live ->> 'intro', 'started', r.answers <> '{}') from public.form_requests r join public.forms f on f.id = r.form_id where r.token = p_request and r.answered_at is null)
    else (select jsonb_build_object('id', s.id, 'form', s.form_name, 'kind', s.kind, 'name', s.name, 'email', s.email, 'phone', s.phone, 'company', s.company, 'answers', s.answers, 'source', s.source) from public.form_submissions s where s.id = p_submission) end;
$$;

-- A form's page wears the agency's brand too.
create or replace function public.brand_of(p_kind text, p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when w.brand = '{}'::jsonb then null else jsonb_build_object('colors', w.brand -> 'colors', 'fonts', w.brand -> 'fonts', 'radius', w.brand -> 'radius', 'wide', w.brand -> 'wide', 'style', w.brand -> 'style') end
    from public.workspaces w where w.id = case p_kind
      when 'quote' then (select q.workspace_id from public.quotes q where q.token = p_key)
      when 'bill' then (select b.workspace_id from public.billing b where b.token = p_key)
      when 'invoice' then (select i.workspace_id from public.invoices i where i.token = p_key)
      when 'book' then (select t.workspace_id from public.meeting_types t where t.slug = lower(p_key) and t.active)
      when 'meeting' then (select m.workspace_id from public.meetings m where m.token = p_key)
      when 'form' then (select f.workspace_id from public.forms f where f.key = lower(p_key))
      when 'request' then (select r.workspace_id from public.form_requests r where r.token = p_key)
      when 'workspace' then (select x.id from public.workspaces x where x.id::text = p_key) end;
$$;

grant execute on function public.form_ok(jsonb), public.form_publish(uuid), public.forms_setup(uuid, jsonb), public.form_send(uuid, uuid, uuid), public.form_unspam(uuid) to authenticated, service_role;
grant execute on function public.form_open(text, text), public.form_seen(uuid, text, text), public.form_keep(text, jsonb), public.form_upload(uuid, text, text, text, text, text), public.form_submit(uuid, text, jsonb, text), public.form_tick(timestamptz), public.form_mail(text, uuid) to service_role;
