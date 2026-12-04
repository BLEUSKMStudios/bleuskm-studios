-- Marketing & Publicity content: campaigns, ideas, series, content items,
-- platform versions, the status rules, owner approval with a fingerprint,
-- draft history and the approval log.
begin;
\ir 00_helpers.sql

select plan(52);

\set O  '''00000000-0000-0000-0000-0000000000a0'''
\set A  '''00000000-0000-0000-0000-0000000000a1'''
\set B  '''00000000-0000-0000-0000-0000000000b1'''
\set N  '''00000000-0000-0000-0000-0000000000e1'''
\set P1 '''00000000-0000-0000-0000-00000000f001'''
\set P2 '''00000000-0000-0000-0000-00000000f002'''
\set C1 '''00000000-0000-0000-0000-0000000c0001'''
\set C2 '''00000000-0000-0000-0000-0000000c0002'''
\set K1 '''00000000-0000-0000-0000-0000000ca001'''
\set K2 '''00000000-0000-0000-0000-0000000ca002'''

select is((select title || '|' || status || '|' || track || '|' || array_to_string(platforms, ',') from public.mkt_ideas where source = 'seed' and source_id = 'idea:mind-behind-bleuskm'),
  'THE MIND BEHIND BLEUSKM|saved|evergreen|instagram,tiktok', 'The director''s first idea is in the Idea Bank, as a future evergreen idea with no date');

-- A: Edit Marketing at Studio level (a Content Creator).
-- B: Edit Marketing on Production One only.
insert into public.access_grants (user_id, production_id, section_key, level) values
  (:A, null, 'marketing', 'edit'),
  (:B, :P1, 'marketing', 'edit');

-- -------------------------------------------------------------------------
-- Access
-- -------------------------------------------------------------------------
select tests.sign_in(:A);
set local role authenticated;
select lives_ok(format($$insert into public.mkt_campaigns (id, type, name) values (%L, 'studio_brand', 'Studio launch')$$, :K1),
  'Marketing Edit creates a Studio-level campaign');
select throws_ok(format($$insert into public.mkt_campaigns (type, name, production_id) values ('original_film', 'Not mine', %L)$$, :P1),
  '42501', null, 'A Studio-level grant doesn''t reach into a production''s campaigns');
select throws_ok($$insert into public.mkt_campaigns (type, name, start_date, end_date) values ('studio_brand', 'Backwards', '2027-02-01', '2027-01-01')$$,
  '23514', null, 'A campaign can''t end before it starts');
select throws_ok($$insert into public.mkt_campaigns (type, name) values ('mystery', 'Unknown type')$$,
  '23514', null, 'Only the seven campaign types are allowed');
select lives_ok($$insert into public.mkt_series (name, platforms, cadence) values ('Folklore Fridays', array['instagram', 'tiktok'], 'Weekly')$$,
  'A series can be created');
select throws_ok($$insert into public.mkt_series (name) values ('  folklore fridays ')$$, '23505', null, 'Series names are unique (ignoring capitals and spaces)');
select lives_ok($$insert into public.mkt_ideas (title, hook, track, tags) values ('Folklore in fashion', 'What if the trickster wore couture?', 'evergreen', array['folklore', 'fashion'])$$,
  'An idea can be saved to the idea bank');
select lives_ok(format($$insert into public.mkt_content (id, title, category, campaign_id) values (%L, 'Trickster lookbook', 'studio_branding', %L)$$, :C1, :K1),
  'Content can be created in a campaign');
reset role;

select tests.sign_in(:O);
set local role authenticated;
select lives_ok(format($$insert into public.mkt_campaigns (id, type, name, production_id, start_date, end_date) values (%L, 'original_film', 'Film release', %L, '2027-01-01', '2027-02-01')$$, :K2, :P1),
  'A film campaign can belong to a production');
reset role;

select tests.sign_in(:N);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_campaigns'), 0::bigint, 'Without a grant, campaigns are hidden');
select is(tests.visible('select 1 from public.mkt_content'), 0::bigint, 'Without a grant, content is hidden');
select is(tests.visible('select 1 from public.mkt_ideas'), 0::bigint, 'Without a grant, ideas are hidden');
select is(tests.visible('select 1 from public.mkt_approvals'), 0::bigint, 'Without a grant, the approval log is hidden');
select throws_ok($$insert into public.mkt_ideas (title) values ('Sneaky')$$, '42501', null, 'Without a grant, no one can add an idea');
reset role;

select tests.sign_in(:B);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_campaigns'), 1::bigint, 'A production grant shows only that production''s campaigns');
select is(tests.visible('select 1 from public.mkt_ideas'), 0::bigint, 'The Studio idea bank needs Studio-level Marketing access');
select lives_ok(format($$insert into public.mkt_content (id, title, category, campaign_id) values (%L, 'Release teaser', 'film_promotion', %L)$$, :C2, :K2),
  'A production grant can create content in that production''s campaign');
select is((select production_id from public.mkt_content where id = :C2), :P1::uuid, 'Content follows its campaign''s production');
select throws_ok(format($$insert into public.mkt_content (title, production_id) values ('Other film', %L)$$, :P2),
  '42501', null, 'A production grant can''t create content for another production');
reset role;

-- -------------------------------------------------------------------------
-- Platform versions and status rules
-- -------------------------------------------------------------------------
select tests.sign_in(:A);
set local role authenticated;
select throws_ok(format($$update public.mkt_content set status = 'in_review' where id = %L$$, :C1),
  '23514', null, 'Content needs at least one platform version before it is submitted');
select lives_ok(format($$insert into public.mkt_content_variants (content_id, platform, format, caption, hashtags) values (%L, 'instagram', 'carousel', 'The trickster, tailored.', '#bleuskm')$$, :C1),
  'An Instagram version can be added');
select throws_ok(format($$insert into public.mkt_content_variants (content_id, platform, caption) values (%L, 'instagram', 'Second IG')$$, :C1),
  '23505', null, 'One version per platform');
select throws_ok(format($$insert into public.mkt_content_variants (content_id, platform, caption) values (%L, 'custom', 'Somewhere')$$, :C1),
  '23514', null, 'A custom platform needs a name');
select lives_ok(format($$insert into public.mkt_content_variants (content_id, platform, script) values (%L, 'tiktok', 'Open on the mask.')$$, :C1),
  'A TikTok version can be added');
select throws_ok(format($$update public.mkt_content set status = 'published' where id = %L$$, :C1),
  '23514', null, 'Draft can''t jump to Published');
select throws_ok(format($$update public.mkt_content set approved_hash = repeat('a', 64) where id = %L$$, :C1),
  '42501', null, 'Approval fields can''t be written directly');
select lives_ok(format($$update public.mkt_content set status = 'in_review' where id = %L$$, :C1), 'The creator submits it for review');
reset role;
select is((select submitted_hash from public.mkt_content where id = :C1), private.mkt_content_hash(:C1, 'Trickster lookbook'),
  'Submitting stores the fingerprint of the exact wording');
set local role authenticated;
select throws_ok(format($$update public.mkt_content set status = 'approved' where id = %L$$, :C1),
  '42501', null, 'Only the owner can approve (a creator with Edit can''t)');
select throws_ok(format($$update public.mkt_content set status = 'needs_revision' where id = %L$$, :C1),
  '42501', null, 'Only the owner can send it back for revision');
reset role;

-- -------------------------------------------------------------------------
-- Owner approval and the fingerprint
-- -------------------------------------------------------------------------
select tests.sign_in(:O);
set local role authenticated;
select lives_ok(format($$update public.mkt_content set status = 'approved' where id = %L$$, :C1), 'The owner approves it');
select ok((select approved_by = :O::uuid and approved_at is not null and approved_hash = submitted_hash from public.mkt_content where id = :C1),
  'The approval records who, when and the fingerprint');
reset role;

select tests.sign_in(:A);
set local role authenticated;
select lives_ok(format($$update public.mkt_content_variants set caption = 'The trickster, tailored. Now with a twist.' where content_id = %L and platform = 'instagram'$$, :C1),
  'The creator edits the caption after approval');
select is((select status || '|' || (approved_hash is null)::text from public.mkt_content where id = :C1), 'needs_revision|true',
  'Editing after approval sends it to Needs Revision and clears the approval');
select lives_ok(format($$update public.mkt_content set status = 'in_review' where id = %L$$, :C1), 'It is submitted again');
reset role;

select tests.sign_in(:O);
set local role authenticated;
select lives_ok(format($$update public.mkt_content set status = 'approved' where id = %L$$, :C1), 'The owner approves the new wording');
reset role;

select tests.sign_in(:A);
set local role authenticated;
select lives_ok(format($$update public.mkt_content set status = 'ready_to_publish' where id = %L$$, :C1), 'Approved content can be made ready to publish');
select throws_ok(format($$update public.mkt_content set status = 'published' where id = %L$$, :C1),
  '23514', null, 'Published needs the public link');
select throws_ok(format($$update public.mkt_content set status = 'published', published_url = 'http://insecure.example/p' where id = %L$$, :C1),
  '23514', null, 'The public link must be https');
select lives_ok(format($$update public.mkt_content set status = 'published', published_url = 'https://www.instagram.com/p/test123/' where id = %L$$, :C1),
  'Recording the public link marks it published');
select throws_ok(format($$update public.mkt_content_variants set caption = 'Sneaky edit' where content_id = %L$$, :C1),
  '23514', null, 'Published content is locked');
select throws_ok(format($$update public.mkt_content set title = 'Renamed' where id = %L$$, :C1),
  '23514', null, 'A published title is locked too');
select throws_ok(format($$delete from public.mkt_content where id = %L$$, :C1), '23514', null, 'Published content can''t be deleted');
reset role;

-- -------------------------------------------------------------------------
-- History and the approval log
-- -------------------------------------------------------------------------
select is((select string_agg(decision, ',' order by decided_at, id) from public.mkt_approvals where subject_id = :C1),
  'submitted,approved,changed_after_approval,submitted,approved,ready_to_publish,published',
  'Every submission and decision is in the approval log, in order');
select ok((select count(*) >= 4 from public.mkt_content_revisions where content_id = :C1), 'Draft history keeps a snapshot of each wording');
select ok((select snapshot -> 'variants' -> 0 ->> 'caption' is not null from public.mkt_content_revisions where content_id = :C1 order by created_at desc, id desc limit 1),
  'A snapshot includes the platform versions');

select tests.sign_in(:O);
set local role authenticated;
select throws_ok(format($$update public.mkt_approvals set note = 'rewritten' where subject_id = %L$$, :C1), '42501', null, 'Not even the owner can rewrite the approval log');
select throws_ok(format($$delete from public.mkt_content_revisions where content_id = %L$$, :C1), '42501', null, 'Not even the owner can delete draft history');
reset role;
select throws_ok(format($$delete from public.mkt_approvals where subject_id = %L$$, :C1), '42501', null, 'The approval log is append-only even for the database owner');

-- A draft can be deleted; its history stays.
select tests.sign_in(:B);
set local role authenticated;
select is(tests.changed(format($$delete from public.mkt_content where id = %L$$, :C2)), 1::bigint, 'A draft can be deleted');
reset role;
select ok((select count(*) >= 1 from public.mkt_content_revisions where content_id = :C2), 'The deleted draft''s history is kept');

select * from finish();
rollback;
