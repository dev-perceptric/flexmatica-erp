-- Quotes that keep what was agreed: one that was signed and never paid can be withdrawn, what an earlier version said stays,
-- numbers are never used twice, and a service that's deleted leaves its tasks on the quotes that are out (docs/logic.md,
-- sections 2, 3, 19 and 28).

create function public.patch_function(p_name text, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name::regprocedure); now_ text := replace(was, p_from, p_to);
begin
  if now_ = was then raise exception 'Nothing to change in %', p_name; end if;
  execute now_;
end $$;

-- `changes` is what the sender says is different from the version before. `seeds` keeps the tasks of services deleted since.
alter table public.quotes add column withdrawn_at timestamptz, add column changes text not null default '' check (length(changes) <= 500), add column seeds jsonb;
grant update (changes) on public.quotes to authenticated;
-- What the AI wrote while someone else changed the slides. It waits here until a person picks it.
alter table public.proposal_runs add column after jsonb;

-- The last number a client has seen, for when that quote is deleted.
create table public.quote_numbers (workspace_id uuid primary key references public.workspaces (id) on delete cascade, last int not null);
alter table public.quote_numbers enable row level security;
revoke all on public.quote_numbers from anon, authenticated;
grant all on public.quote_numbers to service_role;

-- What a version said when the client had it.
create table public.quote_versions (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  quote_id uuid not null references public.quotes (id) on delete cascade,
  version int not null,
  sent_at timestamptz not null,
  status text not null,
  said jsonb not null,
  primary key (quote_id, version)
);
alter table public.quote_versions enable row level security;
create policy "members read" on public.quote_versions for select to authenticated using (public.is_member(workspace_id));
create policy "what their role reads" on public.quote_versions as restrictive for select to authenticated using (not public.role_blocks(workspace_id, 'sales'));
revoke all on public.quote_versions from anon, authenticated;
grant select on public.quote_versions to authenticated;
grant all on public.quote_versions to service_role;

-- Numbers and the signed record -------------------------------------------------------------------------------------------

select public.patch_function('public.guard_quote()', $a$coalesce((select max(q.number) from public.quotes q where q.workspace_id = new.workspace_id), 1000) + 1$a$,
  $b$greatest((select max(q.number) from public.quotes q where q.workspace_id = new.workspace_id), (select n.last from public.quote_numbers n where n.workspace_id = new.workspace_id), 1000) + 1$b$);
select public.patch_function('public.guard_quote()', $a$'A signed quote can''t be deleted'; end if;$a$, $b$'A signed quote can''t be deleted'; end if;
    -- The client may still have it, so nobody else gets its number.
    if old.sent_at is not null and exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      insert into public.quote_numbers (workspace_id, last) values (old.workspace_id, old.number) on conflict (workspace_id) do update set last = greatest(quote_numbers.last, excluded.last);
    end if;$b$);
select public.patch_function('public.guard_quote()', $a$- 'pay_by' - 'paid_at';$a$, $b$- 'pay_by' - 'paid_at' - 'withdrawn_at' - 'seeds';$b$);
select public.patch_function('public.guard_quote()', $a$then raise exception 'A signed quote can''t be changed'; end if;$a$, $b$then raise exception 'A signed quote can''t be changed'; end if;
    -- Withdrawn is final: nothing opens its payment again. Money that still arrives is written down all the same.
    if old.withdrawn_at is not null and (new.withdrawn_at is distinct from old.withdrawn_at or (old.paid_at is null and new.pay_by is distinct from old.pay_by)) then raise exception 'This quote was withdrawn'; end if;$b$);

-- Ends a quote that was signed and never paid. The signature stays, the payment page closes.
create function public.quote_withdraw(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes x where x.id = p_id for update;
  if q.id is null or not public.may_sell(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.withdrawn_at is not null then return; end if;
  if q.status <> 'signed' or q.starts = 'day' then raise exception 'Only a signed quote can be withdrawn'; end if;
  if q.paid_at is not null or exists (select 1 from public.payments y where y.quote_id = q.id and y.state in ('processing', 'paid')) then raise exception 'This quote is already paid'; end if;
  -- Stripe may be taking the money right now. An open payment page ends by itself within a day.
  if exists (select 1 from public.pay_attempts a where a.quote_id = q.id and a.state = 'open') then raise exception 'The client has the payment page open. It closes within a day.'; end if;
  -- Two days back, so the payment period is over in every time zone the agency may move to.
  update public.quotes set withdrawn_at = now(), pay_by = least(q.pay_by, public.agency_today(q.workspace_id) - 2) where id = q.id;
end $$;
revoke execute on function public.quote_withdraw(uuid) from public, anon;
grant execute on function public.quote_withdraw(uuid) to authenticated;

select public.patch_function('public.quote_open(text)', $a$'proposal', q.proposal, 'sent_on',$a$, $b$'withdrawn', q.withdrawn_at is not null and q.paid_at is null, 'changes', case when q.version > 1 then nullif(btrim(q.changes), '') end, 'proposal', q.proposal, 'sent_on',$b$);
select public.patch_function('public.quote_open(text)', $a$q.status = 'signed' and q.paid_at is null then$a$, $b$q.status = 'signed' and q.paid_at is null and q.withdrawn_at is null then$b$);
select public.patch_function('public.home_needs_agreed(uuid, date)', $a$and q.paid_at is null and s.kind$a$, $b$and q.paid_at is null and q.withdrawn_at is null and s.kind$b$);
select public.patch_function('public.ask_unpaid(uuid, text)', $a$and q.status = 'signed' and q.paid_at is null$a$, $b$and q.status = 'signed' and q.paid_at is null and q.withdrawn_at is null$b$);
select public.patch_function('public.ask_quotes(uuid, text, text)', $a$case when q.paid_at is not null then 'paid' when$a$, $b$case when q.paid_at is not null then 'paid' when q.withdrawn_at is not null then 'withdrawn' when$b$);
-- Neither won nor lost: the quote that took its place counts.
select public.patch_function('public.report_quotes(uuid, int)', $a$and q.status <> 'draft' and q.starts <> 'day'$a$, $b$and q.status <> 'draft' and (q.withdrawn_at is null or q.paid_at is not null) and q.starts <> 'day'$b$);
select public.patch_function('public.request_quote(uuid, text, text, bigint, text)', $a$q.paid_at is null and (q.status = 'signed' or$a$, $b$q.paid_at is null and q.withdrawn_at is null and (q.status = 'signed' or$b$);
select public.patch_function('public.request_quote(uuid, text, text, bigint, text)', $a$can still be paid. Delete that one first$a$, $b$can still be paid. Withdraw or delete that one first$b$);

-- Versions and dates ------------------------------------------------------------------------------------------------------

-- Opens a sent quote for changes. What the client had is kept, and a date that hasn't passed stays as it was picked.
create or replace function public.quote_reopen(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes; today date;
begin
  select * into q from public.quotes x where x.id = p_id for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.status = 'signed' then raise exception 'A signed quote can''t be changed'; end if;
  if q.status = 'draft' then return; end if;
  today := public.agency_today(q.workspace_id);
  insert into public.quote_versions (workspace_id, quote_id, version, sent_at, status, said)
    select q.workspace_id, q.id, q.version, q.sent_at, q.status, jsonb_build_object('title', q.title, 'intro', q.intro, 'lines', q.lines, 'packages', q.packages, 'plan', q.plan, 'tax_bp', q.tax_bp, 'starts', q.starts, 'min_months', q.min_months, 'yearly_bp', q.yearly_bp,
      'expires_on', q.expires_on, 'currency', q.currency, 'proposal', q.proposal, 'contract', q.contract ->> 'name', 'terms', q.terms, 'changes', q.changes, 'person', (select c.name from public.contacts c where c.id = q.contact_id),
      'viewed_at', q.viewed_at, 'declined_at', q.declined_at, 'decline_reason', q.decline_reason) where q.sent_at is not null on conflict do nothing;
  update public.quotes set status = 'draft', half = null, version = q.version + 1, changes = '', expires_on = case when q.expires_on >= today then q.expires_on else today + 14 end where id = q.id;
end $$;

-- Fourteen more days, from the last day it's open or from today when that has passed.
create or replace function public.quote_extend(p_id uuid) returns date language plpgsql security definer set search_path = '' as $$
declare q public.quotes; until date; today date;
begin
  select * into q from public.quotes x where x.id = p_id for update;
  if q.id is null or not public.is_member(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.withdrawn_at is not null then raise exception 'This quote was withdrawn'; end if;
  today := public.agency_today(q.workspace_id);
  if q.status = 'signed' and q.paid_at is null then
    until := greatest(q.pay_by, today) + 14;
    update public.quotes set pay_by = until where id = q.id;
    return until;
  end if;
  if q.status not in ('sent', 'viewed') then raise exception 'Only an open quote can be extended'; end if;
  until := greatest(q.expires_on, today) + 14;
  update public.quotes set expires_on = until where id = q.id;
  return until;
end $$;

-- Sending -----------------------------------------------------------------------------------------------------------------

-- The client's and the agency's name are filled in, and a field nobody can fill stops it, as in a contract.
select public.patch_function('public.quote_send(uuid)', $a$  perform public.quote_offers_ok(q);$a$, $b$  select public.fill_words(q.title, n.v), public.fill_words(q.intro, n.v) into q.title, q.intro
    from (select jsonb_build_object('client', c.name, 'agency', x.name) v from public.companies c join public.workspaces x on x.id = c.workspace_id where c.id = q.company_id) n;
  if length(q.title) > 200 or length(q.intro) > 4000 then raise exception 'Title or introduction too long'; end if;
  if concat_ws(' ', q.title, q.intro, q.changes, q.lines::text, q.packages::text, q.plan::text, regexp_replace(q.proposal::text, '\{\{\s*(client|agency)\s*\}\}', '', 'g')) ~ '\{\{[^{}]*\}\}' then raise exception 'Unknown field in the quote or proposal'; end if;
  perform public.quote_offers_ok(q);$b$);
select public.patch_function('public.quote_send(uuid)', $a$set status = 'sent', lines = q.lines,$a$, $b$set status = 'sent', title = q.title, intro = q.intro, lines = q.lines,$b$);
-- A deal stands for one quote: one that another live quote is for, or that another paid quote won, isn't touched.
select public.patch_function('public.quote_send(uuid)', $a$-- Its deal: the one it's for, else the client's newest open one, else a new one.$a$, $b$-- Its deal: the one it's for, else the client's newest open one that no other live quote is for, else a new one.$b$);
select public.patch_function('public.quote_send(uuid)', $a$and (x.id = q.deal_id or (q.deal_id is null and s.kind = 'open')) order by x.created_at desc limit 1;$a$, $b$and case when x.id = q.deal_id then s.kind <> 'won' or not exists (select 1 from public.quotes o where o.deal_id = x.id and o.id <> q.id and o.paid_at is not null)
      else s.kind = 'open' and not exists (select 1 from public.quotes o where o.deal_id = x.id and o.id <> q.id and (o.status = 'draft' or (o.status = 'signed' and o.withdrawn_at is null) or (o.status in ('sent', 'viewed') and o.expires_on >= public.agency_today(q.workspace_id)))) end
    order by (x.id = q.deal_id) desc nulls last, x.created_at desc limit 1;$b$);
select public.patch_function('public.quote_send(uuid)', $a$public.minor_units(q.currency), 0) where id = d.id;$a$, $b$public.minor_units(q.currency), 0)
    where id = d.id and not exists (select 1 from public.pipeline_stages s where s.pipeline_id = d.pipeline_id and s.key = d.stage and s.kind = 'won');$b$);

-- The tax rate work for this client starts with: what they signed last, else what the agency last put on a quote.
create function public.quote_extra_tax(p_company uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select x.tax_bp from public.quotes x where x.company_id = c.id and x.status = 'signed' order by x.number desc limit 1),
    (select x.tax_bp from public.quotes x where x.workspace_id = c.workspace_id and x.starts <> 'day' order by x.number desc limit 1), 0)
    from public.companies c where c.id = p_company and public.is_member(c.workspace_id) and not public.role_blocks(c.workspace_id, 'sales');
$$;
revoke execute on function public.quote_extra_tax(uuid) from public, anon;
grant execute on function public.quote_extra_tax(uuid) to authenticated;
select public.patch_function('public.quote_extra(uuid, text, text, bigint, text)', $a$select x.tax_bp into tax from public.quotes x where x.company_id = c.id and x.status = 'signed' order by x.number desc limit 1;$a$, $b$tax := public.quote_extra_tax(c.id);$b$);

-- A copy of a renewal that is a renewal too, with its own prices and words. When the client's services have changed since,
-- it holds the ones they have now, and `same` is false.
create function public.quote_renew_copy(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.quotes; made uuid; same_ boolean;
begin
  select * into q from public.quotes x where x.id = p_id;
  if q.id is null or not public.may_sell(q.workspace_id) then raise exception 'Quote not found'; end if;
  if q.renews is null then raise exception 'This quote is not a renewal'; end if;
  made := public.quote_renew(q.company_id, '[]', q.min_months);
  select x.renews @> q.renews and x.renews <@ q.renews into same_ from public.quotes x where x.id = made;
  if same_ then
    update public.quotes x set title = q.title, intro = q.intro, lines = (select jsonb_agg(l || '{"picked": false}' order by n) from jsonb_array_elements(public.recoin_lines(q.lines, q.currency, x.currency)) with ordinality y (l, n)), packages = q.packages,
      plan = (select coalesce(jsonb_agg(p - 'on' order by n), '[]') from jsonb_array_elements(public.recoin_plan(q.plan, q.currency, x.currency)) with ordinality y (p, n)), tax_bp = q.tax_bp, yearly_bp = q.yearly_bp, proposal = q.proposal, contract_id = q.contract_id,
      contact_id = coalesce(q.contact_id, x.contact_id), second_id = q.second_id, project_to = q.project_to, project_id = q.project_id where x.id = made;
  end if;
  return jsonb_build_object('id', made, 'same', same_);
end $$;
revoke execute on function public.quote_renew_copy(uuid) from public, anon;
grant execute on function public.quote_renew_copy(uuid) to authenticated;

-- Tasks of a deleted service ----------------------------------------------------------------------------------------------

create function public.keep_seeds() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    update public.quotes q set seeds = coalesce(q.seeds, '{}') || jsonb_build_object(old.id::text, old.tasks)
      where q.workspace_id = old.workspace_id and q.tasks_at is null and q.lines @> jsonb_build_array(jsonb_build_object('service', old.id));
  end if;
  return old;
end $$;
revoke execute on function public.keep_seeds() from public, anon, authenticated;
create trigger seeds before delete on public.services for each row execute function public.keep_seeds();

select public.patch_function('public.quote_fill(uuid)', $a$boss uuid; today date;$a$, $b$boss uuid; today date; lost text[] := '{}';$b$);
select public.patch_function('public.quote_fill(uuid)', $a$    continue when v.id is null;$a$, $b$    -- One that was deleted since left its tasks on the quote. If it didn't, someone has to know.
    if v.id is null and l ->> 'service' ~ '^[0-9a-f]{8}-[0-9a-f-]{27}$' then
      v.tasks := q.seeds -> (l ->> 'service');
      if v.tasks is null then lost := lost || (l ->> 'name'); end if;
    end if;
    continue when v.tasks is null;$b$);
select public.patch_function('public.quote_fill(uuid)', $a$    end loop;
  end loop;
end$a$, $b$    end loop;
  end loop;
  if lost <> '{}' then update public.quotes x set tasks_problem = left(array_to_string(lost, ', '), 200) || ': no longer in your services' where x.id = q.id; end if;
end$b$);

-- The AI and a person at the same time --------------------------------------------------------------------------------------

select public.patch_function('public.proposal_finish(uuid, text, jsonb, text, text, jsonb, jsonb, text, int, int)', $a$declare r public.proposal_runs; saved boolean := false;$a$, $b$declare r public.proposal_runs; saved boolean := false; aside boolean;$b$);
-- Slides a person changed while it was writing are theirs. What it wrote waits beside them until someone picks it.
select public.patch_function('public.proposal_finish(uuid, text, jsonb, text, text, jsonb, jsonb, text, int, int)', $a$  if p_slides is not null then$a$, $b$  select q.proposal <> r.before into aside from public.quotes q where q.id = r.quote_id and q.status = 'draft' for update;
  if p_slides is not null and aside then
    update public.proposal_runs x set after = p_slides where x.id = r.id;
    saved := true;
  elsif p_slides is not null then$b$);

-- Another currency ----------------------------------------------------------------------------------------------------------

-- The same number in another currency: $1,500.00 is kept as 150000, and ¥1,500 as 1500.
create function public.recoin(p_price bigint, p_from text, p_to text) returns bigint language sql immutable set search_path = '' as $$
  select case when p_price > 0 then greatest(round(p_price::numeric * public.minor_units(p_to) / public.minor_units(p_from)), 1)::bigint else p_price end;
$$;
create function public.recoin_rate(p jsonb, p_from text, p_to text) returns jsonb language sql immutable set search_path = '' as $$
  select p || case when p ? 'most' then jsonb_build_object('most', public.recoin((p ->> 'most')::bigint, p_from, p_to)) else '{}' end || case when p ? 'each' then jsonb_build_object('each', public.recoin((p ->> 'each')::bigint, p_from, p_to)) else '{}' end;
$$;
create function public.recoin_lines(p jsonb, p_from text, p_to text) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(l || jsonb_build_object('price', public.recoin((l ->> 'price')::bigint, p_from, p_to)) || case when l ? 'rate' then jsonb_build_object('rate', public.recoin_rate(l -> 'rate', p_from, p_to)) else '{}' end order by n), '[]') from jsonb_array_elements(p) with ordinality x (l, n);
$$;
create function public.recoin_plan(p jsonb, p_from text, p_to text) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(k || case when k ? 'amount' then jsonb_build_object('amount', public.recoin((k ->> 'amount')::bigint, p_from, p_to)) else '{}' end order by n), '[]') from jsonb_array_elements(p) with ordinality x (k, n);
$$;
-- An agency that changes its currency keeps its numbers: saved prices and drafts read the same in the new one. What was sent
-- stays as it was, and so does a draft for a client who already pays monthly in the old currency.
create function public.currency_moved() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    update public.services s set price = public.recoin(s.price, old.currency, new.currency), rate = public.recoin_rate(s.rate, old.currency, new.currency) where s.workspace_id = new.id and public.minor_units(old.currency) <> public.minor_units(new.currency);
    update public.quotes q set currency = new.currency, lines = public.recoin_lines(q.lines, old.currency, new.currency), plan = public.recoin_plan(q.plan, old.currency, new.currency)
      where q.workspace_id = new.id and q.status = 'draft' and q.currency = old.currency and not exists (select 1 from public.billing b where b.company_id = q.company_id and b.status <> 'ended' and b.currency = old.currency);
    update public.sales s set currency = new.currency, lines = public.recoin_lines(s.lines, old.currency, new.currency), plan = public.recoin_plan(s.plan, old.currency, new.currency) where s.workspace_id = new.id and s.status = 'draft' and s.currency = old.currency;
  exception when check_violation then raise exception 'A saved price doesn''t fit in %. Please change it first.', new.currency;
  end;
  return null;
end $$;
revoke execute on function public.recoin(bigint, text, text), public.recoin_rate(jsonb, text, text), public.recoin_lines(jsonb, text, text), public.recoin_plan(jsonb, text, text), public.currency_moved() from public, anon, authenticated;
create trigger currency_moved after update of currency on public.workspaces for each row when (old.currency is distinct from new.currency) execute function public.currency_moved();

drop function public.patch_function(text, text, text);
