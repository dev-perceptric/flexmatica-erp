-- A new agency's client and deal lists start with services for any marketing agency (docs/logic.md, section 18). The lists
-- agencies have already stay as they are.
create or replace function public.starter_fields(p_ws uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.attributes (workspace_id, object, key, label, type, options, config, position)
  select p_ws, f.object, f.key, f.label, f.type, f.options, f.config,
      (select count(*) from public.attributes a where a.workspace_id = p_ws and a.object = f.object)::int + f.n
    from (values
      ('company', 0, 'client_type', 'Client type', 'select', '["Retainer", "Project", "One-off"]'::jsonb, '{"colors": {"Retainer": "green", "Project": "brand", "One-off": "gray"}}'::jsonb),
      ('company', 1, 'services', 'Services', 'multi_select', '["Paid ads", "Social media", "Content", "SEO", "Web design", "Branding", "Strategy"]', '{"colors": {"Paid ads": "red", "Social media": "amber", "Content": "violet", "SEO": "brand", "Web design": "green", "Branding": "gray", "Strategy": "gray"}}'),
      ('company', 2, 'client_since', 'Client since', 'date', '[]', '{}'),
      ('company', 3, 'contract_end', 'Contract end', 'date', '[]', '{}'),
      ('person', 0, 'role', 'Role', 'select', '["Decision maker", "Day to day", "Finance", "Other"]', '{"colors": {"Decision maker": "violet", "Day to day": "brand", "Finance": "green", "Other": "gray"}}'),
      ('deal', 0, 'services', 'Services', 'multi_select', '["Paid ads", "Social media", "Content", "SEO", "Web design", "Branding", "Strategy"]', '{"colors": {"Paid ads": "red", "Social media": "amber", "Content": "violet", "SEO": "brand", "Web design": "green", "Branding": "gray", "Strategy": "gray"}}'),
      ('deal', 1, 'start_date', 'Start date', 'date', '[]', '{}'),
      ('deal', 2, 'source', 'Source', 'select', '["Referral", "Website", "Outbound", "Event", "Partner"]', '{"colors": {"Referral": "green", "Website": "brand", "Outbound": "amber", "Event": "violet", "Partner": "gray"}}')
    ) f (object, n, key, label, type, options, config)
  on conflict (workspace_id, object, key) do nothing;
$$;
