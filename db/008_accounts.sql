-- Emails about an account (a new password, a new address to confirm), and what the server needs to run itself.

-- They go out through the same list as every other email (006), so they look the same and are tried again the same way.
-- They belong to a person, not to an agency.
alter table public.emails alter column workspace_id drop not null;
alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in ('quote', 'quote_reminder', 'quote_unpaid', 'quote_paid', 'receipt', 'card_failed', 'price_change', 'price_lower', 'amount_notice',
  'meeting_booked', 'meeting_moved', 'meeting_cancelled', 'meeting_reminder', 'invite',
  'team_paid', 'team_declined', 'team_card', 'team_dispute', 'team_booked', 'team_moved', 'team_cancelled', 'account_confirm', 'account_password'));
alter table public.emails add constraint emails_owner check ((workspace_id is null) = (kind like 'account%'));
create index emails_account on public.emails (created_at) where workspace_id is null;

-- The sign-in service calls this instead of sending an email itself (GOTRUE_HOOK_SEND_EMAIL). An answer with `error` stops
-- what the person asked for and shows them the message.
create function public.account_mail(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare to_ text := event #>> '{user,email}'; act text := event #>> '{email_data,email_action_type}'; token text := event #>> '{email_data,token_hash}'; kind_ text;
begin
  kind_ := case act when 'signup' then 'account_confirm' when 'recovery' then 'account_password' end;
  if kind_ is null or coalesce(to_, '') = '' or coalesce(token, '') = '' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Not available'));
  end if;
  if not (select x.is_on from public.mail_power x) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 503, 'message', case act when 'signup' then 'New accounts are not open yet' else 'Emails are not available yet' end));
  end if;
  -- Nobody can use us to fill a stranger's inbox, or to use up a day's emails.
  if 5 <= (select count(*) from public.emails e where e.workspace_id is null and e.to_email = to_ and e.created_at > now() - interval '1 hour')
    or 500 <= (select count(*) from public.emails e where e.workspace_id is null and e.created_at > now() - interval '1 hour') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 429, 'message', 'Too many emails. Please try again in an hour'));
  end if;
  delete from public.emails e where e.workspace_id is null and e.created_at < now() - interval '30 days';
  insert into public.emails (kind, once, to_email, data) values (kind_, 'account:' || token, to_,
    -- Only the page to go on to, never another site's address.
    jsonb_build_object('token', token, 'next', nullif(regexp_replace(coalesce(event #>> '{email_data,redirect_to}', ''), '^[a-z]+://[^/?#]*', ''), '')))
    on conflict (once) do nothing;
  return '{}'::jsonb;
end $$;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.account_mail(jsonb) to supabase_auth_admin;

-- As before (006), with emails that belong to no agency. Someone is looking at their screen waiting for those, so they go first.
create or replace function public.mail_next() returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.emails;
begin
  update public.emails set claimed_at = now(), tries = tries + 1 where id = (select x.id from public.emails x where x.state = 'waiting' and x.due_at <= now() and x.tries < 8
    and (x.claimed_at is null or x.claimed_at < now() - interval '5 minutes') order by x.workspace_id is not null, x.due_at limit 1 for update skip locked) returning * into e;
  if e.id is null then return null; end if;
  return (select jsonb_build_object('id', e.id, 'kind', e.kind, 'to', e.to_email, 'name', e.to_name, 'reply', e.reply_to, 'data', e.data, 'tries', e.tries, 'made', e.created_at, 'workspace', coalesce(w.id::text, ''), 'agency', coalesce(w.name, 'Flexmatica'), 'logo', left(md5(w.logo), 8),
      'company', e.company_id, 'client', (select c.name from public.companies c where c.id = e.company_id),
      'quote', (select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'version', q.version, 'token', q.token) from public.quotes q where q.id = e.quote_id),
      'bill', (select b.token from public.billing b where b.company_id = e.company_id),
      'meeting', (select jsonb_build_object('token', m.token, 'moves', m.moves, 'name', m.name, 'email', m.email, 'phone', m.phone, 'note', m.note, 'timezone', m.timezone, 'host', (select u.email from auth.users u where u.id = m.host_id),
        'host_timezone', (select h.timezone from public.hours h where h.workspace_id = m.workspace_id and h.user_id = m.host_id), 'by', m.cancelled_by) from public.meetings m where m.id = e.meeting_id))
    from (select 1) one left join public.workspaces w on w.id = e.workspace_id);
end $$;

-- The server's own notes: which of these files ran here (deploy/deploy.sh), and when the last backup was made
-- (deploy/backup.sh). A schema the database API never shows.
set local client_min_messages = warning;
create schema if not exists ops;
create table if not exists ops.migrations (name text primary key, sha text not null, ran_at timestamptz not null default now());
create table if not exists ops.backups (at timestamptz primary key default now(), away boolean not null);
create function public.server_state() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('applied', (select max(m.name) from ops.migrations m), 'backup', (select max(b.at) from ops.backups b), 'backup_away', (select max(b.at) from ops.backups b where b.away));
$$;
grant execute on function public.server_state() to service_role;
