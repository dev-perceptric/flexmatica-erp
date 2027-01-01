-- Clients, requests, approvals, pages, scripts and moving in do their job in the cases they used to miss (docs/logic.md,
-- sections 16, 39, 40, 42, 44 and 50).

-- The few words that change in long functions, found by the words themselves.
create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- Who hears it when nobody else would: the default assignee, else the lead, else the owner. A new request has the same rule.
create function public.project_first(p public.projects) returns uuid language sql stable security definer set search_path = '' as $$
  select m.user_id from public.workspace_members m where m.workspace_id = p.workspace_id and public.project_sees(p, m.user_id) and (m.user_id in (p.default_assignee, p.lead_id) or m.role = 'owner')
    order by (m.user_id = p.default_assignee) desc nulls last, (m.user_id = p.lead_id) desc nulls last, m.created_at limit 1;
$$;
revoke all on function public.project_first(public.projects) from public, anon, authenticated;

-- Pages --------------------------------------------------------------------------------------------------------------------

-- The text of before is kept at least every 10 minutes, whoever writes, and when most of it goes at once. `p_new` is how long
-- the new text is. A page of only pictures counts as written too.
drop function public.page_keep(public.pages, boolean);
create function public.page_keep(p public.pages, p_always boolean default false, p_new int default null) returns void language plpgsql security definer set search_path = '' as $$
declare over int; n int;
begin
  if p.doc is null or p.body = '' and not jsonb_path_exists(p.doc, '$.**.type ? (@ != "doc" && @ != "paragraph" && @ != "text" && @ != "hardBreak")') then return; end if;
  if not (p_always or least(p.edited_at, p.kept_at) < now() - interval '10 minutes' or coalesce(length(p.body) >= 200 and p_new < length(p.body) / 2, false) and p.kept_at < now() - interval '1 minute') then return; end if;
  -- Nothing was written since the last one.
  if p.edited_at < p.kept_at and exists (select 1 from public.page_versions v where v.page_id = p.id) then return; end if;
  insert into public.page_versions (workspace_id, page_id, author_id, title, doc, saved_at) values (p.workspace_id, p.id, p.edited_by, p.title, p.doc, p.edited_at);
  update public.pages x set kept_at = now() where x.id = p.id;
  -- 200 at most. Of a day that's over, one an hour stays before the oldest ones go, so a long day of writing doesn't push out last month.
  select count(*) - 200 into over from public.page_versions v where v.page_id = p.id;
  if over > 0 then
    delete from public.page_versions v where v.id in (select a.id from public.page_versions a where a.page_id = p.id and a.saved_at < now() - interval '1 day'
      and exists (select 1 from public.page_versions b where b.page_id = p.id and b.id > a.id and date_trunc('hour', b.saved_at) = date_trunc('hour', a.saved_at)) order by a.id limit over);
    get diagnostics n = row_count;
    delete from public.page_versions v where v.id in (select a.id from public.page_versions a where a.page_id = p.id order by a.id limit over - n);
  end if;
end $$;
revoke all on function public.page_keep(public.pages, boolean, int) from public, anon, authenticated;
select public.patch_function('public.page_write(uuid, int, int, jsonb, jsonb, text)', 'perform public.page_keep(p);', 'perform public.page_keep(p, false, length(coalesce(public.rich_text(d), '''')));');

-- What colleagues wrote inside a page that goes private moves up, with everything in it, so nobody loses a page of their own.
select public.patch_function('public.page_set(uuid, jsonb)', 'ids uuid[]; x jsonb;', 'ids uuid[]; x jsonb; one uuid;');
select public.patch_function('public.page_set(uuid, jsonb)', 'update public.pages y set private = (d ->> ''private'')::boolean where y.id = any (ids);', 'if (d ->> ''private'')::boolean and not p.private then
      perform pg_advisory_xact_lock(hashtextextended(''pages:'' || p.workspace_id::text, 0));
      for one in with recursive mine (id) as (select p_page union select c.id from mine m join public.pages c on c.parent_id = m.id and c.owner_id = auth.uid())
        select c.id from mine m join public.pages c on c.parent_id = m.id and c.owner_id is distinct from auth.uid() loop
        perform public.page_place(one, null, p.project_id, p.collection_id);
      end loop;
      ids := array(select public.pages_below(p_page));
    end if;
    update public.pages y set private = (d ->> ''private'')::boolean where y.id = any (ids);');

-- Approvals ----------------------------------------------------------------------------------------------------------------

-- The approval a move would go around, or null. Behind an approval are the column its yes leads to, finished columns after both,
-- and, when its yes leads to more work, the open columns from there until the first finished one. Cancelling needs no approval, and neither does a move the column itself lists.
-- The app says the same: aroundApproval in src/lib/rules.ts.
create function public.approval_skipped(p public.projects, p_from uuid, p_to uuid) returns text language sql stable security definer set search_path = '' as $$
  with behind as (select a.id a, a.name, a.position, x.id x from public.project_states a join public.project_states y on y.id = a.yes_to join public.project_states x on x.project_id = a.project_id and x.id <> a.id
    where a.project_id = p.id and (x.id = y.id or x.id is distinct from a.no_to and x.position > greatest(a.position, y.position) and (x.kind = 'done' or x.kind <> 'cancelled' and y.kind not in ('done', 'cancelled')
      and not exists (select 1 from public.project_states d where d.project_id = p.id and d.kind = 'done' and d.position between y.position and x.position))))
  select b.name from behind b where 'flow' = any (p.parts) and p_from is distinct from p_to and b.x = p_to and b.a is distinct from p_from and not exists (select 1 from behind c where c.a = b.a and c.x = p_from)
    and not exists (select 1 from public.project_states f, jsonb_array_elements(f.moves) m where f.id = p_from and m ->> 'to' = p_to::text) order by b.position limit 1;
$$;
revoke all on function public.approval_skipped(public.projects, uuid, uuid) from public, anon, authenticated;

select public.patch_function('public.move_check(public.projects, uuid, uuid)', 'to_ text;', 'to_ text; over text;');
select public.patch_function('public.move_check(public.projects, uuid, uuid)', 'if a.moves = ''[]'' then return; end if;', 'over := public.approval_skipped(p, p_from, p_to);
  if over is not null and not public.can_manage_project(p.id) then raise exception ''Tasks get to % with an approval in %'', to_, over; end if;
  if a.moves = ''[]'' then return; end if;');
select public.patch_function('public.task_rules_check(public.tasks, public.tasks, public.projects, boolean, boolean, boolean, uuid)', 'exists (select 1 from public.project_states x where x.project_id = p.id and x.yes_to = s.id)', 'public.approval_skipped(p, null, s.id) is not null');
-- An automation, or a script behind one, never gives the answer.
select public.patch_function('public.rule_do(public.task_rules, uuid)', 't.state_id := (a ->> ''to'')::uuid;', 'if ''flow'' = any (p.parts) and t.state_id is distinct from (a ->> ''to'')::uuid then
          if exists (select 1 from public.project_states x where x.id = t.state_id and x.yes_to is not null) then raise exception ''It waits for an approval''; end if;
          s := public.approval_skipped(p, t.state_id, (a ->> ''to'')::uuid);
          if s is not null then raise exception ''It needs an approval in % first'', s; end if;
        end if;
        t.state_id := (a ->> ''to'')::uuid;');
-- Whoever still had it in their Inbox has nothing left to answer.
select public.patch_function('public.task_rules_after(public.tasks, public.tasks)', 'if new.state_id is distinct from old.state_id then perform public.task_waits(new); end if;', 'if new.state_id is distinct from old.state_id then
    update public.notices n set archived_at = now(), read_at = coalesce(n.read_at, now()) where n.task_id = new.id and n.kind = ''approval'' and n.archived_at is null;
    perform public.task_waits(new);
  end if;');

-- Automations --------------------------------------------------------------------------------------------------------------

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'notices_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'notices_kind_check has changed: %', d; end if;
  alter table public.notices drop constraint notices_kind_check;
  execute 'alter table public.notices add constraint notices_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''failed''::text, ');
end $$;

-- One that failed for a due date is tried again every hour for as long as the job looks back, and the lead hears of it once a day.
create function public.rule_due(p_rule uuid, p_task uuid, p_due date) returns void language plpgsql security definer set search_path = '' as $$
declare r public.task_rules; t public.tasks; why text; who uuid;
begin
  -- The log says how it went in the end, not every try.
  delete from public.rule_runs x where x.rule_id = p_rule and x.task_id = p_task and x.due_on = p_due and x.problem is not null;
  perform public.rules_run(p_task, array['due'], p_rule, p_due);
  select x.problem into why from public.rule_runs x where x.rule_id = p_rule and x.task_id = p_task and x.due_on = p_due order by x.id desc limit 1;
  if why is null then return; end if;
  select * into r from public.task_rules x where x.id = p_rule;
  select * into t from public.tasks x where x.id = p_task;
  who := (select public.project_first(p) from public.projects p where p.id = t.project_id);
  if who is null or exists (select 1 from public.notices n where n.user_id = who and n.kind = 'failed' and n.data ->> 'id' = p_rule::text and n.created_at > now() - interval '1 day') then return; end if;
  perform set_config('flex.by', r.name, true);
  perform public.task_tell(t, who, 'failed', jsonb_build_object('id', r.id, 'text', why));
  perform set_config('flex.by', '', true);
end $$;
revoke all on function public.rule_due(uuid, uuid, date) from public, anon, authenticated;
select public.patch_function('public.rules_tick(timestamptz)', 'x.due_on = t.due_at)', 'x.due_on = t.due_at and (x.problem is null or x.created_at > p_now - interval ''1 hour''))');
select public.patch_function('public.rules_tick(timestamptz)', 'perform public.rules_run(q.task, array[''due''], q.rule, q.due_at);', 'perform public.rule_due(q.rule, q.task, q.due_at);');
-- Old tasks aren't closed past an approval: not while they wait for one, and not into a column that needs one.
select public.patch_function('public.rules_tick(timestamptz)', '      and coalesce(t.due_at < p_now::date, true)', '      and not (''flow'' = any (p.parts) and (exists (select 1 from public.project_states x where x.id = t.state_id and x.yes_to is not null) or public.approval_skipped(p, t.state_id, coalesce(p.close_to, public.project_state(p.id, array[''cancelled'', ''done'']))) is not null))
      and coalesce(t.due_at < p_now::date, true)');

-- People in a project's own field are addresses for a script and for another app, like the assignees are. A day is the agency's.
select public.patch_function('public.task_said(public.tasks, public.projects)', 'public.field_said(f, t.fields -> f.id::text) -> ''value''', 'case when f.kind = ''people'' then (select coalesce(jsonb_agg(u.email::text order by u.email), ''[]'') from auth.users u where t.fields -> f.id::text ? u.id::text) else public.field_said(f, t.fields -> f.id::text) -> ''value'' end');
select public.patch_function('public.script_facts(uuid)', 't.created_at::date', '(t.created_at at time zone (select w.timezone from public.workspaces w where w.id = t.workspace_id))::date');
select public.patch_function('public.script_facts(uuid)', '''around'', jsonb_build_object(', '''around'', jsonb_build_object(''labels'', (select coalesce(jsonb_agg(l.name order by l.position), ''[]'') from public.task_labels l where l.workspace_id = t.workspace_id and l.project_id = p.id), ');
select public.patch_function('public.rule_do(public.task_rules, uuid)', 'if not exists (select 1 from public.milestones m', 'if not a ? ''clear'' and not exists (select 1 from public.milestones m');
-- A label that's there is kept whole. What's too long for a new one is said where it's made.
select public.patch_function('public.guard_rule()', 'left(btrim(v), 40) v', 'left(btrim(v), 800) v');

-- Comments -----------------------------------------------------------------------------------------------------------------

-- Where a client hears about an answer: a guest's own address, or the one they gave with a request on the same page.
alter table public.task_comments add column by_email text check (length(by_email) <= 320);

drop function public.client_comment(text, uuid, text, text, text);
drop function public.client_say(public.projects, uuid, text, text);
create function public.client_say(p public.projects, p_task uuid, p_name text, p_body text, p_email text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p.archived_at is not null or not exists (select 1 from public.tasks t where t.id = p_task and t.project_id = p.id and t.shared and t.trashed_at is null and t.archived_at is null) then raise exception 'This task is no longer shared'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Name required'; end if;
  if length(p_body) > 5000 then raise exception 'This is too long'; end if;
  -- From here on nobody of the team is doing this, also when a guest is signed in.
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  insert into public.task_comments (workspace_id, task_id, author_id, body, shared, by_name, by_email) values (p.workspace_id, p_task, null, p_body, true, left(btrim(p_name), 120), lower(p_email));
end $$;
create function public.client_comment(p_token text, p_task uuid, p_name text, p_body text, p_ip text, p_email text default null) returns void language plpgsql security definer set search_path = '' as $$
declare p public.projects := public.client_shared(p_token); addr text := lower(btrim(p_email));
begin
  if p.id is null or not exists (select 1 from public.project_shares x where x.project_id = p.id and x.comments) then raise exception 'Comments are closed'; end if;
  perform public.form_limit(p_ip, 'comment', 100);
  -- Only an address that already gets this project's answers.
  perform public.client_say(p, p_task, p_name, p_body, (select r.email from public.requests r where r.project_id = p.id and r.source = 'page' and lower(r.email) = addr limit 1));
end $$;
select public.patch_function('public.guest_comment(uuid, uuid, text)', 'split_part(addr, ''@'', 1), p_body)', 'split_part(addr, ''@'', 1), p_body, addr)');
revoke all on function public.client_say(public.projects, uuid, text, text, text), public.client_comment(text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.client_comment(text, uuid, text, text, text, text) to service_role;

-- A client's comment that nobody follows would be read by nobody.
select public.patch_function('public.comment_mail()', '    perform set_config(''flex.comment'', '''', true);', '    if new.by_name is not null and not exists (select 1 from public.task_hearers(t) h where public.on_team(t.workspace_id, h) and public.task_open_to(t, h) and public.project_sees((select p from public.projects p where p.id = t.project_id), h)) then
      perform public.task_tell(t, (select public.project_first(p) from public.projects p where p.id = t.project_id), ''comment'', jsonb_build_object(''text'', left(new.body, 300), ''comment'', new.id, ''by'', new.by_name), new.by_name || '' (client) commented: '' || new.body);
    end if;
    perform set_config(''flex.comment'', '''', true);');

do $$
declare d text := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conname = 'emails_kind_check');
begin
  if position('ARRAY[' in d) = 0 then raise exception 'emails_kind_check has changed: %', d; end if;
  alter table public.emails drop constraint emails_kind_check;
  execute 'alter table public.emails add constraint emails_kind_check ' || regexp_replace(d, 'ARRAY\[', 'ARRAY[''client_answer''::text, ');
end $$;

-- Where someone reads their answers: as a guest, on the client page, or nowhere any more.
create function public.client_place(p public.projects, p_email text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.plan_has(p.workspace_id, 'clients') then null
    when exists (select 1 from public.project_guests g join auth.users u on u.id = g.user_id where g.project_id = p.id and g.role = 'commenter' and lower(u.email) = p_email) then jsonb_build_object('guest', p.id)
    else (select jsonb_build_object('token', s.token) from public.project_shares s where s.project_id = p.id and s.is_on and exists (select 1 from public.requests r where r.project_id = p.id and r.source = 'page' and lower(r.email) = p_email)) end;
$$;
revoke all on function public.client_place(public.projects, text) from public, anon, authenticated;

-- The team answered where a client wrote before. All of a project's answers within 10 minutes are one email, and each goes once.
create function public.comment_answered() returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.tasks; p public.projects; addr text; e uuid;
begin
  if new.author_id is null or new.by_name is not null or new.by_rule is not null or not new.shared or new.hidden_at is not null or tg_op = 'UPDATE' and old.shared then return null; end if;
  select * into t from public.tasks x where x.id = new.task_id;
  if not t.shared or t.trashed_at is not null or t.archived_at is not null then return null; end if;
  select * into p from public.projects x where x.id = t.project_id;
  for addr in select distinct c.by_email from public.task_comments c where c.task_id = t.id and c.by_email is not null and c.hidden_at is null order by 1 loop
    continue when public.client_place(p, addr) is null;
    -- Two answers at once would otherwise be two emails.
    perform pg_advisory_xact_lock(hashtextextended('answers:' || p.id::text || addr, 0));
    continue when exists (select 1 from public.emails x where x.workspace_id = p.workspace_id and x.kind = 'client_answer' and x.to_email = addr and x.company_id is not distinct from p.company_id and x.data -> 'comments' ? new.id::text);
    e := (select x.id from public.emails x where x.workspace_id = p.workspace_id and x.kind = 'client_answer' and x.state = 'waiting' and x.claimed_at is null and x.to_email = addr and x.data ->> 'project_id' = p.id::text limit 1);
    update public.emails x set data = jsonb_set(x.data, '{comments}', (x.data -> 'comments') || to_jsonb(new.id::text)) where x.id = e and x.state = 'waiting' and x.claimed_at is null;
    if not found then
      perform public.mail_put(p.workspace_id, 'client_answer', 'answer:' || new.id || ':' || md5(addr), addr, null, public.mail_teammate(p.workspace_id, new.author_id), p.company_id, null, null, jsonb_build_object('project_id', p.id, 'comments', jsonb_build_array(new.id)), now(), interval '10 minutes');
    end if;
  end loop;
  return null;
exception when others then raise warning 'answer: %', sqlerrm; return null;
end $$;
revoke all on function public.comment_answered() from public, anon, authenticated;
create trigger answered after insert or update of shared on public.task_comments for each row execute function public.comment_answered();

-- What such an email says, looked up when it goes: what was hidden or deleted since isn't in it. Null when nothing is left, or when they can't open the project any more.
create function public.answers_open(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('project', p.name, 'answers', x.list) || public.client_place(p, e.to_email)
    from public.emails e join public.projects p on p.workspace_id = e.workspace_id and p.id::text = e.data ->> 'project_id',
    lateral (select jsonb_agg(jsonb_build_object('task', t.title, 'text', left(regexp_replace(c.body, '@([^\s@]+)@[^\s@]+\.[^\s@]+', '@\1', 'g'), 1000)) order by c.created_at) list from public.task_comments c join public.tasks t on t.id = c.task_id
      where e.data -> 'comments' ? c.id::text and c.shared and c.hidden_at is null and t.project_id = p.id and t.shared and t.trashed_at is null and t.archived_at is null) x
    where e.id = p_id and e.kind = 'client_answer' and x.list is not null;
$$;
revoke all on function public.answers_open(uuid) from public, anon, authenticated;
grant execute on function public.answers_open(uuid) to service_role;

-- Requests -----------------------------------------------------------------------------------------------------------------

-- Accepted by mistake and its task deleted: it can be answered again.
select public.patch_function('public.request_answer(uuid, text, jsonb)', 'if r.state = ''accepted'' then', 'if r.state = ''accepted'' and not (p_state = ''waiting'' and not exists (select 1 from public.tasks t where t.id = r.task_id and t.trashed_at is null)) then');

-- How the work or the quote behind a request stands. `state` stays what it was, so a page that's open during an update can still read it.
-- The quote's own link is only for the guest it was sent to.
select public.patch_function('public.client_view(public.projects, boolean, boolean, uuid)', '''reason'', case when r.state = ''declined'' then r.reason else '''' end)', '''reason'', case when r.state = ''declined'' then r.reason else '''' end,
      ''end'', case when r.state in (''accepted'', ''duplicate'') then (select s.kind from public.tasks t join public.project_states s on s.id = t.state_id where t.id = r.task_id and t.trashed_at is null and s.kind in (''done'', ''cancelled'')) end,
      ''quote'', case when r.state = ''quoted'' then (select jsonb_build_object(''state'', case when q.status = ''declined'' then ''declined'' when q.status in (''sent'', ''viewed'') and q.expires_on < public.agency_today(w.id) then ''expired'' when q.status in (''sent'', ''viewed'') then ''open'' when q.status = ''signed'' then ''signed'' end,
        ''token'', case when p_who is not null and q.status in (''sent'', ''viewed'', ''signed'') and exists (select 1 from public.contacts c join auth.users u on lower(u.email) = lower(c.email) where c.id = q.contact_id and u.id = p_who and u.email_confirmed_at is not null) then q.token end) from public.quotes q where q.id = r.quote_id) end)');

-- Over the limit, the lead hears it once a day, with the first one that was left out.
select public.patch_function('public.request_mail(text, jsonb)', 'r := public.request_put(p, ''email'', d, null);', 'begin
    r := public.request_put(p, ''email'', d, null);
  exception when raise_exception then
    if sqlerrm not like ''Daily limit reached%'' then raise; end if;
    perform pg_advisory_xact_lock(hashtextextended(''requests-full:'' || p.id::text, 0));
    insert into public.notices (workspace_id, user_id, project_id, kind, data) select p.workspace_id, who, p.id, ''request'', jsonb_build_object(''full'', true, ''by'', coalesce(nullif(btrim(d ->> ''name''), ''''), d ->> ''email''), ''text'', left(d ->> ''title'', 300))
      from public.project_first(p) who where who is not null and not exists (select 1 from public.notices n where n.project_id = p.id and n.kind = ''request'' and n.data ? ''full'' and n.created_at > now() - interval ''1 day'');
    return null;
  end;');

-- Services -----------------------------------------------------------------------------------------------------------------

-- The tasks a sold line brings: one of each for every one sold, with "(2 of 4)" behind its name. Once for what the service says
-- is done once, and for what's sold by the hour. More than 30 at a time is one task that names the number.
create function public.sold_tasks(l jsonb, p_tasks jsonb) returns setof jsonb language sql immutable set search_path = '' as $$
  with q as (select case when l ? 'rate' or l ->> 'name' ~* '\m(hours?|hourly|hrs?|minutes?|mins?)\M' or l ->> 'qty' !~ '^\d{1,6}$' then 1 else (l ->> 'qty')::int end n)
  select case when s -> 'once' = 'true' or q.n <= 1 then s when many then s || jsonb_build_object('title', left(s ->> 'title', 280) || ' (' || q.n || ' sold)') else s || jsonb_build_object('title', left(s ->> 'title', 280) || ' (' || i || ' of ' || q.n || ')') end - 'once'
    from q, jsonb_array_elements(p_tasks) with ordinality x (s, at), lateral (select q.n > 30 or q.n * jsonb_array_length(p_tasks) > 300 many) m, generate_series(1, case when s -> 'once' = 'true' or many then 1 else greatest(q.n, 1) end) i order by i, at;
$$;
revoke all on function public.sold_tasks(jsonb, jsonb) from public, anon, authenticated;
select public.patch_function('public.quote_fill(uuid)', 'for s in select * from jsonb_array_elements(v.tasks) loop', 'for s in select * from public.sold_tasks(l, v.tasks) loop');
select public.patch_function('public.guard_service_tasks()', 'one := public.seed_ready(s) - ''modules'' - ''milestone'';', 'one := public.seed_ready(s) - ''modules'' - ''milestone'';
    if s -> ''once'' = ''true'' then one := one || ''{"once": true}''; end if;');

-- Moving in ----------------------------------------------------------------------------------------------------------------

-- What was picked and which file it was, so an import that stopped goes on from any tab. Both are only kept until it's finished.
alter table public.imports add column plan jsonb check (length(plan::text) <= 3000000), add column mark text check (length(mark) <= 100);
grant select (plan, mark) on public.imports to authenticated;
do $$
declare d text := pg_get_functiondef('public.import_start(uuid, uuid, text, text, jsonb, boolean)'::regprocedure);
begin
  drop function public.import_start(uuid, uuid, text, text, jsonb, boolean);
  d := replace(d, 'p_private boolean DEFAULT false)', 'p_private boolean DEFAULT false, p_plan jsonb DEFAULT NULL, p_mark text DEFAULT NULL)');
  d := replace(d, '(id, workspace_id, source, file, projects, refs) values (p_id, p_ws, p_source, left(coalesce(p_file, ''''), 300), all_, refs_)', '(id, workspace_id, source, file, projects, refs, plan, mark) values (p_id, p_ws, p_source, left(coalesce(p_file, ''''), 300), all_, refs_, p_plan, p_mark)');
  if d not like '%p_mark text DEFAULT NULL)%' or d not like '%p_plan, p_mark)%' then raise exception 'import_start has changed'; end if;
  execute d;
end $$;
revoke all on function public.import_start(uuid, uuid, text, text, jsonb, boolean, jsonb, text) from public, anon, authenticated;
grant execute on function public.import_start(uuid, uuid, text, text, jsonb, boolean, jsonb, text) to authenticated, service_role;
select public.patch_function('public.import_finish(uuid, jsonb)', 'set finished_at = now()', 'set finished_at = now(), plan = null');
select public.patch_function('public.import_undo(uuid)', 'set undone_at = now()', 'set undone_at = now(), plan = null');

drop function public.patch_function(text, text, text);
