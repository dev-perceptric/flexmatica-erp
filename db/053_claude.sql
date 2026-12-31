-- Claude connects the same way ChatGPT does (docs/logic.md, section 22). src/lib/connectRequest.ts knows where each one waits.
alter table public.connections drop constraint connections_client_check;
alter table public.connections add constraint connections_client_check check (client in ('chatgpt', 'claude'));
