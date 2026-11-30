-- A Love Me Like This style crew application reaches Studio OS twice (the
-- application itself, then the website crew form mirror). It must show once
-- on the contact's timeline, while the mirror is still recorded as before.
begin;
\ir 00_helpers.sql

select plan(12);

\set P2 '''00000000-0000-0000-0000-00000000f002'''

insert into public.casting_calls (id, production_id, public_slug, title, status, deadline) values
  ('00000000-0000-0000-0000-0000000c0202', :P2, 'single-crew', 'Single crew', 'open', now() + interval '7 days');
insert into public.casting_roles (id, call_id, name, status) values
  ('00000000-0000-0000-0000-0000000d0202', '00000000-0000-0000-0000-0000000c0202', 'Gaffer / Grip', 'open');

-- 1) The popup saves the application (as the public website does).
select tests.sign_out();
set local role anon;
create temp table t_app on commit drop as
select public.casting_apply(jsonb_build_object('call', 'single-crew', 'role_id', '00000000-0000-0000-0000-0000000d0202',
  'full_name', 'Cree Crew', 'email', 'Cree.Crew@Example.com', 'location', 'Dallas')) as r;
reset role;
select is((select (r ->> 'ok')::boolean from t_app), true, 'The crew application is saved as before');

-- 2) The website crew form mirror for the same application.
create temp table t_mirror on commit drop as
select public.studio_intake(jsonb_build_object('kind', 'crew', 'submission_key', 'web:crew:single-crew-0001',
  'email', 'cree.crew@example.com', 'name', 'Cree Crew', 'role', 'Gaffer / Grip',
  'payload', jsonb_build_object('Role', 'Gaffer / Grip', 'Film Interest', 'Production Two'),
  'consent', jsonb_build_object('newsletter', true, 'source', 'bleuskm.com crew form'),
  'confirmation', 'website')) as r;

\set C '(select id from public.contacts where email = ''cree.crew@example.com'')'

select is((select count(*) from public.activity where contact_id = :C), 1::bigint,
  'One crew application = one timeline entry');
select is((select kind from public.activity where contact_id = :C), 'application.submitted',
  'The entry kept is the application itself');
select is((select count(*) from public.intake_submissions where contact_id = :C and kind = 'crew'), 2::bigint,
  'The website mirror is still recorded in the intake log');
select is((select status from public.intake_submissions where submission_key = 'web:crew:single-crew-0001'), 'processed',
  'The mirror is processed normally');
select is((select subject_id from public.intake_submissions where submission_key = 'web:crew:single-crew-0001'),
  (select id from public.casting_applications where email = 'cree.crew@example.com'),
  'The mirror is linked to the application');
select is((select count(*) from public.contacts where email = 'cree.crew@example.com'), 1::bigint, 'Still one contact');
select is((select count(*) from public.contact_subscriptions s join public.audiences a on a.id = s.audience_id
  where s.contact_id = :C and a.key in ('crew-applicants', 'newsletter') and s.status = 'subscribed'), 2::bigint,
  'Crew applicants list and the newsletter opt-in still work');

-- 3) A repeat of the same mirror is still recognised.
select is((public.studio_intake(jsonb_build_object('kind', 'crew', 'submission_key', 'web:crew:single-crew-0001',
  'email', 'cree.crew@example.com')) ->> 'duplicate')::boolean, true, 'A repeated mirror is not saved twice');

-- 4) The general crew form (no matching application) still logs its own entry.
create temp table t_gen on commit drop as select public.studio_intake(jsonb_build_object('kind', 'crew', 'submission_key', 'web:crew:general-0001',
  'email', 'gen.crew@example.com', 'name', 'Gen Crew', 'role', 'Gaffer / Grip',
  'payload', jsonb_build_object('Role', 'Gaffer / Grip'), 'confirmation', 'website'));
select is((select count(*) from public.activity a join public.contacts c on c.id = a.contact_id
  where c.email = 'gen.crew@example.com' and a.kind = 'intake.crew'), 1::bigint,
  'A general crew application still appears on the timeline');

-- 5) Same person, a different position later: still its own entry.
create temp table t_second on commit drop as select public.studio_intake(jsonb_build_object('kind', 'crew', 'submission_key', 'web:crew:single-crew-0002',
  'email', 'cree.crew@example.com', 'name', 'Cree Crew', 'role', 'Sound Mixer',
  'payload', jsonb_build_object('Role', 'Sound Mixer', 'Film Interest', 'Production Two'), 'confirmation', 'website'));
select is((select count(*) from public.activity where contact_id = :C), 2::bigint,
  'A different position is not mistaken for the same application');

-- 6) Other website forms are unchanged.
create temp table t_nl on commit drop as select public.studio_intake(jsonb_build_object('kind', 'newsletter', 'submission_key', 'web:newsletter:single-0001',
  'email', 'cree.crew@example.com'));
select is((select count(*) from public.activity where contact_id = :C and kind = 'intake.newsletter'), 1::bigint,
  'A newsletter sign-up still appears on the timeline');

select * from finish();
rollback;
