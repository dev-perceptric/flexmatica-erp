-- Packages: a quote with two to four offers, of which the client picks one (docs/logic.md, section 25).
-- A line in a package has its id in `package`, is always optional, and is picked together with the rest of its package. So
-- every sum, bill, contract and PDF counts it like an extra. Until the client picks, it's the recommended package's lines that are.

-- Changes one place of a function that's there already, and fails when that place isn't there exactly once.
create function public.patch_function(p_name regprocedure, p_from text, p_to text) returns void language plpgsql set search_path = '' as $$
declare was text := pg_get_functiondef(p_name);
begin
  if length(was) - length(replace(was, p_from, '')) <> length(p_from) then raise exception '% does not hold this once: %', p_name, p_from; end if;
  execute replace(was, p_from, p_to);
end $$;

create function public.quote_packages_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) not in (0, 2, 3, 4) then false else (
    select coalesce(bool_and(case when jsonb_typeof(k) <> 'object' then false else
        coalesce(jsonb_typeof(k -> 'id') = 'string' and length(k ->> 'id') between 1 and 40
        and jsonb_typeof(k -> 'name') = 'string' and length(k ->> 'name') <= 60
        and jsonb_typeof(k -> 'text') = 'string' and length(k ->> 'text') <= 400
        and jsonb_typeof(k -> 'best') = 'boolean', false) end), true)
      and count(distinct k ->> 'id') = count(*) and count(*) filter (where k -> 'best' = 'true') <= 1
    from jsonb_array_elements(p) k) end;
$$;
-- Lines and packages belong together: no line of a package that isn't there.
create function public.quote_packed_ok(p_lines jsonb, p_packages jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(bool_and(not l ? 'package' or coalesce(l -> 'optional' = 'true' and exists (select 1 from jsonb_array_elements(p_packages) k where k -> 'id' = l -> 'package'), false)), true) from jsonb_array_elements(p_lines) l;
$$;
alter table public.quotes add column packages jsonb not null default '[]' check (public.quote_packages_ok(packages)), add constraint quotes_packed check (public.quote_packed_ok(lines, packages));
grant insert (packages), update (packages) on public.quotes to authenticated;
grant execute on function public.quote_packages_ok(jsonb), public.quote_packed_ok(jsonb, jsonb) to authenticated, service_role;

-- The lines with one package picked. Null leaves out every package.
create function public.package_picked(p_lines jsonb, p_package text) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(case when l ? 'package' then l || jsonb_build_object('picked', coalesce(l ->> 'package' = p_package, false)) else l end order by n), '[]') from jsonb_array_elements(p_lines) with ordinality x (l, n);
$$;
-- The one that counts until the client picks: the recommended one, else the first.
create function public.package_first(p_packages jsonb) returns text language sql immutable set search_path = '' as $$
  select k ->> 'id' from jsonb_array_elements(p_packages) with ordinality x (k, n) order by (k ->> 'best')::boolean desc, n limit 1;
$$;

-- Every offer has to be one a client can pay: each package with what's in all of them, or the quote itself when it has none.
create function public.quote_offers_ok(q public.quotes) returns void language plpgsql immutable set search_path = '' as $$
declare k jsonb; offer jsonb; tot jsonb; many boolean := q.packages <> '[]';
begin
  if exists (select 1 from jsonb_array_elements(q.packages) x where btrim(x ->> 'name') = '') then raise exception 'Package name required'; end if;
  for k in select x from jsonb_array_elements(case when many then q.packages else '[{}]' end) x loop
    if many and not exists (select 1 from jsonb_array_elements(q.lines) l where l ->> 'package' = k ->> 'id') then raise exception 'Service required in %', k ->> 'name'; end if;
    -- Its own lines are fixed parts of it.
    select coalesce(jsonb_agg(case when l ? 'package' then l || '{"optional": false}' else l || '{"picked": false}' end), '[]') into offer
      from jsonb_array_elements(q.lines) l where not l ? 'package' or l ->> 'package' = k ->> 'id';
    if not exists (select 1 from jsonb_array_elements(offer) l where not (l ->> 'optional')::boolean and (l ->> 'price')::bigint > 0) then
      if many then raise exception 'Price required in %', k ->> 'name'; end if;
      raise exception 'At least one included service with a price required';
    end if;
    tot := public.quote_totals(offer, q.tax_bp);
    if (tot ->> 'month')::bigint between 1 and 49 or (tot ->> 'once')::bigint between 1 and 49 then raise exception 'Total below the card payment minimum'; end if;
    -- The most it can come to is with every extra added. Stripe takes at most 999,999.99 in one payment.
    tot := public.quote_totals((select jsonb_agg(l || '{"optional": false}') from jsonb_array_elements(offer) l), q.tax_bp);
    if (tot ->> 'month')::bigint + (tot ->> 'once')::bigint > 99999999 then raise exception 'Total above the card payment limit'; end if;
  end loop;
end $$;

select public.patch_function('public.quote_send(uuid)', $a$if not exists (select 1 from jsonb_array_elements(q.lines) l where not (l ->> 'optional')::boolean and (l ->> 'price')::bigint > 0) then raise exception 'At least one included service with a price required'; end if;$a$,
  $b$perform public.quote_offers_ok(q);$b$);
select public.patch_function('public.quote_send(uuid)', $a$  -- The most it can come to is with every extra added. Stripe takes at most 999,999.99 in one payment.
  select jsonb_agg(l || '{"optional": false}') into every_line from jsonb_array_elements(q.lines) l;
  tot := public.quote_totals(every_line, q.tax_bp);
  if (tot ->> 'month')::bigint + (tot ->> 'once')::bigint > 99999999 then raise exception 'Total above the card payment limit'; end if;
  tot := public.quote_totals((select jsonb_agg(l || '{"picked": false}') from jsonb_array_elements(q.lines) l), q.tax_bp);
  if (tot ->> 'month')::bigint between 1 and 49 or (tot ->> 'once')::bigint between 1 and 49 then raise exception 'Total below the card payment minimum'; end if;
$a$, $b$  q.lines := public.package_picked(q.lines, public.package_first(q.packages));
$b$);
select public.patch_function('public.quote_send(uuid)', $a$update public.quotes set status = 'sent',$a$, $b$update public.quotes set status = 'sent', lines = q.lines,$b$);

-- p_picked has the ids of the extras they added and, when there are packages, the id of the one they picked.
create or replace function public.quote_chosen(q public.quotes, p_picked text[]) returns jsonb language plpgsql immutable set search_path = '' as $$
declare packs text[] := array(select k ->> 'id' from jsonb_array_elements(q.packages) k); mine text[] := array(select x from unnest(p_picked) x where x = any (packs));
begin
  if exists (select 1 from unnest(p_picked) k where k <> all (packs) and not exists (select 1 from jsonb_array_elements(q.lines) l where l ->> 'id' = k and (l ->> 'optional')::boolean and not l ? 'package')) then raise exception 'This quote has changed. Please review the new version.'; end if;
  if packs <> '{}' and cardinality(mine) <> 1 then raise exception 'Package required'; end if;
  return (select jsonb_agg(l || jsonb_build_object('picked', case when l ? 'package' then l ->> 'package' = mine[1] else (l ->> 'optional')::boolean and l ->> 'id' = any (coalesce(p_picked, '{}')) end) order by n)
    from jsonb_array_elements(q.lines) with ordinality x (l, n));
end $$;

select public.patch_function('public.quote_open(text)', $a$'lines', coalesce(h -> 'lines', q.lines),$a$, $b$'packages', q.packages, 'lines', coalesce(h -> 'lines', q.lines),$b$);

-- The deal is worth what they signed, whichever package and extras that was.
select public.patch_function('public.pay_finish(public.quotes, public.pay_attempts, jsonb)', $a$  begin
    update public.deals d set stage =$a$, $b$  begin
    update public.deals set monthly = nullif((public.quote_totals(q.lines, q.tax_bp) ->> 'month')::numeric / public.minor_units(q.currency), 0), amount = nullif((public.quote_totals(q.lines, q.tax_bp) ->> 'once')::numeric / public.minor_units(q.currency), 0) where id = q.deal_id;
  exception when others then
    raise warning 'Deal of quote % not updated: %', q.id, sqlerrm;
  end;
  begin
    update public.deals d set stage =$b$);

-- What the AI and the ChatGPT connection read about a quote's services.
select public.patch_function('public.proposal_start(uuid, text, text, text, jsonb)', $a$'optional', l -> 'optional')$a$,
  $b$'optional', (l ->> 'optional')::boolean and not l ? 'package', 'package', (select k ->> 'name' from jsonb_array_elements(q.packages) k where k -> 'id' = l -> 'package'))$b$);
select public.patch_function('public.ask_quotes(uuid, text, text)', $a$'optional', (l ->> 'optional')::boolean, 'chosen',$a$,
  $b$'optional', (l ->> 'optional')::boolean and not l ? 'package', 'package', (select k ->> 'name' from jsonb_array_elements(x.packages) k where k -> 'id' = l -> 'package'), 'chosen',$b$);

drop function public.patch_function(regprocedure, text, text);
