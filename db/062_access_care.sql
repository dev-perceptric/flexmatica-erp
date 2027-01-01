-- Who gets in, and what the agency's own plan and log say about it (docs/logic.md, sections 11, 16, 49, 50 and 51).

-- Each pair is what a function holds once, and what comes in its place.
create function public.patch_function(p_name regprocedure, variadic p text[]) returns void language plpgsql set search_path = '' as $$
declare now_ text := pg_get_functiondef(p_name); i int := 1;
begin
  while i < cardinality(p) loop
    if length(now_) - length(replace(now_, p[i], '')) <> length(p[i]) then raise exception '% does not hold this once: %', p_name, p[i]; end if;
    now_ := replace(now_, p[i], p[i + 1]); i := i + 2;
  end loop;
  execute now_;
end $$;

-- ---- Invitations ----

-- A trial that invites thousands of strangers would put our sending address in everyone's spam.
create index emails_invites on public.emails (created_at) where kind in ('invite', 'guest_invite');
create function public.invites_most(p_ws uuid) returns int language sql stable security definer set search_path = '' as $$
  select case when public.plan_state(p_ws) in ('active', 'late', 'gift') then 100 else 25 end;
$$;
-- The invitation an address already got today, for the same team or the same project. Its link is erased once it's sent, and its
-- hash stays, so the link in their inbox can go on working.
create function public.invite_today(p_ws uuid, p_kind text, p_to text, p_project uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  -- One at a time, so two presses count as two.
  perform pg_advisory_xact_lock(hashtextextended('invite:' || p_ws::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('invites:' || auth.uid()::text, 0));
  return (select e.data from public.emails e where e.created_at > now() - interval '1 day' and e.kind = p_kind and e.workspace_id = p_ws and e.to_email = p_to and e.state in ('waiting', 'sent')
    and (p_project is null or e.data ->> 'project_id' = p_project::text) order by e.created_at desc limit 1);
end $$;
-- Whether one more email may go out today. Someone with several agencies has one day's worth for all of them.
create function public.invite_room(p_ws uuid, p_to text) returns void language plpgsql security definer set search_path = '' as $$
declare most int := public.invites_most(p_ws); me text := (select u.email::text from auth.users u where u.id = auth.uid());
begin
  if most <= (select count(*) from public.emails e where e.created_at > now() - interval '1 day' and e.kind in ('invite', 'guest_invite') and (e.workspace_id = p_ws or e.reply_to = me)) then
    raise exception 'Your agency can send % invitations a day, and today''s are used up. Please try again tomorrow.', most;
  end if;
  if 5 <= (select count(*) from public.emails e where e.created_at > now() - interval '1 day' and e.kind in ('invite', 'guest_invite') and e.to_email = p_to) then
    raise exception 'This address already got several invitations today. Please try again tomorrow.';
  end if;
end $$;

-- As before (001, 006). Someone invited again within a day gets no second email: the link they have works for the new invitation.
-- The answer is then empty, because nobody but them knows that link.
create or replace function public.invite_create(p_ws uuid, p_email text, p_role text default 'member') returns text language plpgsql security definer set search_path = '' as $$
declare token text := public.long_key(); addr text := lower(btrim(p_email)); had jsonb; hash bytea := sha256(convert_to(token, 'UTF8'));
begin
  if not public.is_admin(p_ws) then raise exception 'Only owners and admins can invite people'; end if;
  if addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a full email address'; end if;
  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws and lower(u.email) = addr) then raise exception 'Already a team member'; end if;
  had := public.invite_today(p_ws, 'invite', addr, null);
  hash := case when had is null then hash else coalesce(decode(had ->> 'hash', 'hex'), (select i.token_hash from public.invites i where i.workspace_id = p_ws and lower(i.email) = addr and i.accepted_at is null), hash) end;
  if hash <> sha256(convert_to(token, 'UTF8')) then
    update public.invites i set token_hash = hash, role = p_role, role_id = null, invited_by = auth.uid(), expires_at = now() + interval '14 days' where i.workspace_id = p_ws and lower(i.email) = addr and i.accepted_at is null;
    if not found then
      -- Cancelled, or used by someone who left again.
      delete from public.invites i where i.token_hash = hash;
      insert into public.invites (workspace_id, email, role, token_hash, invited_by) values (p_ws, addr, p_role, hash, auth.uid());
    end if;
    return had ->> 'token';
  end if;
  perform public.invite_room(p_ws, addr);
  delete from public.invites i where i.workspace_id = p_ws and lower(i.email) = addr and i.accepted_at is null;
  insert into public.invites (workspace_id, email, role, token_hash, invited_by) values (p_ws, addr, p_role, hash, auth.uid());
  -- The link by email (db/006_emails.sql), when emails are on.
  perform public.mail_put(p_ws, 'invite', 'invite:' || gen_random_uuid(), addr, null, (select u.email::text from auth.users u where u.id = auth.uid()), null, null, null, jsonb_build_object('token', token, 'hash', encode(hash, 'hex')));
  return token;
end $$;
create or replace function public.invite_as(p_ws uuid, p_email text, p_role uuid) returns text language plpgsql security definer set search_path = '' as $$
declare token text := public.invite_create(p_ws, p_email, 'member');
begin
  if not exists (select 1 from public.roles r where r.id = p_role and r.workspace_id = p_ws) then raise exception 'This role is gone'; end if;
  update public.invites i set role_id = p_role where i.workspace_id = p_ws and lower(i.email) = lower(btrim(p_email)) and i.accepted_at is null;
  return token;
end $$;

alter table public.project_guests add column invited_by uuid default auth.uid() references auth.users (id) on delete set null;
select public.patch_function('public.guest_invite(uuid, text, text)', $a$g public.project_guests;
begin$a$, $b$g public.project_guests; had jsonb; hash bytea := sha256(convert_to(key, 'UTF8'));
begin$b$,
$a$  insert into public.project_guests (workspace_id, project_id, email, role, token_hash) values (p.workspace_id, p.id, addr, p_role, sha256(convert_to(key, 'UTF8')))$a$,
$b$  -- As for the team: one email a day, and the link they have goes on working.
  had := public.invite_today(p.workspace_id, 'guest_invite', addr, p.id);
  if had is not null then hash := coalesce(decode(had ->> 'hash', 'hex'), hash);
  elsif not exists (select 1 from public.project_guests x where x.project_id = p.id and x.email = addr and x.user_id is not null) then perform public.invite_room(p.workspace_id, addr); end if;
  insert into public.project_guests (workspace_id, project_id, email, role, token_hash) values (p.workspace_id, p.id, addr, p_role, hash)$b$,
$a$else project_guests.token_hash end, expires_at$a$, $b$else project_guests.token_hash end, invited_by = excluded.invited_by, expires_at$b$,
$a$  if g.user_id is not null then return null; end if;$a$, $b$  if g.user_id is not null then return null; end if;
  -- They follow the link they have. Nobody else knows it, so there's none to hand out.
  if had is not null then return coalesce(had ->> 'token', ''); end if;$b$,
$a$jsonb_build_object('token', key, 'project', p.name)$a$, $b$jsonb_build_object('token', key, 'hash', encode(hash, 'hex'), 'project', p.name, 'project_id', p.id)$b$);

-- A cancelled invitation that still waits to be sent doesn't go out.
create function public.invite_unsent() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.emails e where e.workspace_id = old.workspace_id and e.kind = tg_argv[0] and e.to_email = lower(old.email) and e.state = 'waiting' and e.data ->> 'hash' = encode(old.token_hash, 'hex');
  return null;
end $$;
create trigger unsent after delete on public.invites for each row when (old.accepted_at is null) execute function public.invite_unsent('invite');
create trigger unsent after delete on public.project_guests for each row when (old.user_id is null) execute function public.invite_unsent('guest_invite');

-- Who leaves, or isn't an admin any more, can't let anyone in, and neither can the invitations they sent.
create function public.invites_end() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.invites i where i.workspace_id = old.workspace_id and i.invited_by = old.user_id and i.accepted_at is null;
  delete from public.project_guests g where g.workspace_id = old.workspace_id and g.invited_by = old.user_id and g.user_id is null
    and (tg_op = 'DELETE' or not exists (select 1 from public.projects p where p.id = g.project_id and p.lead_id = old.user_id));
  return null;
end $$;
create trigger left_invites after delete on public.workspace_members for each row execute function public.invites_end();
create trigger down_invites after update of role on public.workspace_members for each row when (new.role = 'member' and old.role <> 'member') execute function public.invites_end();
-- Also the ones from before this file.
select public.patch_function('public.invite_accept(text)', $a$inv.expires_at < now() then$a$, $b$inv.expires_at < now()
    or not exists (select 1 from public.workspace_members m where m.workspace_id = inv.workspace_id and m.user_id = inv.invited_by and m.role in ('owner', 'admin')) then$b$);

-- Invitations let quotes, receipts and everything else go first.
select public.patch_function('public.mail_next()', $a$order by x.workspace_id is not null, x.due_at$a$, $b$order by x.workspace_id is not null, x.kind in ('invite', 'guest_invite'), x.due_at$b$);

-- ---- Accounts ----

-- As before (008), and for a new address: one link to the address they have and one to the new one. Both have to be used.
create or replace function public.account_mail(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare to_ text := event #>> '{user,email}'; act text := event #>> '{email_data,email_action_type}'; token text := event #>> '{email_data,token_hash}'; new_ text := event #>> '{user,new_email}'; of_old text := event #>> '{email_data,token_hash_new}';
  next_ text := nullif(regexp_replace(coalesce(event #>> '{email_data,redirect_to}', ''), '^[a-z]+://[^/?#]*', ''), ''); list jsonb; m jsonb;
begin
  -- The sign-in service calls the old address's link the new one.
  list := case act when 'signup' then jsonb_build_array(jsonb_build_object('kind', 'account_confirm', 'to', to_, 'token', token)) when 'recovery' then jsonb_build_array(jsonb_build_object('kind', 'account_password', 'to', to_, 'token', token))
    when 'email_change' then jsonb_build_array(jsonb_build_object('kind', 'account_leave', 'to', to_, 'token', of_old, 'other', new_), jsonb_build_object('kind', 'account_move', 'to', new_, 'token', token, 'other', to_)) end;
  if list is null or exists (select 1 from jsonb_array_elements(list) x where coalesce(x ->> 'to', '') = '' or coalesce(x ->> 'token', '') = '') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Not available'));
  end if;
  if not (select x.is_on from public.mail_power x) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 503, 'message', case act when 'signup' then 'New accounts are not open yet' else 'Emails are not available yet' end));
  end if;
  -- Nobody can use us to fill a stranger's inbox, or to use up a day's emails.
  if exists (select 1 from jsonb_array_elements(list) x where 5 <= (select count(*) from public.emails e where e.workspace_id is null and e.to_email = x ->> 'to' and e.created_at > now() - interval '1 hour'))
    or 500 <= (select count(*) from public.emails e where e.workspace_id is null and e.created_at > now() - interval '1 hour') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 429, 'message', 'Too many emails. Please try again in an hour'));
  end if;
  delete from public.emails e where e.workspace_id is null and e.created_at < now() - interval '30 days';
  for m in select * from jsonb_array_elements(list) loop
    insert into public.emails (kind, once, to_email, data) values (m ->> 'kind', 'account:' || (m ->> 'token'), m ->> 'to',
      -- Only the page to go on to, never another site's address.
      jsonb_build_object('token', m ->> 'token', 'next', next_) || case when m ? 'other' then jsonb_build_object('other', m ->> 'other') else '{}' end)
      on conflict (once) do nothing;
  end loop;
  return '{}'::jsonb;
end $$;
grant execute on function public.account_mail(jsonb) to service_role;

-- Someone signs up with an address that has an account. The sign-in service sends nothing then, and the page can't say it without
-- telling strangers who has an account here. So the owner of the address hears it by email (src/app/auth/v1/signup/route.ts).
create function public.account_exists(p_email text, p_next text default null) returns void language plpgsql security definer set search_path = '' as $$
declare to_ text := lower(btrim(p_email));
begin
  if not (select x.is_on from public.mail_power x) or not exists (select 1 from auth.users u where u.email = to_ and u.email_confirmed_at is not null) then return; end if;
  -- One every ten minutes, and never so many that a forgotten password can't be asked for.
  if exists (select 1 from public.emails e where e.workspace_id is null and e.to_email = to_ and e.kind = 'account_exists' and e.created_at > now() - interval '10 minutes')
    or 3 <= (select count(*) from public.emails e where e.workspace_id is null and e.to_email = to_ and e.created_at > now() - interval '1 hour')
    or 250 <= (select count(*) from public.emails e where e.workspace_id is null and e.created_at > now() - interval '1 hour') then return; end if;
  insert into public.emails (kind, once, to_email, data) values ('account_exists', 'account:' || gen_random_uuid(), to_, jsonb_build_object('next', case when p_next ~ '^/[^/\\]' and length(p_next) <= 300 then p_next end));
end $$;

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''account_exists''::text, ''account_leave''::text, ''account_move''::text, ');
end $$;

-- What waits for the old address goes on to the new one, which its owner has confirmed from both.
create function public.account_moved() returns trigger language plpgsql security definer set search_path = '' as $$
declare was text := lower(old.email); now_ text := lower(new.email);
begin
  -- Not "update of email": the sign-in service changes that column itself in its own updates.
  if was is null or now_ is null or was = now_ then return null; end if;
  delete from public.invites i where lower(i.email) = was and i.accepted_at is null and exists (select 1 from public.invites o where o.workspace_id = i.workspace_id and o.accepted_at is null and lower(o.email) = now_);
  update public.invites i set email = now_ where lower(i.email) = was and i.accepted_at is null;
  delete from public.project_guests g where g.email = was and g.user_id is null and exists (select 1 from public.project_guests o where o.project_id = g.project_id and o.email = now_);
  update public.project_guests g set email = now_ where g.email = was and (g.user_id is null or g.user_id = new.id) and not exists (select 1 from public.project_guests o where o.project_id = g.project_id and o.email = now_);
  -- Only what goes to them as a teammate or a guest: an agency's client with the same address didn't ask for this.
  update public.emails e set to_email = now_ where e.state = 'waiting' and lower(e.to_email) = was and e.workspace_id is not null and (e.kind like 'team%' or e.kind like 'plan%' or e.kind in ('invite', 'guest_invite'));
  update public.emails e set reply_to = now_ where e.state = 'waiting' and lower(e.reply_to) = was;
  return null;
end $$;
create trigger moved after update on auth.users for each row execute function public.account_moved();

-- ---- Rules for the whole agency, and the log ----

-- One rule at a time, so two quick presses, or two owners, don't undo each other.
create function public.controls_rule(p_ws uuid, p_rule text, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_ws) then raise exception 'Only an owner can change this'; end if;
  insert into public.controls (workspace_id) values (p_ws) on conflict do nothing;
  update public.controls c set admins_only = array(select distinct x from unnest(case when p_on then c.admins_only || p_rule else array_remove(c.admins_only, p_rule) end) x order by x) where c.workspace_id = p_ws;
end $$;

-- What a person of the team did with money. Charges by the month and what clients do by themselves are in Billing.
create function public.log_money() returns trigger language plpgsql security definer set search_path = '' as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; r jsonb := coalesce(n, o); ws uuid := (r ->> 'workspace_id')::uuid; a jsonb; b jsonb; client uuid := (r ->> 'company_id')::uuid; no text := r ->> 'number';
begin
  if auth.uid() is null or tg_op = 'DELETE' and pg_trigger_depth() > 1 or not exists (select 1 from public.controls c where c.workspace_id = ws and c.log) then return null; end if;
  select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into a, b from unnest(string_to_array(tg_argv[1], ',')) k where tg_op <> 'UPDATE' or o -> k is distinct from n -> k;
  if a is null and b is null then return null; end if;
  if tg_table_name = 'refunds' then
    select y.company_id, (select string_agg(i.number::text, ', ' order by i.number) from public.invoices i where i.payment_id = y.id) into client, no from public.payments y where y.id = (r ->> 'payment_id')::uuid;
  end if;
  insert into public.changes (workspace_id, actor, what, did, item, was, now)
    values (ws, (select u.email::text from auth.users u where u.id = auth.uid()), tg_argv[0], case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'deleted' end,
      left(concat_ws(', ', no, (select c.name from public.companies c where c.id = client)), 300),
      -- Amounts mean little without their currency.
      case when o is not null then a end, case when n is not null then b || jsonb_strip_nulls(jsonb_build_object('currency', coalesce(r ->> 'currency', (select y.currency from public.payments y where y.id = (r ->> 'payment_id')::uuid)))) end);
  return null;
end $$;
create trigger z_log after update or delete on public.billing for each row execute function public.log_money('billing', 'status,ending,monthly');
create trigger z_log after update on public.invoices for each row when (old.status is distinct from new.status) execute function public.log_money('invoice', 'status,method');
create trigger z_log after update or delete on public.sales for each row execute function public.log_money('invoice plan', 'status,stopped_at');
create trigger z_log after insert on public.refunds for each row execute function public.log_money('refund', 'amount');
create trigger z_log after insert or update on public.billing_changes for each row execute function public.log_money('price increase', 'state');
-- Who deleted what, for what was left out.
create trigger z_log after delete on public.contracts for each row execute function public.log_change('contract template', 'name');
create trigger z_log after delete on public.proposals for each row execute function public.log_change('proposal template', 'name');
create trigger z_log after delete on public.forms for each row execute function public.log_change('form', 'name');
-- The drawing of the signature stays out of it.
create function public.log_signer() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.controls c where c.workspace_id = new.id and c.log) then
    insert into public.changes (workspace_id, actor, what, did, was, now) values (new.id, (select u.email::text from auth.users u where u.id = auth.uid()), 'signature', 'changed', jsonb_build_object('name', old.signer ->> 'name', 'title', old.signer ->> 'title'), jsonb_build_object('name', new.signer ->> 'name', 'title', new.signer ->> 'title'));
  end if;
  return null;
end $$;
create trigger z_log_signer after update on public.workspaces for each row when (old.signer is distinct from new.signer) execute function public.log_signer();
drop trigger z_log on public.workspaces;
create trigger z_log after insert or update or delete on public.workspaces for each row execute function public.log_change('agency', 'name,currency,timezone,country,pay_bank,pay_card,bill_name,bill_address,bill_tax,reminders,week_mail');

-- ---- The agency's own plan ----

-- What a smaller plan would put to rest right now, for the question before it's chosen.
create function public.plan_rests(p_ws uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.is_admin(p_ws) then jsonb_build_object(
    'pages', (select count(*) from public.project_shares s where s.workspace_id = p_ws and s.is_on), 'guests', (select count(distinct g.email) from public.project_guests g where g.workspace_id = p_ws),
    'rules', (select count(*) from public.task_rules r join public.projects p on p.id = r.project_id where r.workspace_id = p_ws and r.is_on and p.archived_at is null and 'rules' = any (p.parts)),
    'timers', (select count(*) from public.timers t where t.workspace_id = p_ws), 'roles', (select count(*) from public.roles r where r.workspace_id = p_ws), 'private', (select count(*) from public.projects p where p.workspace_id = p_ws and p.private and p.archived_at is null)) end;
$$;
-- A timer that already runs when the plan gets smaller can still be logged.
select public.patch_function('public.plan_part()', $a$if auth.uid() is null or public.plan_has(new.workspace_id, what) then$a$, $b$if auth.uid() is null or public.plan_has(new.workspace_id, what) or tg_table_name = 'time_entries' and current_setting('flex.time', true) = 'on' then$b$);

-- A plan we give stays the one we gave, whatever Stripe says about an older subscription.
select public.patch_function('public.plan_found(text, text, text, text, timestamptz, boolean)', $a$plan = coalesce(p_plan, x.plan)$a$, $b$plan = case when x.gift then x.plan else coalesce(p_plan, x.plan) end$b$);
-- And it's never given on top of one they pay for: they would go on paying. Cancelled but not over yet is fine.
select public.patch_function('public.plan_gift(text, text, text)', $a$  insert into public.subscriptions as s$a$, $b$  if p_plan is not null and exists (select 1 from public.subscriptions s where s.workspace_id = w.id and s.status in ('active', 'late') and not s.cancels) then
    raise exception '% pays for a plan at Stripe, and would go on paying. Nothing was changed. First let the owner cancel it in Settings, under Plan, Payment details. Then run this again.', w.name;
  end if;
  insert into public.subscriptions as s$b$,
  -- Stripe is asked again at once, because the plan written here was ours.
  $a$set gift = false where$a$, $b$set gift = false, checked_at = now() - interval '13 hours' where$b$);

drop function public.patch_function(regprocedure, text[]);
revoke execute on function public.invites_most(uuid), public.invite_today(uuid, text, text, uuid), public.invite_room(uuid, text), public.invite_unsent(), public.invites_end(), public.account_exists(text, text), public.account_moved(), public.controls_rule(uuid, text, boolean),
  public.log_money(), public.log_signer(), public.plan_rests(uuid) from public, anon, authenticated;
grant execute on function public.account_exists(text, text) to service_role;
grant execute on function public.controls_rule(uuid, text, boolean), public.plan_rests(uuid) to authenticated;
