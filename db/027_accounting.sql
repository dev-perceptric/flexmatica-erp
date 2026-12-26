-- The agency's own QuickBooks or Xero (docs/logic.md, section 27). Composio holds the sign-in; only its reference to it is
-- here, and only the server reads that.

create table public.accounting_connections (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('quickbooks', 'xero')),
  -- Composio's reference to the sign-in.
  account text not null,
  -- choose: signed in to several organizations, none picked yet. lapsed: they have to sign in again.
  status text not null check (status in ('choose', 'connected', 'lapsed')),
  -- Xero needs its id with every request. QuickBooks doesn't: the sign-in is for one company.
  company_id text,
  company_name text,
  choices jsonb not null default '[]' check (jsonb_typeof(choices) = 'array'),
  connected_by uuid references auth.users (id) on delete set null,
  connected_at timestamptz not null default now(),
  checked_at timestamptz not null default now(),
  constraint accounting_company check (status <> 'connected' or (company_name is not null and (provider <> 'xero' or company_id is not null)))
);
alter table public.accounting_connections enable row level security;
create policy "admins read" on public.accounting_connections for select to authenticated using (public.is_admin(workspace_id));
grant select (workspace_id, provider, status, company_id, company_name, choices, connected_at) on public.accounting_connections to authenticated;
grant all on public.accounting_connections to service_role;

-- Someone on their way through the sign-in. Its id travels only in the address they come back to, so nobody else can finish
-- it, and it works for the person who started it, for an hour, once.
create table public.accounting_attempts (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('quickbooks', 'xero')),
  account text not null,
  created_at timestamptz not null default now()
);
create index accounting_attempts_workspace on public.accounting_attempts (workspace_id);
alter table public.accounting_attempts enable row level security;
grant all on public.accounting_attempts to service_role;

-- Ends an attempt and keeps what it connected. Answers with the sign-in this one replaces, which the server then removes.
create function public.accounting_save(p_attempt uuid, p_company_id text, p_company_name text, p_choices jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare a public.accounting_attempts; old text;
begin
  delete from public.accounting_attempts x where x.id = p_attempt returning * into a;
  if a.id is null then raise exception 'This sign-in has expired. Connect again.'; end if;
  perform 1 from public.workspaces w where w.id = a.workspace_id for update;
  select c.account into old from public.accounting_connections c where c.workspace_id = a.workspace_id;
  insert into public.accounting_connections (workspace_id, provider, account, status, company_id, company_name, choices, connected_by)
  values (a.workspace_id, a.provider, a.account, case when p_company_name is null then 'choose' else 'connected' end, p_company_id, p_company_name, coalesce(p_choices, '[]'), a.user_id)
  on conflict (workspace_id) do update set provider = excluded.provider, account = excluded.account, status = excluded.status, company_id = excluded.company_id,
    company_name = excluded.company_name, choices = excluded.choices, connected_by = excluded.connected_by, connected_at = now(), checked_at = now();
  return nullif(old, a.account);
end $$;
revoke execute on function public.accounting_save(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.accounting_save(uuid, text, text, jsonb) to service_role;
