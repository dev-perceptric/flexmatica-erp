-- Runs once on an empty database, before the sign-in service starts. The passwords come from psql variables, so none is
-- ever written here: psql -v auth_password=... -v rest_password=... -f db/000_roles.sql
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password :'rest_password';
grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login noinherit createrole password :'auth_password';
create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
grant usage on schema auth to anon, authenticated, service_role;
-- Nothing is open by default: each table and function says who may use it.
revoke all on schema public from public;
grant usage on schema public to anon, authenticated, service_role;
-- (Not "in schema public": Postgres ignores that form for this.)
alter default privileges revoke execute on functions from public;
