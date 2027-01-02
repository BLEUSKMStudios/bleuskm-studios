-- The internal communications network: who can read, write, manage and be
-- reached, and what happens when someone joins or leaves a production.
begin;
\ir 00_helpers.sql
select no_plan();

-- People: M coordinator, C1 cast and R1 crew on Production One, C2 cast on Production Two, W network member, T team.
insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000c001', 'm@test.local',  'authenticated', 'authenticated', '{"full_name": "Mel Coordinator"}'),
  ('00000000-0000-0000-0000-00000000c011', 'c1@test.local', 'authenticated', 'authenticated', '{"full_name": "Cast One"}'),
  ('00000000-0000-0000-0000-00000000c012', 'c2@test.local', 'authenticated', 'authenticated', '{"full_name": "Cast Two"}'),
  ('00000000-0000-0000-0000-00000000c021', 'r1@test.local', 'authenticated', 'authenticated', '{"full_name": "Crew One"}'),
  ('00000000-0000-0000-0000-00000000c031', 'w1@test.local', 'authenticated', 'authenticated', '{"full_name": "Net One"}'),
  ('00000000-0000-0000-0000-00000000c041', 't1@test.local', 'authenticated', 'authenticated', '{"full_name": "Team One"}');

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
create function tests.id(key text) returns uuid language sql stable as $$ select v from ids where k = key $$;
create function tests.keep(key text, val uuid) returns uuid language sql as $$ insert into ids values (key, val) on conflict (k) do update set v = excluded.v returning v $$;
create function tests.ch(p uuid, n text) returns uuid language sql stable security definer as $$ select id from public.chat_channels where production_id is not distinct from p and name = n $$;
-- Is this person in this channel?
create function tests.inside(c uuid, u uuid) returns boolean language sql stable security definer as $$ select private.chat_is_member(c, u) $$;
grant execute on all functions in schema tests to authenticated, anon;

select is(tests.inside(tests.ch(null, 'Studio team'), '00000000-0000-0000-0000-00000000c041'), false, 'a brand-new account is in no channel until its role is set');

update public.profiles set hub_role = 'coordinator' where id = '00000000-0000-0000-0000-00000000c001';
select private.apply_role_access('00000000-0000-0000-0000-00000000c001');
update public.profiles set hub_role = 'cast' where id in ('00000000-0000-0000-0000-00000000c011', '00000000-0000-0000-0000-00000000c012');
update public.profiles set hub_role = 'crew' where id = '00000000-0000-0000-0000-00000000c021';
update public.profiles set hub_role = 'network' where id = '00000000-0000-0000-0000-00000000c031';
update public.profiles set hub_role = 'team' where id = '00000000-0000-0000-0000-00000000c041';
insert into public.production_team (id, production_id, full_name, position, team, department, email) values
  ('00000000-0000-0000-0000-0000000d0001', '00000000-0000-0000-0000-00000000f001', 'Crew One', 'Gaffer', 'crew', 'Lighting', 'r1@test.local');
select is(tests.inside(tests.ch(null, 'Studio announcements'), '00000000-0000-0000-0000-00000000c011'), false, 'cast without a production are not in the studio announcements');
insert into public.production_members (production_id, user_id, kind, team_id) values
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c011', 'cast', null),
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c021', 'crew', '00000000-0000-0000-0000-0000000d0001'),
  ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000c012', 'cast', null);

-- Automatic membership
select is((select count(*)::int from public.chat_channels where production_id = '00000000-0000-0000-0000-00000000f001'), 4, 'the first member gives a production its four channels');
select ok(tests.inside(tests.ch('00000000-0000-0000-0000-00000000f001', 'Cast'), '00000000-0000-0000-0000-00000000c011'), 'cast join the Cast channel');
select ok(not tests.inside(tests.ch('00000000-0000-0000-0000-00000000f001', 'Crew'), '00000000-0000-0000-0000-00000000c011'), 'cast are not in the Crew channel');
select ok(tests.inside(tests.ch('00000000-0000-0000-0000-00000000f001', 'Crew'), '00000000-0000-0000-0000-00000000c021'), 'crew join the Crew channel');
select ok(tests.inside(tests.ch('00000000-0000-0000-0000-00000000f001', 'Cast'), '00000000-0000-0000-0000-00000000c001'), 'the coordinator joins every channel of a production they run');
select ok(tests.inside(tests.ch('00000000-0000-0000-0000-00000000f001', 'Cast'), '00000000-0000-0000-0000-0000000000a0'), 'so does the owner');
select ok(tests.inside(tests.ch(null, 'Administration'), '00000000-0000-0000-0000-00000000c001'), 'the coordinator is in Administration');
select ok(not tests.inside(tests.ch(null, 'Administration'), '00000000-0000-0000-0000-00000000c041'), 'other team members are not');
select ok(tests.inside(tests.ch(null, 'Studio announcements'), '00000000-0000-0000-0000-00000000c011'), 'cast on a production get the studio announcements');
select ok(tests.inside(tests.ch(null, 'Creative network'), '00000000-0000-0000-0000-00000000c031'), 'network members join the network channel');
select ok(not tests.inside(tests.ch(null, 'Studio announcements'), '00000000-0000-0000-0000-00000000c031'), 'and not the studio announcements');
select is((select count(*)::int from public.chat_members where user_id = '00000000-0000-0000-0000-00000000c031'), 1, 'the network channel is all a network member is in');

set local role authenticated;
-- Owner posts a call time with a confirmation.
select tests.sign_in('00000000-0000-0000-0000-0000000000a0');
select tests.keep('ann1', tests.ch('00000000-0000-0000-0000-00000000f001', 'Announcements'));
select tests.keep('cast1', tests.ch('00000000-0000-0000-0000-00000000f001', 'Cast'));
select tests.keep('gen1', tests.ch('00000000-0000-0000-0000-00000000f001', 'General'));
select tests.keep('cast2', tests.ch('00000000-0000-0000-0000-00000000f002', 'Cast'));
select tests.keep('admin', tests.ch(null, 'Administration'));
select tests.keep('net', tests.ch(null, 'Creative network'));
select lives_ok($$select tests.keep('call', public.chat_post(tests.id('ann1'), 'Call time moved to 6:30 AM', p_urgent => true, p_ack => true))$$, 'the owner posts an urgent call time');
select lives_ok($$select tests.keep('secret', public.chat_post(tests.id('admin'), 'Private budget note'))$$, 'the owner posts in Administration');
select lives_ok($$select tests.keep('p2msg', public.chat_post(tests.id('cast2'), 'Production two only'))$$, 'the owner posts on Production Two');

-- Cast One
select tests.sign_in('00000000-0000-0000-0000-00000000c011');
select is(tests.visible('select * from public.chat_channels'), 4::bigint, 'cast see only their own channels (three on the production, one studio)');
select is(tests.visible('select * from public.chat_messages'), 1::bigint, 'and only messages in them');
select is(public.chat_history(tests.id('admin')), null, 'Administration can''t be read through the app''s function');
select is(public.chat_history(tests.id('cast2')), null, 'nor another production''s channel');
select is(jsonb_array_length(public.chat_search('only')), 0, 'search finds nothing outside their conversations');
select is(jsonb_array_length(public.chat_search('call time')), 1, 'and finds what is inside them');
select is(jsonb_array_length(public.chat_search('100%')), 0, 'wildcards in a search are plain characters');
select is(tests.visible('select * from public.productions'), 0::bigint, 'membership opens no production record');
select is(tests.visible('select * from public.production_team'), 0::bigint, 'nor the roster');
select is(tests.visible('select * from public.profiles'), 1::bigint, 'nor other people''s profiles');
select is(jsonb_array_length(public.chat_managed()), 0, 'cast run no channels');
select throws_ok($$select public.chat_post(tests.id('ann1'), 'hi')$$, '42501', null, 'cast can''t post in Announcements');
select lives_ok($$select public.chat_post(tests.id('ann1'), 'Is parking open?', p_parent => tests.id('call'))$$, 'but can ask a question under a post');
select throws_ok($$select public.chat_post(tests.id('cast2'), 'hi')$$, '42501', null, 'cast can''t post on another production');
select throws_ok($$select public.chat_post(tests.id('cast2'), 'hi', p_parent => tests.id('p2msg'))$$, '42501', null, 'not even as a reply');
select throws_ok($$select public.chat_post(tests.id('gen1'), 'hi', p_urgent => true)$$, '42501', null, 'cast can''t mark a message urgent');
select throws_ok($$select public.chat_post(tests.id('gen1'), 'hi', p_mention_all => true)$$, '42501', null, 'or notify everyone');
select throws_ok($$select public.chat_post(tests.id('gen1'), 'file', p_files => jsonb_build_array(jsonb_build_object('path', tests.id('admin')::text || '/x/secret.pdf', 'name', 'x')))$$, '42501', null, 'or attach a file from somewhere else');
select throws_ok($$select public.chat_add_members(tests.id('gen1'), array['00000000-0000-0000-0000-00000000c031']::uuid[])$$, '42501', null, 'or add people');
select throws_ok($$select public.chat_create_channel('production', 'Mine', p_production => '00000000-0000-0000-0000-00000000f001')$$, '42501', null, 'or create a channel');
select throws_ok($$insert into public.chat_members (channel_id, user_id) values (tests.id('admin'), auth.uid())$$, '42501', null, 'or write to the tables directly');
select throws_ok($$select * from public.chat_push_subscriptions$$, '42501', null, 'or read anyone''s devices');
select throws_ok($$select * from public.chat_push_targets(tests.id('call'))$$, '42501', null, 'or list who gets notified');
select is(public.chat_responses(tests.id('call')), null, 'cast can''t see who has confirmed');
select is(jsonb_array_length(public.chat_for_me()), 1, 'the call time is waiting for them');
select lives_ok($$select public.chat_ack(tests.id('call'))$$, 'they confirm it');
select is(jsonb_array_length(public.chat_for_me()), 0, 'and it no longer waits');
select throws_ok($$select public.chat_delete(tests.id('call'))$$, '42501', null, 'they can''t delete someone else''s message');
-- Direct messages
select lives_ok($$select tests.keep('dm', public.chat_open_dm('00000000-0000-0000-0000-00000000c001'))$$, 'cast can write to the coordinator');
select lives_ok($$select tests.keep('dmcrew', public.chat_open_dm('00000000-0000-0000-0000-00000000c021'))$$, 'and to someone on the same production');
select lives_ok($$select public.chat_post(tests.id('dmcrew'), 'private words')$$, 'and post there');
select throws_ok($$select public.chat_open_dm('00000000-0000-0000-0000-00000000c012')$$, '42501', null, 'not to cast on another production');
select throws_ok($$select public.chat_open_dm('00000000-0000-0000-0000-00000000c031')$$, '42501', null, 'not to a network member');
select throws_ok($$select public.chat_open_dm('00000000-0000-0000-0000-0000000000d1')$$, '42501', null, 'not to a deactivated account');
select is(jsonb_array_length(public.chat_contacts()), 3, 'their contact list is the owner, the coordinator and their production');
select lives_ok($$select tests.keep('group', public.chat_create_group('Rehearsal', array['00000000-0000-0000-0000-00000000c021']::uuid[]))$$, 'they can start a private group with people they may write to');
select throws_ok($$select public.chat_create_group('Nope', array['00000000-0000-0000-0000-00000000c012']::uuid[])$$, '42501', null, 'but not with others');

-- Network member
select tests.sign_in('00000000-0000-0000-0000-00000000c031');
select is(tests.visible('select * from public.chat_channels'), 1::bigint, 'a network member sees the network channel only');
select is(tests.visible('select * from public.productions'), 0::bigint, 'and no production');
select throws_ok($$select public.chat_open_dm('00000000-0000-0000-0000-00000000c011')$$, '42501', null, 'and can''t write to cast');
select is(tests.visible('select * from public.chat_messages'), 0::bigint, 'and reads nothing else');

-- Owner privacy and oversight
select tests.sign_in('00000000-0000-0000-0000-0000000000a0');
select is(public.chat_history(tests.id('dmcrew')), null, 'even the owner can''t read other people''s direct messages');
select is(tests.visible('select * from public.audit_log where table_name = ''chat_channels'' and new_row ->> ''kind'' in (''dm'', ''group'')'), 0::bigint, 'and private conversations leave no trace in the access history');
select is((public.chat_responses(tests.id('call')) @> '[{"name": "Cast One"}]'), true, 'the owner sees the confirmations by name');
select is((select count(*)::int from jsonb_array_elements(public.chat_responses(tests.id('call'))) x where x ->> 'at' is not null), 1, 'one person has confirmed');
select throws_ok($$select public.chat_edit(tests.id('call'), 'Call time is 8 AM')$$, '23514', null, 'wording people confirmed can''t be changed afterwards');

-- Coordinator
select tests.sign_in('00000000-0000-0000-0000-00000000c001');
select lives_ok($$select public.chat_post(tests.id('ann1'), 'Wrap moved to 7 PM', p_urgent => true, p_ack => true)$$, 'the coordinator posts urgent updates');
select lives_ok($$select tests.keep('dept', public.chat_create_channel('department', 'Lighting', p_production => '00000000-0000-0000-0000-00000000f001', p_department => 'lighting'))$$, 'and creates a department channel');
select ok(tests.inside(tests.id('dept'), '00000000-0000-0000-0000-00000000c021'), 'which the department''s crew join automatically');
select ok(not tests.inside(tests.id('dept'), '00000000-0000-0000-0000-00000000c011'), 'and nobody else');
select throws_ok($$select public.chat_add_members(tests.id('dept'), array['00000000-0000-0000-0000-00000000c012']::uuid[])$$, '42501', null, 'someone from another production can''t be added, even by the coordinator');
select throws_ok($$select public.chat_add_members(tests.id('admin'), array['00000000-0000-0000-0000-00000000c011']::uuid[])$$, '42501', null, 'cast can''t be added to Administration');
select throws_ok($$select public.chat_remove_member(tests.id('ann1'), '00000000-0000-0000-0000-0000000000a0')$$, '42501', null, 'the owner can''t be removed');
select lives_ok($$select public.chat_add_members(tests.id('dept'), array['00000000-0000-0000-0000-00000000c011']::uuid[])$$, 'someone on the production can be added by hand');
select lives_ok($$select tests.keep('avail', public.chat_post(tests.id('gen1'), 'Which days work?', p_kind => 'availability', p_dates => array[current_date + 3, current_date + 4]))$$, 'the coordinator asks for availability');
select lives_ok($$select public.chat_remove_member(tests.id('gen1'), '00000000-0000-0000-0000-00000000c021')$$, 'and removes someone from a channel');

select tests.sign_in('00000000-0000-0000-0000-00000000c011');
select lives_ok($$select public.chat_answer(tests.id('avail'), current_date + 3, 'yes')$$, 'cast answer a date');
select throws_ok($$select public.chat_answer(tests.id('avail'), current_date + 9, 'yes')$$, '23514', null, 'only a date that was asked');
select tests.sign_in('00000000-0000-0000-0000-00000000c021');
select throws_ok($$select public.chat_post(tests.id('gen1'), 'still here?')$$, '42501', null, 'a removed person can''t post');
select is(public.chat_history(tests.id('gen1')), null, 'or read');

-- Leaving a production
reset role;
update public.production_team set department = 'Grip' where id = '00000000-0000-0000-0000-0000000d0001';
select ok(not tests.inside(tests.id('dept'), '00000000-0000-0000-0000-00000000c021'), 'changing department moves someone out of the department channel');
select ok(not tests.inside(tests.id('gen1'), '00000000-0000-0000-0000-00000000c021'), 'a person removed by a manager is not added back automatically');
update public.production_team set status = 'released' where id = '00000000-0000-0000-0000-0000000d0001';
select is((select count(*)::int from public.chat_members m join public.chat_channels c on c.id = m.channel_id where m.user_id = '00000000-0000-0000-0000-00000000c021' and c.kind <> 'dm'), 0, 'releasing someone on the roster takes them out of every channel and group');
update public.production_members set status = 'revoked' where user_id = '00000000-0000-0000-0000-00000000c011';
select ok(not tests.inside(tests.id('dept'), '00000000-0000-0000-0000-00000000c011'), 'revoking also covers channels they were added to by hand');
set local role authenticated;
select tests.sign_in('00000000-0000-0000-0000-00000000c011');
select is(public.chat_history(tests.id('ann1')), null, 'they can''t read the production any more');
select throws_ok($$select public.chat_post(tests.id('dmcrew'), 'hello?')$$, '42501', null, 'or write to former colleagues');
select lives_ok($$select public.chat_post(tests.id('dm'), 'Thank you')$$, 'they can still reach the coordinator');

-- Notifications
reset role;
insert into public.production_members (production_id, user_id, kind) values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c041', 'team');
insert into public.chat_push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-00000000c041', 'https://push.test/t', 'k', 'a'), ('00000000-0000-0000-0000-00000000c011', 'https://push.test/c', 'k', 'a'), ('00000000-0000-0000-0000-0000000000a0', 'https://push.test/o', 'k', 'a');
update public.chat_members set notify = 'muted' where user_id = '00000000-0000-0000-0000-00000000c041';
select results_eq($$select endpoint from public.chat_push_targets(tests.id('call'))$$, $$values ('https://push.test/t')$$, 'an urgent post reaches people who muted the channel, not the sender or people who left');
select is((select count(*)::int from public.chat_push_targets(tests.id('avail')) where endpoint = 'https://push.test/t'), 0, 'an ordinary post does not');

-- Deactivated
update public.profiles set status = 'deactivated', deactivated_at = now() where id = '00000000-0000-0000-0000-00000000c041';
set local role authenticated;
select tests.sign_in('00000000-0000-0000-0000-00000000c041');
select is(tests.visible('select * from public.chat_channels'), 0::bigint, 'a deactivated account sees nothing');
select throws_ok($$select public.chat_post(tests.id('gen1'), 'hi')$$, '42501', null, 'and can''t post');

-- Signed out
reset role; set local role anon; select tests.sign_out();
select throws_ok($$select public.chat_home()$$, '42501', null, 'signed-out visitors can''t call anything');
select throws_ok($$select * from public.chat_messages$$, '42501', null, 'or read anything');

select * from finish();
rollback;
