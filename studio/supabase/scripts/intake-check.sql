-- Pre-launch intake check on the live database. Everything runs inside one
-- transaction that is ROLLED BACK at the end, so no test record is ever saved
-- and nothing is sent (the database itself never sends email; Brevo and Zoho
-- are only called by the apps). Prints PASS/FAIL lines and counts only: no
-- real people's details and no early-access codes.
\pset footer off
\set ON_ERROR_STOP 1

select count(*) as apps_before from public.casting_applications \gset
select count(*) as intake_before from public.intake_submissions \gset
select count(*) as contacts_before from public.contacts \gset

begin;

do $$
declare
  v_fail int := 0;
  v_res jsonb;
  v_res2 jsonb;
  v_lmlt uuid;
  v_sub record;
  v_contact record;
  v_call public.casting_calls%rowtype;
  v_role uuid;
  v_code text;
  v_app record;
  v_slug text;
  v_test_email text;
begin
  select production_id into v_lmlt from public.casting_calls where public_slug = 'love-me-like-this';
  if v_lmlt is null then raise notice 'FAIL Love Me Like This casting call not found'; v_fail := v_fail + 1; end if;

  -- 1) Website form intake (what /api/intake runs after it checks the secret).
  v_res := public.studio_intake(jsonb_build_object(
    'kind', 'film_notify', 'submission_key', 'web:intake-check:TEST-' || txid_current(),
    'email', 'studio-intake-test@example.com', 'name', 'TEST Studio OS intake check',
    'film', 'Love Me Like This', 'payload', jsonb_build_object('note', 'TEST record, rolled back'),
    'consent', jsonb_build_object('film_updates', true, 'source', 'intake check (TEST)'),
    'confirmation', 'none'));
  select * into v_sub from public.intake_submissions where id = (v_res ->> 'submission_id')::uuid;
  if v_sub.id is not null and v_sub.status = 'processed' and v_sub.contact_id is not null then
    raise notice 'PASS website form intake saved and linked to a contact';
  else raise notice 'FAIL website form intake did not save (%)', v_res; v_fail := v_fail + 1; end if;
  if v_sub.confirmation = 'none' then raise notice 'PASS no confirmation email requested for the test';
  else raise notice 'FAIL test asked for a confirmation (%)', v_sub.confirmation; v_fail := v_fail + 1; end if;
  if exists (select 1 from public.contact_subscriptions s join public.audiences a on a.id = s.audience_id
             where s.contact_id = v_sub.contact_id and s.status = 'subscribed') then
    raise notice 'PASS film-updates sign-up routed to a film audience';
  else raise notice 'FAIL film-updates sign-up has no audience'; v_fail := v_fail + 1; end if;
  if exists (select 1 from public.activity where contact_id = v_sub.contact_id) then
    raise notice 'PASS sign-up appears on the contact timeline';
  else raise notice 'FAIL no timeline entry'; v_fail := v_fail + 1; end if;
  v_res2 := public.studio_intake(jsonb_build_object(
    'kind', 'film_notify', 'submission_key', 'web:intake-check:TEST-' || txid_current(),
    'email', 'studio-intake-test@example.com', 'confirmation', 'none'));
  if (v_res2 ->> 'duplicate')::boolean then raise notice 'PASS a repeated submission is recognised, not saved twice';
  else raise notice 'FAIL repeated submission was saved again'; v_fail := v_fail + 1; end if;

  -- 2) Love Me Like This applications (what the website form calls directly).
  foreach v_slug in array array['love-me-like-this', 'love-me-like-this-crew'] loop
    select * into v_call from public.casting_calls where public_slug = v_slug;
    if v_call.id is null then raise notice 'FAIL % casting call not found', v_slug; v_fail := v_fail + 1; continue; end if;
    select id into v_role from public.casting_roles where call_id = v_call.id and status = 'open' order by created_at limit 1;
    v_test_email := 'studio-intake-test+' || replace(v_slug, '-', '') || '@example.com';

    v_code := null;
    if v_call.opens_at is not null and v_call.opens_at > now() then
      v_res := public.casting_apply(jsonb_build_object('call', v_slug, 'role_id', v_role,
        'full_name', 'TEST Studio OS intake check', 'email', v_test_email));
      if v_res ->> 'error' = 'casting_closed' then raise notice 'PASS % stays closed to the public until it opens', v_slug;
      else raise notice 'FAIL % accepted an application before opening (%)', v_slug, coalesce(v_res ->> 'error', 'saved'); v_fail := v_fail + 1; end if;
      -- An early-access code that has already started (never printed).
      select c into v_code from unnest(v_call.early_access_codes) as c
       where coalesce(private.casting_access_starts_at(v_call, c) <= now(), true) limit 1;
      if v_code is null then
        raise notice 'INFO % has no early-access code active yet; skipped the application test', v_slug;
        continue;
      end if;
    else
      raise notice 'INFO % is open to the public', v_slug;
    end if;
    v_res := public.casting_apply(jsonb_build_object('call', v_slug, 'role_id', v_role, 'access', v_code,
      'full_name', 'TEST Studio OS intake check', 'email', v_test_email,
      'links', jsonb_build_array(jsonb_build_object('kind', 'reel', 'url', 'https://example.com/test-reel'))));
    if not coalesce((v_res ->> 'ok')::boolean, false) then
      raise notice 'FAIL % test application refused (%)', v_slug, v_res ->> 'error'; v_fail := v_fail + 1; continue;
    end if;
    select a.id, a.contact_id, a.production_id, a.status into v_app from public.casting_applications a where a.email = v_test_email;
    if v_app.production_id = v_lmlt then raise notice 'PASS % application filed under Love Me Like This', v_slug;
    else raise notice 'FAIL % application filed under the wrong production', v_slug; v_fail := v_fail + 1; end if;
    if v_app.contact_id is not null then raise notice 'PASS % applicant linked to a contact', v_slug;
    else raise notice 'FAIL % applicant has no contact', v_slug; v_fail := v_fail + 1; end if;
    if exists (select 1 from public.intake_submissions where submission_key = 'casting_application:' || v_app.id
               and kind = case when v_slug like '%-crew' then 'crew' else 'casting' end) then
      raise notice 'PASS % application routed to the % pipeline', v_slug, case when v_slug like '%-crew' then 'crew' else 'casting' end;
    else raise notice 'FAIL % application missing from the intake log', v_slug; v_fail := v_fail + 1; end if;
    if exists (select 1 from public.casting_materials where application_id = v_app.id) then
      raise notice 'PASS % application links saved', v_slug;
    else raise notice 'FAIL % application links missing', v_slug; v_fail := v_fail + 1; end if;
    v_res := public.casting_apply(jsonb_build_object('call', v_slug, 'role_id', v_role, 'access', v_code,
      'full_name', 'TEST Studio OS intake check', 'email', v_test_email));
    if v_res ->> 'error' = 'already_applied' then raise notice 'PASS % blocks a second application for the same role', v_slug;
    else raise notice 'FAIL % accepted a duplicate application', v_slug; v_fail := v_fail + 1; end if;
  end loop;

  raise notice 'FAILURES: %', v_fail;
end;
$$;

rollback;

-- Nothing from the test is left behind.
select case when not exists (select 1 from public.contacts where email like 'studio-intake-test%@example.com')
             and not exists (select 1 from public.casting_applications where email like 'studio-intake-test%@example.com')
             and not exists (select 1 from public.intake_submissions where email like 'studio-intake-test%@example.com')
            then 'PASS test rolled back, no test record left'
            else 'FAIL a test record is still there' end;
select 'Live counts before/after: applications ' || :apps_before || '/' || (select count(*) from public.casting_applications)
    || ', intake ' || :intake_before || '/' || (select count(*) from public.intake_submissions)
    || ', contacts ' || :contacts_before || '/' || (select count(*) from public.contacts);
