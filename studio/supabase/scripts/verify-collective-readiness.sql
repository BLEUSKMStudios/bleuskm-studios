-- Read-only activation readiness check for the BLEUSKM Collective, run by the
-- LIVE database workflow only when the director asks (collective_readiness=run)
-- and approves the run. It runs in a READ ONLY transaction, so it cannot change
-- anything, and it ends with ROLLBACK. No AI is called. The log shows pass/fail
-- lines, settings and counts only (no names, emails or ids).
\set ON_ERROR_STOP 1
begin read only;

do $check$
declare
  v_failed text[] := '{}';
  n int;
  t text;
  s public.mkt_settings;
  g public.ag_settings;
begin
  -- 1. The runtime login: nothing but the agent functions. Before the
  -- director sets its password it can't sign in; afterwards it can, and that
  -- is reported, never failed. Elevated attributes always fail.
  select count(*) into n from pg_roles where rolname = 'collective_runtime';
  if n <> 1 then v_failed := v_failed || 'the collective_runtime role is missing'::text; end if;
  select count(*) into n from pg_roles where rolname = 'collective_runtime' and (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication);
  if n = 0 then raise notice 'PASS  runtime login: not superuser, cannot bypass row security, create roles or databases, or replicate';
  else v_failed := v_failed || 'the runtime login has elevated attributes'::text; end if;
  select count(*) into n from pg_roles where rolname = 'collective_runtime' and rolcanlogin;
  if n = 1 then raise notice 'INFO  runtime login: password set, it can sign in (the Studio OS worker uses it once the Collective is enabled)';
  else raise notice 'INFO  runtime login: no password yet, it cannot sign in'; end if;
  select count(*) into n from information_schema.role_table_grants where grantee = 'collective_runtime';
  if n = 0 then raise notice 'PASS  runtime login holds no privilege on any table'; else v_failed := v_failed || format('runtime login holds %s table privileges', n); end if;
  select count(*) into n from information_schema.role_column_grants where grantee = 'collective_runtime';
  if n = 0 then raise notice 'PASS  runtime login holds no column privilege'; else v_failed := v_failed || format('runtime login holds %s column privileges', n); end if;
  select count(*) into n from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname = 'collective_runtime';
  if n = 0 then raise notice 'PASS  runtime login is not a member of any other role'; else v_failed := v_failed || format('runtime login is a member of %s roles', n); end if;
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where has_function_privilege('collective_runtime', p.oid, 'execute') and ns.nspname = 'agent_api';
  if n = 0 then v_failed := v_failed || 'the runtime login cannot run any agent function'::text; end if;
  raise notice 'INFO  runtime login can run % agent_api functions', n;
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   join lateral aclexplode(p.proacl) a on true join pg_roles r on r.oid = a.grantee
   where r.rolname = 'collective_runtime' and ns.nspname <> 'agent_api';
  if n = 0 then raise notice 'PASS  runtime login has no direct grant on any function outside agent_api';
  else v_failed := v_failed || format('runtime login has %s grants outside agent_api', n); end if;

  -- 2. The trusted-server fix is in all four guard functions (five triggers).
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'private' and p.proname in ('mkt_content_guard', 'campaign_guard', 'onboarding_package_guard', 'call_sheet_send_guard')
     and pg_get_functiondef(p.oid) like '%is_trusted_server()%';
  if n = 4 then raise notice 'PASS  the 4 guard functions use the explicit trusted-server allowlist';
  else v_failed := v_failed || format('only %s of 4 guard functions use the allowlist', n); end if;
  select pg_get_functiondef('private.is_trusted_server()'::regprocedure) into t;
  if t like '%collective_runtime%' then v_failed := v_failed || 'the allowlist mentions the runtime login'::text;
  else raise notice 'PASS  the runtime login is not on the trusted-server allowlist'; end if;

  -- 3. Spending limits and models.
  select * into s from public.mkt_settings limit 1;
  raise notice 'INFO  monthly AI cap $%; research $% per month, $% per run, % searches per run, % per month, % runs per day',
    s.ai_monthly_cap_usd, s.research_max_usd_per_month, s.research_max_usd_per_run,
    s.research_max_searches_per_run, s.research_max_searches_per_month, s.research_max_runs_per_day;
  if s.ai_monthly_cap_usd = 30 then raise notice 'PASS  the monthly AI spending cap is $30';
  else v_failed := v_failed || format('the monthly cap is $%s, not $30', s.ai_monthly_cap_usd); end if;
  raise notice 'INFO  models: utility %, routine %, complex %', s.ai_model_utility, s.ai_model_routine, s.ai_model_complex;
  if (s.ai_model_utility, s.ai_model_routine, s.ai_model_complex) = ('claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5') then
    raise notice 'PASS  models: Haiku 5.5 for routing, Sonnet 5.5 for routine work, Opus 5.5 only where allowed';
  else v_failed := v_failed || 'the models are not the approved Haiku/Sonnet/Opus 5.5 set'::text; end if;
  select * into g from public.ag_settings limit 1;
  raise notice 'INFO  per-run ceiling $% ($% when Opus is allowed); plans above $% wait for your OK; at most % tasks at once',
    g.run_ceiling_usd, g.run_ceiling_opus_usd, g.plan_threshold_usd, g.max_concurrent;

  -- 4. The first three agents, prepared and off.
  select string_agg(key || ' $' || monthly_cap_usd || ' ' || case when enabled then 'ON' else 'off' end, ', ' order by sort) into t
    from public.ag_agents where phase = 'C1';
  raise notice 'INFO  C1 agents: %', t;
  select count(*) into n from public.ag_agents where phase = 'C1' and key in ('chief_of_staff', 'creative_assistant', 'content_producer');
  if n = 3 then raise notice 'PASS  Chief of Staff, Creative Assistant and Content Producer are set up';
  else v_failed := v_failed || format('%s of the 3 C1 agents exist', n); end if;
  select count(*) into n from public.ag_agents where key = 'chief_of_staff' and not ('web_search' = any(tools) or 'save_output' = any(tools));
  if n = 1 then raise notice 'PASS  the Chief of Staff can route and brief, but cannot research or write proposals';
  else v_failed := v_failed || 'the Chief of Staff has research or proposal tools'::text; end if;
  select count(*) into n from public.ag_agents where key = 'content_producer' and not ('web_search' = any(tools)) and output_kinds = array['content_draft'];
  if n = 1 then raise notice 'PASS  the Content Producer writes Content drafts only and has no web research';
  else v_failed := v_failed || 'the Content Producer has unexpected tools or kinds'::text; end if;
  select count(*) into n from public.ag_agents where phase <> 'C1' and (cardinality(tools) > 0 or enabled);
  if n = 0 then raise notice 'PASS  later-phase agents have no tools and are off'; else v_failed := v_failed || format('%s later-phase agents have tools or are on', n); end if;
  select count(*) into n from public.ag_agents where enabled;
  if n = 0 then raise notice 'PASS  every agent is disabled'; else v_failed := v_failed || format('%s agents are enabled', n); end if;
  if not g.enabled then raise notice 'PASS  the Collective is switched off'; else v_failed := v_failed || 'the Collective is switched on'::text; end if;

  -- 5. Nothing has run and nothing has been spent.
  select count(*) into n from public.ag_tasks;
  raise notice 'INFO  tasks so far: %', n;
  select count(*) into n from public.ag_tasks where status in ('queued', 'running', 'blocked', 'waiting', 'awaiting_approval', 'paused_budget');
  if n = 0 then raise notice 'PASS  nothing is queued: no task can start when the Collective is switched on';
  else v_failed := v_failed || format('%s task(s) are queued or waiting and would run once the Collective is on', n); end if;
  if not g.briefing_enabled then raise notice 'PASS  the daily briefing is off: no task is created automatically';
  else raise notice 'INFO  the daily briefing is ON: a briefing task is created each day after %:00 Central once the Collective is on', g.briefing_hour; end if;
  select count(*) into n from public.ag_usage;
  if n = 0 then raise notice 'PASS  $0 spent: the usage ledger is empty'; else v_failed := v_failed || format('the usage ledger has %s entries', n); end if;

  -- 6. Creative grounding the agents read.
  select count(*) into n from public.ag_references where origin = 'director' and kind = 'framework' and active and title ilike '%ARCHIVE%';
  if n >= 1 then raise notice 'PASS  THE ARCHIVE framework is in the Reference Library'; else v_failed := v_failed || 'THE ARCHIVE framework reference is missing'::text; end if;
  select count(*) into n from public.mkt_brand_versions where is_current and coalesce(creative_references, '') ilike '%Black cultural storytelling%' and identity ilike '%Black-centered%';
  if n = 1 then raise notice 'PASS  the current Brand Intelligence holds the Black-centered identity and creative references';
  else v_failed := v_failed || 'the current Brand Intelligence is missing the identity or creative references'::text; end if;
  select count(*) into n from public.ag_references where origin = 'rocky';
  raise notice 'INFO  reference items from Rocky: % (reference only)', n;

  if cardinality(v_failed) > 0 then
    raise exception 'Readiness check FAILED: %', array_to_string(v_failed, '; ');
  end if;
  raise notice 'All readiness checks passed. Nothing was changed.';
end;
$check$;

rollback;
