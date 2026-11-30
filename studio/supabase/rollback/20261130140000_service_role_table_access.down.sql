-- Reverses 20261130140000_service_role_table_access (Studio OS server tasks
-- that write tables directly stop working again). Owner approval only.
alter default privileges in schema public revoke select, insert, update, delete on tables from service_role;
alter default privileges in schema public revoke usage, select on sequences from service_role;
revoke select, insert, update, delete on all tables in schema public from service_role;
revoke usage, select on all sequences in schema public from service_role;
