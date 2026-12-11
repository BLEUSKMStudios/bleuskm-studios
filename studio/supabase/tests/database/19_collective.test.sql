-- The BLEUSKM Collective (20261211100000): the runtime login's privileges,
-- tool permissions checked in the database, the queue, budget limits,
-- director-only decisions and promotion into the modules as drafts.
begin;
\ir 00_helpers.sql

select plan(66);

\set O  '''00000000-0000-0000-0000-0000000000a0'''
\set A  '''00000000-0000-0000-0000-0000000000a1'''

grant collective_runtime to postgres;
-- Statements run as the runtime login through these helpers, so pgTAP
-- itself keeps running as the test owner.
create function tests.rt_try(q text) returns void language plpgsql as $f$
begin
  set local role collective_runtime;
  execute q;
  reset role;
end;
$f$;
insert into public.access_grants (user_id, production_id, section_key, level) values (:A, null, 'marketing', 'edit');

-- -------------------------------------------------------------------------
-- 1. The runtime login has nothing but the agent functions
-- -------------------------------------------------------------------------
select is((select count(*)::int from information_schema.role_table_grants where grantee = 'collective_runtime'), 0,
  'The runtime login holds no privilege on any table');
select is((select count(*)::int from information_schema.role_column_grants where grantee = 'collective_runtime'), 0,
  'The runtime login holds no column privilege either');
select is((select count(*)::int from pg_roles where rolname = 'collective_runtime' and (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole)), 0,
  'The runtime login starts with no login, no row-security bypass and no admin rights');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where p.prosecdef and n.nspname not in ('agent_api', 'pg_catalog', 'information_schema')
             and has_schema_privilege('collective_runtime', n.oid, 'USAGE')
             and has_function_privilege('collective_runtime', p.oid, 'EXECUTE')), 0,
  'Outside agent_api it can run no function that has elevated rights');
select ok((select bool_and(has_function_privilege('collective_runtime', p.oid, 'EXECUTE')) from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'agent_api'),
  'It can run the agent functions');
select ok(not has_function_privilege('authenticated', 'agent_api.claim(text, integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'agent_api.claim(text, integer)', 'EXECUTE')
          and not has_function_privilege('service_role', 'agent_api.claim(text, integer)', 'EXECUTE'),
  'Signed-in users, visitors and the server key can''t call the agent functions');
set local role collective_runtime;
reset role;
select throws_ok(format('select tests.rt_try(%L)', $$select count(*) from public.mkt_content$$), '42501', null, 'The runtime login can''t read Content');
select throws_ok(format('select tests.rt_try(%L)', $$insert into public.mkt_ideas (title) values ('x')$$), '42501', null, 'It can''t write to the Idea Bank');
select throws_ok(format('select tests.rt_try(%L)', $$select count(*) from public.ag_tasks$$), '42501', null, 'It can''t read the queue table directly');
select throws_ok(format('select tests.rt_try(%L)', $$select count(*) from public.contacts$$), '42501', null, 'It can''t read contacts');
select throws_ok(format('select tests.rt_try(%L)', $$select count(*) from public.casting_applications$$), '42501', null, 'It can''t read casting applications');

-- -------------------------------------------------------------------------
-- Switched off by default
-- -------------------------------------------------------------------------
select is((select enabled from public.ag_settings), false, 'The Collective starts switched off');
select is((select string_agg(key, ',' order by sort) from public.ag_agents where phase = 'C1'), 'chief_of_staff,creative_assistant,content_producer',
  'Three agents belong to Milestone C1');
select is((select count(*)::int from public.ag_agents where enabled), 0, 'No agent starts switched on');

-- The director switches things on (as she would in Agent HQ).
select tests.sign_in(:O);
set local role authenticated;
select lives_ok($$update public.ag_settings set enabled = true$$, 'The director can switch the Collective on');
select lives_ok($$update public.ag_agents set enabled = true where phase = 'C1'$$, 'The director can switch the C1 agents on');
select throws_ok($$update public.ag_agents set enabled = true where key = 'publicist'$$, '23514', null, 'Later-phase agents can''t be switched on yet');
select throws_ok($$update public.ag_agents set tools = tools || 'web_search'::text where key = 'content_producer'$$, '42501', null,
  'Tools can''t be widened from the app (only by a reviewed migration)');
reset role;

-- Staff can't see or touch any of it.
select tests.sign_in(:A);
set local role authenticated;
select is(tests.visible('select * from public.ag_agents'), 0::bigint, 'Staff with Marketing edit can''t see the Collective');
select is(tests.changed('update public.ag_settings set enabled = false'), 0::bigint, 'Staff can''t switch it off or on');
select throws_ok($$select public.collective_request('Draft a post')$$, '42501', null, 'Staff can''t send requests');
reset role;

-- -------------------------------------------------------------------------
-- Requests, deduplication and claiming
-- -------------------------------------------------------------------------
select tests.sign_in(:O);
set local role authenticated;
select public.collective_request('Draft 2 Instagram posts for THE MIND BEHIND BLEUSKM', null, 'content_draft') as t1 \gset
select is(public.collective_request('Draft 2 Instagram posts for THE MIND BEHIND BLEUSKM', null, 'content_draft'), :'t1'::uuid,
  'The same request twice within 10 minutes is one task');
reset role;
select is((select agent_key || '/' || status from public.ag_tasks where id = :'t1'), 'content_producer/queued', 'A named playbook goes straight to its agent');

set local role collective_runtime;
select agent_api.claim('test-worker', 2) as claims \gset
reset role;
select is(jsonb_array_length(:'claims'::jsonb), 1, 'One queued task is claimed');
select (:'claims'::jsonb -> 0 ->> 'run_id') as run1, (:'claims'::jsonb -> 0 ->> 'token') as tok1 \gset
select is((select status from public.ag_tasks where id = :'t1'), 'running', 'The task is now running under a lease');
set local role collective_runtime;
select (jsonb_array_length(agent_api.claim('second-worker', 2)))::text as rtv1 \gset

-- -------------------------------------------------------------------------
-- Tool permissions, checked in the database
-- -------------------------------------------------------------------------
select (agent_api.tool(:'run1'::uuid, 'wrong-token', 'brand_context') ->> 'error')::text as rtv2 \gset
select (agent_api.tool(:'run1'::uuid, :'tok1', 'web_search') ->> 'error')::text as rtv3 \gset
select (agent_api.tool(:'run1'::uuid, :'tok1', 'plan_tasks', '{"tasks": []}') ->> 'error')::text as rtv4 \gset
select (agent_api.tool(:'run1'::uuid, :'tok1', 'save_output', '{"kind": "idea", "title": "x", "body": {}}') ->> 'error')::text as rtv5 \gset
select ((agent_api.tool(:'run1'::uuid, :'tok1', 'brand_context') ->> 'ok')::boolean)::text as rtv6 \gset
reset role;
select is(:'rtv1',(0)::text, 'A second worker can''t claim the same task');
select is(:'rtv2',('not_leased')::text, 'A wrong lease token is refused');
select is(:'rtv3',('not_permitted')::text, 'Content Producer doesn''t hold web search');
select is(:'rtv4',('not_permitted')::text, 'Only the Chief of Staff can plan tasks');
select is(:'rtv5',('kind_not_permitted')::text,
  'An agent can only save the kinds of proposal it is allowed to make');
select ok(:'rtv6'::boolean, 'A held tool works');
select is((select count(*)::int from public.ag_steps where run_id = :'run1' and not ok), 3, 'Refused calls are logged');
select ok((select security_flag from public.ag_runs where id = :'run1'), 'The run is flagged for the director');

-- -------------------------------------------------------------------------
-- Budget: reserve before every call
-- -------------------------------------------------------------------------
set local role collective_runtime;
select (agent_api.budget_reserve(:'run1'::uuid, :'tok1', 'claude-opus-5-5', 0.01) ->> 'error')::text as rtv7 \gset
select (agent_api.budget_reserve(:'run1'::uuid, :'tok1', 'gpt-4', 0.01) ->> 'error')::text as rtv8 \gset
select (agent_api.budget_reserve(:'run1'::uuid, :'tok1', 'claude-sonnet-5-5', 0.60) ->> 'scope')::text as rtv9 \gset
select agent_api.budget_reserve(:'run1'::uuid, :'tok1', 'claude-sonnet-5-5', 0.05) ->> 'reservation_id' as res1 \gset
select (:'res1' is not null)::text as rtv10 \gset
select ((agent_api.budget_settle(:'run1'::uuid, :'tok1', :'res1'::uuid, 'claude-sonnet-5-5', 12000, 2500, 0, 0, 0, 0.049) ->> 'ok')::boolean)::text as rtv11 \gset
reset role;
select is(:'rtv7',('opus_not_allowed')::text,
  'A routine task can''t use Opus');
select is(:'rtv8',('model_not_configured')::text, 'Only the configured models can be used');
select is(:'rtv9',('run')::text, 'A call over the per-run ceiling is refused');
select ok(:'rtv10'::boolean, 'A call within every limit is reserved');
select ok(:'rtv11'::boolean,
  'The actual cost is settled');
update public.mkt_settings set ai_monthly_cap_usd = 0.05, research_max_usd_per_month = 0.05, research_max_usd_per_run = 0.05;
set local role collective_runtime;
select (agent_api.budget_reserve(:'run1'::uuid, :'tok1', 'claude-sonnet-5-5', 0.01) ->> 'scope')::text as rtv12 \gset
reset role;
select is(:'rtv12',('month')::text,
  'Once the monthly cap would be crossed, nothing more is reserved');
update public.mkt_settings set ai_monthly_cap_usd = 30, research_max_usd_per_month = 10, research_max_usd_per_run = 1;

-- -------------------------------------------------------------------------
-- Proposals and evidence
-- -------------------------------------------------------------------------
set local role collective_runtime;
select agent_api.tool(:'run1'::uuid, :'tok1', 'save_output', jsonb_build_object(
  'kind', 'content_draft', 'title', 'The mind behind BLEUSKM, part 1', 'line', 'editorial',
  'body', jsonb_build_object('title', 'The mind behind BLEUSKM, part 1', 'category', 'studio_branding', 'suggested_date', '2026-12-20',
    'assets_and_rights', 'Uses real BTS photos from the Asset Library.',
    'variants', jsonb_build_array(
      jsonb_build_object('platform', 'instagram', 'format', 'carousel', 'caption', 'Who builds a studio from nothing?', 'carousel_outline', '1. Cover 2. Origins'),
      jsonb_build_object('platform', 'tiktok', 'format', 'reel', 'script', 'Open on the slate.'))))) ->> 'output_id' as out1 \gset
select (:'out1' is not null)::text as rtv13 \gset
select ((agent_api.tool(:'run1'::uuid, :'tok1', 'save_output', jsonb_build_object('kind', 'content_draft', 'title', 'The mind behind BLEUSKM, part 1 (re-run)',
  'body', jsonb_build_object('title', 'Re-run', 'variants', jsonb_build_array(
    jsonb_build_object('platform', 'instagram', 'format', 'carousel', 'carousel_outline', '1. Cover 2. Origins 3. The work')))))) ->> 'output_id')::text as rtv14 \gset
select (agent_api.tool(:'run1'::uuid, :'tok1', 'save_output', jsonb_build_object('kind', 'content_draft', 'title', 'Ledger', 'step_key', 'ledger',
  'body', jsonb_build_object('ledger', jsonb_build_array(jsonb_build_object('claim', 'Made in 1972', 'claim_kind', 'historical_fact'))))) ->> 'error')::text as rtv15 \gset
select (agent_api.tool(:'run1'::uuid, :'tok1', 'save_output', jsonb_build_object('kind', 'content_draft', 'title', 'Ledger', 'step_key', 'ledger',
  'evidence', jsonb_build_array(jsonb_build_object('url', 'http://insecure.example')),
  'body', jsonb_build_object('x', 1))) ->> 'error')::text as rtv16 \gset
select (agent_api.tool(:'run1'::uuid, :'tok1', 'save_output', jsonb_build_object('kind', 'content_draft', 'title', 'Ledger', 'step_key', 'ledger',
  'body', jsonb_build_object('ledger', jsonb_build_array(jsonb_build_object('claim', 'Maybe', 'claim_kind', 'rumour'))))) ->> 'error')::text as rtv17 \gset
select ((agent_api.finish(:'run1'::uuid, :'tok1', 'done')) ->> 'status')::text as rtv18 \gset
select (agent_api.tool(:'run1'::uuid, :'tok1', 'brand_context') ->> 'error')::text as rtv19 \gset
reset role;
select ok(:'rtv13'::boolean, 'Content Producer saves a draft proposal');
select is(:'rtv14',(:'out1')::text, 'A re-run of the same step replaces its proposal instead of duplicating it');
select is(:'rtv15',('fact_without_source')::text, 'A historical fact without a cited source is refused');
select is(:'rtv16',('evidence_not_https')::text, 'Sources must be https');
select is(:'rtv17',('ledger_claim_kind')::text, 'Every ledger claim is marked fact, interpretation or speculative concept');
select is(:'rtv18',('done')::text, 'The run finishes');
select is(:'rtv19',('not_leased')::text, 'A finished run can''t call tools any more');
select throws_ok(format($$update public.ag_runs set cost_usd = 0 where id = %L$$, :'run1'), '42501', null, 'Finished runs can''t be edited');
select throws_ok($$delete from public.ag_steps$$, '42501', null, 'The tool log can''t be deleted');
select throws_ok($$update public.ag_usage set cost_usd = 0$$, '42501', null, 'The spend ledger can''t be edited');

-- -------------------------------------------------------------------------
-- Only the director decides; accepting creates a DRAFT
-- -------------------------------------------------------------------------
select tests.sign_in(:A);
set local role authenticated;
select throws_ok(format($$select public.collective_decide(%L, 'accept')$$, :'out1'), '42501', null, 'Staff can''t accept a proposal');
reset role;
set local role service_role;
select throws_ok(format($$select public.collective_decide(%L, 'accept')$$, :'out1'), '42501', null, 'The server key can''t accept a proposal');
reset role;
set local role collective_runtime;
reset role;
select throws_ok(format('select tests.rt_try(%L)', format($$select public.collective_decide(%L, 'accept')$$, :'out1')), '42501', null, 'The runtime login can''t accept a proposal');
select tests.sign_in(:O);
set local role authenticated;
select is(public.collective_decide(:'out1', 'accept') ->> 'promoted_table', 'mkt_content', 'The director accepts: it goes to Content');
select is(public.collective_decide(:'out1', 'accept') ->> 'promoted_id',
          (select promoted_id::text from public.ag_outputs where id = :'out1'), 'Accepting twice returns the same record');
reset role;
select is((select count(*)::int from public.mkt_content where source = 'collective' and source_id = :'out1'), 1, 'Exactly one Content record was created');
select is((select status || '|' || coalesce(approved_hash, 'none') || '|' || coalesce(planned_at::text, 'no date') from public.mkt_content where source = 'collective' and source_id = :'out1'),
  'draft|none|no date', 'It is a plain draft: not approved, not scheduled (the suggested date waits for the director)');
select is((select count(*)::int from public.mkt_content_variants v join public.mkt_content c on c.id = v.content_id where c.source_id = :'out1'), 1,
  'Its platform version came along (the re-run replaced the first body)');

-- -------------------------------------------------------------------------
-- Chief of Staff planning, handoffs waiting on acceptance, lease expiry
-- -------------------------------------------------------------------------
select tests.sign_in(:O);
set local role authenticated;
select public.collective_request('Three concepts for a For Hire fashion campaign, then drafts from the one I accept') as t2 \gset
reset role;
set local role collective_runtime;
select agent_api.claim('w', 1) -> 0 as c2 \gset
reset role;
select (:'c2'::jsonb ->> 'run_id') as run2, (:'c2'::jsonb ->> 'token') as tok2 \gset
set local role collective_runtime;
select (agent_api.tool(:'run2'::uuid, :'tok2', 'plan_tasks', jsonb_build_object('estimate_usd', 0.2, 'tasks', jsonb_build_array(
  jsonb_build_object('agent', 'creative_assistant', 'playbook', 'creative_campaign_concept', 'line', 'for_hire', 'title', 'Fashion concepts'),
  jsonb_build_object('agent', 'content_producer', 'playbook', 'content_draft', 'title', 'Drafts from the chosen concept', 'after', 0)))) ->> 'status')::text as rtv20 \gset
reset role;
select is(:'rtv20',('queued')::text, 'The Chief of Staff plans two linked tasks');
select is((select string_agg(status, ',' order by created_at) from public.ag_tasks where parent_id = :'t2'), 'queued,blocked',
  'The drafting task waits until a concept is accepted');
set local role collective_runtime;
select (agent_api.tool(:'run2'::uuid, :'tok2', 'plan_tasks', jsonb_build_object('estimate_usd', 3, 'tasks', jsonb_build_array(
  jsonb_build_object('agent', 'creative_assistant', 'playbook', 'creative_treatment')))) ->> 'status')::text as rtv21 \gset
reset role;
select throws_ok(format('select tests.rt_try(%L)', format($$select agent_api.tool(%L, %L, 'plan_tasks', '{"tasks": [{"agent": "publicist", "playbook": "content_draft"}]}')$$, :'run2', :'tok2')), '23514', null, 'The Chief of Staff can''t assign work to an agent that isn''t available');
select is(:'rtv21',('awaiting_approval')::text, 'A plan estimated above the threshold waits for the director''s OK');
set local role collective_runtime;
select agent_api.finish(:'run2'::uuid, :'tok2', 'done');
reset role;

-- Lease expiry: a worker that dies leaves the task to be re-run.
set local role collective_runtime;
select agent_api.claim('dying-worker', 1) -> 0 as c3 \gset
reset role;
update public.ag_tasks set lease_until = now() - interval '1 second' where id = (:'c3'::jsonb -> 'task' ->> 'id')::uuid;
set local role collective_runtime;
select (jsonb_array_length(agent_api.claim('next-worker', 1)) = 1)::text as rtv22 \gset
reset role;
select ok(:'rtv22'::boolean, 'After the lease expires, the task is claimed again');
select is((select outcome from public.ag_runs where id = (:'c3'::jsonb ->> 'run_id')::uuid), 'lease_expired', 'The dead worker''s run is recorded as expired');
select is((select attempts::int from public.ag_tasks where id = (:'c3'::jsonb -> 'task' ->> 'id')::uuid), 2, 'It counts as a second attempt');

-- -------------------------------------------------------------------------
-- Kill switch and the daily briefing
-- -------------------------------------------------------------------------
update public.ag_settings set enabled = false;
set local role collective_runtime;
select (jsonb_array_length(agent_api.claim('w', 5)))::text as rtv23 \gset
reset role;
select is(:'rtv23',(0)::text, 'Switched off: nothing is claimed');
update public.ag_settings set enabled = true, briefing_hour = 0;
set local role collective_runtime;
select agent_api.enqueue_due();
select agent_api.enqueue_due();
reset role;
select is((select count(*)::int from public.ag_tasks where playbook_key = 'cos_daily_briefing'), 1, 'Two scheduler passes on one day create one briefing');

select * from finish();
rollback;
