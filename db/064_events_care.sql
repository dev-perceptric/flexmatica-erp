-- Emails, webhooks and the AI: nothing gets lost without someone hearing of it, and nothing goes out that isn't true any more
-- (docs/logic.md, sections 10, 16, 21, 22, 33, 39 and 46).

-- Each pair is what a function holds once, and what comes in its place. A function that gets another argument this way is made
-- next to the old one, which goes right after.
create function public.patch_function(p_name regprocedure, variadic p text[]) returns void language plpgsql set search_path = '' as $$
declare now_ text := pg_get_functiondef(p_name);
begin
  for i in 1 .. cardinality(p) by 2 loop
    if length(now_) - length(replace(now_, p[i], '')) <> length(p[i]) then raise exception '% does not hold this once: %', p_name, p[i]; end if;
    now_ := replace(now_, p[i], p[i + 1]);
  end loop;
  execute now_;
end $$;

-- Emails that didn't arrive ------------------------------------------------------------------------------------------------

create index emails_lost on public.emails (workspace_id, created_at) where state in ('bounced', 'failed', 'spam');
create index emails_to on public.emails (workspace_id, lower(to_email), created_at);

-- What can go out once more as it was: proof of something that's done. What still asks for something has its own reminder.
create function public.mail_repeats(p_kind text) returns boolean language sql immutable set search_path = '' as $$
  select p_kind in ('receipt', 'refund', 'quote_paid', 'quote_signed', 'quote_copy', 'quote_ready', 'agreement_copy');
$$;

-- An email that didn't arrive, until one does: to that address, or about the same thing to the same signatory, or to the same person
-- at their corrected address. One that reached someone else at the client changes nothing.
-- One that was sent again is dealt with at once, and comes back if it doesn't arrive either.
create function public.mail_lost(p_ws uuid) returns setof public.emails language sql stable security definer set search_path = '' as $$
  select distinct on (x.company_id, lower(x.to_email)) x.* from public.emails x
    where x.workspace_id = p_ws and x.company_id is not null and x.kind not like 'team%' and x.state in ('bounced', 'failed', 'spam') and x.created_at > now() - interval '21 days' and coalesce(x.sent_at, x.created_at) > now() - interval '14 days'
      and not exists (select 1 from public.emails y where y.company_id = x.company_id and (y.state = 'sent' or y.state = 'waiting' and y.data ? 'again') and y.kind not like 'team%' and coalesce(y.sent_at, y.created_at) > coalesce(x.sent_at, x.created_at)
        and (lower(y.to_email) = lower(x.to_email) or y.data ->> 'again' = coalesce(x.data ->> 'again', x.id::text)
          or coalesce(y.data ->> 'second', '') = coalesce(x.data ->> 'second', '') and (y.quote_id = x.quote_id or y.sale_id = x.sale_id or y.agreement_id = x.agreement_id or y.meeting_id = x.meeting_id)
          or x.to_name <> '' and y.to_name = x.to_name and not exists (select 1 from public.contacts c where c.company_id = x.company_id and lower(c.email) = lower(x.to_email))))
    order by x.company_id, lower(x.to_email), coalesce(x.sent_at, x.created_at) desc;
$$;
select public.patch_function('public.home_needs_agreed(uuid, date)',
  $a$'number', (select q.number from public.quotes q where q.id = e.quote_id), 'note', e.to_email, 'day', e.at)
      from (select distinct on (x.company_id) x.*, coalesce(x.sent_at, x.created_at) at from public.emails x where x.workspace_id = p_ws and x.company_id is not null and x.kind not like 'team%' and x.state in ('sent', 'bounced', 'failed')
        order by x.company_id, coalesce(x.sent_at, x.created_at) desc) e join public.companies c on c.id = e.company_id
      where e.state <> 'sent' and e.at > now() - interval '14 days'$a$,
  $b$'number', (select q.number from public.quotes q where q.id = e.quote_id), 'sale', e.sale_id, 'agreement', e.agreement_id, 'title', coalesce((select a.name from public.agreements a where a.id = e.agreement_id), (select 'Invoice ' || s.number from public.sales s where s.id = e.sale_id)),
        'email', e.id, 'again', public.mail_repeats(e.kind), 'spam', e.state = 'spam', 'note', e.to_email, 'day', e.at)
      from (select x.*, coalesce(x.sent_at, x.created_at) at from public.mail_lost(p_ws) x) e join public.companies c on c.id = e.company_id$b$,
  '-- An email that didn''t arrive, until a later one to this client does.', '-- An email that didn''t arrive, until one does.');

-- Addresses of the team, and of people who were invited, that refuse what we send. Owners and admins see it in the app. Nobody is
-- emailed about it, so an address that's gone never causes more emails.
create function public.mail_refused(p_ws uuid) returns table (email text, state text, at timestamptz) language sql stable security definer set search_path = '' as $$
  select distinct on (lower(x.to_email)) lower(x.to_email), x.state, coalesce(x.sent_at, x.created_at) from public.emails x
    where x.workspace_id = p_ws and x.state in ('bounced', 'failed', 'spam') and (x.kind like 'team%' or x.kind like 'plan%' or x.kind = 'invite') and x.created_at > now() - interval '30 days'
      and not exists (select 1 from public.emails y where y.workspace_id = p_ws and lower(y.to_email) = lower(x.to_email) and y.state = 'sent' and coalesce(y.sent_at, y.created_at) > coalesce(x.sent_at, x.created_at))
    order by lower(x.to_email), coalesce(x.sent_at, x.created_at) desc;
$$;
create function public.team_unreached(p_ws uuid) returns table (email text, state text) language sql stable security definer set search_path = '' as $$
  select r.email, r.state from public.mail_refused(p_ws) r where public.is_admin(p_ws)
    and (exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws and lower(u.email) = r.email) or exists (select 1 from public.invites i where i.workspace_id = p_ws and lower(i.email) = r.email and i.accepted_at is null));
$$;
select public.patch_function('public.home_needs(uuid, date)', $a$    select 4, 2100, jsonb_build_object('kind', 'hook',$a$, $b$    select 4, 2200 + row_number() over (order by r.at), jsonb_build_object('kind', 'mate', 'name', r.email, 'note', r.email, 'spam', r.state = 'spam', 'day', r.at) from public.mail_refused(p_ws) r
      where public.is_admin(p_ws) and exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = p_ws and lower(u.email) = r.email)
    union all
    select 4, 2100, jsonb_build_object('kind', 'hook',$b$);

-- A receipt or signed copy that didn't arrive, once more to the person's address as it is now.
create function public.mail_again(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare e public.emails; to_ text; name_ text; root text; once_ text := 'again:' || gen_random_uuid();
begin
  select * into e from public.emails x where x.id = p_id for update;
  if e.id is null or e.workspace_id is null or not (case when e.quote_id is null and e.agreement_id is null then public.may_bill(e.workspace_id) else public.may_sell(e.workspace_id) end) then raise exception 'Email not found'; end if;
  if not public.mail_repeats(e.kind) then raise exception 'This email can''t be sent again'; end if;
  if e.state not in ('bounced', 'failed', 'spam') then raise exception 'This email was sent'; end if;
  if not (select x.is_on from public.mail_power x) then raise exception 'Emails are not available'; end if;
  if e.agreement_id is not null then
    select c.email, c.name into to_, name_ from public.agreements a join public.contacts c on c.id = case when e.data ->> 'second' = 'true' then a.second_id else a.contact_id end where a.id = e.agreement_id;
  elsif e.quote_id is not null then
    select c.email, c.name into to_, name_ from public.quotes q join public.contacts c on c.id = case when e.data ->> 'second' = 'true' then q.second_id else q.contact_id end where q.id = e.quote_id;
  elsif e.sale_id is not null then select c.email, c.name into to_, name_ from public.sales s cross join lateral public.sale_to(s) c where s.id = e.sale_id;
  else select p.email, p.name into to_, name_ from public.mail_payer(e.company_id) p; end if;
  if to_ is null then raise exception 'Recipient with an email address required'; end if;
  -- An address that refused it would refuse it again.
  if e.state <> 'failed' and lower(to_) = lower(e.to_email) then raise exception '%', format('%s refused this email. Please correct the address first', to_); end if;
  root := coalesce(e.data ->> 'again', e.id::text);
  perform pg_advisory_xact_lock(hashtextextended('again:' || root, 0));
  if exists (select 1 from public.emails x where x.company_id = e.company_id and x.data ->> 'again' = root and x.state in ('waiting', 'sent') and x.created_at > now() - interval '1 hour') then raise exception 'Already emailed within the last hour'; end if;
  perform public.mail_put(e.workspace_id, e.kind, once_, to_, name_, public.mail_teammate(e.workspace_id, auth.uid()), e.company_id, e.quote_id, e.meeting_id, e.data || jsonb_build_object('again', root));
  update public.emails x set sale_id = e.sale_id, agreement_id = e.agreement_id where x.once = once_;
  return to_;
end $$;

-- Still true at the moment it goes out -------------------------------------------------------------------------------------

-- Task emails wait a few minutes, and some for a day. By then the task can be someone else's, hidden or deleted, and the teammate
-- gone. Answers with what the email still says, or with nothing.
create function public.mail_still(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.emails; who uuid; d jsonb; t public.tasks; p public.projects; left_ jsonb; n int;
begin
  select * into e from public.emails x where x.id = p_id;
  d := e.data;
  if e.kind not like 'team%' then return d; end if;
  select u.id into who from auth.users u where lower(u.email) = lower(e.to_email) limit 1;
  if who is not null and not public.on_team(e.workspace_id, who) then return null; end if;
  if e.kind not in ('team_task', 'team_due', 'team_mention', 'team_update') then return d; end if;
  if who is null then return null; end if;
  if e.kind in ('team_task', 'team_due') then
    -- `ids` is all of them. An email from before it was kept has only the ten it shows.
    select jsonb_agg(jsonb_build_object('id', x.id, 'name', public.task_code(x), 'title', x.title, 'due', x.due_at, 'project', pr.name) order by i.n), count(*) into left_, n
      from jsonb_array_elements_text(coalesce(d -> 'ids', (select jsonb_agg(k -> 'id') from jsonb_array_elements(d -> 'tasks') k))) with ordinality i (id, n) join public.tasks x on x.id = i.id::uuid left join public.projects pr on pr.id = x.project_id
      where x.workspace_id = e.workspace_id and x.trashed_at is null and x.archived_at is null and who = any (x.assignees) and public.task_open_to(x, who) and (pr.id is null or public.project_sees(pr, who))
        and (e.kind = 'team_task' or x.done_at is null and x.due_at is not null and x.due_at <= (select (k ->> 'due')::date from jsonb_array_elements(d -> 'tasks') k where k ->> 'id' = x.id::text union all select 'infinity'::date limit 1));
    if n = 0 then return null; end if;
    if not d ? 'ids' then n := n + (d ->> 'count')::int - jsonb_array_length(d -> 'tasks'); end if;
    return d - 'ids' || jsonb_build_object('count', n, 'tasks', (select jsonb_agg(k order by i) from jsonb_array_elements(left_) with ordinality y (k, i) where i <= 10));
  end if;
  select * into t from public.tasks x where x.id = (d ->> 'id')::uuid;
  select * into p from public.projects x where x.id = t.project_id;
  if t.id is null or t.trashed_at is not null or not public.task_open_to(t, who) or p.id is not null and not public.project_sees(p, who) then return null; end if;
  if e.kind = 'team_mention' then
    -- A comment that was deleted, hidden, or that names someone else by now.
    if d ->> 'where' = 'comment' and not exists (select 1 from public.task_comments c where c.id::text = split_part(e.once, ':', 2) and c.hidden_at is null and who = any (c.mentions)) then return null; end if;
    return d;
  end if;
  select jsonb_agg(l order by i) into left_ from jsonb_array_elements(d -> 'lines') with ordinality y (l, i) where not l ? 'comment' or exists (select 1 from public.task_comments c where c.id::text = l ->> 'comment' and c.hidden_at is null);
  if left_ is null then return null; end if;
  return d || jsonb_build_object('lines', left_, 'count', (d ->> 'count')::int - jsonb_array_length(d -> 'lines') + jsonb_array_length(left_));
end $$;
select public.patch_function('public.task_assigned_mail(public.tasks, uuid)',
  $a$'count', (e.data ->> 'count')::int + 1)$a$, $b$'count', (e.data ->> 'count')::int + 1, 'ids', coalesce(e.data -> 'ids', (select jsonb_agg(k -> 'id') from jsonb_array_elements(e.data -> 'tasks') k)) || to_jsonb(t.id))$b$,
  $a$'count', 1, 'tasks', jsonb_build_array(one))$a$, $b$'count', 1, 'ids', jsonb_build_array(t.id), 'tasks', jsonb_build_array(one))$b$);
select public.patch_function('public.task_tick(timestamptz)', $a$'count', cardinality(r.ids),$a$, $b$'count', cardinality(r.ids), 'ids', r.ids,$b$);

-- Signing in ---------------------------------------------------------------------------------------------------------------

-- Whether an email about an account has to wait for a flood to pass. Someone with a confirmed account always gets a new password,
-- and someone a team or project invited always gets to confirm. What goes to addresses nobody has confirmed has one limit together, so nobody can
-- use us to write to hundreds of strangers.
create function public.account_full(p_to text, p_act text) returns boolean language sql stable security definer set search_path = '' as $$
  select not (p_act = 'recovery' and exists (select 1 from auth.users u where u.email = lower(p_to) and u.email_confirmed_at is not null)
      or p_act = 'signup' and (exists (select 1 from public.invites i where lower(i.email) = lower(p_to) and i.accepted_at is null and i.expires_at > now()) or exists (select 1 from public.project_guests g where lower(g.email) = lower(p_to) and g.user_id is null and g.expires_at > now())))
    and 500 <= (select count(*) from public.emails e where e.workspace_id is null and e.created_at > now() - interval '1 hour'
      and not (e.kind = 'account_password' and exists (select 1 from auth.users u where u.email = lower(e.to_email) and u.email_confirmed_at is not null)));
$$;
select public.patch_function('public.account_mail(jsonb)',
  $a$500 <= (select count(*) from public.emails e where e.workspace_id is null and e.created_at > now() - interval '1 hour')$a$, $b$public.account_full(to_, act)$b$,
  $a$  if not (select x.is_on from public.mail_power x) then$a$, $b$  -- After a backup was put back only new passwords go out. Better to say so than to let a link wait until it's too old.
  if act <> 'recovery' and public.on_hold() then return jsonb_build_object('error', jsonb_build_object('http_code', 503, 'message', 'This is paused for a short while. Please try again later')); end if;
  if not (select x.is_on from public.mail_power x) then$b$);
-- New passwords first, also before a hundred confirmations of a flood.
select public.patch_function('public.mail_next()', $a$(x.workspace_id is null or not public.on_hold())$a$, $b$(x.kind = 'account_password' or not public.on_hold())$b$, $a$order by x.workspace_id is not null,$a$, $b$order by x.kind <> 'account_password', x.workspace_id is not null,$b$);
-- Sign-ups and their emails asked for from one place on the internet in an hour (src/proxy.ts). An office shares one.
create function public.signup_room(p_ip text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.form_ips i where i.at < now() - interval '1 day';
  if 30 <= (select count(*) from public.form_ips i where i.ip = p_ip and i.what = 'signup' and i.at > now() - interval '1 hour') then return false; end if;
  insert into public.form_ips (ip, what) values (p_ip, 'signup');
  return true;
end $$;

-- Requests by email --------------------------------------------------------------------------------------------------------

-- The files of the email that are in. A later try brings only the rest.
alter table public.requests add column got text[] not null default '{}';
select public.patch_function('public.request_mail(text, jsonb)',
  $a$  return r.id;
end $a$, $b$  return coalesce(r.id, (select x.id from public.requests x where x.once = 'email:' || p.id || ':' || (d ->> 'once')));
end $b$,
  $a$    r := public.request_put(p, 'email', d, null);$a$, $b$    -- The same email once more: the request is there, and the team knows.
    select * into r from public.requests x where x.once = 'email:' || p.id || ':' || (d ->> 'once');
    if r.id is not null then return r.id; end if;
    r := public.request_put(p, 'email', d, null);$b$);
drop function public.request_attach(uuid, text, text);
create function public.request_attach(p_request uuid, p_name text, p_data text, p_from text default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.requests;
begin
  select * into r from public.requests x where x.id = p_request for update;
  if r.id is null or p_from = any (r.got) then return; end if;
  insert into public.request_files (workspace_id, project_id, request_id, name, data) values (r.workspace_id, r.project_id, r.id, left(p_name, 200), p_data);
  if p_from is not null then update public.requests x set got = x.got || p_from where x.id = r.id; end if;
  -- Accepted in the meantime, so it belongs to the task.
  if r.state = 'accepted' and r.task_id is not null then perform public.request_files_move(r.id, r.task_id, r.answered_by); end if;
end $$;
-- Says at the end of the request which files are missing, until they're there. Which of an email's files are in comes back.
create function public.request_missing(p_request uuid, p_names text[]) returns void language sql security definer set search_path = '' as $$
  update public.requests x set body = b.was || case when cardinality(p_names) > 0 then case when b.was = '' then '' else E'\n\n' end || 'Files that could not be added: ' || left(array_to_string(p_names, ', '), 1500) else '' end
    from (select r.id, left(regexp_replace(r.body, E'\n*Files that could not be added: [^\n]*$', ''), 18000) was, r.body from public.requests r where r.id = p_request) b
    where x.id = b.id and (cardinality(p_names) > 0 or b.body ~ E'Files that could not be added: [^\n]*$');
$$;

-- Webhooks -----------------------------------------------------------------------------------------------------------------

-- Every secret that was replaced signs along for its own 24 hours: [{secret, until}]. Nobody signed in reads this column.
-- old_secret and old_until stay the last one's, as before.
alter table public.hooks add column old_secrets jsonb not null default '[]';
create function public.hook_olds(h public.hooks) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(s.secret order by s.until desc), '[]') from (select y.secret, max(y.until) until from (
    select o ->> 'secret' secret, (o ->> 'until')::timestamptz until from jsonb_array_elements(h.old_secrets) o union all select h.old_secret, h.old_until where h.old_secret is not null) y
    where y.until > now() and y.secret <> h.secret group by y.secret) s;
$$;
create function public.hook_replace(p_ws uuid, p_id uuid, p_secret text) returns void language plpgsql security definer set search_path = '' as $$
declare h public.hooks; kept jsonb;
begin
  select * into h from public.hooks x where x.id = p_id and x.workspace_id = p_ws and x.kind = 'web' for update;
  if h.id is null then raise exception 'This connection was deleted'; end if;
  select coalesce(jsonb_agg(o), '[]') into kept from jsonb_array_elements(h.old_secrets) o where (o ->> 'until')::timestamptz > now();
  if h.old_until > now() and not kept @> jsonb_build_array(jsonb_build_object('secret', h.old_secret)) then kept := kept || jsonb_build_object('secret', h.old_secret, 'until', h.old_until); end if;
  -- More would mean cutting one off that was promised a day.
  if jsonb_array_length(kept) >= 10 then raise exception 'The secret was replaced 10 times today. Please try again tomorrow'; end if;
  update public.hooks x set secret = p_secret, old_secret = h.secret, old_until = now() + interval '1 day', old_secrets = kept || jsonb_build_object('secret', h.secret, 'until', now() + interval '1 day') where x.id = h.id;
end $$;
select public.patch_function('public.events_tick(timestamptz)', $a$  update public.hooks set old_secret = null, old_until = null where old_until < p_now;$a$, $b$  update public.hooks set old_secret = null, old_until = null where old_until < p_now;
  update public.hooks h set old_secrets = (select coalesce(jsonb_agg(o), '[]') from jsonb_array_elements(h.old_secrets) o where (o ->> 'until')::timestamptz > p_now) where h.old_secrets <> '[]';$b$);
-- p_skip: who is being told right now. A slow address keeps only its own events waiting.
select public.patch_function('public.deliveries_next(uuid)', 'deliveries_next(p_only uuid DEFAULT NULL::uuid)', 'deliveries_next(p_only uuid DEFAULT NULL::uuid, p_skip text[] DEFAULT ''{}''::text[])',
  'case when p_only is null then x.next_at <= now() else x.id = p_only end', $b$case when p_only is null then x.next_at <= now() else x.id = p_only end and case f.kind when 'web' then f.id::text else f.id || ':' || coalesce(x.channel_id, '') end <> all (p_skip)$b$,
  $a$case when h.old_until > now() then jsonb_build_array(h.old_secret) else '[]' end$a$, $b$public.hook_olds(h)$b$);
drop function public.deliveries_next(uuid);

-- What an assistant hears --------------------------------------------------------------------------------------------------

-- Every list says how many there are, and goes on after the ones already seen.
select public.patch_function('public.ask_meetings(uuid, date, date)', 'p_from date, p_to date)', 'p_from date, p_to date, p_after integer DEFAULT 0)', 'order by m.start_at limit 100)', $b$), page_ as (select * from rows_ order by start_at, id limit 100 offset p_after)$b$,
  $a$(select zone from w), 'meetings'$a$, $b$(select zone from w), 'found', (select count(*) from rows_), 'meetings'$b$, 'from rows_ x)', 'from page_ x)');
select public.patch_function('public.ask_unpaid(uuid, text)', 'p_client text)', 'p_client text, p_after integer DEFAULT 0)', $a$'invoices', coalesce((select$a$, $b$'invoices_found', (select count(*) from rows_), 'signed_without_payment_found', (select count(*) from signed), 'invoices', coalesce((select$b$,
  'order by due_on, client_name limit 100)', 'order by due_on, client_name, id limit 100 offset p_after)', 'order by signed_at limit 50)', 'order by signed_at, id limit 100 offset p_after)');
select public.patch_function('public.ask_upcoming(uuid, integer)', 'p_days integer)', 'p_days integer, p_after integer DEFAULT 0)', $a$'charges', coalesce($a$, $b$'found', (select count(*) from rows_), 'charges', coalesce($b$,
  'order by next_on, client_name limit 100)', 'order by next_on, client_name, what, number, company_id limit 100 offset p_after)');
select public.patch_function('public.ask_money(uuid, date)', 'p_month date)', 'p_month date, p_after integer DEFAULT 0)',
  $a$'bank_payments_processing_now', coalesce($a$, $b$'bank_payments_processing_now_found', (select count(*) from public.payments p where p.workspace_id = p_ws and p.state = 'processing'), 'bank_payments_processing_now', coalesce($b$, 'order by p.expected_on limit 50)', 'order by p.expected_on, p.id limit 50 offset p_after)',
  $a$'received_by_client', coalesce($a$, $b$'received_by_client_found', (select count(*) from (select distinct c.company_id, c.currency from came c) n), 'received_by_client', coalesce($b$, 'order by 4 desc limit 50)', 'order by 4 desc, 1, 3 limit 50 offset p_after)');
select public.patch_function('public.ask_quotes(uuid, text, text)', 'p_status text)', 'p_status text, p_after integer DEFAULT 0)', 'order by number desc limit 25)', 'order by number desc limit 25 offset p_after)');
select public.patch_function('public.ask_clients(uuid, text, text)', 'p_status text)', 'p_status text, p_after integer DEFAULT 0)', 'order by name limit 50)', 'order by name, id limit 50 offset p_after)');
drop function public.ask_meetings(uuid, date, date), public.ask_unpaid(uuid, text), public.ask_upcoming(uuid, integer), public.ask_money(uuid, date), public.ask_quotes(uuid, text, text), public.ask_clients(uuid, text, text);

-- A client's open work is in their projects, and next to them.
create function public.ask_open_tasks(p_company uuid) returns table (code text, title text, project text, status text, due_on date, made timestamptz) language sql stable security definer set search_path = '' as $$
  select public.task_code(t), t.title, p.name, coalesce(s.name, 'To do'), t.due_at, t.created_at from public.tasks t left join public.projects p on p.id = t.project_id left join public.project_states s on s.id = t.state_id
    where coalesce(t.company_id, p.company_id) = p_company and t.done_at is null and coalesce(s.kind, 'todo') not in ('done', 'cancelled') and t.trashed_at is null and t.archived_at is null and p.archived_at is null and not t.private and not coalesce(p.private, false);
$$;
select public.patch_function('public.ask_client(uuid, uuid)',
  $a$'open_tasks', coalesce((select jsonb_agg(jsonb_build_object('task', t.title, 'due_on', t.due_at) order by t.due_at) from (select * from public.tasks x where x.company_id = c.id and x.done_at is null and x.trashed_at is null and not x.private and not exists (select 1 from public.projects p where p.id = x.project_id and p.private) order by x.due_at limit 20) t), '[]')$a$,
  $b$'open_tasks_found', (select count(*) from public.ask_open_tasks(c.id)), 'open_tasks', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('code', t.code, 'task', t.title, 'project', t.project, 'status', t.status, 'due_on', t.due_on)) order by t.due_on, t.made) from (select * from public.ask_open_tasks(c.id) x order by x.due_on, x.made limit 30) t), '[]')$b$);

-- Home's own list, as the person who asks sees it: some rows are only for owners and admins. Without a person it answers as before,
-- for the version that runs while this file goes in.
drop function public.ask_attention(uuid);
create function public.ask_attention(p_ws uuid, p_user uuid default null, p_after int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare was text := current_setting('request.jwt.claim.sub', true); needs jsonb; shown jsonb;
begin
  if p_user is not null then perform set_config('request.jwt.claim.sub', p_user::text, true); end if;
  needs := public.home_needs(p_ws, public.agency_today(p_ws));
  perform set_config('request.jwt.claim.sub', coalesce(was, ''), true);
  select coalesce(jsonb_agg((x - 'token' - 'amount' - 'month' - 'quarter' - 'year' - 'once') || jsonb_strip_nulls(jsonb_build_object('amount', public.major((x ->> 'amount')::bigint, x ->> 'currency'), 'month', public.major((x ->> 'month')::bigint, x ->> 'currency'), 'quarter', public.major((x ->> 'quarter')::bigint, x ->> 'currency'), 'year', public.major((x ->> 'year')::bigint, x ->> 'currency'), 'once', public.major((x ->> 'once')::bigint, x ->> 'currency'))) order by s.n), '[]') into shown
    from (select e.x, e.n from jsonb_array_elements(needs) with ordinality e (x, n) order by e.n limit 50 offset p_after) s;
  return case when p_user is null then shown else jsonb_build_object('found', jsonb_array_length(needs), 'items', shown) end;
end $$;

-- The AI in the app --------------------------------------------------------------------------------------------------------

-- A day is the agency's day.
select public.patch_function('public.ai_tasks(uuid, jsonb)', 'today_ date := public.agency_today(p_ws);', 'today_ date := public.agency_today(p_ws); zone_ text := (select w.timezone from public.workspaces w where w.id = p_ws);',
  $a$t.done_at >= (p ->> 'done_from')::date$a$, $b$(t.done_at at time zone zone_)::date >= (p ->> 'done_from')::date$b$, $a$t.done_at < (p ->> 'done_to')::date + 1$a$, $b$(t.done_at at time zone zone_)::date <= (p ->> 'done_to')::date$b$,
  $a$t.created_at >= (p ->> 'created_from')::date$a$, $b$(t.created_at at time zone zone_)::date >= (p ->> 'created_from')::date$b$, $a$s.done_at::date$a$, $b$(s.done_at at time zone zone_)::date$b$,
  $a$k.created_at desc limit least(coalesce((p ->> 'limit')::int, 30), 60))$a$, $b$k.created_at desc, k.id limit least(coalesce((p ->> 'limit')::int, 30), 60) offset coalesce((p ->> 'after')::int, 0))$b$);
select public.patch_function('public.ai_projects(uuid, text)', 'order by x.name limit 60)', 'order by x.name)', $a$jsonb_build_object('projects', coalesce($a$, $b$jsonb_build_object('found', (select count(*) from p), 'projects', coalesce($b$, 'from p cross join lateral', 'from (select * from p order by p.name, p.id limit 60) p cross join lateral');
select public.patch_function('public.ai_time(uuid, date, date, text, text, text)', 'group by e.name order by 2 desc limit 60)', 'group by e.name)', $a$'rows', coalesce($a$, $b$'found', (select count(*) from g), 'rows', coalesce($b$, $a$'[]')) from g)$a$, $b$'[]')) from (select * from g order by g.m desc limit 60) g)$b$);
select public.patch_function('public.ai_task(uuid, text)', $a$'description', left(t.description, 8000),$a$, $b$'description', left(t.description, 8000), 'description_cut', case when length(t.description) > 8000 then true end,$b$);

-- A change is made from what the tasks say now. `had` is that, and ai_do refuses when it's different by the time of the yes.
-- `add` goes under a description, which keeps its headings, links and pictures.
select public.patch_function('public.ai_plan(uuid, text, jsonb)', $a$    if x ? 'description' and coalesce($a$, $b$    if btrim(coalesce(x ->> 'add_to_description', '')) <> '' then
      if x ? 'description' then raise exception 'Either replace a description or add to it'; end if;
      if length(t.description) + length(x ->> 'add_to_description') > 19000 then raise exception '%', format('The description of %s would be too long', public.ai_ref(t)); end if;
      one := one || jsonb_build_object('add', btrim(x ->> 'add_to_description')); lines := lines || jsonb_build_object('what', 'Added to description', 'was', null, 'now', btrim(x ->> 'add_to_description'));
    end if;
    if p_kind = 'change' and x ? 'description' and coalesce(x ->> 'description', '') <> t.description then
      if length(t.description) > 8000 and coalesce(x ->> 'description', '') <> '' then raise exception '%', format('The description of %s is too long to replace here. Add to it, or edit it in the task', public.ai_ref(t)); end if;
      if t.doc @? '$.**.type ? (@ != "doc" && @ != "paragraph" && @ != "text" && @ != "hardBreak")' or t.doc @? '$.**.marks[*]' then lines := lines || jsonb_build_object('what', 'Formatting', 'was', 'Yes', 'now', 'Will be removed'); end if;
    end if;
    if x ? 'description' and coalesce($b$,
  $a$    do_ := do_ || one; say :=$a$, $b$    if p_kind = 'change' then
      one := one || jsonb_build_object('had', (select jsonb_object_agg(k, to_jsonb(t) -> k) from jsonb_object_keys(one) k where k <> 'description' and to_jsonb(t) ? k)
        || case when one ?| array['description', 'add'] then jsonb_build_object('doc_rev', t.doc_rev) else '{}' end || case when one ? 'project_id' then jsonb_build_object('state_id', t.state_id) else '{}' end);
    end if;
    do_ := do_ || one; say :=$b$);
select public.patch_function('public.ai_do(uuid, text, jsonb)', $a$  for x in select v from jsonb_array_elements(p_do)$a$, $b$  -- All of them first: moving a task moves its subtasks along. A change that waits since before this was kept has no `had`.
  if p_kind = 'change' then
    perform 1 from public.tasks t where t.id in (select (v ->> 'id')::uuid from jsonb_array_elements(p_do) v) order by t.id for update;
    for made in select t.* from public.tasks t where t.id in (select (v ->> 'id')::uuid from jsonb_array_elements(p_do) v) order by t.number loop
      if exists (select 1 from jsonb_array_elements(p_do) v cross join jsonb_each(coalesce(v -> 'had', '{}')) h where v ->> 'id' = made.id::text and to_jsonb(made) -> h.key is distinct from h.value) then raise exception '%', format('%s changed since. Please ask again.', public.ai_ref(made)); end if;
    end loop;
  end if;
  for x in select v from jsonb_array_elements(p_do)$b$,
  $a$where y <> 'id' order by$a$, $b$where y not in ('id', 'had', 'add') order by$b$,
  $a$      out := out || (select jsonb_build_object('task_id', t.id, 'task', public.ai_ref(t))$a$, $b$      if x ? 'add' then
        select * into made from public.tasks t where t.id = (x ->> 'id')::uuid;
        -- Without formatting it stays plain text.
        perform public.task_write(made.id, made.doc_rev, case when made.doc is not null then jsonb_set(made.doc, '{content}', coalesce(made.doc -> 'content', '[]') || (select jsonb_agg(jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', l))) order by n) from regexp_split_to_table(x ->> 'add', '\n') with ordinality z (l, n) where btrim(l) <> '')) end,
          case when made.doc is null then concat_ws(E'\n\n', nullif(made.description, ''), x ->> 'add') end);
      end if;
      out := out || (select jsonb_build_object('task_id', t.id, 'task', public.ai_ref(t))$b$);

-- What owners hear by itself -----------------------------------------------------------------------------------------------

create index form_submissions_spam on public.form_submissions (created_at) where spam is not null;
create function public.care_tick(p_now timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare w record; o record; facts jsonb;
begin
  -- Submissions held as spam, at most once a day: a real lead can be among them. Only the ones that came in since the last time.
  for w in select x.id, l.t::date today, coalesce((select max(e.created_at) from public.emails e where e.workspace_id = x.id and e.kind = 'team_spam' and e.created_at > p_now - interval '8 days'), p_now - interval '7 days') since
      from (select distinct s.workspace_id id from public.form_submissions s where s.spam is not null and s.created_at > p_now - interval '7 days') f join public.workspaces x on x.id = f.id cross join lateral (select p_now at time zone x.timezone t) l
      where l.t::time between '08:00' and '17:59' and not exists (select 1 from public.emails e where e.workspace_id = x.id and e.kind = 'team_spam' and (e.created_at at time zone x.timezone)::date = l.t::date) loop begin
    select jsonb_build_object('count', count(*), 'forms', jsonb_agg(distinct s.form_name)) into facts from public.form_submissions s where s.workspace_id = w.id and s.spam is not null and s.created_at > w.since and s.created_at <= p_now;
    continue when (facts ->> 'count')::int = 0;
    for o in select u.id, u.email::text email from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = w.id and m.role = 'owner' loop
      perform public.mail_put(w.id, 'team_spam', 'spam:' || w.id || ':' || w.today || ':' || o.id, o.email, null, null, null, null, null, facts, p_now);
    end loop;
  exception when others then raise warning 'Held submissions of agency %: %', w.id, sqlerrm;
  end; end loop;

  -- Storage that's over 80 percent full (of the 300 MB the guards allow), once and never again. Adding it all up is for once an hour.
  if extract(minute from p_now) >= 2 then return; end if;
  for w in select x.id from public.workspaces x where not exists (select 1 from public.emails e where e.workspace_id = x.id and e.kind = 'team_storage') loop begin
    continue when public.storage_used(w.id) < 240000000;
    for o in select u.id, u.email::text email from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = w.id and m.role = 'owner' loop
      perform public.mail_put(w.id, 'team_storage', 'storage:' || w.id || ':' || o.id, o.email, null, null, null, null, null, '{}', p_now);
    end loop;
  exception when others then raise warning 'Storage of agency %: %', w.id, sqlerrm;
  end; end loop;
end $$;
create index emails_owner on public.emails (workspace_id, kind, created_at) where kind in ('team_spam', 'team_storage');
select public.patch_function('public.mail_tick(timestamptz)', $a$  begin perform public.owed_tick(p_now); exception when others then raise warning 'owed_tick: %', sqlerrm; end;$a$, $b$  begin perform public.owed_tick(p_now); exception when others then raise warning 'owed_tick: %', sqlerrm; end;
  begin perform public.care_tick(p_now); exception when others then raise warning 'care_tick: %', sqlerrm; end;$b$);
do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''team_spam''::text, ''team_storage''::text, ');
end $$;

-- Who may call what --------------------------------------------------------------------------------------------------------

revoke all on function public.mail_repeats(text), public.mail_lost(uuid), public.mail_refused(uuid), public.team_unreached(uuid), public.mail_again(uuid), public.mail_still(uuid), public.account_full(text, text), public.signup_room(text),
  public.request_attach(uuid, text, text, text), public.request_missing(uuid, text[]), public.hook_olds(public.hooks), public.hook_replace(uuid, uuid, text), public.deliveries_next(uuid, text[]),
  public.ask_meetings(uuid, date, date, int), public.ask_unpaid(uuid, text, int), public.ask_upcoming(uuid, int, int), public.ask_money(uuid, date, int), public.ask_quotes(uuid, text, text, int), public.ask_clients(uuid, text, text, int),
  public.ask_open_tasks(uuid), public.ask_attention(uuid, uuid, int), public.care_tick(timestamptz) from public, anon, authenticated;
grant execute on function public.team_unreached(uuid), public.mail_again(uuid) to authenticated;
grant execute on function public.mail_still(uuid), public.signup_room(text), public.request_attach(uuid, text, text, text), public.request_missing(uuid, text[]), public.hook_replace(uuid, uuid, text), public.deliveries_next(uuid, text[]),
  public.ask_meetings(uuid, date, date, int), public.ask_unpaid(uuid, text, int), public.ask_upcoming(uuid, int, int), public.ask_money(uuid, date, int), public.ask_quotes(uuid, text, text, int), public.ask_clients(uuid, text, text, int),
  public.ask_attention(uuid, uuid, int) to service_role;
drop function public.patch_function(regprocedure, text[]);
