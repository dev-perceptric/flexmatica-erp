-- Proposals and contracts in one of three styles (docs/logic.md, sections 19 and 20). The style is part of the brand, so
-- everything a client opens matches. Two more slides: the quote's prices, and a chart.
create or replace function public.brand_ok(b jsonb) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(b) = 'object' and length(b::text) <= 12000
    and b - array['site', 'colors', 'fonts', 'radius', 'wide', 'palette', 'about', 'style'] = '{}'::jsonb
    and coalesce(b #>> '{colors,primary}', '#000000') ~ '^#[0-9a-f]{6}$' and coalesce(b #>> '{colors,accent}', '#000000') ~ '^#[0-9a-f]{6}$'
    and coalesce(b #>> '{fonts,heading}', 'Inter') ~ '^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$' and coalesce(b #>> '{fonts,body}', 'Inter') ~ '^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$'
    and coalesce(b ->> 'radius', '8') ~ '^([0-9]|1[0-9]|2[0-4])$'
    and coalesce(b ->> 'style', 'modern') in ('modern', 'bold', 'editorial');
$$;

create or replace function public.brand_of(p_kind text, p_key text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when w.brand = '{}'::jsonb then null else jsonb_build_object('colors', w.brand -> 'colors', 'fonts', w.brand -> 'fonts', 'radius', w.brand -> 'radius', 'wide', w.brand -> 'wide', 'style', w.brand -> 'style') end
    from public.workspaces w where w.id = case p_kind
      when 'quote' then (select q.workspace_id from public.quotes q where q.token = p_key)
      when 'bill' then (select b.workspace_id from public.billing b where b.token = p_key)
      when 'invoice' then (select i.workspace_id from public.invoices i where i.token = p_key)
      when 'book' then (select t.workspace_id from public.meeting_types t where t.slug = lower(p_key) and t.active)
      when 'meeting' then (select m.workspace_id from public.meetings m where m.token = p_key)
      when 'workspace' then (select x.id from public.workspaces x where x.id::text = p_key) end;
$$;

create or replace function public.slides_ok(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false when jsonb_array_length(p) > 30 or length(p::text) > 200000 then false else (
    select coalesce(bool_and(case when jsonb_typeof(s) <> 'object' or jsonb_typeof(s -> 'items') is distinct from 'array' then false else
        coalesce(length(s ->> 'id') between 1 and 40 and s ->> 'layout' in ('cover', 'text', 'picture', 'services', 'cards', 'steps', 'timeline', 'numbers', 'quote', 'team', 'pricing', 'chart')
        and jsonb_typeof(s -> 'heading') = 'string' and length(s ->> 'heading') <= 200 and jsonb_typeof(s -> 'text') = 'string' and length(s ->> 'text') <= 4000
        and coalesce(s ->> 'image', '') ~ '^([0-9a-f-]{36})?$' and jsonb_array_length(s -> 'items') <= 12
        and not exists (select 1 from jsonb_array_elements(s -> 'items') i where jsonb_typeof(i) <> 'object' or jsonb_typeof(i -> 'title') is distinct from 'string' or jsonb_typeof(i -> 'text') is distinct from 'string' or jsonb_typeof(i -> 'value') is distinct from 'string'
          or length(i ->> 'title') > 200 or length(i ->> 'text') > 2000 or length(i ->> 'value') > 60 or coalesce(i ->> 'image', '') !~ '^([0-9a-f-]{36})?$'), false) end), true)
      and count(distinct s ->> 'id') = count(*)
    from jsonb_array_elements(p) s) end;
$$;
