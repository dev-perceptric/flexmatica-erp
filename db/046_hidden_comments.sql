-- Owners and admins can hide a comment (docs/logic.md, section 45). It stays, and only they see it, until they show it again.

alter table public.task_comments
  add column hidden_at timestamptz,
  add column hidden_by uuid references auth.users (id) on delete set null;
-- On top of what lets someone see the task. No change or deletion reaches what someone can't see.
create policy "hidden ones are for admins" on public.task_comments as restrictive for select to authenticated using (hidden_at is null or public.is_admin(workspace_id));
-- A change or deletion that names no row at all doesn't ask the policy above.
create policy "hidden ones stay as they are" on public.task_comments as restrictive for update to authenticated using (hidden_at is null or public.is_admin(workspace_id));
create policy "hidden ones aren't deleted" on public.task_comments as restrictive for delete to authenticated using (hidden_at is null or public.is_admin(workspace_id));

create function public.comment_hide(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare c public.task_comments; at timestamptz := clock_timestamp(); ids uuid[]; x record;
begin
  select * into c from public.task_comments y where y.id = p_id;
  if c.id is null or not public.is_admin(c.workspace_id) or not public.can_task(c.task_id) then raise exception 'Comment not found'; end if;
  -- The task first, like everywhere else, so an answer that's being written is waited for.
  perform 1 from public.tasks t where t.id = c.task_id for update;
  select * into c from public.task_comments y where y.id = p_id for update;
  if c.id is null or (c.hidden_at is not null) = p_on then return; end if;
  if not p_on then
    if exists (select 1 from public.task_comments y where y.id = c.parent_id and y.hidden_at is not null) then raise exception 'Show the comment it answers first'; end if;
    -- Its answers come back too, except the ones that were hidden by themselves before.
    update public.task_comments y set hidden_at = null, hidden_by = null where y.id = c.id or (y.parent_id = c.id and y.hidden_at >= c.hidden_at);
    return;
  end if;
  with gone as (update public.task_comments y set hidden_at = at, hidden_by = auth.uid() where (y.id = c.id or y.parent_id = c.id) and y.hidden_at is null returning y.id)
    select array_agg(g.id) into ids from gone g;
  -- What it said is also in people's Inbox and in emails that wait to go out.
  delete from public.notices n where n.task_id = c.task_id and n.count = 1 and n.data ->> 'comment' = any (select i::text from unnest(ids) i);
  update public.notices n set data = n.data - 'text' - 'comment' where n.task_id = c.task_id and n.data ->> 'comment' = any (select i::text from unnest(ids) i);
  delete from public.emails e where e.workspace_id = c.workspace_id and e.kind = 'team_mention' and e.state = 'waiting' and exists (select 1 from unnest(ids) i where starts_with(e.once, 'mention:' || i || ':'));
  for x in select e.id, (select coalesce(jsonb_agg(l order by n), '[]') from jsonb_array_elements(e.data -> 'lines') with ordinality y (l, n)
      where not exists (select 1 from public.task_comments z where z.id = any (ids) and (l ->> 'comment' = z.id::text or not l ? 'comment' and l ->> 'text' in (left('Commented: ' || z.body, 600), left(z.by_name || ' (client) commented: ' || z.body, 600))))) kept
      from public.emails e where e.workspace_id = c.workspace_id and e.kind = 'team_update' and e.state = 'waiting' and e.data ->> 'id' = c.task_id::text for update loop
    if x.kept = '[]' then delete from public.emails e where e.id = x.id;
    else update public.emails e set data = e.data || jsonb_build_object('lines', x.kept, 'count', greatest((e.data ->> 'count')::int - jsonb_array_length(e.data -> 'lines') + jsonb_array_length(x.kept), 1)) where e.id = x.id; end if;
  end loop;
end $$;

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;
-- An answer to a hidden comment is hidden with it, and only someone who sees it can answer.
select public.patch_function('public.guard_comment()', $a$    if up.id is null then raise exception 'That comment was deleted'; end if;$a$, $b$    if up.id is null or (up.hidden_at is not null and auth.uid() is not null and not public.is_admin(up.workspace_id)) then raise exception 'That comment was deleted'; end if;
    if up.hidden_at is not null then new.hidden_at := clock_timestamp(); new.hidden_by := auth.uid(); end if;$b$);
select public.patch_function('public.comment_mail()', $a$  foreach who in array new.mentions loop$a$, $b$  if new.hidden_at is not null then return null; end if;
  foreach who in array new.mentions loop$b$);
select public.patch_function('public.task_slack()', $a$  if tg_table_name = 'task_comments' then$a$, $b$  if tg_table_name = 'task_comments' and to_jsonb(new) ->> 'hidden_at' is not null then return null; end if;
  if tg_table_name = 'task_comments' then$b$);
select public.patch_function('public.task_counts(uuid, uuid, boolean)', $a$from public.task_comments x join mine m on m.id = x.task_id group by$a$, $b$from public.task_comments x join mine m on m.id = x.task_id where x.hidden_at is null group by$b$);
select public.patch_function('public.search_all(uuid, text, int)', $a$where m.workspace_id = p_ws and t.trashed_at is null$a$, $b$where m.workspace_id = p_ws and (m.hidden_at is null or public.is_admin(p_ws)) and t.trashed_at is null$b$);
select public.patch_function('public.client_view(public.projects, boolean, boolean, uuid)', $a$where c.task_id = t.id and c.shared)$a$, $b$where c.task_id = t.id and c.shared and c.hidden_at is null)$b$);
-- A line of an email that waits says which comment it's about, because its text can change before the comment is hidden.
select public.patch_function('public.task_update_mail(public.tasks, public.projects, uuid, text)', $a$'text', left(p_text, 600));$a$, $b$'text', left(p_text, 600)) || case when coalesce(current_setting('flex.comment', true), '') <> '' then jsonb_build_object('comment', current_setting('flex.comment', true)) else '{}' end;$b$);
select public.patch_function('public.comment_mail()', $a$  if tg_op = 'INSERT' then
    for who in$a$, $b$  if tg_op = 'INSERT' then
    perform set_config('flex.comment', new.id::text, true);
    for who in$b$);
select public.patch_function('public.comment_mail()', $a$'ommented: ' || new.body);
    end loop;$a$, $b$'ommented: ' || new.body);
    end loop;
    perform set_config('flex.comment', '', true);$b$);
drop function public.patch_function(text, text, text);

revoke execute on function public.comment_hide(uuid, boolean) from public, anon, authenticated;
grant execute on function public.comment_hide(uuid, boolean) to authenticated, service_role;
