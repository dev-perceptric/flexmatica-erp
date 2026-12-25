-- Lists that are ready to type in: the fields an agency needs from day one, many rows added at once, and what each client
-- has paid so far.

-- The starting fields. A team can delete them or add its own; nothing puts a deleted one back.
create function public.starter_fields(p_ws uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.attributes (workspace_id, object, key, label, type, options, config, position)
  select p_ws, f.object, f.key, f.label, f.type, f.options, f.config,
      (select count(*) from public.attributes a where a.workspace_id = p_ws and a.object = f.object)::int + f.n
    from (values
      ('company', 0, 'client_type', 'Client type', 'select', '["Retainer", "Project", "One-off"]'::jsonb, '{"colors": {"Retainer": "green", "Project": "brand", "One-off": "gray"}}'::jsonb),
      ('company', 1, 'services', 'Services', 'multi_select', '["SEO", "Local SEO", "Content", "Link building", "Paid ads", "Web", "Strategy"]', '{"colors": {"SEO": "brand", "Local SEO": "green", "Content": "violet", "Link building": "amber", "Paid ads": "red", "Web": "gray", "Strategy": "gray"}}'),
      ('company', 2, 'client_since', 'Client since', 'date', '[]', '{}'),
      ('company', 3, 'contract_end', 'Contract end', 'date', '[]', '{}'),
      ('person', 0, 'role', 'Role', 'select', '["Decision maker", "Day to day", "Finance", "Other"]', '{"colors": {"Decision maker": "violet", "Day to day": "brand", "Finance": "green", "Other": "gray"}}'),
      ('deal', 0, 'services', 'Services', 'multi_select', '["SEO", "Local SEO", "Content", "Link building", "Paid ads", "Web", "Strategy"]', '{"colors": {"SEO": "brand", "Local SEO": "green", "Content": "violet", "Link building": "amber", "Paid ads": "red", "Web": "gray", "Strategy": "gray"}}'),
      ('deal', 1, 'start_date', 'Start date', 'date', '[]', '{}'),
      ('deal', 2, 'source', 'Source', 'select', '["Referral", "Website", "Outbound", "Event", "Partner"]', '{"colors": {"Referral": "green", "Website": "brand", "Outbound": "amber", "Event": "violet", "Partner": "gray"}}')
    ) f (object, n, key, label, type, options, config)
  on conflict (workspace_id, object, key) do nothing;
$$;

create or replace function public.create_workspace(p_name text, p_timezone text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select count(*) from public.workspace_members m where m.user_id = auth.uid() and m.role = 'owner') >= 10 then raise exception 'You already own 10 workspaces'; end if;
  insert into public.workspaces (name, timezone)
    values (btrim(p_name), coalesce((select z.name from pg_catalog.pg_timezone_names z where z.name = p_timezone), 'America/New_York')) returning id into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, auth.uid(), 'owner');
  perform public.ensure_default_pipeline(ws);
  perform public.starter_fields(ws);
  return ws;
end $$;

-- Rows typed or pasted into a list, in one go. One that can't be added comes back with its reason and doesn't stop the rest.
-- Each is a moment after the last, so a pasted block keeps its order.
create function public.records_new(p_ws uuid, p_type text, p_rows jsonb) returns table (n int, id uuid, error text) language plpgsql set search_path = '' as $$
declare r record; t text := public.record_table(p_type); start timestamptz := clock_timestamp();
begin
  if t is null then raise exception 'Unknown record type'; end if;
  if not public.is_member(p_ws) then raise exception 'Not a member'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Add up to 200 records at a time'; end if;
  for r in select x.value as v, x.ordinality::int as i from jsonb_array_elements(p_rows) with ordinality x order by x.ordinality loop
    n := r.i; id := null; error := null;
    begin
      id := (public.record_new(p_ws, p_type, r.v) ->> 'id')::uuid;
      execute format('update public.%I set created_at = $1 where id = $2', t) using start + r.i * interval '1 millisecond', id;
    exception when others then id := null; error := sqlerrm;
    end;
    return next;
  end loop;
end $$;

-- What a client has paid so far, in the agency's currency: paid invoices, less refunds and disputed payments.
create function public.paid_total(c public.companies) returns bigint language sql stable set search_path = '' as $$
  select coalesce((select sum(i.amount) from public.invoices i where i.company_id = c.id and i.status = 'paid' and i.currency = w.currency), 0)::bigint
       - coalesce((select sum(case when p.disputed or p.dispute_lost then p.amount else p.refunded end) from public.payments p where p.company_id = c.id and p.currency = w.currency), 0)::bigint
    from public.workspaces w where w.id = c.workspace_id;
$$;

create index invoices_company on public.invoices (company_id);

grant execute on function public.records_new(uuid, text, jsonb), public.paid_total(public.companies) to authenticated, service_role;

select public.starter_fields(w.id) from public.workspaces w;
