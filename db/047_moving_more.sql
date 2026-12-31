-- Moving in from Jira, Linear and Notion too (docs/logic.md, section 44).
alter table public.imports drop constraint imports_source_check, add constraint imports_source_check check (source in ('clickup', 'asana', 'jira', 'linear', 'notion'));
