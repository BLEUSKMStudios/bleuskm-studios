-- Trusted-server guards (20261211090000). Only the server key (service_role)
-- and the database owner's own session count as the trusted server. Any other
-- login, such as a future agent login, is treated like an ordinary signed-in
-- user, even in the worst case where it somehow has full table access.
begin;
\ir 00_helpers.sql

select plan(23);

\set O  '''00000000-0000-0000-0000-0000000000a0'''
\set P1 '''00000000-0000-0000-0000-00000000f001'''
\set C1 '''00000000-0000-0000-0000-0000000c1801'''
\set C2 '''00000000-0000-0000-0000-0000000c1802'''
\set K1 '''00000000-0000-0000-0000-0000000ca181'''
\set K2 '''00000000-0000-0000-0000-0000000ca182'''
\set CS '''00000000-0000-0000-0000-0000000c5181'''
\set SD '''00000000-0000-0000-0000-0000000c5d81'''
\set OB '''00000000-0000-0000-0000-00000000b181'''

-- A stand-in for "some other database login". The API's own connection
-- role (authenticator) is used because it is neither a signed-in user nor
-- the server. Worst case: it is given full access to every table these
-- guards protect (row security opened to it for this test only).
grant select, insert, update, delete on public.mkt_content, public.mkt_content_variants, public.campaigns,
  public.call_sheet_sends, public.onboarding_packages to authenticator;
create policy tests_open on public.mkt_content for all to authenticator using (true) with check (true);
create policy tests_open on public.campaigns for all to authenticator using (true) with check (true);
create policy tests_open on public.call_sheet_sends for all to authenticator using (true) with check (true);
create policy tests_open on public.onboarding_packages for all to authenticator using (true) with check (true);
select id as newsletter_audience from public.audiences where key = 'newsletter' \gset

-- Runs one statement as the other login. (pgTAP itself keeps running as the
-- test owner; the role switch ends with the statement.)
create function tests.as_other(q text) returns void language plpgsql as $f$
begin
  set local role authenticator;
  execute q;
  reset role;
end;
$f$;
create function tests.other_is_trusted() returns boolean language plpgsql as $f$
declare v boolean;
begin
  set local role authenticator;
  v := private.is_trusted_server();
  reset role;
  return v;
end;
$f$;

-- -------------------------------------------------------------------------
-- Who counts as the trusted server (the function is private; it is opened to
-- these roles for this test only, to ask it directly)
-- -------------------------------------------------------------------------
grant usage on schema private to service_role, authenticated, anon, authenticator;
grant execute on function private.is_trusted_server() to service_role, authenticated, anon, authenticator;
select ok(private.is_trusted_server(), 'The database owner''s session (migrations, maintenance) is trusted');
set local role service_role;
select ok(private.is_trusted_server(), 'The server key (service_role) is trusted');
reset role;
set local role authenticated;
select ok(not private.is_trusted_server(), 'A signed-in user is not the trusted server');
reset role;
set local role anon;
select ok(not private.is_trusted_server(), 'A signed-out visitor is not the trusted server');
reset role;
select ok(not tests.other_is_trusted(), 'Any other login is not the trusted server');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private'
             and p.proname in ('mkt_content_guard', 'campaign_guard', 'call_sheet_send_guard', 'onboarding_package_guard')
             and p.prosrc like '%current_setting(''role''%'), 0,
  'No guard decides trust from the role name alone any more');

-- -------------------------------------------------------------------------
-- Content approval (mkt_content_guard): no owner powers for other logins
-- -------------------------------------------------------------------------
select lives_ok(format('select tests.as_other(%L)', format($$insert into public.mkt_content (id, title, status, approved_at, approved_hash)
  values (%L, 'Sneaky approved post', 'approved', now(), repeat('a', 64))$$, :C1)),
  'Another login can only insert content (it is accepted as a draft)');
select is((select status || '|' || coalesce(approved_hash, 'none') from public.mkt_content where id = :C1), 'draft|none',
  'Content inserted as "approved" by another login lands as a plain draft with no approval');

insert into public.mkt_content (id, title) values (:C2, 'Real draft');
insert into public.mkt_content_variants (content_id, platform, caption) values (:C2, 'instagram', 'Caption');
select tests.sign_in(:O);
set local role authenticated;
update public.mkt_content set status = 'in_review' where id = :C2;
reset role;
select tests.sign_out();
select throws_ok(format('select tests.as_other(%L)', format($$update public.mkt_content set status = 'approved' where id = %L$$, :C2)),
  '42501', null, 'Another login can''t approve content (owner only)');
select throws_ok(format('select tests.as_other(%L)', format($$update public.mkt_content set approved_hash = repeat('b', 64) where id = %L$$, :C2)),
  '42501', null, 'Another login can''t write approval fields directly');
select tests.sign_in(:O);
set local role authenticated;
select lives_ok(format($$update public.mkt_content set status = 'approved' where id = %L$$, :C2),
  'The owner still approves content as before');
reset role;
select tests.sign_out();
set local role service_role;
select lives_ok(format($$update public.mkt_content set notes = 'server maintenance' where id = %L$$, :C2),
  'The server key still runs maintenance on approved content');
reset role;
select is((select status from public.mkt_content where id = :C2), 'approved', 'A server-side change to notes keeps the approval');

-- -------------------------------------------------------------------------
-- Email campaigns (campaign_guard)
-- -------------------------------------------------------------------------
select lives_ok(format('select tests.as_other(%L)', format($$insert into public.campaigns (id, name, audience_id, identity_key, subject, body, status, approved_hash)
  values (%L, 'Sneaky send', %L, 'newsletter', 'S', 'B', 'approved', repeat('c', 64))$$, :K1, :'newsletter_audience')),
  'Another login can only insert a campaign as a draft');
select is((select status || '|' || coalesce(approved_hash, 'none') from public.campaigns where id = :K1), 'draft|none',
  'A campaign inserted as "approved" by another login lands as a draft');
insert into public.campaigns (id, name, audience_id, identity_key, subject, body)
  values (:K2, 'Real campaign', (select id from public.audiences where key = 'newsletter'), 'newsletter', 'S', 'B');
update public.campaigns set status = 'submitted' where id = :K2;
select throws_ok(format('select tests.as_other(%L)', format($$update public.campaigns set status = 'approved' where id = %L$$, :K2)),
  '42501', null, 'Another login can''t approve an email campaign (owner only)');
set local role service_role;
select lives_ok(format($$update public.campaigns set status = 'approved' where id = %L$$, :K2),
  'The server key path is unchanged');
reset role;

-- -------------------------------------------------------------------------
-- Call sheet sends (call_sheet_send_guard)
-- -------------------------------------------------------------------------
insert into public.call_sheets (id, production_id, shoot_date, title) values (:CS, :P1, '2026-12-20', 'Guard test day');
select lives_ok(format('select tests.as_other(%L)', format($$insert into public.call_sheet_sends (id, call_sheet_id, production_id, version, recipient_name, recipient_email, identity_key, status, confirmed_at)
  values (%L, %L, %L, 1, 'Crew', 'crew@example.com', 'crew', 'confirmed', now())$$, :SD, :CS, :P1)),
  'Another login can insert a send record');
select is((select status || '|' || coalesce(confirmed_at::text, 'none') from public.call_sheet_sends where id = :SD), 'sent|none',
  'It can''t mark a call sheet as confirmed on the recipient''s behalf');
select throws_ok(format('select tests.as_other(%L)', format($$update public.call_sheet_sends set status = 'confirmed' where id = %L$$, :SD)),
  '42501', null, 'Another login can''t record a confirmation (only the recipient''s link can)');
set local role service_role;
select lives_ok(format($$update public.call_sheet_sends set status = 'opened', opened_at = now() where id = %L$$, :SD),
  'The server key (the recipient''s link) still records opening');
reset role;

-- -------------------------------------------------------------------------
-- Onboarding packages (onboarding_package_guard)
-- -------------------------------------------------------------------------
insert into public.onboarding_packages (id, production_id, recipient_name, recipient_email, identity_key, subject, status, token_hash)
  values (:OB, :P1, 'New Crew', 'new@example.com', 'crew', 'Welcome', 'sent', repeat('d', 64));
select throws_ok(format('select tests.as_other(%L)', format($$update public.onboarding_packages set status = 'acknowledged' where id = %L$$, :OB)),
  '42501', null, 'Another login can''t record an onboarding acknowledgment');
set local role service_role;
select lives_ok(format($$update public.onboarding_packages set status = 'acknowledged', acknowledged_at = now() where id = %L$$, :OB),
  'The server key (the recipient''s link) still records the acknowledgment');
reset role;

select * from finish();
rollback;
