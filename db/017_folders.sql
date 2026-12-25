-- Proposal folders, templates sorted by where they're used, and proposals written from a template (docs/logic.md, section 19).

create table public.folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create unique index folders_name on public.folders (workspace_id, lower(btrim(name)));
create trigger stay_put before update on public.folders for each row execute function public.stay_put();
alter table public.folders enable row level security;
create policy "members" on public.folders for all to authenticated using (public.is_member(workspace_id)) with check (public.is_member(workspace_id));
grant select, delete on public.folders to authenticated;
grant insert (workspace_id, name), update (name) on public.folders to authenticated;
grant all on public.folders to service_role;

alter table public.quotes add column folder_id uuid,
  add constraint quotes_folder_fkey foreign key (workspace_id, folder_id) references public.folders (workspace_id, id) on delete set null (folder_id);
create index quotes_folder on public.quotes (folder_id) where folder_id is not null;
grant insert (folder_id), update (folder_id) on public.quotes to authenticated;

-- As in db/012_contracts.sql, and a signed one can still be filed.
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
    -- Only its links may change, when a person, deal or folder is deleted or it's filed. Paying it happens once.
    was := to_jsonb(old) - 'contract_id' - 'contact_id' - 'deal_id' - 'folder_id' - 'pay_by' - 'paid_at';
    now_ := to_jsonb(new) - 'contract_id' - 'contact_id' - 'deal_id' - 'folder_id' - 'pay_by' - 'paid_at';
    if was <> now_ or (old.paid_at is not null and (new.paid_at is distinct from old.paid_at or new.pay_by is distinct from old.pay_by)) then raise exception 'A signed quote can''t be changed'; end if;
    return new;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Drafts are edited directly, but anything can be filed at any time.
create function public.quotes_file(p_ids uuid[], p_folder uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if cardinality(p_ids) > 1000 or exists (select 1 from unnest(p_ids) i left join public.quotes q on q.id = i where q.id is null or not public.is_member(q.workspace_id)) then raise exception 'Proposal not found'; end if;
  if p_folder is not null and exists (select 1 from public.quotes q where q.id = any (p_ids) and not exists (select 1 from public.folders f where f.id = p_folder and f.workspace_id = q.workspace_id)) then raise exception 'Folder not found'; end if;
  update public.quotes q set folder_id = p_folder where q.id = any (p_ids) and q.folder_id is distinct from p_folder;
end $$;

-- What a template is for, and what to keep in mind when a proposal is written from it.
alter table public.proposals
  add column stage text not null default 'proposal' check (stage in ('pitch', 'proposal', 'renewal')),
  add column about text not null default '' check (length(about) <= 300),
  add column guide text not null default '' check (length(guide) <= 4000);

-- One writing of a proposal, or one change to it. The slides from before stay, so it can be undone.
create table public.proposal_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  quote_id uuid not null references public.quotes (id) on delete cascade,
  kind text not null check (kind in ('build', 'change')),
  template text not null default '' check (length(template) <= 200),
  -- {goals, notes} for a build, {ask} for a change.
  brief jsonb not null default '{}' check (jsonb_typeof(brief) = 'object' and length(brief::text) <= 120000),
  before jsonb not null,
  state text not null default 'running' check (state in ('running', 'done', 'stopped', 'failed')),
  reply text not null default '',
  -- What the agency still has to add, and figures to check: lists of words.
  missing jsonb not null default '[]',
  figures jsonb not null default '[]',
  error text,
  tokens_in int not null default 0,
  tokens_out int not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index proposal_runs_quote on public.proposal_runs (quote_id, created_at);
create index proposal_runs_recent on public.proposal_runs (workspace_id, created_at);
create index proposal_runs_day on public.proposal_runs (created_at);
create unique index proposal_runs_one on public.proposal_runs (quote_id) where state = 'running';
alter table public.proposal_runs enable row level security;
create policy "members read" on public.proposal_runs for select to authenticated using (public.is_member(workspace_id));
grant select on public.proposal_runs to authenticated;
grant all on public.proposal_runs to service_role;

-- Starts a run for someone on the team and gives what it's written from. Every run costs money, so an agency has 30 a day and
-- 100 in 30 days, and all agencies together 500 a day.
create function public.proposal_start(p_quote uuid, p_kind text, p_template text, p_guide text, p_brief jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.quotes; w public.workspaces; run uuid;
begin
  select * into q from public.quotes x where x.id = p_quote for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Proposal not found'; end if;
  if q.status <> 'draft' then raise exception 'This proposal has already been sent'; end if;
  if jsonb_array_length(q.proposal) = 0 then raise exception 'Template required'; end if;
  -- One that was cut off, by a restart for instance, is over after 6 minutes.
  update public.proposal_runs r set state = 'failed', error = 'Interrupted', finished_at = now() where r.quote_id = q.id and r.state = 'running' and r.created_at < now() - interval '6 minutes';
  if exists (select 1 from public.proposal_runs r where r.quote_id = q.id and r.state = 'running') then raise exception 'This proposal is already being written'; end if;
  perform pg_advisory_xact_lock(hashtextextended('runs:' || q.workspace_id::text, 0));
  if (select count(*) from public.proposal_runs r where r.workspace_id = q.workspace_id and r.created_at > now() - interval '1 day') >= 30 then raise exception 'Daily AI limit reached. Please try again tomorrow.'; end if;
  if (select count(*) from public.proposal_runs r where r.workspace_id = q.workspace_id and r.created_at > now() - interval '30 days') >= 100 then raise exception 'Monthly AI limit reached'; end if;
  if (select count(*) from public.proposal_runs r where r.created_at > now() - interval '1 day') >= 500 then raise exception 'AI is busy. Please try again later.'; end if;
  select * into w from public.workspaces x where x.id = q.workspace_id;
  insert into public.proposal_runs (workspace_id, quote_id, kind, template, brief, before, created_by) values (q.workspace_id, q.id, p_kind, left(coalesce(p_template, ''), 200), coalesce(p_brief, '{}'), q.proposal, auth.uid()) returning id into run;
  return jsonb_build_object('run', run, 'slides', q.proposal, 'title', q.title, 'guide', left(coalesce(p_guide, ''), 4000),
    'site', (select c.domain from public.companies c where c.id = q.company_id),
    'facts', jsonb_build_object(
      'agency', jsonb_build_object('name', w.name, 'specialty', w.profile ->> 'focus', 'website_says', w.brand ->> 'about'),
      'client', (select jsonb_build_object('name', c.name, 'website', c.domain, 'details', c.fields) from public.companies c where c.id = q.company_id),
      'contact', (select jsonb_build_object('name', p.name, 'title', p.title) from public.contacts p where p.id = q.contact_id),
      'services', (select coalesce(jsonb_agg(jsonb_build_object('name', l ->> 'name', 'description', l ->> 'description', 'billed', case l ->> 'every' when 'month' then 'monthly' else 'once' end, 'optional', l -> 'optional')), '[]') from jsonb_array_elements(q.lines) l),
      'notes', (select coalesce(jsonb_agg(jsonb_build_object('date', n.created_at::date, 'text', left(n.body, 4000)) order by n.created_at desc), '[]') from (select * from public.notes x where x.company_id = q.company_id order by x.created_at desc limit 10) n),
      'forms', (select coalesce(jsonb_agg(jsonb_build_object('form', f.form_name, 'date', f.created_at::date, 'answers', (select jsonb_agg(jsonb_build_object('question', a -> 'label', 'answer', a -> 'value')) from jsonb_array_elements(f.answers) a where a ->> 'type' is distinct from 'file'))), '[]') from (select * from public.form_submissions x where x.company_id = q.company_id and x.spam is null order by x.created_at desc limit 3) f),
      'meetings', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'date', m.start_at::date, 'note', m.note)), '[]') from (select * from public.meetings x where x.company_id = q.company_id and x.status = 'booked' order by x.start_at desc limit 3) m)));
end $$;

-- Whether the caller may stop a run. The server does the stopping.
create function public.proposal_mine(p_run uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.proposal_runs r where r.id = p_run and r.state = 'running' and public.is_member(r.workspace_id));
$$;

-- Ends a run once. New slides go on the proposal while it's still a draft.
create function public.proposal_finish(p_run uuid, p_state text, p_slides jsonb, p_title text, p_reply text, p_missing jsonb, p_figures jsonb, p_error text, p_in int, p_out int) returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.proposal_runs; saved boolean := false;
begin
  select * into r from public.proposal_runs x where x.id = p_run and x.state = 'running' for update;
  if r.id is null then return false; end if;
  if p_slides is not null then
    update public.quotes q set proposal = p_slides, title = case when btrim(q.title) = '' then left(coalesce(p_title, ''), 200) else q.title end where q.id = r.quote_id and q.status = 'draft';
    saved := found;
  end if;
  update public.proposal_runs x set state = case when p_state = 'done' and not saved then 'failed' else p_state end, reply = left(coalesce(p_reply, ''), 2000), missing = coalesce(p_missing, '[]'), figures = coalesce(p_figures, '[]'),
    error = case when p_state = 'done' and not saved then 'Already sent' else p_error end, tokens_in = coalesce(p_in, 0), tokens_out = coalesce(p_out, 0), finished_at = now() where x.id = r.id;
  return saved;
end $$;

revoke execute on function public.quotes_file(uuid[], uuid), public.proposal_start(uuid, text, text, text, jsonb), public.proposal_mine(uuid), public.proposal_finish(uuid, text, jsonb, text, text, jsonb, jsonb, text, int, int) from public, anon;
grant execute on function public.quotes_file(uuid[], uuid), public.proposal_start(uuid, text, text, text, jsonb), public.proposal_mine(uuid) to authenticated, service_role;
grant execute on function public.proposal_finish(uuid, text, jsonb, text, text, jsonb, jsonb, text, int, int) to service_role;
