-- Business details on invoices (docs/logic.md, section 23): the legal name, address and tax number of both sides.

-- The names start with bill_ so they never meet a field of the team's own, like an "Address" they already keep.
alter table public.workspaces add column bill_name text check (length(bill_name) <= 200), add column bill_address text check (length(bill_address) <= 500), add column bill_tax text check (length(bill_tax) <= 60);
alter table public.companies add column bill_name text check (length(bill_name) <= 200), add column bill_address text check (length(bill_address) <= 500), add column bill_tax text check (length(bill_tax) <= 60);
grant select (bill_name, bill_address, bill_tax), update (bill_name, bill_address, bill_tax) on public.workspaces to authenticated;
grant select (bill_name, bill_address, bill_tax), insert (bill_name, bill_address, bill_tax), update (bill_name, bill_address, bill_tax) on public.companies to authenticated;
alter table public.attributes add constraint attributes_not_bill check (key not in ('bill_name', 'bill_address', 'bill_tax')) not valid;

-- What both sides were on the day it was made. An invoice doesn't change when someone moves.
alter table public.invoices add column details jsonb not null default '{}';

create function public.party(p_name text, p_address text, p_tax text) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('name', nullif(btrim(p_name), ''), 'address', nullif(btrim(p_address), ''), 'tax_id', nullif(btrim(p_tax), '')));
$$;

create or replace function public.number_invoice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('invoice:' || new.workspace_id::text, 0));
  new.number := coalesce(case when new.part = 2 then (select s.number from public.sales s where s.id = new.sale_id) end,
    coalesce((select max(i.number) from public.invoices i where i.workspace_id = new.workspace_id), 1000) + 1);
  new.client := (select c.name from public.companies c where c.id = new.company_id);
  new.details := jsonb_build_object('from', (select public.party(w.bill_name, w.bill_address, w.bill_tax) from public.workspaces w where w.id = new.workspace_id),
    'to', (select public.party(c.bill_name, c.bill_address, c.bill_tax) from public.companies c where c.id = new.company_id));
  return new;
end $$;

-- A side that had nothing filled in that day shows what's there now, so an invoice made too early can still be put right.
create function public.invoice_details(i public.invoices) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('country', w.country, 'from', coalesce(nullif(i.details -> 'from', '{}'), public.party(w.bill_name, w.bill_address, w.bill_tax)),
      'to', coalesce(nullif(i.details -> 'to', '{}'), public.party(c.bill_name, c.bill_address, c.bill_tax)))
    from public.workspaces w, public.companies c where w.id = i.workspace_id and c.id = i.company_id;
$$;
revoke execute on function public.party(text, text, text), public.invoice_details(public.invoices) from public, anon, authenticated;

-- Changes a few words of a longer function, and stops when they aren't there exactly once.
create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;
revoke execute on function public.patch_function(regprocedure, text, text) from public, anon, authenticated;

select public.patch_function('public.invoice_open(text)', $a$'client', i.client,$a$, $b$'client', i.client, 'details', public.invoice_details(i),$b$);
select public.patch_function('public.sale_open(text)', $a$'client', co.name,$a$, $b$'client', co.name, 'details', (select public.invoice_details(i) from public.invoices i where i.sale_id = s.id order by i.number, i.part limit 1),$b$);
-- They're edited in place like the client's name.
select public.patch_function('public.set_cell(text, uuid, text, jsonb)', $a$when 'domain' then 'text' when 'status' then 'text' when 'owner_id' then 'uuid' end$a$,
  $b$when 'domain' then 'text' when 'status' then 'text' when 'owner_id' then 'uuid' when 'bill_name' then 'text' when 'bill_address' then 'text' when 'bill_tax' then 'text' end$b$);
