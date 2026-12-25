-- The owner's role and the agency's size, asked by the setup guide (docs/logic.md, section 18): role, team, clients, focus.
alter table public.workspaces
  add column profile jsonb constraint profile_ok check (profile is null or (jsonb_typeof(profile) = 'object' and length(profile::text) <= 1000));
grant update (profile) on public.workspaces to authenticated;

-- An agency from before the guide that hasn't made a quote yet gets it once. "Finish later" closes it for good.
update public.workspaces w set setup = '{"step": "role", "services": []}'
  where w.setup is null and not exists (select 1 from public.quotes q where q.workspace_id = w.id);
