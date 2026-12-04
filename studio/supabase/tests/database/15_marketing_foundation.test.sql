-- Marketing & Publicity foundation: sections, settings, Brand Intelligence
-- versions and content pillars.
begin;
\ir 00_helpers.sql

select plan(36);

\set O  '''00000000-0000-0000-0000-0000000000a0'''
\set A  '''00000000-0000-0000-0000-0000000000a1'''
\set B  '''00000000-0000-0000-0000-0000000000b1'''
\set D  '''00000000-0000-0000-0000-0000000000d1'''
\set N  '''00000000-0000-0000-0000-0000000000e1'''
\set P1 '''00000000-0000-0000-0000-00000000f001'''

-- -------------------------------------------------------------------------
-- Sections
-- -------------------------------------------------------------------------
select is((select string_agg(key || ':' || applies_to_studio || ':' || applies_to_production, ',' order by sort)
           from public.sections where key in ('marketing', 'business_dev', 'publicity')),
  'marketing:true:true,business_dev:true:false,publicity:true:true',
  'Marketing and Publicity work at Studio level and per production; Business Development only at Studio level');
select is((select count(*)::int from public.production_sections where production_id = :P1 and section_key in ('marketing', 'publicity') and enabled), 2,
  'A production starts with Marketing and Publicity switched on');
select is((select count(*)::int from public.production_sections where section_key = 'business_dev'), 0,
  'Business Development is never a production section');
select throws_ok(format($$insert into public.access_grants (user_id, production_id, section_key, level) values (%L, %L, 'business_dev', 'view')$$, :A, :P1),
  '23514', null, 'Business Development cannot be granted on a production (client and revenue data stay Studio level)');

-- Grants for this file:
--   A: Edit Marketing at Studio level.
--   B: Edit Marketing on Production One only, and View Business Development.
--   D: deactivated, Edit Marketing at Studio level.
insert into public.access_grants (user_id, production_id, section_key, level) values
  (:A, null, 'marketing', 'edit'),
  (:B, null, 'business_dev', 'view'),
  (:B, :P1, 'marketing', 'edit'),
  (:D, null, 'marketing', 'edit');

-- -------------------------------------------------------------------------
-- Nobody without a grant sees anything
-- -------------------------------------------------------------------------
select tests.sign_in(:N);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_settings'), 0::bigint, 'Without a grant, the marketing settings are hidden');
select is(tests.visible('select 1 from public.mkt_brand_versions'), 0::bigint, 'Without a grant, Brand Intelligence is hidden');
select is(tests.visible('select 1 from public.mkt_pillars'), 0::bigint, 'Without a grant, the pillars are hidden');
select throws_ok($$insert into public.mkt_pillars (name) values ('Sneaky')$$, '42501', null, 'Without a grant, no one can add a pillar');
reset role;

select tests.sign_in(:D);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_brand_versions'), 0::bigint, 'A deactivated person sees nothing, whatever their grants');
reset role;

-- -------------------------------------------------------------------------
-- Settings: readable by the department, changed only by the owner
-- -------------------------------------------------------------------------
select tests.sign_in(:A);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_settings'), 1::bigint, 'Marketing access reads the settings (features obey them)');
select is(tests.changed($$update public.mkt_settings set ai_monthly_cap_usd = 500$$), 0::bigint, 'Staff cannot change the AI cap or limits');
reset role;

select tests.sign_in(:B);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_settings'), 1::bigint, 'Business Development access reads the settings too');
reset role;

select tests.sign_in(:O);
set local role authenticated;
select is((select ai_monthly_cap_usd::text || '/' || ai_model_routine || '/' || ai_model_complex || '/' || research_scheduled from public.mkt_settings),
  '30.00/claude-sonnet-5-5/claude-opus-5-5/false', 'Defaults: $30 cap, cost-efficient routine model, Opus for complex work, scheduled research off');
select is(tests.changed($$update public.mkt_settings set research_max_runs_per_day = 1, priority_markets = array['Dallas–Fort Worth, TX', 'Houston, TX']$$), 1::bigint,
  'The owner changes the limits');
select is((select updated_by from public.mkt_settings), :O::uuid, 'The change records who made it');
select throws_ok($$update public.mkt_settings set research_max_usd_per_month = 40$$, '23514', null,
  'Research can never be allowed more than the whole AI cap');
select throws_ok($$update public.mkt_settings set research_max_usd_per_run = 5, research_max_usd_per_month = 4$$, '23514', null,
  'One research run can never exceed the monthly research budget');
select throws_ok($$update public.mkt_settings set ai_model_routine = 'gpt-whatever'$$, '23514', null, 'Only Claude model names are accepted');
select throws_ok($$insert into public.mkt_settings (id) values (false)$$, '42501', null, 'There is only ever one settings row');
reset role;

-- -------------------------------------------------------------------------
-- Brand Intelligence: every save is a new version; history is kept
-- -------------------------------------------------------------------------
select is((select string_agg(version || ':' || is_current, ',' order by version) from public.mkt_brand_versions), '1:false,2:true',
  'The brief is version 1; the director''s Creative References are version 2');
select is((select creative_references from public.mkt_brand_versions where version = 1), null, 'Version 1 is kept exactly as it was');
select ok((select v2.creative_references like 'Boots Riley, Jordan Peele, Ryan Coogler, Donald Glover, and Vince Staples.%'
             and v2.creative_references like '%without directly imitating another artist''s work.'
           from public.mkt_brand_versions v2 where v2.version = 2), 'Version 2 holds the director''s Creative References');
select ok((select (v1.identity, v1.voice, v1.visual_identity, v1.services, v1.audiences, v1.prohibited, v1.instructions)
             is not distinct from (v2.identity, v2.voice, v2.visual_identity, v2.services, v2.audiences, v2.prohibited, v2.instructions)
           from public.mkt_brand_versions v1, public.mkt_brand_versions v2 where v1.version = 1 and v2.version = 2),
  'Every other Brand Intelligence field carries over unchanged');

select tests.sign_in(:A);
set local role authenticated;
select lives_ok($$insert into public.mkt_brand_versions (identity, voice, version, is_current) values ('Updated identity', 'Updated voice', 99, false)$$,
  'Marketing Edit saves a new Brand Intelligence version');
select is((select string_agg(version || ':' || is_current, ',' order by version) from public.mkt_brand_versions), '1:false,2:false,3:true',
  'The new version gets the next number and becomes current, whatever the form sent');
select is((select created_by from public.mkt_brand_versions where version = 3), :A::uuid, 'The version records its author');
select throws_ok($$update public.mkt_brand_versions set identity = 'Rewritten history' where version = 1$$, '42501', null,
  'Staff cannot rewrite a saved version');
select throws_ok($$delete from public.mkt_brand_versions where version = 1$$, '42501', null, 'Staff cannot delete a version');
reset role;

-- Not even the table owner (server tasks) can rewrite or delete history.
select throws_ok($$update public.mkt_brand_versions set identity = 'Rewritten' where version = 1$$, '42501', null,
  'A saved version cannot be changed at all');
select throws_ok($$delete from public.mkt_brand_versions where version = 1$$, '42501', null, 'Versions are never deleted');

select tests.sign_in(:B);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_brand_versions'), 0::bigint,
  'A production-level Marketing grant does not open studio-wide Brand Intelligence');
select throws_ok($$insert into public.mkt_brand_versions (identity) values ('From a production grant')$$, '42501', null,
  'A production-level grant cannot save a new brand version');
reset role;

-- -------------------------------------------------------------------------
-- Pillars
-- -------------------------------------------------------------------------
select tests.sign_in(:A);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_pillars where active'), 4::bigint, 'The four provisional pillars are there');
select is(tests.changed($$update public.mkt_pillars set name = 'BLEUSKM VISIONS (renamed)' where name = 'BLEUSKM VISIONS'$$), 1::bigint,
  'Pillar names are editable');
select throws_ok($$insert into public.mkt_pillars (name) values ('  framework ')$$, '23505', null, 'Pillar names are unique, ignoring case and spaces');
reset role;

select is((select count(*)::int from public.audit_log where table_name in ('mkt_brand_versions', 'mkt_pillars', 'mkt_settings') and actor_id is not null), 4,
  'Brand (new version + previous one marked not current), pillar and settings changes are in the audit log');

select * from finish();
rollback;
