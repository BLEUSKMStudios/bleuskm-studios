-- Why a manual applicant email "could not be recorded". Read-only: the one
-- test insert runs inside a transaction that is rolled back. Prints error
-- codes, constraint names and counts only (no applicant details).
\pset footer off
\set ON_ERROR_STOP 1

select 'service_role can insert comm_messages: ' || has_table_privilege('service_role', 'public.comm_messages', 'INSERT')
    || ', select: ' || has_table_privilege('service_role', 'public.comm_messages', 'SELECT')
    || ', update: ' || has_table_privilege('service_role', 'public.comm_messages', 'UPDATE') as check;
select 'comm_messages RLS on: ' || relrowsecurity || ', forced: ' || relforcerowsecurity from pg_class where oid = 'public.comm_messages'::regclass;
select 'comm_messages columns: ' || string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
 where table_schema = 'public' and table_name = 'comm_messages';
select 'constraints: ' || string_agg(conname || '=' || pg_get_constraintdef(oid), ' | ') from pg_constraint where conrelid = 'public.comm_messages'::regclass and contype = 'c' and conname like '%status%';
select 'triggers: ' || string_agg(tgname, ',') from pg_trigger where tgrelid = 'public.comm_messages'::regclass and not tgisinternal;
select 'comm_messages rows by status: ' || coalesce(string_agg(status || '=' || n, ', '), 'none') from (select status, count(*) n from public.comm_messages group by 1) s;
select 'recent casting_messages: ' || coalesce(string_agg(status || ' / ' || coalesce(left(error, 120), '-'), ' || '), 'none')
  from (select status, error from public.casting_messages order by sent_at desc limit 5) m;
select 'sender identities: ' || string_agg(key || ' brevo_verified=' || brevo_verified, ', ' order by key) from public.email_identities;
select 'website crew/newsletter mirrors received by Studio OS: ' || count(*) from public.intake_submissions where submission_key like 'web:%';
select 'public tables the service role cannot write: ' || count(*) from pg_tables
 where schemaname = 'public' and not has_table_privilege('service_role', format('public.%I', tablename), 'INSERT');
select 'TEST applicants found: ' || count(*) from public.casting_applications where full_name ilike 'TEST Studio OS Live Check%';

begin;
set local role service_role;
do $$
declare
  a record;
  v_id uuid;
begin
  select id, production_id, contact_id, email into a from public.casting_applications
   where full_name ilike 'TEST Studio OS Live Check%' order by created_at desc limit 1;
  if a.id is null then raise notice 'RESULT no TEST applicant found'; return; end if;
  begin
    insert into public.comm_messages (production_id, direction, channel, from_address, to_addresses, subject, body, html,
      status, sent_by_name, contact_id, identity_key, template_key, idempotency_key, related_table, related_id, attempts)
    values (a.production_id, 'outbound', 'brevo', 'casting@bleuskm.com', lower(a.email), 'Diagnostic (rolled back)',
      'Diagnostic', '<p>Diagnostic</p>', 'queued', 'Diagnostic', a.contact_id,
      (select key from public.email_identities where key = 'casting'), null,
      'casting-email:diagnostic-rollback:' || a.id, 'casting_applications', a.id, 1)
    returning id into v_id;
    raise notice 'RESULT insert as service_role WORKS in the database (so the problem is the app''s connection or key)';
  exception when others then
    declare c text; m text; d text; h text; t text;
    begin
      get stacked diagnostics c = returned_sqlstate, m = message_text, t = constraint_name, h = pg_exception_context;
      raise notice 'RESULT insert FAILED: sqlstate=% constraint=% message=%', c, coalesce(t, '-'), left(regexp_replace(m, '[^\w .,:()=''"-]', '', 'g'), 300);
      raise notice 'RESULT context: %', left(h, 400);
    end;
  end;
end;
$$;
rollback;
