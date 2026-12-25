-- Saved views for the proposals, contracts and template tables.
alter table public.views drop constraint views_object_check, add constraint views_object_check check (object in ('company', 'person', 'deal', 'quote', 'payment', 'invoice', 'proposal', 'contract', 'proposal_template', 'contract_template'));
