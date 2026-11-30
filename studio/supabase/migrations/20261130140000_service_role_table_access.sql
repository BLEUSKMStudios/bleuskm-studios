-- Studio OS server tasks use the project's secret (service role) key. On this
-- Supabase project the service role was never given access to the tables in
-- public (newer projects no longer grant it by default), so every server task
-- that writes a table directly failed with "permission denied". The first one
-- seen was the email log (comm_messages): "The email could not be recorded,
-- so it was not sent."
--
-- This gives the service role the table access Supabase normally gives it.
-- It changes no data, no Row Level Security policy and no access for signed-in
-- staff or website visitors (anon and authenticated are untouched).
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
