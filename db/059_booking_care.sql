-- Meetings and forms that hold up when something changes around them (docs/logic.md, sections 9, 16 and 21): a teammate who
-- leaves hands their meetings on, a booked meeting's host and place can be corrected, two people can't overwrite one form,
-- and what strangers send can't merge two clients or fill up the agency's storage.

-- Changes one place in a function that others also change, and stops if that place isn't there.
create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- Whose address is it? ------------------------------------------------------------------------------------------------------

-- One list of the addresses many businesses share: pages on someone else's site, and mailboxes from a provider. Two people who
-- give one have nothing to do with each other, so it never finds a client and is never saved as one's website.
create function public.shared_host(p_host text) returns boolean language sql immutable set search_path = '' as $$
  select h ~ '^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|gmx|proton|protonmail|pm|zoho|yandex|mail|fastmail|hey|tutanota|tuta|web|comcast|verizon|att|btinternet|orange|free|qq|163|126|naver|libero|t-online|duck)\.((co|com)\.)?[a-z]{2,3}$'
    or h in ('rocketmail.com', 'cox.net', 'sbcglobal.net', 'bellsouth.net', 'ameritech.net', 'pacbell.net', 'charter.net', 'spectrum.net', 'earthlink.net', 'mindspring.com', 'juno.com', 'netzero.net', 'optonline.net', 'optimum.net', 'frontier.com',
      'frontiernet.net', 'windstream.net', 'centurylink.net', 'embarqmail.com', 'q.com', 'suddenlink.net', 'roadrunner.com', 'rr.com', 'rogers.com', 'shaw.ca', 'telus.net', 'bell.net', 'sympatico.ca', 'videotron.ca', 'cogeco.ca',
      'virginmedia.com', 'ntlworld.com', 'blueyonder.co.uk', 'sky.com', 'talktalk.net', 'tiscali.co.uk', 'plusnet.com', 'btopenworld.com', 'eircom.net', 'wanadoo.fr', 'laposte.net', 'sfr.fr', 'neuf.fr', 'bbox.fr', 'numericable.fr',
      'freenet.de', 'arcor.de', 'posteo.de', 'mailbox.org', 'vodafone.de', 'bluewin.ch', 'hispeed.ch', 'chello.at', 'aon.at', 'ziggo.nl', 'kpnmail.nl', 'planet.nl', 'xs4all.nl', 'home.nl', 'hetnet.nl', 'telenet.be', 'skynet.be', 'proximus.be',
      'alice.it', 'virgilio.it', 'tin.it', 'tiscali.it', 'telefonica.net', 'terra.es', 'sapo.pt', 'telia.com', 'bredband.net', 'online.no', 'wp.pl', 'o2.pl', 'onet.pl', 'op.pl', 'vp.pl', 'interia.pl', 'poczta.onet.pl', 'tlen.pl', 'poczta.fm',
      'seznam.cz', 'email.cz', 'centrum.cz', 'azet.sk', 'zoznam.sk', 'freemail.hu', 'citromail.hu', 'abv.bg', 'ukr.net', 'i.ua', 'bk.ru', 'list.ru', 'inbox.ru', 'rambler.ru', 'inbox.lv', 'bigpond.com', 'bigpond.net.au', 'optusnet.com.au', 'iinet.net.au',
      'xtra.co.nz', 'rediffmail.com', 'hanmail.net', 'daum.net', 'foxmail.com', 'sina.com', 'sohu.com', 'yeah.net', 'docomo.ne.jp', 'ezweb.ne.jp', 'softbank.ne.jp', 'uol.com.br', 'bol.com.br', 'terra.com.br', 'ig.com.br', 'mweb.co.za', 'telkomsa.net',
      'hushmail.com', 'mailfence.com', 'runbox.com', 'inbox.com', 'usa.net')
    -- Their phone and country versions (m.facebook.com, uk.linkedin.com) are the same site.
    or h ~ '(^|\.)(facebook|instagram|linkedin|twitter|x|tiktok|youtube|pinterest|threads|snapchat|whatsapp|yelp|tripadvisor|houzz|nextdoor|reddit|behance|dribbble|fiverr|upwork|amazon|ebay)\.com$'
    or h ~ '(^|\.)(pinterest|amazon|ebay|tripadvisor)\.((co|com)\.)?[a-z]{2}$'
    -- A name in front of one of these is someone's own (rosa.etsy.com, rosa.wixsite.com), so only the bare site is shared.
    or h in ('fb.com', 'fb.me', 'm.me', 'threads.net', 'wa.me', 'youtu.be', 't.me', 'telegram.me', 'linktr.ee', 'lnk.bio', 'bio.link', 'beacons.ai', 'taplink.cc', 'campsite.bio', 'carrd.co', 'about.me', 'bit.ly', 'tinyurl.com', 'goo.gl', 'g.page', 'g.co', 'maps.app.goo.gl',
      'google.com', 'maps.google.com', 'sites.google.com', 'business.google.com', 'docs.google.com', 'drive.google.com', 'forms.gle', 'business.site', 'etsy.com', 'wixsite.com', 'wix.com', 'wordpress.com', 'blogspot.com', 'weebly.com', 'squarespace.com', 'godaddysites.com',
      'myshopify.com', 'shopify.com', 'notion.site', 'notion.so', 'github.com', 'github.io', 'medium.com', 'substack.com', 'patreon.com', 'canva.com', 'canva.site', 'calendly.com', 'vimeo.com', 'soundcloud.com', 'airbnb.com', 'booking.com', 'allegro.pl', 'olx.pl')
    from (select regexp_replace(regexp_replace(lower(btrim(coalesce(p_host, ''))), '^www\.', ''), '(:\d+|\.)$', '') h) x;
$$;
revoke all on function public.shared_host(text) from public, anon, authenticated;
create or replace function public.free_email(p_domain text) returns boolean language sql immutable set search_path = '' as $$ select public.shared_host(p_domain); $$;

select public.patch_function('public.form_record(uuid)', $a$'^(https?://)?(www\.)?', ''), '/', 1), '');$a$, $b$'^(https?://)?(www\.)?', ''), '/', 1), '');
  site := nullif(split_part(split_part(site, '?', 1), '#', 1), '');
  if public.shared_host(site) then site := null; end if;$b$);

-- Meetings ------------------------------------------------------------------------------------------------------------------

-- Hours made for someone who got a meeting handed to them. Their first look at Meetings still makes their own link.
alter table public.hours add column set_up boolean not null default true;
create function public.hours_ready(p_ws uuid, p_user uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.hours (workspace_id, user_id, timezone, set_up) select w.id, p_user, w.timezone, false from public.workspaces w where w.id = p_ws on conflict do nothing;
$$;
revoke all on function public.hours_ready(uuid, uuid) from public, anon, authenticated;
select public.patch_function('public.meetings_setup(uuid)', 'on conflict do nothing;
  if not found', 'on conflict (workspace_id, user_id) do update set set_up = true where not hours.set_up;
  if not found');

-- A link is off while its owner's role has no clients: they couldn't see who booked.
select public.patch_function('public.book_open(text)', 'and t.active;', 'and t.active and not public.role_blocks(t.workspace_id, ''clients'', 1, t.owner_id);');
select public.patch_function('public.book_facts(text, text)', 'and t.active', 'and t.active and not public.role_blocks(t.workspace_id, ''clients'', 1, t.owner_id)');
select public.patch_function('public.book_take(text, timestamptz, jsonb, text)', 'if t.id is null then raise', 'if t.id is null or public.role_blocks(t.workspace_id, ''clients'', 1, t.owner_id) then raise');
select public.patch_function('public.meeting_open(text)', 'and t.active', 'and t.active and not public.role_blocks(t.workspace_id, ''clients'', 1, t.owner_id)');
select public.patch_function('public.form_open(text, text)', 'and t.active', 'and t.active and not public.role_blocks(t.workspace_id, ''clients'', 1, t.owner_id)');

-- When someone is ill, an owner or admin turns off their link or gives them days off.
create policy "admins edit" on public.meeting_types for update to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));
create policy "admins edit" on public.hours for update to authenticated using (public.is_admin(workspace_id)) with check (public.is_admin(workspace_id));

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''meeting_changed''::text, ''team_changed''::text, ');
end $$;

-- Another host, place or video link is one email too. Whoever left or can't see clients gets none: an owner does instead.
create or replace function public.mail_meeting() returns trigger language plpgsql security definer set search_path = '' as $$
declare host text; gone text; what text; facts jsonb;
begin
  what := case when tg_op = 'INSERT' then 'booked' when new.status = 'cancelled' and old.status <> 'cancelled' then 'cancelled' when new.start_at <> old.start_at then 'moved'
    when new.status = 'booked' and new.moves <> old.moves and (new.host_id, new.place, new.place_at, new.phone) is distinct from (old.host_id, old.place, old.place_at, old.phone) then 'changed' end;
  if what is null then return null; end if;
  host := public.mail_teammate(new.workspace_id, new.host_id, 'clients');
  facts := jsonb_build_object('moves', new.moves);
  if tg_op = 'UPDATE' then facts := facts || jsonb_build_object('was', old.start_at); end if;
  if what = 'changed' then facts := facts || jsonb_build_object('host', new.host_id is distinct from old.host_id, 'place', (new.place, new.place_at) is distinct from (old.place, old.place_at) or new.place = 'phone' and new.phone is distinct from old.phone); end if;
  perform public.mail_put(new.workspace_id, 'meeting_' || what, 'meeting:' || new.id || ':' || new.moves, new.email, new.name, host, new.company_id, null, new.id, facts);
  -- A host who left has nothing to hear when their meeting is cancelled for them.
  if (new.host_id is distinct from auth.uid() or what <> 'changed' and new.cancelled_by is distinct from 'host') and (new.cancelled_by is distinct from 'host' or public.on_team(new.workspace_id, new.host_id)) then
    perform public.mail_put(new.workspace_id, 'team_' || what, 'team-meeting:' || new.id || ':' || new.moves, host, null, new.email, new.company_id, null, new.id, facts);
  end if;
  -- It leaves the calendar of whoever had it.
  if what = 'changed' and new.host_id is distinct from old.host_id and old.host_id is distinct from auth.uid() and public.on_team(new.workspace_id, old.host_id) then
    select u.email into gone from auth.users u where u.id = old.host_id;
    perform public.mail_put(new.workspace_id, 'team_changed', 'team-meeting:' || new.id || ':' || new.moves || ':gone', gone, null, new.email, new.company_id, null, new.id, facts || '{"gone": true}');
  end if;
  return null;
exception when others then
  raise warning 'Email for meeting % not listed: %', new.id, sqlerrm;
  return null;
end $$;
drop trigger mail on public.meetings;
create trigger mail after insert or update of start_at, status, host_id, place, place_at, phone on public.meetings for each row execute function public.mail_meeting();
select public.patch_function('public.mail_tick(timestamptz)', '(select u.email::text from auth.users u where u.id = m.host_id)', 'public.mail_teammate(m.workspace_id, m.host_id, ''clients'')');
select public.patch_function('public.mail_next()', '(select u.email from auth.users u where u.id = m.host_id)', 'public.mail_teammate(m.workspace_id, m.host_id, ''clients'')');

-- Corrects a booked meeting: another host, another place, a new video link. What's left out stays. The calendar file's number
-- goes up, and the client hears of it once.
create function public.meeting_change(p_id uuid, p_host uuid default null, p_place text default null, p_place_at text default null, p_phone text default null) returns void language plpgsql security definer set search_path = '' as $$
declare m public.meetings; to_ uuid; at_ text; phone_ text; free_ timestamptz;
begin
  select * into m from public.meetings x where x.id = p_id;
  if m.id is null or not public.may(m.workspace_id, 'clients', 1) then raise exception 'Meeting not found'; end if;
  to_ := coalesce(p_host, m.host_id);
  -- Always in the same order, so two changes at once wait for each other instead of getting stuck.
  perform pg_advisory_xact_lock(hashtextextended('host:' || h::text, 0)) from (select distinct x h from unnest(array[m.host_id, to_]) x where x is not null order by 1) l;
  select * into m from public.meetings x where x.id = p_id for update;
  if m.host_id is distinct from auth.uid() and not public.is_admin(m.workspace_id) then raise exception 'Only the host or an admin can change this meeting'; end if;
  if m.status <> 'booked' or m.start_at <= now() then raise exception 'This meeting can no longer be changed'; end if;
  m.place := coalesce(p_place, m.place);
  at_ := case when m.place = 'phone' then '' else btrim(coalesce(p_place_at, m.place_at)) end;
  phone_ := coalesce(nullif(btrim(coalesce(p_phone, '')), ''), m.phone);
  if m.place not in ('phone', 'video', 'address') then raise exception 'Location required'; end if;
  if m.place = 'phone' and length(regexp_replace(coalesce(phone_, ''), '\D', '', 'g')) < 6 or length(phone_) > 40 then raise exception 'Phone number required'; end if;
  if m.place = 'video' and at_ !~ '^https://[^\s]+$' then raise exception 'Video link starting with https:// required'; end if;
  if m.place = 'address' and at_ = '' then raise exception 'Address required'; end if;
  if length(at_) > 500 then raise exception 'Shorter text required'; end if;
  free_ := m.free_at;
  if to_ is distinct from m.host_id then
    if not public.on_team(m.workspace_id, to_) or public.role_blocks(m.workspace_id, 'clients', 2, to_) then raise exception 'Pick someone on your team who works with clients'; end if;
    perform public.hours_ready(m.workspace_id, to_);
    select m.end_at + make_interval(mins => h.gap) into free_ from public.hours h where h.workspace_id = m.workspace_id and h.user_id = to_;
    -- Their daily limit is for strangers. Being in two places at once isn't.
    if exists (select 1 from public.meetings b where b.host_id = to_ and b.status = 'booked' and b.id <> m.id and b.start_at < m.end_at and b.end_at > m.start_at) then raise exception 'They already have a meeting at this time'; end if;
  end if;
  update public.meetings x set host_id = to_, place = m.place, place_at = at_, phone = phone_, free_at = free_, moves = x.moves + 1
    where x.id = p_id and (x.host_id, x.place, x.place_at, x.phone) is distinct from (to_, m.place, at_, phone_);
end $$;

-- Someone left: their meetings ahead go to whoever was chosen, or are cancelled when that was. Without a choice they go to the
-- one who removed them, or to an owner when they left by themselves. Two at the same time are kept: a person sorts that out.
-- It runs once they're off the team, so nothing here reaches them or needs their role.
create function public.meetings_hand(p_ws uuid, p_from uuid) returns void language plpgsql security definer set search_path = '' as $$
declare said text := nullif(current_setting('flex.meetings_to', true), ''); to_ uuid; was text; gap_ int;
begin
  if said = 'cancel' then
    update public.meetings m set status = 'cancelled', moves = moves + 1, cancelled_at = now(), cancelled_by = 'host' where m.workspace_id = p_ws and m.host_id = p_from and m.status = 'booked' and m.start_at > now();
  elsif exists (select 1 from public.meetings m where m.workspace_id = p_ws and m.host_id = p_from and m.status = 'booked' and m.start_at > now()) then
    select m.user_id into to_ from public.workspace_members m where m.workspace_id = p_ws and (m.user_id::text = said or m.user_id = auth.uid() or m.role = 'owner')
      order by (m.user_id::text = said) desc nulls last, (m.user_id = auth.uid()) desc nulls last, m.created_at limit 1;
    -- Nobody left: an agency needs an owner, and whoever called this says so.
    if to_ is not null then
      perform public.hours_ready(p_ws, to_);
      select h.gap into gap_ from public.hours h where h.workspace_id = p_ws and h.user_id = to_;
      update public.meetings m set host_id = to_, free_at = m.end_at + make_interval(mins => gap_), moves = moves + 1 where m.workspace_id = p_ws and m.host_id = p_from and m.status = 'booked' and m.start_at > now();
    end if;
  end if;
  -- Emails that still wait don't reach them either, and clients don't answer to them.
  select u.email into was from auth.users u where u.id = p_from;
  update public.emails e set reply_to = public.mail_teammate(p_ws, null) where e.workspace_id = p_ws and e.state = 'waiting' and lower(e.reply_to) = lower(was) and e.kind not like 'team%';
  update public.emails e set to_email = coalesce(public.mail_teammate(p_ws, null), e.to_email) where e.workspace_id = p_ws and e.state = 'waiting' and lower(e.to_email) = lower(was) and e.kind in ('team_booked', 'team_moved', 'team_cancelled', 'team_changed', 'team_form');
end $$;
revoke all on function public.meetings_hand(uuid, uuid) from public, anon, authenticated;
-- The host's lock comes first, as with a booking, so the two never wait for each other.
select public.patch_function('public.member_remove(uuid, uuid)', 'perform 1 from public.workspaces w where', 'perform pg_advisory_xact_lock(hashtextextended(''host:'' || p_user::text, 0));
  perform 1 from public.workspaces w where');
select public.patch_function('public.member_remove(uuid, uuid)', 'if not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.role = ''owner'')', 'perform public.meetings_hand(p_ws, p_user);
  if not exists (select 1 from public.workspace_members m where m.workspace_id = p_ws and m.role = ''owner'')');

-- The same, after someone said what happens to the meetings. member_remove asks who may do this.
create function public.member_leave(p_ws uuid, p_user uuid, p_to uuid default null, p_cancel boolean default false) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if p_to is not null and (p_to = p_user or not public.on_team(p_ws, p_to) or public.role_blocks(p_ws, 'clients', 2, p_to)) then raise exception 'Pick someone on your team who works with clients'; end if;
  perform set_config('flex.meetings_to', case when p_cancel then 'cancel' else coalesce(p_to::text, '') end, true);
  perform public.member_remove(p_ws, p_user);
  perform set_config('flex.meetings_to', '', true);
end $$;
revoke all on function public.meeting_change(uuid, uuid, text, text, text), public.member_leave(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.meeting_change(uuid, uuid, text, text, text), public.member_leave(uuid, uuid, uuid, boolean) to authenticated, service_role;

-- Forms ---------------------------------------------------------------------------------------------------------------------

-- Counts up with every change of the draft, whoever saves it. A save and a publish name the one they started from.
alter table public.forms add column rev int not null default 0;
select public.patch_function('public.guard_form()', 'new.updated_at := now();', 'new.updated_at := now();
    if new.draft is distinct from old.draft then new.rev := old.rev + 1; end if;');
drop function public.form_publish(uuid);
create function public.form_publish(p_id uuid, p_rev int default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.forms f set live = f.draft, version = f.version + 1, published_at = now() where f.id = p_id and not f.is_template and public.is_member(f.workspace_id) and (p_rev is null or f.rev = p_rev);
  if found then return; end if;
  if exists (select 1 from public.forms f where f.id = p_id and not f.is_template and public.is_member(f.workspace_id)) then raise exception 'Someone else changed this form'; end if;
  raise exception 'Form not found';
end $$;
revoke all on function public.form_publish(uuid, int) from public, anon;
grant execute on function public.form_publish(uuid, int) to authenticated, service_role;

-- The questionnaire after a first payment, when that's for an invoice the agency wrote. Quotes have their own (db/016_forms.sql).
create function public.form_first_invoice() returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.sales; f record;
begin
  select * into s from public.sales x where x.id = new.sale_id;
  if s.id is null or s.quote_id is not null then return null; end if;
  -- Not their first payment, or a client who came from elsewhere and is asked nothing new.
  if exists (select 1 from public.invoices i where i.company_id = new.company_id and i.id <> new.id and i.status = 'paid') or exists (select 1 from public.quotes q where q.company_id = new.company_id and q.paid_at is not null)
    or exists (select 1 from public.moves v where v.company_id = new.company_id) then return null; end if;
  for f in select x.id from public.forms x where x.workspace_id = new.workspace_id and x.kind = 'client' and x.auto_send and x.live is not null and not x.paused
      and not exists (select 1 from public.form_requests r where r.form_id = x.id and r.company_id = new.company_id) loop
    perform public.form_give(f.id, new.company_id, s.contact_id, s.created_by);
  end loop;
  return null;
exception when others then
  -- The payment stands, whatever happens here.
  raise warning 'Form for client % not sent: %', new.company_id, sqlerrm;
  return null;
end $$;
revoke all on function public.form_first_invoice() from public, anon, authenticated;
create trigger forms after update of status on public.invoices for each row when (new.status = 'paid' and old.status <> 'paid' and new.sale_id is not null) execute function public.form_first_invoice();

-- Files that came without a submission yet have their own room: 50 MB from one address and 100 MB for the agency. They don't
-- count for the team, so a stranger can't stop anyone's work.
alter table public.form_ips add column file uuid;
select public.patch_function('public.form_upload(uuid, text, text, text, text, text)', $a$from public.form_files x where x.workspace_id = f.workspace_id) +$a$, $b$from public.form_files x where x.workspace_id = f.workspace_id and (x.submission_id is not null or x.request_id is not null)) +$b$);
select public.patch_function('public.form_upload(uuid, text, text, text, text, text)', 'x.created_at < now() - interval ''1 day'';', $b$x.created_at < now() - interval '1 day';
  if r.id is null and ((select coalesce(sum(x.size), 0) from public.form_files x where x.workspace_id = f.workspace_id and x.submission_id is null and x.request_id is null) + length(p_data) / 4 * 3 > 100000000
    -- Five files of 10 MB fit, which is what one question takes.
    or (select coalesce(sum(x.size), 0) from public.form_ips i join public.form_files x on x.id = i.file where i.ip = p_ip and x.submission_id is null and x.request_id is null) + length(p_data) / 4 * 3 > 51000000)
  then raise exception 'Too many files are waiting here. Please try again tomorrow'; end if;$b$);
select public.patch_function('public.form_upload(uuid, text, text, text, text, text)', 'returning id into made;', 'returning id into made;
  if p_ip is not null and r.id is null then insert into public.form_ips (ip, what, file) values (p_ip, ''size'', made); end if;');
select public.patch_function('public.storage_used(uuid)', 'from public.form_files x where x.workspace_id = p_ws', 'from public.form_files x where x.workspace_id = p_ws and (x.submission_id is not null or x.request_id is not null)');

-- "3 places" stays three when many press at once: with a limit, one submission at a time.
select public.patch_function('public.form_submit(uuid, text, jsonb, text)', 'select * into f from public.forms x where x.id = p_form;', 'select * into f from public.forms x where x.id = p_form;
  if f.most is not null then perform pg_advisory_xact_lock(hashtextextended(''form:'' || f.id::text, 0)); end if;');

-- A submission that wasn't spam after all gets the emails it would have had. Whoever pressed the button knows already.
select public.patch_function('public.form_unspam(uuid)', 'perform public.form_to_request(p_id);', 'perform public.form_to_request(p_id); perform public.form_tell(p_id);');
select public.patch_function('public.form_tell(uuid)', 'if f.notify then', 'if f.notify and mate is distinct from (select u.email::text from auth.users u where u.id = auth.uid()) then');

-- A file's answer is its id and its name, and people read the name.
select public.patch_function('public.form_to_request(uuid)', 'string_agg(i, '', '')', 'string_agg(case when a ->> ''type'' = ''file'' then substr(i, 38) else i end, '', '')');

-- A client's answers from two devices come together question by question: only what changed is sent, and `p_drop` is emptied.
create function public.form_keep_part(p_token text, p_set jsonb, p_drop text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.form_requests;
begin
  update public.form_requests x set answers = (x.answers || p_set) - p_drop, opened_at = coalesce(x.opened_at, now()) where x.token = p_token and x.answered_at is null returning * into r;
  return jsonb_build_object('answers', coalesce(r.answers, '{}'), 'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name)), '[]') from public.form_files f where f.request_id = r.id));
end $$;
revoke all on function public.form_keep_part(text, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.form_keep_part(text, jsonb, text[]) to service_role;

-- Views added up here, because a list stops at a thousand rows. What someone may see is the table's own rule.
create function public.form_views(p_ws uuid, p_form uuid default null) returns table (form_id uuid, step text, n bigint) language sql stable set search_path = '' as $$
  select c.form_id, c.step, sum(c.n) from public.forms f join public.form_counts c on c.form_id = f.id where f.workspace_id = p_ws and case when p_form is null then c.step = 'view' else f.id = p_form end group by 1, 2;
$$;
revoke all on function public.form_views(uuid, uuid) from public, anon;
grant execute on function public.form_views(uuid, uuid) to authenticated;

drop function public.patch_function(text, text, text);
