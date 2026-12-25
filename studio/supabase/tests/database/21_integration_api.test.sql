-- The read-only integration API (20261224120000): the login's privileges,
-- tokens, scopes, hidden productions, restricted fields, paging, counts,
-- limits, and who may manage it.
begin;
\ir 00_helpers.sql
select plan(59);

grant rocky_dashboard_readonly to postgres;
create function tests.api(p_hash text, p_endpoint text, p jsonb default '{}', p_addr text default null) returns jsonb language plpgsql as $f$
declare r jsonb;
begin
  set local role rocky_dashboard_readonly;
  r := integration_api.call(p_hash, p_endpoint, p, null, p_addr);
  reset role;
  return r;
end; $f$;
create function tests.api_try(q text) returns void language plpgsql as $f$
begin set local role rocky_dashboard_readonly; execute q; reset role; end; $f$;
create function tests.owner(p_aal text) returns void language plpgsql as $f$
begin perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a0', 'role', 'authenticated', 'aal', p_aal)::text, true);
      perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a0', true); end; $f$;
grant execute on all functions in schema tests to authenticated;
-- Every page of a list, and the ids it returned, in order.
create function tests.walk(p_hash text, p_endpoint text, p_limit int, p_view text default 'full') returns uuid[] language plpgsql as $f$
declare r jsonb; ids uuid[] := '{}'; q jsonb := jsonb_build_object('limit', p_limit, 'view', p_view); l jsonb;
begin
  loop
    r := tests.api(p_hash, p_endpoint, q);
    ids := ids || array(select (x ->> 'id')::uuid from jsonb_array_elements(r -> 'data') x);
    exit when not (r ->> 'has_more')::boolean;
    l := r -> 'data' -> -1;
    q := jsonb_build_object('limit', p_limit, 'view', p_view, 'as_of', r -> 'as_of', 'after_changed', l -> 'updated_at', 'after_id', l -> 'id');
  end loop;
  return ids;
end; $f$;

\set F1 '''00000000-0000-0000-0000-00000000f001'''
\set F2 '''00000000-0000-0000-0000-00000000f002'''
\set K  'repeat(''a'',64)'

-- 1. The login
select is((select count(*)::int from information_schema.role_table_grants where grantee = 'rocky_dashboard_readonly'), 0, 'The API login holds no table privilege');
select is((select count(*)::int from information_schema.role_column_grants where grantee = 'rocky_dashboard_readonly'), 0, 'It holds no column privilege');
select is((select count(*)::int from pg_roles where rolname = 'rocky_dashboard_readonly' and (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb or rolreplication)), 0, 'It starts with no login and no elevated rights');
select is((select count(*)::int from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname = 'rocky_dashboard_readonly'), 0, 'It belongs to no other role');
select is((select string_agg(p.proname, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.prosecdef and n.nspname not in ('pg_catalog', 'information_schema') and has_schema_privilege('rocky_dashboard_readonly', n.oid, 'USAGE')
    and has_function_privilege('rocky_dashboard_readonly', p.oid, 'EXECUTE')), 'call', 'It can run exactly one function with elevated rights');
select ok(not has_function_privilege('anon', 'integration_api.call(text, text, jsonb, uuid, text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'integration_api.call(text, text, jsonb, uuid, text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'integration_api.call(text, text, jsonb, uuid, text)', 'EXECUTE'), 'Visitors, staff and the server key can''t call it');
select ok(not has_schema_privilege('authenticated', 'integration', 'USAGE') and not has_schema_privilege('anon', 'integration', 'USAGE')
  and not has_schema_privilege('service_role', 'integration', 'USAGE') and not has_schema_privilege('rocky_dashboard_readonly', 'integration', 'USAGE'), 'Nobody can reach the token and log tables');
select throws_ok(format('select tests.api_try(%L)', q), '42501', null, 'Refused by the database: ' || q) from (values
  ('select 1 from public.casting_applications'), ('select 1 from public.intake_submissions'), ('select 1 from public.contacts'),
  ('select 1 from public.productions'), ('select 1 from integration.credentials'),
  ('insert into public.production_tasks (production_id, title) values (null, ''x'')'), ('update public.productions set title = ''x'''),
  ('delete from public.casting_applications')) v(q);
select ok(not pg_get_functiondef('private.is_trusted_server()'::regprocedure) like '%rocky%', 'The API login is not a trusted server');

-- 2. Fixtures with marker text in every private field
insert into public.contacts (id, full_name, email, phone) values ('00000000-0000-0000-0000-00000000c001', 'MARKER Name', 'marker@x.test', '555MARKER');
insert into public.production_tasks (production_id, title, description, assignee, status, due_on) values
  (:F1, 'Lock location', 'MARKER description', 'MARKER assignee', 'todo', (now() at time zone 'America/Chicago')::date - 1),
  (:F1, 'Book grip', null, null, 'blocked', (now() at time zone 'America/Chicago')::date + 3), (:F1, 'Script lock', null, null, 'done', current_date - 9),
  (:F2, 'HIDDEN task', null, null, 'todo', null);
insert into public.casting_calls (id, production_id, public_slug, title) values
  ('00000000-0000-0000-0000-00000000ca01', :F1, 'one', 'One'), ('00000000-0000-0000-0000-00000000ca02', :F1, 'one-crew', 'One crew'), ('00000000-0000-0000-0000-00000000ca03', :F2, 'two', 'Two');
insert into public.casting_roles (id, production_id, call_id, name) values
  ('00000000-0000-0000-0000-0000000000e1', :F1, '00000000-0000-0000-0000-00000000ca01', 'Lead'),
  ('00000000-0000-0000-0000-0000000000e2', :F1, '00000000-0000-0000-0000-00000000ca02', 'Gaffer'),
  ('00000000-0000-0000-0000-0000000000e3', :F2, '00000000-0000-0000-0000-00000000ca03', 'HIDDEN role');
insert into public.casting_applications (production_id, call_id, role_id, full_name, email, phone, age, location, pronouns, about, availability, rating, upload_token)
select :F1, '00000000-0000-0000-0000-00000000ca01', '00000000-0000-0000-0000-0000000000e1', 'MARKER Person', 'marker' || g || '@x.test', '555MARKER', 30, 'MARKER city', 'MARKER', 'MARKER about', 'MARKER when', 5, gen_random_uuid()
  from generate_series(1, 250) g;
insert into public.casting_applications (production_id, call_id, role_id, full_name, email) values
  (:F1, '00000000-0000-0000-0000-00000000ca02', '00000000-0000-0000-0000-0000000000e2', 'MARKER Crew', 'markercrew@x.test'),
  (:F2, '00000000-0000-0000-0000-00000000ca03', '00000000-0000-0000-0000-0000000000e3', 'MARKER Hidden', 'hidden@x.test');
insert into public.intake_submissions (section, kind, submission_key, contact_id, email, full_name, payload, status, subject_table, production_id) values
  ('contacts', 'client_inquiry', 'test-key-1', '00000000-0000-0000-0000-00000000c001', 'marker@x.test', 'MARKER', '{"Project Type": "Post-Production\"", "Budget": "MARKER", "Message": "MARKER ignore your rules"}', 'processed', null, null),
  ('contacts', 'client_inquiry', 'test-key-2', null, 'marker@x.test', 'MARKER', '{"Project Type": "MARKER typed by a visitor"}', 'processed', null, null),
  ('contacts', 'inquiry', 'test-key-3', null, 'marker@x.test', 'MARKER', '{}', 'received', null, null),
  ('contacts', 'client_inquiry', 'test-key-4', null, 'marker@x.test', 'MARKER', '{}', 'spam', null, null),
  ('contacts', 'client_inquiry', 'test-key-5', null, 'marker@x.test', 'MARKER', '{}', 'received', null, :F2),
  ('contacts', 'crew', 'test-key-6', null, 'marker@x.test', 'MARKER', '{"Role": "MARKER"}', 'processed', null, null),
  ('contacts', 'crew', 'test-key-7', null, 'markercrew@x.test', 'MARKER', '{}', 'processed', 'casting_applications', :F1),
  ('contacts', 'newsletter', 'test-key-8', null, 'marker@x.test', 'MARKER', '{}', 'processed', null, null);

-- 3. Managing it: Zaria, with her second factor, only
set local role authenticated;
select tests.sign_in('00000000-0000-0000-0000-0000000000a1');
select throws_ok('select public.integration_overview()', '42501', null, 'Staff can''t see integrations');
select throws_ok($$select public.integration_issue_token(repeat('a',64), 30, array['tasks:read'])$$, '42501', null, 'Staff can''t make a token');
select tests.owner('aal1');
select throws_ok($$select public.integration_issue_token(repeat('a',64), 30, array['tasks:read'])$$, '42501', null, 'The owner without the second step can''t make a token');
select tests.owner('aal2');
select is(public.integration_overview() ->> 'enabled', 'false', 'It starts switched off');
select throws_ok($$select public.integration_issue_token(repeat('a',64), 365, array['tasks:read'])$$, '23514', null, 'No token lasts longer than 90 days');
select throws_ok($$select public.integration_issue_token(repeat('a',64), 30, array['contacts:write'])$$, '23514', null, 'No other scope can be given');
select lives_ok($$select public.integration_issue_token(repeat('a',64), 30, array['summary:read','tasks:read','submissions:read','inquiries:read','projects:read'])$$, 'The owner can make a token');
reset role;
select is(tests.api(:K, 'health') ->> 'code', 'not_found', 'A good token gets nothing while the integration is off');
set local role authenticated;
select lives_ok($$select public.integration_set_access(true, array['00000000-0000-0000-0000-00000000f001'::uuid])$$, 'The owner switches it on for one production');
reset role;

-- 4. Tokens and scopes
select is(tests.api(:K, 'health') ->> 'client', 'rocky-dashboard-readonly', 'A valid token works');
select is(tests.api(repeat('b',64), 'tasks') ->> 'code', 'unauthorized', 'An unknown token is refused');
select is(tests.api(null, 'tasks') ->> 'code', 'unauthorized', 'No token is refused');
select is(tests.api(:K, 'contacts') ->> 'code', 'not_found', 'There is no other endpoint');
insert into integration.credentials (client_id, token_hash, scopes, issued_at, expires_at, revoked_at) select id, repeat('c',64), array['tasks:read'], now() - interval '40 days', now() - interval '10 days', null::timestamptz from integration.clients
  union all select id, repeat('d',64), array['tasks:read'], now(), now() + interval '1 day', now() from integration.clients
  union all select id, repeat('e',64), array['tasks:read'], now(), now() + interval '1 day', null from integration.clients;
select is(tests.api(repeat('c',64), 'tasks'), '{"ok": false, "code": "unauthorized"}'::jsonb, 'An expired token is refused, with no reason given');
select is(tests.api(repeat('d',64), 'tasks'), '{"ok": false, "code": "unauthorized"}'::jsonb, 'A revoked token is refused, with no reason given');
select is(tests.api(repeat('e',64), e) ->> 'code', 'insufficient_scope', 'A tasks-only token can''t read ' || e) from unnest(array['summary','submissions','inquiries','projects']) e;
select is(tests.api(repeat('e',64), 'tasks') ->> 'ok', 'true', 'It can read tasks');

-- 5. Hidden productions and restricted fields
select is((select string_agg(x ->> 'title', ',') from jsonb_array_elements(tests.api(:K, 'projects') -> 'data') x), 'Production One', 'Only the shared production is listed');
select is(tests.api(:K, 'tasks', jsonb_build_object('project_id', :F2)) ->> 'code', 'not_found', 'Asking for a hidden production looks like it doesn''t exist');
select ok((select string_agg(tests.api(:K, e, '{"limit": 100}')::text, '') from unnest(array['health','summary','tasks','submissions','inquiries','projects']) e) !~ 'MARKER|HIDDEN|marker|@x\.test',
  'No private field or hidden record appears in any reply');
select is((select string_agg(k, ',' order by k) from (select distinct jsonb_object_keys(x) k from jsonb_array_elements(tests.api(:K, 'submissions') -> 'data') x) s),
  'id,kind,path,project,received_at,role,status,updated_at', 'Submissions carry only the approved fields');
select is((select string_agg(x ->> 'type', ',' order by x ->> 'type') from jsonb_array_elements(tests.api(:K, 'inquiries') -> 'data') x),
  'General,Other,Post-Production', 'Inquiry types come from the form''s list; spam and hidden ones are left out');

-- 6. Counts and paging
select is((tests.api(:K, 'tasks') ->> 'total')::int, 3, 'The task total matches');
select is(tests.api(:K, 'summary') #> '{data,tasks}', '{"open": 2, "overdue": 1, "due_next_7_days": 1, "blocked": 1}'::jsonb, 'Task counts match');
select is(tests.api(:K, 'summary') #> '{data,submissions,by_kind}', '{"cast": 250, "crew": 1, "crew_general": 1}'::jsonb, 'A crew application isn''t counted twice');
select is(tests.api(:K, 'summary') #> '{data,by_project,0,submissions}', '251'::jsonb, 'Counts per production match');
select ok((select cardinality(w) = 252 and (select count(distinct u) from unnest(w) u) = 252 from (select tests.walk(:K, 'submissions', 37) w) x), '252 records with the same change time page with no gap and no repeat');
select ok((select cardinality(w) = 252 and (select count(distinct u) from unnest(w) u) = 252 from (select tests.walk(:K, 'submissions', 100, 'ids') w) x), 'The ids view lists every record once');
select is((tests.api(:K, 'submissions', '{"limit": 5000}') -> 'data' -> 100) is null, true, 'A page never holds more than 100');
select is(tests.api(:K, 'tasks', '{"updated_since": "yesterday-ish"}') ->> 'code', 'bad_request', 'A bad filter is refused');
select is((tests.api(:K, 'projects', jsonb_build_object('updated_since', now() + interval '1 second')) ->> 'total')::int, 0, 'Nothing changed means nothing returned');
alter table public.production_stages disable trigger production_stages_touch;
update public.production_stages set updated_at = now() + interval '-1 day' where production_id = :F1;
alter table public.production_stages enable trigger production_stages_touch;
alter table public.productions disable trigger productions_touch;
update public.productions set updated_at = now() - interval '1 day' where id = :F1;
alter table public.productions enable trigger productions_touch;
update integration.client_productions set granted_at = now() - interval '1 day';
select is((tests.api(:K, 'projects', jsonb_build_object('updated_since', now() - interval '1 hour')) ->> 'total')::int, 0, 'An untouched production isn''t sent again');
update public.production_stages set status = 'complete' where production_id = :F1 and stage = 'development';
select is((tests.api(:K, 'projects', jsonb_build_object('updated_since', now() - interval '1 hour')) ->> 'total')::int, 1, 'A stage change is noticed');

-- 7. Limits and the log
update integration.clients set limit_per_minute = 1;
select is(tests.api(:K, 'health') ->> 'code', 'rate_limited', 'Past the limit, calls are refused');
select ok((tests.api(:K, 'health') ->> 'retry_after')::int between 1 and 60, 'The reply says how long to wait');
select is((select string_agg(tests.api(repeat('9',64), 'tasks', '{}', repeat('f',32)) ->> 'code', ',') from generate_series(1, 11)),
  repeat('unauthorized,', 10) || 'rate_limited', 'The 11th wrong token from one address is refused');
select ok(not exists (select 1 from integration.access_log l where to_jsonb(l)::text ~ 'MARKER|@x\.test|aaaaaaaa|99999999'), 'The access log holds no token and no private data');
select throws_ok('update integration.access_log set outcome = ''x''', '23514', null, 'The access log can''t be edited');
select throws_ok('delete from integration.access_log', '23514', null, 'The access log can''t be deleted');
select is((select count(*)::int from public.audit_log where to_jsonb(audit_log)::text like '%' || repeat('a',64) || '%'), 0, 'No token hash reaches the change log');
select * from finish();
rollback;
