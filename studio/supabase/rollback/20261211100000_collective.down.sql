-- Removes the BLEUSKM Collective (20261211100000_collective.sql).
-- DESTRUCTIVE: deletes every agent task, run, step, proposal, source, usage
-- record and reference-library entry. Drafts the director already ACCEPTED
-- into the Idea Bank, Campaigns or Content are hers and are kept (their
-- source stays 'collective'). Run 20261211090000_trusted_server_guards.down.sql
-- after this only if the guard fix must be undone too (not recommended).
begin;
drop function if exists public.collective_task_action(uuid, text, text);
drop function if exists public.collective_decide(uuid, text, jsonb, text);
drop function if exists public.collective_request(text, uuid, text, boolean);
drop function if exists private.ag_require_director();
drop schema if exists agent_api cascade;
drop function if exists private.ag_read(text, jsonb, public.ag_tasks);
drop table if exists public.ag_usage;
drop table if exists public.ag_evidence;
drop table if exists public.ag_outputs;
drop table if exists public.ag_steps;
drop table if exists public.ag_runs;
drop table if exists public.ag_tasks;
drop table if exists public.ag_references;
drop table if exists public.ag_playbooks;
drop table if exists public.ag_agents;
drop table if exists public.ag_settings;
drop function if exists private.ag_hash(jsonb);
drop function if exists private.ag_check(uuid, text, text);
drop function if exists private.ag_searches_this_month();
drop function if exists private.ag_spent(text);
drop function if exists private.ag_month_start();
drop function if exists private.ag_append_only();
drop function if exists private.ag_references_stamp();
drop function if exists private.ag_agents_guard();
drop function if exists private.ag_settings_stamp();
drop function if exists private.ag_touch();
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'collective_runtime') then
    execute 'drop role collective_runtime';
  end if;
end;
$$;
commit;
