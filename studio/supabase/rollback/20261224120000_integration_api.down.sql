-- Removes the read-only integration API (20261224120000_integration_api.sql).
-- Deletes its tokens and access log. No production record is touched; the two
-- updated_at columns it added are removed. Turn the API off first
-- (STUDIO_INTEGRATION_API unset), or requests answer 503 until redeployed.
begin;
drop function if exists public.integration_overview();
drop function if exists public.integration_set_access(boolean, uuid[]);
drop function if exists public.integration_issue_token(text, integer, text[]);
drop function if exists public.integration_revoke_token(uuid);
drop schema if exists integration_api cascade;
drop schema if exists integration cascade;
drop trigger if exists production_stages_touch on public.production_stages;
drop trigger if exists intake_submissions_touch on public.intake_submissions;
alter table public.production_stages  drop column if exists updated_at;
alter table public.intake_submissions drop column if exists updated_at;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'rocky_dashboard_readonly') then
    execute 'drop role rocky_dashboard_readonly';
  end if;
end;
$$;
commit;
