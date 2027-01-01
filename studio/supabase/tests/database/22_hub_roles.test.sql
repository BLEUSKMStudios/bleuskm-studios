-- Roles, production members, invitations, the owner's mailbox and deletes.
begin;
\ir 00_helpers.sql
select plan(44);

-- C: the coordinator.  T: cast.
insert into auth.users (id, email, aud, role, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'c@test.local', 'authenticated', 'authenticated', '{"full_name": "Coordinator C"}'),
  ('00000000-0000-0000-0000-0000000000c2', 't@test.local', 'authenticated', 'authenticated', '{"full_name": "Cast T"}');

select is((select hub_role from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'team', 'An existing account is team');
select is((select count(*)::int from public.access_grants where user_id = '00000000-0000-0000-0000-0000000000a1'), 2, 'Existing access is unchanged');
select is(private.hub_role('00000000-0000-0000-0000-0000000000a0'), 'owner', 'The owner''s role is owner');
select is(private.hub_role('00000000-0000-0000-0000-0000000000d1'), null, 'A deactivated account has no role');

-- Setting a role: owner only.
select tests.sign_in('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
select throws_ok($$ select public.set_hub_role('00000000-0000-0000-0000-0000000000a1', 'coordinator') $$, '42501', null, 'Nobody can promote themselves');
select is(tests.changed($$ update public.profiles set hub_role = 'coordinator' where id = auth.uid() $$), 0::bigint, 'Nor by editing their profile');
reset role;
select tests.sign_in('00000000-0000-0000-0000-0000000000a0');
set local role authenticated;
select lives_ok($$ select public.set_hub_role('00000000-0000-0000-0000-0000000000c1', 'coordinator') $$, 'The owner makes someone coordinator');
select lives_ok($$ select public.set_hub_role('00000000-0000-0000-0000-0000000000c2', 'cast') $$, 'The owner makes someone cast');
select is((select count(*)::int from public.access_grants where user_id = '00000000-0000-0000-0000-0000000000c2'), 0, 'Cast get no section access');
insert into public.productions (id, slug, title, type) values ('00000000-0000-0000-0000-00000000f003', 'production-three', 'Production Three', 'film');
reset role;

-- What the coordinator can and can't do.
select tests.sign_in('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is(tests.visible('select 1 from public.productions'), 3::bigint, 'The coordinator sees every production, including one created later');
select ok(private.has_access('00000000-0000-0000-0000-00000000f003', 'documents', 'edit'), 'and can work on the new one''s documents');
select ok(private.has_access(null, 'contacts', 'edit'), 'and on contacts');
select ok(not private.has_access('00000000-0000-0000-0000-00000000f001', 'budget', 'view'), 'but not the budget');
select is(tests.visible('select 1 from public.audit_log'), 0::bigint, 'nor the audit log');
select is(tests.changed($$ update public.profiles set status = 'deactivated', deactivated_at = now() where id = '00000000-0000-0000-0000-0000000000a1' $$), 0::bigint, 'nor deactivate accounts');
select throws_ok($$ insert into public.access_grants (user_id, production_id, section_key, level) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000f001', 'budget', 'edit') $$, '42501', null, 'nor give herself access');
select throws_ok($$ select public.set_hub_role('00000000-0000-0000-0000-0000000000c1', 'team') $$, '42501', null, 'nor change roles');
select is(tests.changed($$ delete from public.productions $$), 0::bigint, 'nor delete productions');
select is(tests.changed($$ update public.email_identities set zoho_send_as = true $$), 0::bigint, 'nor change sender settings');
select is(tests.changed($$ update public.contract_templates set status = 'approved' $$), 0::bigint, 'nor approve agreement templates');

-- Deleting: only her own records.
reset role;
select tests.sign_in('00000000-0000-0000-0000-0000000000a0');
insert into public.contacts (id, full_name, email) values ('00000000-0000-0000-0000-0000000000f8', 'Owner Contact', 'ownercontact@test.local');
select tests.sign_in('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
insert into public.contacts (full_name, email) values ('Mine', 'mine@test.local');
select is(tests.changed($$ delete from public.contacts where email = 'ownercontact@test.local' $$), 0::bigint, 'The coordinator can''t delete a contact someone else added');
select is(tests.changed($$ delete from public.contacts where email = 'mine@test.local' $$), 1::bigint, 'but can delete one she added');

-- Invitations.
select throws_ok($$ insert into public.hub_invitations (email, full_name, hub_role, token_hash, expires_at) values ('x@test.local', 'X', 'coordinator', repeat('a', 64), now() + interval '7 days') $$, '42501', null, 'The coordinator can''t invite another coordinator');
select throws_ok($$ insert into public.hub_invitations (email, full_name, hub_role, token_hash, expires_at) values ('x@test.local', 'X', 'team', repeat('a', 64), now() + interval '7 days') $$, '42501', null, 'nor an employee');
select lives_ok($$ insert into public.hub_invitations (email, full_name, hub_role, token_hash, expires_at) values ('newcast@test.local', 'New Cast', 'cast', repeat('b', 64), now() + interval '7 days') $$, 'but can invite cast');
select throws_ok($$ insert into public.hub_invitations (email, full_name, hub_role, token_hash, expires_at) values ('newcast@test.local', 'New Cast', 'cast', repeat('c', 64), now() + interval '7 days') $$, '23505', null, 'One open invitation per address');
select lives_ok($$ insert into public.hub_invitation_productions (invitation_id, production_id, kind) select id, '00000000-0000-0000-0000-00000000f001', 'cast' from public.hub_invitations where email = 'newcast@test.local' $$, 'and choose their production');
select throws_ok($$ select token_hash from public.hub_invitations $$, '42501', null, 'The link''s hash can''t be read');
select throws_ok($$ update public.hub_invitations set status = 'accepted' $$, '42501', null, 'Staff can''t accept for someone');
select throws_ok($$ select public.accept_hub_invitation(repeat('b', 64), auth.uid()) $$, '42501', null, 'Signed-in users can''t call the accept step');
reset role;

-- Accepting (the server creates the account, then calls this).
insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-0000000000c3', 'newcast@test.local', 'authenticated', 'authenticated');
select throws_ok($$ select public.accept_hub_invitation(repeat('b', 64), '00000000-0000-0000-0000-0000000000a1') $$, '23514', null, 'The account must match the invited address');
select is(public.accept_hub_invitation(repeat('b', 64), '00000000-0000-0000-0000-0000000000c3'), 'cast', 'Accepting gives the invited role');
select is((select status from public.production_members where user_id = '00000000-0000-0000-0000-0000000000c3'), 'active', 'and the production membership');
select throws_ok($$ select public.accept_hub_invitation(repeat('b', 64), '00000000-0000-0000-0000-0000000000c3') $$, '23514', null, 'A link works once');
insert into public.hub_invitations (email, full_name, hub_role, token_hash, expires_at, invited_by) values ('late@test.local', 'Late', 'crew', repeat('d', 64), now() - interval '1 minute', '00000000-0000-0000-0000-0000000000a0');
insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-0000000000c4', 'late@test.local', 'authenticated', 'authenticated');
select throws_ok($$ select public.accept_hub_invitation(repeat('d', 64), '00000000-0000-0000-0000-0000000000c4') $$, '23514', null, 'An expired link is refused');

-- A cast member sees only their own membership and nothing else.
select tests.sign_in('00000000-0000-0000-0000-0000000000c3');
set local role authenticated;
select is(tests.visible('select 1 from public.production_members'), 1::bigint, 'Cast see their own membership');
select is(tests.visible('select 1 from public.profiles'), 1::bigint, 'and no other profile');
select is(tests.visible('select 1 from public.hub_invitations') + tests.visible('select 1 from public.contacts') + tests.visible('select 1 from public.casting_applications')
  + tests.visible('select 1 from public.contract_requests') + tests.visible('select 1 from public.comm_messages') + tests.visible('select 1 from public.productions'), 0::bigint,
  'and no invitations, contacts, applicants, contracts, emails or production records');
reset role;

-- Released from the roster: membership ends.
insert into public.production_team (id, production_id, full_name, position, team, status) values
  ('00000000-0000-0000-0000-0000000000f9', '00000000-0000-0000-0000-00000000f001', 'New Cast', 'Lead', 'cast', 'confirmed');
update public.production_members set team_id = '00000000-0000-0000-0000-0000000000f9' where user_id = '00000000-0000-0000-0000-0000000000c3';
update public.production_team set status = 'released' where id = '00000000-0000-0000-0000-0000000000f9';
select is((select status from public.production_members where user_id = '00000000-0000-0000-0000-0000000000c3'), 'revoked', 'Releasing someone ends their membership');

-- The studio@ mailbox.
insert into public.comm_messages (id, direction, channel, to_addresses, subject, status) values
  ('00000000-0000-0000-0000-0000000000e8', 'inbound', 'zoho', 'studio@bleuskm.com', 'Reset your password', 'received'),
  ('00000000-0000-0000-0000-0000000000e9', 'inbound', 'zoho', 'casting@bleuskm.com, x@test.local', 'Audition question', 'received');
insert into public.activity (section, kind, summary, subject_table, subject_id) values
  ('communications', 'email.received', 'Email received: Reset your password', 'comm_messages', '00000000-0000-0000-0000-0000000000e8');
select tests.sign_in('00000000-0000-0000-0000-0000000000c1');
set local role authenticated;
select is((select string_agg(subject, ',') from public.comm_messages where direction = 'inbound'), 'Audition question', 'The coordinator sees department mail, never studio@ mail');
select is(tests.visible($$ select 1 from public.activity where summary like '%Reset your password%' $$), 0::bigint, 'nor its timeline entry');
select is(tests.changed($$ update public.comm_messages set owner_only = false where id = '00000000-0000-0000-0000-0000000000e8' $$), 0::bigint, 'and can''t unhide it');
reset role;
select tests.sign_in('00000000-0000-0000-0000-0000000000a0');
set local role authenticated;
select is(tests.visible($$ select 1 from public.comm_messages where direction = 'inbound' $$), 2::bigint, 'The owner sees both');
select is(tests.visible($$ select 1 from public.activity where summary like '%Reset your password%' $$), 1::bigint, 'and the timeline entry');
reset role;

select * from finish();
rollback;
