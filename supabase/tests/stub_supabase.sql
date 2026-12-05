-- The minimum of a Supabase database that schema.sql depends on, so the access
-- rules can be tested on plain Postgres. Test databases only.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (id uuid primary key);
-- Supabase derives auth.uid() from the request's JWT; tests set the claim.
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

grant usage on schema auth, public to anon, authenticated, service_role;
-- Supabase grants everything in public to the API roles by default; RLS and
-- explicit revokes are what narrow it. Mirror that, or the tests prove nothing.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
