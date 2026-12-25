-- Emails (docs/logic.md, section 16). Whatever makes an email necessary also puts it in this list, in the same step, so one is
-- never forgotten and never made twice. The server sends what's here (src/lib/server/mail.ts) and writes down how it went.

create table public.emails (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('quote', 'quote_reminder', 'quote_unpaid', 'quote_paid', 'receipt', 'card_failed', 'price_change', 'price_lower', 'amount_notice',
    'meeting_booked', 'meeting_moved', 'meeting_cancelled', 'meeting_reminder', 'invite',
    'team_paid', 'team_declined', 'team_card', 'team_dispute', 'team_booked', 'team_moved', 'team_cancelled')),
  -- What makes it this email and no other. The same event a second time finds it here and adds nothing.
  once text not null unique,
  to_email text not null,
  to_name text not null default '',
  -- Answers go to a person, never to us.
  reply_to text,
  company_id uuid references public.companies (id) on delete cascade,
  quote_id uuid references public.quotes (id) on delete cascade,
  meeting_id uuid references public.meetings (id) on delete cascade,
  data jsonb not null default '{}',
  -- skipped: no longer true when its turn came. bounced: the address refused it. spam: the reader marked it as such.
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'skipped', 'failed', 'bounced', 'spam')),
  due_at timestamptz not null default now(),
  claimed_at timestamptz,
  tries int not null default 0,
  problem text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index emails_due on public.emails (due_at) where state = 'waiting';
create index emails_quote on public.emails (quote_id, created_at);
create index emails_meeting on public.emails (meeting_id, created_at);
create index emails_company on public.emails (company_id, created_at desc);
alter table public.emails enable row level security;
create policy "members read" on public.emails for select to authenticated using (public.is_member(workspace_id));
-- Not `data`: until an invitation is sent, its link is in there.
grant select (id, workspace_id, kind, to_email, to_name, company_id, quote_id, meeting_id, state, problem, created_at, sent_at) on public.emails to authenticated;
grant all on public.emails to service_role;

alter table public.workspaces add column reminders boolean not null default true;
grant update (reminders) on public.workspaces to authenticated;

-- Whether the server can send. While it can't, nothing is listed, so turning emails on never sends last month's.
create table public.mail_power (one boolean primary key default true check (one), is_on boolean not null default false);
insert into public.mail_power default values;
alter table public.mail_power enable row level security;
grant all on public.mail_power to service_role;
create function public.mail_switch(p_on boolean) returns void language sql security definer set search_path = '' as $$
  update public.mail_power set is_on = p_on where is_on <> p_on;
$$;

create function public.mail_put(p_ws uuid, p_kind text, p_once text, p_to text, p_name text, p_reply text, p_company uuid, p_quote uuid, p_meeting uuid, p_data jsonb default '{}', p_at timestamptz default now(), p_wait interval default '0') returns void language sql security definer set search_path = '' as $$
  insert into public.emails (workspace_id, kind, once, to_email, to_name, reply_to, company_id, quote_id, meeting_id, data, created_at, due_at)
    select p_ws, p_kind, p_once, p_to, coalesce(p_name, ''), p_reply, p_company, p_quote, p_meeting, p_data, p_at, now() + p_wait
      where p_to is not null and (select x.is_on from public.mail_power x)
    on conflict (once) do nothing;
$$;

-- Who an answer goes to, and who hears about it: this teammate while they're on the team, else the first owner.
create function public.mail_teammate(p_ws uuid, p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select u.email::text from public.workspace_members m join auth.users u on u.id = m.user_id
    where m.workspace_id = p_ws and (m.user_id = p_user or m.role = 'owner') order by (m.user_id = p_user) desc nulls last, m.created_at limit 1;
$$;
-- Who pays for a client: whoever signed what they pay for now, at the address we have for them today.
create function public.mail_payer(p_company uuid) returns table (email text, name text) language sql stable security definer set search_path = '' as $$
  select coalesce(c.email, q.signature ->> 'email'), coalesce(c.name, q.signature ->> 'name') from public.billing_parts p join public.quotes q on q.id = p.quote_id left join public.contacts c on c.id = q.contact_id
    where p.company_id = p_company order by p.ended_on is not null, p.created_at desc limit 1;
$$;

-- What happened, and the email it needs -------------------------------------------------------------------------------
-- An email that can't be listed must never undo a payment or a signature, so each of these only warns.

create function public.mail_quote() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.contacts; mate text; to_ text; client text;
begin
  select * into c from public.contacts x where x.id = new.contact_id;
  mate := public.mail_teammate(new.workspace_id, new.created_by);
  to_ := coalesce(c.email, new.signature ->> 'email');
  select x.name into client from public.companies x where x.id = new.company_id;
  if new.status = 'sent' and old.status = 'draft' then
    perform public.mail_put(new.workspace_id, 'quote', 'quote:' || new.id || ':' || new.version, to_, c.name, mate, new.company_id, new.id, null, jsonb_build_object('version', new.version));
  elsif new.status = 'declined' and old.status <> 'declined' then
    perform public.mail_put(new.workspace_id, 'team_declined', 'declined:' || new.id || ':' || new.version, mate, null, to_, new.company_id, new.id, null, jsonb_build_object('reason', new.decline_reason, 'title', new.title));
  end if;
  if new.paid_at is not null and old.paid_at is null then
    perform public.mail_put(new.workspace_id, 'quote_paid', 'paid:' || new.id, to_, coalesce(c.name, new.signature ->> 'name'), mate, new.company_id, new.id, null);
    perform public.mail_put(new.workspace_id, 'team_paid', 'team-paid:' || new.id, mate, null, to_, new.company_id, new.id, null);
  end if;
  return null;
exception when others then
  raise warning 'Email for quote % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger mail after update of status, paid_at on public.quotes for each row execute function public.mail_quote();

-- One receipt per charge, whatever number of invoices it paid.
create function public.mail_receipt() returns trigger language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  select * into p from public.mail_payer(new.company_id);
  perform public.mail_put(new.workspace_id, 'receipt', 'receipt:' || new.id, p.email, p.name, public.mail_teammate(new.workspace_id, null), new.company_id, null, null,
    jsonb_build_object('amount', new.amount, 'currency', new.currency, 'invoices', (select jsonb_agg(i.token order by i.number) from public.invoices i where i.collection_id = new.id and i.status = 'paid')));
  return null;
exception when others then
  raise warning 'Receipt for % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger mail after update of state on public.collections for each row when (new.state = 'done' and old.state <> 'done' and new.amount > 0) execute function public.mail_receipt();

create function public.mail_billing() returns trigger language plpgsql security definer set search_path = '' as $$
declare p record; mate text; stopped boolean; facts jsonb;
begin
  select * into p from public.mail_payer(new.company_id);
  mate := public.mail_teammate(new.workspace_id, null);
  -- A charge was refused: the first time in a run, and again when we stop trying. In between the client already knows.
  if new.failed_on is not null and new.failure is not null and (old.failed_on is null or new.retry_on is distinct from old.retry_on) then
    stopped := new.retry_on is null;
    -- The run started when it first failed, or when a new month joined, which sets both days to that month's.
    if stopped or old.failed_on is null or (old.retry_on = old.failed_on and new.retry_on > old.retry_on) then
      facts := jsonb_build_object('failure', new.failure, 'next', new.retry_on, 'card', new.needs_card);
      perform public.mail_put(new.workspace_id, 'card_failed', 'card:' || new.company_id || ':' || new.failed_on || case when stopped then ':last' else '' end, p.email, p.name, mate, new.company_id, null, null, facts);
      if stopped then perform public.mail_put(new.workspace_id, 'team_card', 'team-card:' || new.company_id || ':' || new.failed_on, mate, null, p.email, new.company_id, null, null, facts); end if;
    end if;
  end if;
  -- A lower total starts by itself. A few changes in a row are one email, ten minutes after the first.
  if new.monthly < old.monthly and old.status <> 'ended' and new.status <> 'ended' then
    if not exists (select 1 from public.emails e where e.company_id = new.company_id and e.kind = 'price_lower' and e.state = 'waiting' and e.claimed_at is null) then
      perform public.mail_put(new.workspace_id, 'price_lower', 'lower:' || gen_random_uuid(), p.email, p.name, mate, new.company_id, null, null, jsonb_build_object('was', old.monthly), now(), '10 minutes');
    end if;
  end if;
  return null;
exception when others then
  raise warning 'Email for billing of % not listed: %', new.company_id, sqlerrm;
  return null;
end $$;
create trigger mail after update of failed_on, retry_on, monthly on public.billing for each row execute function public.mail_billing();

create function public.mail_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  select * into p from public.mail_payer(new.company_id);
  perform public.mail_put(new.workspace_id, 'price_change', 'change:' || new.id, p.email, p.name, public.mail_teammate(new.workspace_id, new.created_by), new.company_id, null, null, jsonb_build_object('change', new.id));
  return null;
exception when others then
  raise warning 'Email for price change % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger mail after insert on public.billing_changes for each row when (new.state = 'open') execute function public.mail_change();

create function public.mail_dispute() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.mail_put(new.workspace_id, 'team_dispute', 'dispute:' || new.id, public.mail_teammate(new.workspace_id, null), null, null, new.company_id, null, null,
    jsonb_build_object('amount', new.amount, 'currency', new.currency, 'on', (new.paid_at at time zone (select w.timezone from public.workspaces w where w.id = new.workspace_id))::date));
  return null;
exception when others then
  raise warning 'Email for dispute of % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger mail after update of disputed on public.payments for each row when (new.disputed and not old.disputed) execute function public.mail_dispute();

-- Both sides hear of a booking, a new time and a cancellation, except the teammate who cancelled it themselves.
create function public.mail_meeting() returns trigger language plpgsql security definer set search_path = '' as $$
declare host text; what text; facts jsonb;
begin
  what := case when tg_op = 'INSERT' then 'booked' when new.status = 'cancelled' and old.status <> 'cancelled' then 'cancelled' when new.start_at <> old.start_at then 'moved' end;
  if what is null then return null; end if;
  select u.email into host from auth.users u where u.id = new.host_id;
  facts := jsonb_build_object('moves', new.moves);
  if tg_op = 'UPDATE' then facts := facts || jsonb_build_object('was', old.start_at); end if;
  perform public.mail_put(new.workspace_id, 'meeting_' || what, 'meeting:' || new.id || ':' || new.moves, new.email, new.name, host, new.company_id, null, new.id, facts);
  if new.cancelled_by is distinct from 'host' or new.host_id is distinct from auth.uid() then
    perform public.mail_put(new.workspace_id, 'team_' || what, 'team-meeting:' || new.id || ':' || new.moves, host, null, new.email, new.company_id, null, new.id, facts);
  end if;
  return null;
exception when others then
  raise warning 'Email for meeting % not listed: %', new.id, sqlerrm;
  return null;
end $$;
create trigger mail after insert or update of start_at, status on public.meetings for each row execute function public.mail_meeting();

-- What time makes necessary --------------------------------------------------------------------------------------------

-- Reminders and notices that are due. Safe to run at any time, and twice at once.
create function public.mail_tick(p_now timestamptz default now()) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select x.is_on from public.mail_power x) then return; end if;

  -- Quotes and signatures waiting for the client, in the agency's working hours. Never two emails about one quote in a day.
  perform public.mail_put(q.workspace_id, case when q.status = 'signed' then 'quote_unpaid' else 'quote_reminder' end, 'remind:' || q.id || ':' || q.version || ':' || y.why, c.email, c.name,
      public.mail_teammate(q.workspace_id, q.created_by), q.company_id, q.id, null, jsonb_build_object('version', q.version, 'why', split_part(y.why, ':', 1)), p_now)
    from public.quotes q join public.workspaces w on w.id = q.workspace_id join public.contacts c on c.id = q.contact_id
      cross join lateral (select p_now at time zone w.timezone as t) l
      cross join lateral (select case
        when q.status = 'signed' then (select 'unpaid:' || n from unnest(array[7, 3, 1]) n where p_now >= q.signed_at + make_interval(days => n) and p_now < q.signed_at + make_interval(days => n + 2) limit 1)
        when q.expires_on = l.t::date + 1 and q.sent_at < p_now - interval '1 day' then 'expiring:' || q.expires_on
        when q.status = 'viewed' and q.viewed_at <= p_now - interval '3 days' then 'unsigned'
        when q.status = 'sent' and q.sent_at <= p_now - interval '3 days' then 'unopened' end why) y
    where w.reminders and y.why is not null and l.t::time between '09:00' and '17:59' and q.paid_at is null
      and case when q.status = 'signed' then q.pay_by >= l.t::date else q.status in ('sent', 'viewed') and q.expires_on >= l.t::date end
      and not exists (select 1 from public.emails e where e.quote_id = q.id and e.kind in ('quote', 'quote_reminder', 'quote_unpaid') and e.created_at > p_now - interval '20 hours')
      and (q.status = 'signed' or 3 > (select count(*) from public.emails e where e.quote_id = q.id and e.kind = 'quote_reminder' and e.created_at >= q.sent_at and e.data ->> 'why' <> 'manual'))
      -- An address that refused the last email doesn't get another by itself.
      and coalesce((select e.state from public.emails e where e.workspace_id = q.workspace_id and e.to_email = c.email order by e.created_at desc limit 1), '') not in ('bounced', 'spam');

  -- The next charge isn't what the last one was.
  perform public.mail_put(b.workspace_id, 'amount_notice', 'amount:' || b.company_id || ':' || b.next_on, p.email, p.name, public.mail_teammate(b.workspace_id, null), b.company_id, null, null, jsonb_build_object('was', x.was, 'on', b.next_on), p_now)
    from public.billing b join public.workspaces w on w.id = b.workspace_id cross join lateral public.mail_payer(b.company_id) p
      cross join lateral (select coalesce((select i.amount from public.invoices i where i.company_id = b.company_id and i.quote_id is null order by i.due_on desc limit 1),
        -- Before the first monthly charge there's only what they signed for.
        (select a.month from public.pay_attempts a join public.quotes q on q.id = a.quote_id where q.company_id = b.company_id and a.state = 'done' and a.month > 0 order by a.created_at desc limit 1)) was) x
    where b.status = 'active' and x.was <> b.monthly and b.next_on between (p_now at time zone w.timezone)::date + 1 and (p_now at time zone w.timezone)::date + 3;

  -- Meetings: a day before, and an hour before. Not right after another email about the same meeting.
  perform public.mail_put(m.workspace_id, 'meeting_reminder', 'soon:' || m.id || ':' || m.moves || ':' || y.why, m.email, m.name, (select u.email::text from auth.users u where u.id = m.host_id), m.company_id, null, m.id,
      jsonb_build_object('moves', m.moves, 'why', y.why), p_now)
    from public.meetings m cross join lateral (select case when m.start_at <= p_now + interval '1 hour' then 'hour' when m.start_at > p_now + interval '3 hours' then 'day' end why) y
    where m.status = 'booked' and m.start_at > p_now and m.start_at <= p_now + interval '1 day' and y.why is not null
      and not exists (select 1 from public.emails e where e.meeting_id = m.id and e.kind like 'meeting%' and e.created_at > p_now - case y.why when 'hour' then interval '2 hours' else interval '12 hours' end);

  -- A server that stops every time at the same email must not try it for ever.
  update public.emails set state = 'failed', problem = coalesce(problem, 'Too many attempts') where state = 'waiting' and tries >= 8 and claimed_at < now() - interval '5 minutes';
end $$;

-- "Send reminder", and "Send again" after an address was corrected.
create function public.quote_remind(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare q public.quotes; c public.contacts; today date;
begin
  select * into q from public.quotes x where x.id = p_id for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Quote not found'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  today := public.agency_today(q.workspace_id);
  if q.paid_at is not null or q.status not in ('sent', 'viewed', 'signed') or (case when q.status = 'signed' then q.pay_by else q.expires_on end) < today then raise exception 'Only an open quote can be sent again'; end if;
  select * into c from public.contacts x where x.id = q.contact_id;
  if c.email is null then raise exception 'Signatory with an email address required'; end if;
  if exists (select 1 from public.emails e where e.quote_id = q.id and e.to_email = c.email and e.kind in ('quote', 'quote_reminder', 'quote_unpaid') and e.state in ('waiting', 'sent') and e.created_at > now() - interval '1 hour') then
    raise exception 'Already emailed within the last hour';
  end if;
  perform public.mail_put(q.workspace_id, case when q.status = 'signed' then 'quote_unpaid' else 'quote_reminder' end, 'manual:' || gen_random_uuid(), c.email, c.name, public.mail_teammate(q.workspace_id, auth.uid()), q.company_id, q.id, null,
    jsonb_build_object('version', q.version, 'why', 'manual'));
  return c.email;
end $$;

-- What the server calls -------------------------------------------------------------------------------------------------

-- The next email to send with what it says, or null. One that a stopped server left open comes back after five minutes.
create function public.mail_next() returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.emails;
begin
  update public.emails set claimed_at = now(), tries = tries + 1 where id = (select x.id from public.emails x where x.state = 'waiting' and x.due_at <= now() and x.tries < 8
    and (x.claimed_at is null or x.claimed_at < now() - interval '5 minutes') order by x.due_at limit 1 for update skip locked) returning * into e;
  if e.id is null then return null; end if;
  return (select jsonb_build_object('id', e.id, 'kind', e.kind, 'to', e.to_email, 'name', e.to_name, 'reply', e.reply_to, 'data', e.data, 'tries', e.tries, 'made', e.created_at, 'workspace', w.id, 'agency', w.name, 'logo', left(md5(w.logo), 8),
      'company', e.company_id, 'client', (select c.name from public.companies c where c.id = e.company_id),
      'quote', (select jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'version', q.version, 'token', q.token) from public.quotes q where q.id = e.quote_id),
      'bill', (select b.token from public.billing b where b.company_id = e.company_id),
      'meeting', (select jsonb_build_object('token', m.token, 'moves', m.moves, 'name', m.name, 'email', m.email, 'phone', m.phone, 'note', m.note, 'timezone', m.timezone, 'host', (select u.email from auth.users u where u.id = m.host_id),
        'host_timezone', (select h.timezone from public.hours h where h.workspace_id = m.workspace_id and h.user_id = m.host_id), 'by', m.cancelled_by) from public.meetings m where m.id = e.meeting_id))
    from public.workspaces w where w.id = e.workspace_id);
end $$;

-- How it went. An address that refuses it can be faster than our own note that it was sent, and that news stays.
create function public.mail_done(p_id uuid, p_state text, p_problem text default null) returns void language sql security definer set search_path = '' as $$
  update public.emails set state = case when state = 'waiting' then p_state else state end, sent_at = case when p_state = 'sent' then coalesce(sent_at, now()) else sent_at end, problem = coalesce(left(p_problem, 300), problem),
    -- The invitation's link was only here to be sent.
    data = data - 'token' where id = p_id;
$$;
-- Not now. p_free: nothing was wrong with the email itself, so it doesn't count as a try. After three days it's too late.
create function public.mail_later(p_id uuid, p_wait int, p_problem text, p_free boolean) returns void language sql security definer set search_path = '' as $$
  update public.emails set state = case when created_at < now() - interval '3 days' or (not p_free and tries >= 8) then 'failed' else state end,
    due_at = now() + make_interval(secs => p_wait), claimed_at = null, tries = tries - p_free::int, problem = left(p_problem, 300) where id = p_id and state = 'waiting';
$$;
-- What the email service reported later about one it had taken.
create function public.mail_news(p_id uuid, p_state text, p_problem text) returns void language sql security definer set search_path = '' as $$
  update public.emails set state = p_state, problem = left(p_problem, 300) where id = p_id and state in ('waiting', 'sent') and p_state in ('bounced', 'spam', 'failed');
$$;
create function public.workspace_logo(p_ws uuid) returns text language sql stable security definer set search_path = '' as $$
  select w.logo from public.workspaces w where w.id = p_ws;
$$;

grant execute on function public.quote_remind(uuid) to authenticated;
grant execute on function public.mail_switch(boolean), public.mail_tick(timestamptz), public.mail_next(), public.mail_done(uuid, text, text), public.mail_later(uuid, int, text, boolean), public.mail_news(uuid, text, text), public.workspace_logo(uuid) to service_role;
