-- What an agency pays us: a plan of three, or a trial of 14 days with everything in it (docs/logic.md, section 51).
-- Stripe holds the subscription on our own account. The server reads it there and writes down here what it found, so a
-- message that never arrives changes nothing (src/lib/server/plan.ts). src/lib/plan.ts has the same plans for the screens.

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- Until the server can take payments nobody has to choose a plan, and nothing is limited.
create table public.plan_power (one boolean primary key default true check (one), since timestamptz not null default now());

create table public.subscriptions (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  plan text check (plan in ('solo', 'agency', 'studio')),
  -- none: a customer at Stripe who hasn't paid yet. late: the card was refused, and Stripe is still trying it.
  status text not null default 'none' check (status in ('none', 'active', 'late', 'ended')),
  -- Ours to give, without a payment.
  gift boolean not null default false,
  customer text unique,
  subscription text unique,
  -- When the next payment is, or the last day after a cancellation.
  period_end timestamptz,
  cancels boolean not null default false,
  -- When someone last left for the payment page, so a tab closed too early is still looked up.
  left_at timestamptz,
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint subscriptions_has_plan check (plan is not null or (status = 'none' and not gift))
);
alter table public.plan_power enable row level security;
alter table public.subscriptions enable row level security;
revoke all on public.plan_power, public.subscriptions from anon, authenticated;
grant all on public.plan_power, public.subscriptions to service_role;

-- off, gift, active, late, trial or ended.
create function public.plan_state(ws uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.plan_power) then 'off' when s.gift then 'gift' when s.status in ('active', 'late') then s.status
    when w.trial_ends_at > now() then 'trial' else 'ended' end
    from public.workspaces w left join public.subscriptions s on s.workspace_id = w.id where w.id = ws;
$$;
-- The plan whose limits count. A trial has everything. After the end it's the last one paid for.
create function public.plan_of(ws uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when public.plan_state(ws) in ('off', 'trial') then 'studio' else coalesce((select s.plan from public.subscriptions s where s.workspace_id = ws and s.status <> 'none' or s.workspace_id = ws and s.gift), 'studio') end;
$$;
create function public.plan_seats(p_plan text) returns int language sql immutable set search_path = '' as $$ select case p_plan when 'solo' then 2 when 'agency' then 10 else 30 end; $$;
create function public.plan_has(ws uuid, p_what text) returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_what in ('time', 'workload', 'rules', 'clients') then public.plan_of(ws) <> 'solo' when p_what in ('roles', 'private') then public.plan_of(ws) = 'studio' else true end;
$$;
create function public.plan_people(ws uuid) returns int language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.workspace_members m where m.workspace_id = ws)::int + (select count(*) from public.invites i where i.workspace_id = ws and i.accepted_at is null and i.expires_at > now())::int;
$$;

-- What the screens show. Null for someone who isn't on the team.
create function public.plan_now(p_ws uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('state', public.plan_state(p_ws), 'plan', public.plan_of(p_ws), 'chosen', s.plan, 'ends', case when public.plan_state(p_ws) in ('active', 'late') then s.period_end else w.trial_ends_at end,
      'cancels', coalesce(s.cancels, false), 'paid', coalesce(s.status in ('active', 'late'), false), 'billed', s.subscription is not null,
      -- Chosen during the trial, so nothing has been paid yet.
      'free', coalesce(s.status = 'active' and abs(extract(epoch from s.period_end - w.trial_ends_at)) < 60 and w.trial_ends_at > now(), false), 'people', public.plan_people(p_ws), 'seats', public.plan_seats(public.plan_of(p_ws)))
    from public.workspaces w left join public.subscriptions s on s.workspace_id = w.id where w.id = p_ws and public.is_member(p_ws);
$$;

-- The limits --------------------------------------------------------------------------------------------------------------
-- They stop what's new and never take anything away. What clients do and what the server does by itself has no person
-- behind it (auth.uid() is empty), so monthly payments, signatures and answers always go through.

create function public.plan_room() returns trigger language plpgsql security definer set search_path = '' as $$
declare n int; most int := public.plan_seats(public.plan_of(new.workspace_id));
begin
  if public.plan_state(new.workspace_id) = 'off' then return new; end if;
  -- One at a time, so two people can't take the last place.
  perform 1 from public.workspaces w where w.id = new.workspace_id for update;
  if tg_table_name = 'invites' then n := public.plan_people(new.workspace_id);
  else n := (select count(*) from public.workspace_members m where m.workspace_id = new.workspace_id); end if;
  if n >= most then raise exception 'Your plan includes % people. An owner can choose a larger one in Settings.', most; end if;
  return new;
end $$;
create trigger plan_room before insert on public.invites for each row execute function public.plan_room();
create trigger plan_room before insert on public.workspace_members for each row execute function public.plan_room();

create function public.plan_open() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.plan_state(new.workspace_id) = 'ended' then raise exception 'Your trial or plan has ended. An owner can choose a plan in Settings.'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['companies', 'deals', 'quotes', 'proposals', 'agreements', 'sales', 'projects', 'tasks', 'pages', 'forms'] loop
    execute format('create trigger a_plan_open before insert on public.%I for each row execute function public.plan_open()', t);
  end loop;
  -- A draft from before can still be written, and waits for a plan to go out.
  foreach t in array array['quotes', 'agreements', 'sales'] loop
    execute format('create trigger a_plan_sends before update of status on public.%I for each row when (old.status = ''draft'' and new.status = ''sent'') execute function public.plan_open()', t);
  end loop;
end $$;

create function public.plan_part() returns trigger language plpgsql security definer set search_path = '' as $$
declare what text := tg_argv[0]; n jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}' end;
begin
  if auth.uid() is null or public.plan_has(new.workspace_id, what) then return new; end if;
  -- Turning something on counts. Changing it otherwise, or turning it off, doesn't.
  if tg_nargs > 1 and (not coalesce((n ->> tg_argv[1])::boolean, false) or coalesce((o ->> tg_argv[1])::boolean, false)) then return new; end if;
  raise exception '%', case what when 'time' then 'Time tracking is part of the Agency plan' when 'rules' then 'Automations are part of the Agency plan' when 'clients' then 'Client pages are part of the Agency plan'
    when 'roles' then 'Your own roles are part of the Studio plan' else 'Private projects are part of the Studio plan' end;
end $$;
create trigger a_plan_part before insert on public.time_entries for each row execute function public.plan_part('time');
create trigger a_plan_part before insert on public.timers for each row execute function public.plan_part('time');
create trigger a_plan_part before insert or update on public.task_rules for each row execute function public.plan_part('rules', 'is_on');
create trigger a_plan_part before insert or update on public.project_shares for each row execute function public.plan_part('clients', 'is_on');
create trigger a_plan_part before insert on public.project_guests for each row execute function public.plan_part('clients');
create trigger a_plan_part before insert on public.roles for each row execute function public.plan_part('roles');
create trigger a_plan_part before insert or update on public.projects for each row execute function public.plan_part('private', 'private');

-- Automations and client pages rest on a plan without them, and go on by themselves on one with them.
select public.patch_function('public.rules_run(uuid, text[], uuid, date)', $a$or t.trashed_at is not null or t.archived_at is not null then return; end if;$a$, $b$or t.trashed_at is not null or t.archived_at is not null or not public.plan_has(t.workspace_id, 'rules') then return; end if;$b$);
-- A copy of a project on a plan without automations brings them along, turned off.
select public.patch_function('public.project_fill(uuid, jsonb, date)', $a$(z.r ->> 'is_on')::boolean, z.r ->> 'trigger'$a$, $b$(z.r ->> 'is_on')::boolean and public.plan_has(p.workspace_id, 'rules'), z.r ->> 'trigger'$b$);
select public.patch_function('public.client_shared(text)', $a$and x.is_on$a$, $b$and x.is_on and public.plan_has(x.workspace_id, 'clients')$b$);
select public.patch_function('public.client_open(text)', $a$and x.is_on$a$, $b$and x.is_on and public.plan_has(x.workspace_id, 'clients')$b$);
select public.patch_function('public.guest_open(uuid)', $a$and g.user_id = auth.uid()$a$, $b$and g.user_id = auth.uid() and public.plan_has(g.workspace_id, 'clients')$b$);

-- The server's side ---------------------------------------------------------------------------------------------------------

-- Plans begin the first time the server can take payments. Every agency that's here already then gets a whole trial.
create function public.plans_begin() returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.plan_power default values on conflict do nothing;
  if not found then return false; end if;
  update public.workspaces set trial_ends_at = greatest(trial_ends_at, now() + interval '14 days');
  return true;
end $$;

-- What the payment page needs. Only for an owner, and never for a plan the team doesn't fit in.
create function public.plan_pick(p_ws uuid, p_plan text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int := public.plan_people(p_ws);
begin
  if not public.is_owner(p_ws) then raise exception 'Only an owner can change the plan'; end if;
  if p_plan is not null and p_plan not in ('solo', 'agency', 'studio') then raise exception 'Choose a plan'; end if;
  if p_plan is not null and n > public.plan_seats(p_plan) then raise exception 'This plan includes % people, and your team has % with open invitations', public.plan_seats(p_plan), n; end if;
  return (select jsonb_build_object('agency', w.name, 'email', (select u.email from auth.users u where u.id = auth.uid()), 'trial', w.trial_ends_at, 'customer', s.customer, 'subscription', s.subscription, 'status', coalesce(s.status, 'none'), 'gift', coalesce(s.gift, false))
    from public.workspaces w left join public.subscriptions s on s.workspace_id = w.id where w.id = p_ws);
end $$;

create function public.plan_customer(p_ws uuid, p_customer text) returns void language sql security definer set search_path = '' as $$
  insert into public.subscriptions (workspace_id, customer, left_at) values (p_ws, p_customer, now()) on conflict (workspace_id) do update set customer = excluded.customer, left_at = now();
$$;

-- What Stripe says now. No subscription there leaves an agency that never paid as it was.
create function public.plan_found(p_customer text, p_plan text, p_status text, p_subscription text, p_ends timestamptz, p_cancels boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions;
begin
  select * into s from public.subscriptions x where x.customer = p_customer for update;
  if s.workspace_id is null then return; end if;
  update public.subscriptions x set checked_at = now(), plan = coalesce(p_plan, x.plan), status = case when p_status = 'none' and x.status <> 'none' then 'ended' else p_status end,
      subscription = coalesce(p_subscription, x.subscription), period_end = coalesce(p_ends, x.period_end), cancels = coalesce(p_cancels, false),
      left_at = case when p_status = 'none' then x.left_at end where x.workspace_id = s.workspace_id;
  if p_status = 'late' and s.status <> 'late' then
    perform public.mail_put(s.workspace_id, 'plan_late', 'plan_late:' || p_subscription || ':' || coalesce(p_ends::date::text, ''), public.mail_teammate(s.workspace_id, null, 'owner'), null, null, null, null, null, jsonb_build_object('plan', p_plan));
  end if;
end $$;

-- Whom to ask Stripe about: whoever just left for the payment page, a period that's over, a refused card, and everyone twice a day.
create function public.plans_due(p_now timestamptz default now()) returns setof text language sql stable security definer set search_path = '' as $$
  select s.customer from public.subscriptions s where s.customer is not null and (
      s.left_at > p_now - interval '2 days' and s.checked_at < p_now - interval '10 minutes'
      or s.status in ('active', 'late') and (s.checked_at < p_now - interval '12 hours' or s.checked_at < p_now - interval '1 hour' and (s.status = 'late' or s.period_end < p_now)))
    order by s.checked_at limit 500;
$$;

-- Three days before a trial ends, and when it has.
create function public.plans_tick(p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
declare w public.workspaces; k text;
begin
  if not exists (select 1 from public.plan_power) then return; end if;
  for w in select x.* from public.workspaces x left join public.subscriptions s on s.workspace_id = x.id where x.trial_ends_at between p_now - interval '3 days' and p_now + interval '3 days' and coalesce(s.status, 'none') = 'none' and not coalesce(s.gift, false) loop
    k := case when w.trial_ends_at > p_now then 'plan_soon' else 'plan_ended' end;
    perform public.mail_put(w.id, k, k || ':' || w.id || ':' || w.trial_ends_at::date, public.mail_teammate(w.id, null, 'owner'), null, null, null, null, null, jsonb_build_object('ends', w.trial_ends_at));
  end loop;
end $$;

-- By the owner's address, for deploy/plan.mjs. No plan takes the gift back.
create function public.plan_gift(p_email text, p_plan text, p_name text default null) returns text language plpgsql security definer set search_path = '' as $$
declare w public.workspaces; n int;
begin
  select count(*) into n from public.workspace_members m join auth.users u on u.id = m.user_id join public.workspaces x on x.id = m.workspace_id
    where m.role = 'owner' and lower(u.email) = lower(btrim(p_email)) and (p_name is null or lower(x.name) = lower(btrim(p_name)));
  if n = 0 then raise exception 'No agency found for this owner'; end if;
  if n > 1 then raise exception 'This person owns % agencies. Add the name of one.', n; end if;
  select x.* into w from public.workspace_members m join auth.users u on u.id = m.user_id join public.workspaces x on x.id = m.workspace_id
    where m.role = 'owner' and lower(u.email) = lower(btrim(p_email)) and (p_name is null or lower(x.name) = lower(btrim(p_name)));
  insert into public.subscriptions as s (workspace_id, plan, gift) select w.id, p_plan, true where p_plan is not null on conflict (workspace_id) do update set gift = true, plan = excluded.plan;
  if p_plan is null then update public.subscriptions s set gift = false where s.workspace_id = w.id; end if;
  return w.name;
end $$;

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''plan_soon''::text, ''plan_ended''::text, ''plan_late''::text, ');
end $$;

drop function public.patch_function(text, text, text);
revoke execute on function public.plan_state(uuid), public.plan_of(uuid), public.plan_seats(text), public.plan_has(uuid, text), public.plan_people(uuid), public.plan_now(uuid), public.plan_room(), public.plan_open(), public.plan_part(), public.plans_begin(),
  public.plan_pick(uuid, text), public.plan_customer(uuid, text), public.plan_found(text, text, text, text, timestamptz, boolean), public.plans_due(timestamptz), public.plans_tick(timestamptz), public.plan_gift(text, text, text) from public, anon, authenticated;
grant execute on function public.plan_now(uuid), public.plan_pick(uuid, text) to authenticated;
grant execute on function public.plans_begin(), public.plan_customer(uuid, text), public.plan_found(text, text, text, text, timestamptz, boolean), public.plans_due(timestamptz), public.plans_tick(timestamptz), public.plan_gift(text, text, text) to service_role;
