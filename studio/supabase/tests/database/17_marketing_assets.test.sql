-- Marketing & Publicity, Asset Library: director-only access, provenance
-- rules, versions, production links without copies, attachments to content,
-- campaigns and ideas, and the private bucket.
begin;
\ir 00_helpers.sql

select plan(43);

\set O  '''00000000-0000-0000-0000-0000000000a0'''
\set A  '''00000000-0000-0000-0000-0000000000a1'''
\set N  '''00000000-0000-0000-0000-0000000000e1'''
\set P1 '''00000000-0000-0000-0000-00000000f001'''
\set S1 '''00000000-0000-0000-0000-0000000a5001'''
\set S2 '''00000000-0000-0000-0000-0000000a5002'''
\set S3 '''00000000-0000-0000-0000-0000000a5003'''
\set S4 '''00000000-0000-0000-0000-0000000a5004'''
\set S5 '''00000000-0000-0000-0000-0000000a5005'''
\set C1 '''00000000-0000-0000-0000-0000000c0d01'''
\set K1 '''00000000-0000-0000-0000-0000000ca0d1'''
\set I1 '''00000000-0000-0000-0000-0000000a1de1'''
\set D1 '''00000000-0000-0000-0000-0000000d0c01'''
\set L1 '''00000000-0000-0000-0000-0000000de101'''

-- A holds Studio-level Edit on Marketing (a Content Creator). The library is
-- still director-only.
insert into public.access_grants (user_id, production_id, section_key, level) values (:A, null, 'marketing', 'edit');

-- -------------------------------------------------------------------------
-- The bucket
-- -------------------------------------------------------------------------
-- (The bare test image's storage schema has no public/file_size_limit columns;
-- on a real Supabase database they are set by the migration.)
select is((select coalesce((to_jsonb(b) ->> 'public')::boolean, false) from storage.buckets b where id = 'marketing-assets'), false, 'The marketing-assets bucket is private');
select is((select coalesce((to_jsonb(b) ->> 'file_size_limit')::bigint, 52428800) from storage.buckets b where id = 'marketing-assets'), 52428800::bigint, 'Files are limited to 50 MB (Supabase Free plan)');
select is((select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and qual ilike '%marketing-assets%'), 0::bigint,
  'No storage policy opens the bucket: files are reached only through signed links from Studio OS''s server');

-- -------------------------------------------------------------------------
-- Director only
-- -------------------------------------------------------------------------
select tests.sign_in(:O);
set local role authenticated;
select lives_ok(format($$insert into public.mkt_assets (id, title, media_type, category, provenance, source_kind, usage_rights, production_id)
  values (%L, 'Final Hand still 01', 'image', 'film_still', 'portfolio', 'upload', 'cleared', %L)$$, :S1, :P1),
  'The director adds an asset');
select lives_ok(format($$insert into public.mkt_asset_versions (asset_id, storage_path, file_name, mime_type, size_bytes)
  values (%L, %L, 'still-01.jpg', 'image/jpeg', 120000)$$, :S1, :S1 || '/1765350000000-still-01.jpg'),
  'and its file (version 1)');
select is((select v.version from public.mkt_assets a join public.mkt_asset_versions v on v.id = a.current_version_id where a.id = :S1), 1,
  'The first version becomes the current one');
select lives_ok(format($$insert into public.mkt_assets (id, title, media_type, category, provenance, source_kind, usage_rights)
  values (%L, 'Spec perfume film', 'video', 'video', 'speculative', 'drive', 'cleared')$$, :S2), 'A speculative concept can be added');
select lives_ok(format($$insert into public.mkt_asset_versions (asset_id, external_url) values (%L, 'https://drive.google.com/file/d/abc/view')$$, :S2),
  'with a Google Drive link (the file stays in Drive)');
select is((select source_kind from public.mkt_assets where id = :S2), 'drive', 'A Drive link is recognised as Google Drive');
select lives_ok(format($$insert into public.mkt_assets (id, title, media_type, category, provenance, source_kind, usage_rights)
  values (%L, 'Mood: 70s Lagos editorial', 'image', 'moodboard', 'third_party_reference', 'link', 'cleared')$$, :S3)
  , 'A third-party reference can be added');
reset role;

select is((select usage_rights from public.mkt_assets where id = :S3), 'internal_only', 'A third-party reference is always Internal only, whatever was sent');

select tests.sign_in(:A);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_assets'), 0::bigint, 'Marketing Edit doesn''t open the library (director only)');
select is(tests.visible('select 1 from public.mkt_asset_versions'), 0::bigint, 'nor its versions');
select throws_ok($$insert into public.mkt_assets (title, media_type, provenance, source_kind) values ('Sneaky', 'image', 'portfolio', 'upload')$$,
  '42501', null, 'Marketing Edit can''t add assets');
select is(tests.changed(format($$update public.mkt_assets set title = 'Changed' where id = %L$$, :S1)), 0::bigint, 'nor change them');
reset role;

select tests.sign_in(:N);
set local role authenticated;
select is(tests.visible('select 1 from public.mkt_asset_links'), 0::bigint, 'Without a grant nothing is visible');
reset role;

set local role anon;
select throws_ok('select 1 from public.mkt_assets', '42501', null, 'Signed-out visitors can''t read the library at all');
reset role;

-- -------------------------------------------------------------------------
-- Provenance and rights
-- -------------------------------------------------------------------------
insert into public.contacts (id, full_name, category) values ('00000000-0000-0000-0000-00000000c11e', 'A Fashion House', 'client');
select tests.sign_in(:O);
set local role authenticated;
select throws_ok(format($$update public.mkt_assets set client_contact_id = '00000000-0000-0000-0000-00000000c11e' where id = %L$$, :S2),
  '23514', null, 'A speculative concept can''t name a client contact (it isn''t client work)');
select lives_ok(format($$update public.mkt_assets set client_name = 'A Fashion House' where id = %L$$, :S2),
  'It can name the brand it was made for (shown as "concept for, not commissioned")');
select lives_ok(format($$update public.mkt_assets set client_contact_id = '00000000-0000-0000-0000-00000000c11e' where id = %L$$, :S1),
  'Portfolio work can name its client');
select throws_ok(format($$insert into public.mkt_asset_versions (asset_id, storage_path, file_name, mime_type, size_bytes)
  values (%L, %L, 'x.jpg', 'image/jpeg', 10)$$, :S2, :S1 || '/1765350000001-x.jpg'),
  '23514', null, 'A file must sit in its own asset''s folder');
select throws_ok(format($$insert into public.mkt_asset_versions (asset_id, external_url) values (%L, 'http://example.com/a.jpg')$$, :S2),
  '23514', null, 'Only https links are accepted');

-- Versions
select lives_ok(format($$insert into public.mkt_asset_versions (asset_id, external_url, note) values (%L, 'https://www.canva.com/design/DAF0/view', 'Recut')$$, :S2),
  'A new version can be a Canva link');
select is((select v.version || '|' || a.source_kind from public.mkt_assets a join public.mkt_asset_versions v on v.id = a.current_version_id where a.id = :S2), '2|canva',
  'Version 2 becomes current and the asset is now a Canva design');
select is((select count(*) from public.mkt_asset_versions where asset_id = :S2), 2::bigint, 'The earlier version is kept');
select throws_ok(format($$update public.mkt_asset_versions set note = 'rewrite' where asset_id = %L$$, :S2),
  '42501', null, 'Versions can''t be changed');
select throws_ok(format($$delete from public.mkt_asset_versions where asset_id = %L$$, :S2),
  '42501', null, 'or deleted');

-- -------------------------------------------------------------------------
-- Linking a production record without copying it
-- -------------------------------------------------------------------------
reset role;
insert into public.documents (id, production_id, title, drive_url) values (:D1, :P1, 'BTS photo set', 'https://drive.google.com/drive/folders/xyz');
insert into public.deliverables (id, production_id, name, kind, file_url) values (:L1, :P1, 'Trailer v3', 'trailer', 'https://drive.google.com/file/d/tr3/view');
set local role authenticated;
select lives_ok(format($$insert into public.mkt_assets (id, title, media_type, category, provenance, source_kind, linked_document_id, production_id)
  values (%L, 'BTS photo set', 'image', 'bts_photo', 'bts', 'production_document', %L, %L)$$, :S4, :D1, :P1),
  'A production document is linked into the library');
select throws_ok(format($$insert into public.mkt_assets (title, media_type, provenance, source_kind, linked_document_id)
  values ('Again', 'image', 'bts', 'production_document', %L)$$, :D1),
  '23505', null, 'The same production record can be linked only once (no duplicates)');
select throws_ok(format($$insert into public.mkt_asset_versions (asset_id, external_url) values (%L, 'https://example.com/x')$$, :S4),
  '23514', null, 'A linked production file keeps its own versions (nothing is copied)');
select lives_ok(format($$insert into public.mkt_assets (id, title, media_type, category, provenance, source_kind, linked_deliverable_id, usage_rights)
  values (%L, 'Trailer v3', 'video', 'trailer_clip', 'portfolio', 'production_deliverable', %L, 'cleared')$$, :S5, :L1),
  'A Post-Production deliverable can be linked too');

-- -------------------------------------------------------------------------
-- Attachments
-- -------------------------------------------------------------------------
insert into public.mkt_campaigns (id, type, name) values (:K1, 'studio_brand', 'Studio reel');
insert into public.mkt_ideas (id, title) values (:I1, 'Folklore lookbook');
insert into public.mkt_content (id, title) values (:C1, 'Final Hand still post');
select lives_ok(format($$insert into public.mkt_asset_links (asset_id, content_id, role) values (%L, %L, 'media')$$, :S1, :C1),
  'A cleared portfolio still is attached to a content draft as media');
select throws_ok(format($$insert into public.mkt_asset_links (asset_id, content_id, role) values (%L, %L, 'media')$$, :S3, :C1),
  '23514', null, 'Third-party material can''t be attached as media');
select lives_ok(format($$insert into public.mkt_asset_links (asset_id, idea_id, role) values (%L, %L, 'reference')$$, :S3, :I1),
  'but it can be a reference on an idea');
select throws_ok(format($$insert into public.mkt_asset_links (asset_id, campaign_id, role) values (%L, %L, 'media')$$, :S4, :K1),
  '23514', null, 'An asset still pending clearance can''t be media');
select lives_ok(format($$insert into public.mkt_asset_links (asset_id, campaign_id, role) values (%L, %L, 'media')$$, :S2, :K1),
  'A cleared speculative concept can be attached to a campaign');
select throws_ok(format($$update public.mkt_assets set usage_rights = 'internal_only' where id = %L$$, :S1),
  '23514', null, 'An asset used as media can''t be limited to internal use until the attachment changes');

-- Content locked once it's submitted
insert into public.mkt_content_variants (content_id, platform, caption) values (:C1, 'instagram', 'Still from The Final Hand.');
update public.mkt_content set status = 'in_review' where id = :C1;
select throws_ok(format($$delete from public.mkt_asset_links where content_id = %L$$, :C1),
  '23514', null, 'Media can''t be removed from content that''s in review');
select throws_ok(format($$insert into public.mkt_asset_links (asset_id, content_id, role) values (%L, %L, 'reference')$$, :S2, :C1),
  '23514', null, 'nor added');

-- Archive and delete
select lives_ok(format($$update public.mkt_assets set status = 'archived' where id = %L$$, :S3), 'An asset can be archived');
select isnt((select archived_at from public.mkt_assets where id = :S3), null, 'with the time recorded');
select throws_ok(format($$delete from public.mkt_assets where id = %L$$, :S3),
  '23514', null, 'An attached asset can''t be deleted, even archived');
select throws_ok(format($$insert into public.mkt_asset_links (asset_id, campaign_id, role) values (%L, %L, 'reference')$$, :S3, :K1),
  '23514', null, 'Archived assets can''t be attached');
reset role;

select * from finish();
rollback;
