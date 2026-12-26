-- What the onboarding emails know about each person (docs/logic.md, section 16). Claritia sends those from workflows of its
-- own. This says when something happened to a person, and keeps the facts its workflows ask about up to date.
-- Only for people who left "Setup tips by email" on when they made their account, so nobody from before this gets any.

create table public.told (
  user_id uuid primary key references auth.users (id) on delete cascade,
  events text[] not null default '{}',
  facts jsonb not null default '{}',
  quiet_at timestamptz,
  told_at timestamptz not null default now()
);
alter table public.told enable row level security;

-- One person with their first agency, and what's true for it now. The keys are the contact fields in Claritia.
create function public.told_facts(p_user uuid, p_now timestamptz) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('joined', m.created_at, 'role', m.role, 'country', w.country, 'seen', x.seen, 'paid_at', x.paid_at,
    'facts', jsonb_build_object('agency', w.name, 'account_role', m.role,
      'setup_finished', case when w.setup is null then 'yes' else 'no' end,
      'stripe_connected', case when exists (select 1 from public.stripe_accounts s where s.workspace_id = w.id and s.charges_enabled) then 'yes' else 'no' end,
      'quote_sent', case when exists (select 1 from public.quotes q where q.workspace_id = w.id and q.sent_at is not null) then 'yes' else 'no' end,
      'client_paid', case when x.paid_at is not null then 'yes' else 'no' end,
      'availability_set', case when exists (select 1 from public.hours h where h.workspace_id = w.id and h.user_id = p_user and h.saved_at is not null) then 'yes' else 'no' end,
      'recently_active', case when x.seen > p_now - interval '14 days' then 'yes' else 'no' end,
      'clients_added', (select count(*) from public.companies c where c.workspace_id = w.id),
      'monthly_clients', (select count(*) from public.billing b where b.workspace_id = w.id and b.status = 'active')))
  from public.workspace_members m join public.workspaces w on w.id = m.workspace_id join auth.users u on u.id = m.user_id,
    lateral (select (select min(p.paid_at) from public.payments p where p.workspace_id = w.id and p.state = 'paid') paid_at,
      greatest(m.created_at, u.last_sign_in_at, (select max(greatest(s.updated_at, s.refreshed_at at time zone 'utc')) from auth.sessions s where s.user_id = p_user)) seen) x
  where m.user_id = p_user order by m.created_at, m.workspace_id limit 1;
$$;

-- What to say next, one thing per person: { user, email, event, facts, country, key }. What happened more than three days ago
-- is too late to write about, like any other email. `key` stays the same until told_done, so asking twice is still one.
create function public.told_due(p_now timestamptz) returns jsonb language sql stable security definer set search_path = '' as $$
  with people as (
    select u.id, u.email, u.email_confirmed_at confirmed, coalesce(t.events, '{}') events, t.facts had, t.quiet_at, t.told_at, public.told_facts(u.id, p_now) f
    from auth.users u left join public.told t on t.user_id = u.id
    where u.raw_user_meta_data ->> 'tips' = 'yes' and u.email_confirmed_at is not null and u.email is not null
  ), next_ as (
    select p.*, case
      when p.f is null then case when p.confirmed between p_now - interval '4 days' and p_now - interval '1 day' and not 'signup_unfinished' = any (p.events) then 'signup_unfinished' end
      when not p.events && array['account_created', 'teammate_joined'] then case when (p.f ->> 'joined')::timestamptz > p_now - interval '3 days' then case p.f ->> 'role' when 'owner' then 'account_created' else 'teammate_joined' end end
      when p.f ->> 'role' = 'owner' and (p.f ->> 'paid_at')::timestamptz > p_now - interval '3 days' and not 'first_payment' = any (p.events) then 'first_payment'
      -- An agency whose clients are charged by themselves isn't quiet. Once for each time they stay away.
      when p.f ->> 'role' = 'owner' and (p.f ->> 'seen')::timestamptz < p_now - interval '21 days' and p.f #>> '{facts,monthly_clients}' = '0' and (p.quiet_at is null or p.quiet_at < (p.f ->> 'seen')::timestamptz) then 'account_quiet'
      when p.had is distinct from p.f -> 'facts' then 'account_updated' end event
    from people p)
  select coalesce(jsonb_agg(jsonb_build_object('user', n.id, 'email', n.email, 'event', n.event, 'facts', n.f -> 'facts', 'country', n.f ->> 'country',
      'key', concat_ws(':', n.id, n.event, floor(extract(epoch from n.told_at)), case n.event when 'account_updated' then md5((n.f -> 'facts')::text) end))), '[]')
  from (select * from next_ where event is not null order by (event = 'account_updated'), confirmed limit 50) n;
$$;

create function public.told_done(p_user uuid, p_event text, p_facts jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.told as t (user_id, events, facts, quiet_at) values (p_user, case when p_event in ('account_updated', 'account_quiet') then '{}' else array[p_event] end, coalesce(p_facts, '{}'), case p_event when 'account_quiet' then now() end)
  on conflict (user_id) do update set events = t.events || excluded.events, facts = excluded.facts, quiet_at = coalesce(excluded.quiet_at, t.quiet_at), told_at = now();
$$;

grant execute on function public.told_due(timestamptz), public.told_done(uuid, text, jsonb) to service_role;
