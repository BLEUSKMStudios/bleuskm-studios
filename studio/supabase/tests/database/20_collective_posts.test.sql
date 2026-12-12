-- BLEUSKM Collective (20261212090000): one Content draft per requested post.
-- "Two requested Instagram posts must produce two independently editable
-- Instagram drafts, linked to the same campaign."
begin;
\ir 00_helpers.sql

select plan(22);

\set O  '''00000000-0000-0000-0000-0000000000a0'''
\set A  '''00000000-0000-0000-0000-0000000000a1'''

-- Fixtures (as the database owner): one finished task and its proposals.
insert into public.ag_tasks (id, title, brief, agent_key, playbook_key, line, trigger, dedupe_key, status)
values ('00000000-0000-0000-0000-00000000c001', 'Two posts', 'Draft 2 Instagram posts for THE MIND BEHIND BLEUSKM',
        'content_producer', 'content_draft', 'studio', 'request', 'posts-test-1', 'done');

create function tests.post(p_title text, p_platform text, p_caption text) returns jsonb language sql as $f$
  select jsonb_build_object('title', p_title, 'platform', p_platform, 'format', 'carousel', 'caption', p_caption,
    'script', '', 'hashtags', '#bleuskm', 'cta', 'Follow', 'carousel_outline', '1. Cover', 'media_notes', 'Real BTS stills only')
$f$;
create function tests.proposal(p_id uuid, p_step text, p_posts jsonb, p_extra jsonb default '{}') returns void language sql as $f$
  insert into public.ag_outputs (id, task_id, agent_key, step_key, kind, line, title, summary, body, fingerprint)
  values (p_id, '00000000-0000-0000-0000-00000000c001', 'content_producer', p_step, 'content_draft', 'studio',
          'THE MIND BEHIND BLEUSKM: two posts', 'Two Instagram posts',
          jsonb_build_object('title', 'THE MIND BEHIND BLEUSKM', 'category', 'studio_branding', 'suggested_date', '2026-12-20',
                             'assets_and_rights', 'Real BTS stills', 'credits', '', 'ledger', '[]'::jsonb, 'posts', p_posts) || p_extra,
          encode(extensions.digest(p_id::text, 'sha256'), 'hex'))
$f$;

select tests.proposal('00000000-0000-0000-0000-00000000d001', 'p1',
  jsonb_build_array(tests.post('How a scene is built', 'instagram', 'Frame one'), tests.post('Who builds the frame', 'instagram', 'Frame two')));
select tests.proposal('00000000-0000-0000-0000-00000000d002', 'p2',
  jsonb_build_array(tests.post('Into an existing campaign A', 'instagram', 'a'), tests.post('Into an existing campaign B', 'instagram', 'b')));
select tests.proposal('00000000-0000-0000-0000-00000000d003', 'p3',
  jsonb_build_array(tests.post('Just one', 'instagram', 'one')));
select tests.proposal('00000000-0000-0000-0000-00000000d004', 'p4',
  jsonb_build_array(tests.post('IG version', 'instagram', 'ig'), tests.post('TikTok version', 'tiktok', 'tt')));
insert into public.mkt_campaigns (id, type, name, status) values
  ('00000000-0000-0000-0000-00000000e001', 'studio_brand', 'Existing studio campaign', 'planning');

-- -------------------------------------------------------------------------
-- Two Instagram posts → two separate Instagram drafts on one new campaign
-- -------------------------------------------------------------------------
select tests.sign_in(:A);
set local role authenticated;
select throws_ok($$select public.collective_decide('00000000-0000-0000-0000-00000000d001', 'accept')$$, '42501', null,
  'Staff still can''t accept a proposal');
reset role;

select tests.sign_in(:O);
set local role authenticated;
select public.collective_decide('00000000-0000-0000-0000-00000000d001', 'accept') as r1 \gset
reset role;
select is(jsonb_array_length((:'r1')::jsonb -> 'promoted_ids'), 2, 'Accepting two posts returns two drafts');
select is((select count(*)::int from public.mkt_content where source = 'collective' and source_id like '00000000-0000-0000-0000-00000000d001%'), 2,
  'Two separate Content records were created');
select is((select string_agg(title, ' | ' order by source_id) from public.mkt_content where source_id like '00000000-0000-0000-0000-00000000d001%'),
  'How a scene is built | Who builds the frame', 'Each draft keeps its own title');
select is((select string_agg(v.platform || ':' || v.caption, ',' order by c.source_id) from public.mkt_content c join public.mkt_content_variants v on v.content_id = c.id
            where c.source_id like '00000000-0000-0000-0000-00000000d001%'),
  'instagram:Frame one,instagram:Frame two', 'Each draft has exactly its own Instagram version, and no TikTok');
select is((select status from public.ag_outputs where id = '00000000-0000-0000-0000-00000000d001'), 'accepted', 'Accepting without changes is a plain accept');
select is((select count(distinct campaign_id)::int from public.mkt_content where source_id like '00000000-0000-0000-0000-00000000d001%' and campaign_id is not null), 1,
  'Both drafts are linked to the same campaign');
select is((select status || '|' || name from public.mkt_campaigns where id = ((:'r1')::jsonb ->> 'campaign_id')::uuid),
  'planning|THE MIND BEHIND BLEUSKM', 'With no campaign named, a new Planning campaign groups them');
select is((select string_agg(status || '|' || coalesce(approved_hash, 'none') || '|' || coalesce(planned_at::text, 'no date'), ',') from public.mkt_content
            where source_id like '00000000-0000-0000-0000-00000000d001%'),
  'draft|none|no date,draft|none|no date', 'Both are plain drafts: not approved, not scheduled');

-- They are independent: editing one leaves the other alone.
select tests.sign_in(:O);
set local role authenticated;
update public.mkt_content set title = 'Edited first post' where source_id = '00000000-0000-0000-0000-00000000d001:post-1';
update public.mkt_content_variants set caption = 'Edited caption'
 where content_id = (select id from public.mkt_content where source_id = '00000000-0000-0000-0000-00000000d001:post-1');
reset role;
select is((select title from public.mkt_content where source_id = '00000000-0000-0000-0000-00000000d001:post-2'), 'Who builds the frame',
  'Editing the first draft''s title leaves the second alone');
select is((select v.caption from public.mkt_content c join public.mkt_content_variants v on v.content_id = c.id where c.source_id = '00000000-0000-0000-0000-00000000d001:post-2'),
  'Frame two', 'Editing the first draft''s caption leaves the second alone');

select tests.sign_in(:O);
set local role authenticated;
select is(public.collective_decide('00000000-0000-0000-0000-00000000d001', 'accept') ->> 'status', 'accepted', 'Accepting again changes nothing');
reset role;
select is((select count(*)::int from public.mkt_content where source_id like '00000000-0000-0000-0000-00000000d001%'), 2, 'Still exactly two drafts');
select is((select count(*)::int from public.mkt_campaigns where source = 'collective' and source_id like '00000000-0000-0000-0000-00000000d001%'), 1, 'Still exactly one campaign');

-- -------------------------------------------------------------------------
-- The director's campaign choice
-- -------------------------------------------------------------------------
select tests.sign_in(:O);
set local role authenticated;
select public.collective_decide('00000000-0000-0000-0000-00000000d002', 'accept', '{"campaign_choice": "00000000-0000-0000-0000-00000000e001"}') as r2 \gset
select throws_ok($$select public.collective_decide('00000000-0000-0000-0000-00000000d003', 'accept', '{"campaign_choice": "00000000-0000-0000-0000-00000000ffff"}')$$,
  'P0002', null, 'A campaign that doesn''t exist is refused (and nothing is created)');
select public.collective_decide('00000000-0000-0000-0000-00000000d003', 'accept') as r3 \gset
reset role;
select is((select status || '|' || coalesce(edited_body::text, 'no edits') from public.ag_outputs where id = '00000000-0000-0000-0000-00000000d002'), 'accepted|no edits',
  'Choosing a campaign is a decision, not an edit of the proposal');
select is((select string_agg(distinct campaign_id::text, ',') from public.mkt_content where source_id like '00000000-0000-0000-0000-00000000d002%'),
  '00000000-0000-0000-0000-00000000e001', 'Both drafts join the campaign the director picked');
select is((select count(*)::int from public.mkt_campaigns where source_id like '00000000-0000-0000-0000-00000000d002%'), 0, 'No extra campaign is made');
select is((select coalesce(campaign_id::text, 'none') || '|' || title from public.mkt_content where source_id like '00000000-0000-0000-0000-00000000d003%'),
  'none|Just one', 'A single post with no campaign stays one unlinked draft');

-- A TikTok post is its own draft, never a second version on the Instagram one.
select tests.sign_in(:O);
set local role authenticated;
select public.collective_decide('00000000-0000-0000-0000-00000000d004', 'accept') as r4 \gset
reset role;
select is((select string_agg(v.platform, ',' order by c.source_id) from public.mkt_content c join public.mkt_content_variants v on v.content_id = c.id
            where c.source_id like '00000000-0000-0000-0000-00000000d004%'),
  'instagram,tiktok', 'Cross-platform posts become separate drafts, one platform each');
select is((select count(distinct campaign_id)::int from public.mkt_content where source_id like '00000000-0000-0000-0000-00000000d004%'), 1,
  'Cross-platform drafts share one campaign');

-- The runtime login still can't accept anything.
grant collective_runtime to postgres;
create function tests.rt_try(q text) returns void language plpgsql as $f$
begin
  set local role collective_runtime;
  execute q;
  reset role;
end;
$f$;
select throws_ok($$select tests.rt_try('select public.collective_decide(''00000000-0000-0000-0000-00000000d002'', ''accept'')')$$, '42501', null,
  'The runtime login can''t accept a proposal');

select * from finish();
rollback;
