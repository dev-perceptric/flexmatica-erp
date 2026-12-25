-- The setup guide after sign-up (docs/logic.md, section 18): the step it's on and the services its website named. Null once
-- it's finished or left, so an agency from before this never sees it unless it asks.
alter table public.workspaces
  add column setup jsonb constraint setup_ok check (setup is null or (jsonb_typeof(setup) = 'object' and length(setup::text) <= 4000));
grant update (setup) on public.workspaces to authenticated;
