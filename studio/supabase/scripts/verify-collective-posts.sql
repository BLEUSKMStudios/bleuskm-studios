-- Live check for 20261212090000_collective_separate_posts, run by the LIVE
-- database workflow only when the director asks for it (and approves the run).
--
-- Everything happens inside ONE transaction that always ends in ROLLBACK:
-- a test proposal with two Instagram posts is accepted as the director, the
-- result is checked, and then all of it is thrown away. Nothing is kept, no AI
-- is called, nothing is sent or published, and the Collective stays off.
-- The log shows pass/fail lines and counts only (this repository's logs are
-- public): no names, emails or ids.
\set ON_ERROR_STOP 1
begin;

do $check$
declare
  v_owner uuid;
  v_task uuid := gen_random_uuid();
  v_out uuid := gen_random_uuid();
  v_res jsonb;
  v_failed text[] := '{}';
  n int;
  t text;
  procedure_ok boolean;
begin
  select id into v_owner from public.profiles where is_owner and status = 'active' order by created_at limit 1;
  if v_owner is null then raise exception 'No active director profile found'; end if;

  insert into public.ag_tasks (id, title, brief, agent_key, playbook_key, line, trigger, dedupe_key, status)
  values (v_task, 'Live check (rolled back)', 'Draft 2 Instagram posts for THE MIND BEHIND BLEUSKM',
          'content_producer', 'content_draft', 'studio', 'request', 'live-check:' || v_task, 'done');
  insert into public.ag_outputs (id, task_id, agent_key, step_key, kind, line, title, summary, body, fingerprint)
  values (v_out, v_task, 'content_producer', 'main', 'content_draft', 'studio', 'Live check: two posts (rolled back)', 'Live check',
          jsonb_build_object('title', 'Live check: two posts', 'category', 'studio_branding', 'assets_and_rights', 'n/a',
            'credits', '', 'ledger', '[]'::jsonb, 'posts', jsonb_build_array(
              jsonb_build_object('title', 'Live check post 1', 'platform', 'instagram', 'format', 'carousel', 'caption', 'one'),
              jsonb_build_object('title', 'Live check post 2', 'platform', 'instagram', 'format', 'carousel', 'caption', 'two'))),
          encode(sha256(convert_to(v_out::text, 'UTF8')), 'hex'));

  -- 1. Without the director's identity, accepting is refused.
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    execute 'set local role authenticated';
    perform public.collective_decide(v_out, 'accept');
    v_failed := v_failed || 'someone who is not the director could accept'::text;
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  raise notice 'PASS  a signed-in user who is not the director cannot accept';

  -- 2. The director accepts (signed in, as the app does).
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  execute 'set local role authenticated';
  v_res := public.collective_decide(v_out, 'accept');
  execute 'reset role';

  n := jsonb_array_length(coalesce(v_res -> 'promoted_ids', '[]'));
  if n <> 2 then v_failed := v_failed || format('accept returned %s drafts, not 2', n); end if;
  select count(*) into n from public.mkt_content where source = 'collective' and source_id like v_out::text || ':post-%';
  if n = 2 then raise notice 'PASS  two separate Content drafts were created'; else v_failed := v_failed || format('%s drafts created, not 2', n); end if;

  select string_agg(v.platform, ',' order by c.source_id), count(*) into t, n
    from public.mkt_content c join public.mkt_content_variants v on v.content_id = c.id where c.source_id like v_out::text || ':post-%';
  if t = 'instagram,instagram' and n = 2 then raise notice 'PASS  each draft has exactly one Instagram version, and there is no TikTok';
  else v_failed := v_failed || format('platform versions were %s', t); end if;

  select count(*) into n from public.mkt_content
   where source_id like v_out::text || ':post-%' and status = 'draft' and approved_hash is null and planned_at is null;
  if n = 2 then raise notice 'PASS  both are plain drafts: not approved, not scheduled'; else v_failed := v_failed || 'a draft was approved or scheduled'::text; end if;

  select count(distinct c.campaign_id), max(k.status) into n, t
    from public.mkt_content c join public.mkt_campaigns k on k.id = c.campaign_id where c.source_id like v_out::text || ':post-%';
  if n = 1 and t = 'planning' then raise notice 'PASS  both drafts are linked to the same (Planning) campaign';
  else v_failed := v_failed || format('drafts are on %s campaigns (%s)', n, t); end if;

  -- 3. Independently editable: change the first, the second is untouched.
  execute 'set local role authenticated';
  update public.mkt_content set title = 'Live check post 1 (edited)' where source_id = v_out::text || ':post-1';
  update public.mkt_content_variants set caption = 'edited'
   where content_id = (select id from public.mkt_content where source_id = v_out::text || ':post-1');
  execute 'reset role';
  select c.title || '|' || v.caption into t from public.mkt_content c join public.mkt_content_variants v on v.content_id = c.id
   where c.source_id = v_out::text || ':post-2';
  if t = 'Live check post 2|two' then raise notice 'PASS  editing draft 1 (title and caption) leaves draft 2 unchanged';
  else v_failed := v_failed || format('draft 2 changed: %s', t); end if;
  select title into t from public.mkt_content where source_id = v_out::text || ':post-1';
  if t <> 'Live check post 1 (edited)' then v_failed := v_failed || 'the director could not edit draft 1'::text; end if;

  -- 4. The Collective is still off and can't log in.
  select count(*) into n from public.ag_settings where enabled;
  if n = 0 then raise notice 'PASS  the Collective is switched off'; else v_failed := v_failed || 'the Collective is switched on'::text; end if;
  select count(*) into n from public.ag_agents where enabled;
  if n = 0 then raise notice 'PASS  every agent is disabled'; else v_failed := v_failed || format('%s agents are enabled', n); end if;
  select count(*) into n from pg_roles where rolname = 'collective_runtime' and rolcanlogin;
  if n = 0 then raise notice 'PASS  the runtime login has no password (cannot sign in)'; else v_failed := v_failed || 'the runtime login can sign in'::text; end if;

  if cardinality(v_failed) > 0 then
    raise exception 'Live check FAILED: %', array_to_string(v_failed, '; ');
  end if;
  raise notice 'All checks passed. Rolling everything back.';
end;
$check$;

rollback;

-- After the rollback nothing from the check may remain. Any leftover fails the job.
do $after$
declare n int;
begin
  select (select count(*) from public.ag_tasks where dedupe_key like 'live-check:%')
       + (select count(*) from public.ag_outputs where title like 'Live check:%')
       + (select count(*) from public.mkt_content where source = 'collective' and title like 'Live check post%')
       + (select count(*) from public.mkt_campaigns where source = 'collective' and name = 'Live check: two posts')
    into n;
  if n > 0 then raise exception 'Rollback check FAILED: % test rows remain', n; end if;
  raise notice 'PASS  nothing was kept (0 test rows after rollback)';
end;
$after$;
