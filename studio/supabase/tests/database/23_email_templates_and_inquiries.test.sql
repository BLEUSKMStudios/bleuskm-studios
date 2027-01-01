-- Sendable templates, crew wording, and handling project inquiries.
begin;
\ir 00_helpers.sql
select plan(11);

select is((select count(*)::int from public.email_templates where usage = 'automatic'), 5, 'the five website confirmations stay automatic');
select is((select count(*)::int from public.email_templates where usage = 'manual' and not auto_send), 5, 'five sendable templates were added');

insert into public.productions (id, slug, title, type) values ('00000000-0000-0000-0000-000000009001', 'tmpl-test', 'Template Test', (enum_range(null::public.production_type))[1]);
insert into public.casting_calls (production_id, title, public_slug) values ('00000000-0000-0000-0000-000000009001', 'Crew', 'tmpl-test-crew');
select is((select count(*)::int from public.casting_templates where production_id = '00000000-0000-0000-0000-000000009001' and audience = 'crew'), 5, 'a new production gets crew wording');
select is((select count(*)::int from public.casting_templates where production_id = '00000000-0000-0000-0000-000000009001' and audience = 'cast'), 11, 'and keeps the cast wording');
select is((select audience from public.casting_templates where production_id = '00000000-0000-0000-0000-000000009001' and key = 'follow_up'), 'both', 'follow-up is for both');

insert into public.intake_submissions (id, section, kind, submission_key, email, full_name) values
  ('00000000-0000-0000-0000-00000000f101', 'contacts', 'inquiry', 'test-inquiry-1', 'client@test.local', 'Client');
insert into public.access_grants (user_id, production_id, section_key, level) values
  ('00000000-0000-0000-0000-0000000000a1', null, 'contacts', 'edit'), ('00000000-0000-0000-0000-0000000000b1', null, 'contacts', 'view');

select tests.sign_in('00000000-0000-0000-0000-0000000000b1');
set local role authenticated;
update public.intake_submissions set handled_at = now();
select is((select handled_at from public.intake_submissions where id = '00000000-0000-0000-0000-00000000f101'), null, 'view access can''t mark an inquiry handled');
reset role;
select tests.sign_in('00000000-0000-0000-0000-0000000000a1');
set local role authenticated;
update public.intake_submissions set handled_at = now() where id = '00000000-0000-0000-0000-00000000f101';
select ok((select handled_at is not null from public.intake_submissions where id = '00000000-0000-0000-0000-00000000f101'), 'edit access can');
select is((select handled_by from public.intake_submissions where id = '00000000-0000-0000-0000-00000000f101'), '00000000-0000-0000-0000-0000000000a1'::uuid, 'and it records who');
select throws_ok($$update public.intake_submissions set email = 'x@test.local'$$, '42501', null, 'what was submitted can''t be edited');
update public.intake_submissions set handled_at = null where id = '00000000-0000-0000-0000-00000000f101';
select is((select handled_by from public.intake_submissions where id = '00000000-0000-0000-0000-00000000f101'), null, 'reopening clears it');
reset role;
select tests.sign_in('00000000-0000-0000-0000-0000000000e1');
set local role authenticated;
select is((select count(*)::int from public.intake_submissions), 0, 'no access, no inquiries');
reset role;
select * from finish();
rollback;
