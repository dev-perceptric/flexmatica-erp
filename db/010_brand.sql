-- The agency's brand: colors, fonts, button corners and what its website says it does (src/lib/brand.ts). The logo stays in
-- workspaces.logo. Clients see it on every page, email and PDF.

create function public.brand_ok(b jsonb) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(b) = 'object' and length(b::text) <= 12000
    and b - array['site', 'colors', 'fonts', 'radius', 'wide', 'palette', 'about'] = '{}'::jsonb
    and coalesce(b #>> '{colors,primary}', '#000000') ~ '^#[0-9a-f]{6}$' and coalesce(b #>> '{colors,accent}', '#000000') ~ '^#[0-9a-f]{6}$'
    and coalesce(b #>> '{fonts,heading}', 'Inter') ~ '^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$' and coalesce(b #>> '{fonts,body}', 'Inter') ~ '^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$'
    and coalesce(b ->> 'radius', '8') ~ '^([0-9]|1[0-9]|2[0-4])$';
$$;

alter table public.workspaces
  add column brand jsonb not null default '{}' constraint brand_valid check (public.brand_ok(brand)),
  add column brand_looks int not null default 0,
  add column brand_looked_at timestamptz;
grant update (brand) on public.workspaces to authenticated;

-- One look at a website, for an admin, and at most 20 an hour.
create function public.brand_look(p_ws uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin(p_ws) then raise exception 'Only an owner or admin can change the brand'; end if;
  update public.workspaces w set brand_looks = case when w.brand_looked_at > now() - interval '1 hour' then w.brand_looks + 1 else 1 end,
      brand_looked_at = case when w.brand_looked_at > now() - interval '1 hour' then w.brand_looked_at else now() end
    where w.id = p_ws and (w.brand_looked_at is null or w.brand_looked_at <= now() - interval '1 hour' or w.brand_looks < 20);
  if not found then raise exception 'Too many brand lookups. Please try again in an hour.'; end if;
end $$;

-- What a client's page may know of the brand, by the link it's behind. Null while the agency hasn't set one.
create function public.brand_of(p_kind text, p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when w.brand = '{}'::jsonb then null else jsonb_build_object('colors', w.brand -> 'colors', 'fonts', w.brand -> 'fonts', 'radius', w.brand -> 'radius', 'wide', w.brand -> 'wide') end
    from public.workspaces w where w.id = case p_kind
      when 'quote' then (select q.workspace_id from public.quotes q where q.token = p_key)
      when 'bill' then (select b.workspace_id from public.billing b where b.token = p_key)
      when 'invoice' then (select i.workspace_id from public.invoices i where i.token = p_key)
      when 'book' then (select t.workspace_id from public.meeting_types t where t.slug = lower(p_key) and t.active)
      when 'meeting' then (select m.workspace_id from public.meetings m where m.token = p_key)
      when 'workspace' then (select x.id from public.workspaces x where x.id::text = p_key) end;
$$;
grant execute on function public.brand_look(uuid), public.brand_ok(jsonb) to authenticated, service_role;
grant execute on function public.brand_of(text, text) to service_role;
