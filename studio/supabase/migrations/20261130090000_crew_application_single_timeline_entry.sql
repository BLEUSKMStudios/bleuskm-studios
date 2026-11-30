-- One timeline entry per Love Me Like This crew application.
--
-- A crew application from the Love Me Like This popup reaches Studio OS twice:
-- casting_apply saves the application (its trigger logs "Applied for <position>
-- in <film>"), then the website's crew form mirror calls studio_intake, which
-- logged a second "Applied for crew: <position>" entry for the same person.
--
-- studio_intake still records the mirror exactly as before (intake log,
-- contact details, crew-applicants audience, newsletter consent), but when it
-- matches an application already saved in the last 30 minutes for the same
-- person, film and position, it links the intake row to that application and
-- does not add a second timeline entry. Nothing else changes, and existing
-- applications and records are not touched.
create or replace function public.studio_intake(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind     text := p ->> 'kind';
  v_key      text := p ->> 'submission_key';
  v_email    text := lower(btrim(coalesce(p ->> 'email', '')));
  v_film     text := left(nullif(btrim(p ->> 'film'), ''), 200);
  v_prod     uuid;
  v_section  text;
  v_category text;
  v_tag      text;
  v_contact  uuid;
  v_sub      uuid;
  v_aud      uuid;
  v_consent  jsonb := coalesce(p -> 'consent', '{}');
  v_ctext    text := left(coalesce(v_consent ->> 'text', ''), 2000);
  v_csource  text := left(coalesce(v_consent ->> 'source', 'bleuskm.com'), 200);
  v_existing uuid;
  v_summary  text;
  v_app      uuid;
  -- Imports of older records keep their original time.
  v_origin   text := case when p ->> 'origin' = 'import' then 'import' else 'website' end;
  v_at       timestamptz := case when p ->> 'origin' = 'import' then coalesce((p ->> 'received_at')::timestamptz, now()) else now() end;
begin
  if v_kind is null or v_key is null or length(v_key) < 8 then
    raise exception 'kind and submission_key are required' using errcode = 'check_violation';
  end if;

  select id, contact_id into v_existing, v_contact from public.intake_submissions where submission_key = v_key;
  if v_existing is not null then
    return jsonb_build_object('submission_id', v_existing, 'contact_id', v_contact, 'duplicate', true);
  end if;

  if p ? 'production_slug' then
    select id into v_prod from public.productions where slug = p ->> 'production_slug';
  end if;
  if v_prod is null and v_film is not null then
    select id into v_prod from public.productions where lower(title) = lower(v_film) limit 1;
  end if;

  v_section := case v_kind
    when 'casting' then 'casting' when 'self_tape' then 'casting'
    when 'crew' then 'crew' when 'contract' then 'documents'
    else 'contacts' end;
  -- Studio-level sections only make sense without a production.
  if v_section = 'contacts' then v_prod := null; end if;

  v_category := case v_kind
    when 'casting' then 'cast' when 'self_tape' then 'cast' when 'crew' then 'crew'
    when 'client_inquiry' then 'client' when 'inquiry' then 'inquiry'
    when 'newsletter' then 'subscriber' when 'film_notify' then 'subscriber' else 'other' end;
  v_tag := case v_kind
    when 'casting' then 'casting-applicant' when 'self_tape' then 'casting-applicant'
    when 'crew' then 'crew-applicant' when 'newsletter' then 'newsletter'
    when 'film_notify' then 'film-updates' when 'inquiry' then 'inquiry'
    when 'client_inquiry' then 'client' else null end;

  v_contact := private.upsert_contact(v_email, p ->> 'name', v_category, v_tag,
                                      p ->> 'phone', p ->> 'city', p ->> 'website');

  insert into public.intake_submissions (production_id, section, kind, submission_key, contact_id, email,
    full_name, film_title, payload, consent, subject_table, subject_id, confirmation, status, origin, received_at, processed_at)
  values (v_prod, v_section, v_kind, v_key, v_contact, nullif(v_email, ''), left(p ->> 'name', 200), v_film,
    coalesce(p -> 'payload', '{}'), v_consent, p ->> 'subject_table', (p ->> 'subject_id')::uuid,
    case when v_origin = 'import' then 'none' else coalesce(p ->> 'confirmation', 'none') end,
    case when v_contact is null then 'failed' else 'processed' end, v_origin, v_at, now())
  returning id into v_sub;

  if v_contact is null then
    update public.intake_submissions set error = 'No valid email address' where id = v_sub;
    return jsonb_build_object('submission_id', v_sub, 'contact_id', null, 'duplicate', false);
  end if;

  -- Consent: only explicit opt-ins create marketing subscriptions.
  if v_kind = 'newsletter' or coalesce((v_consent ->> 'newsletter')::boolean, false) then
    select id into v_aud from public.audiences where key = 'newsletter';
    perform private.subscribe(v_contact, v_aud, v_csource,
      coalesce(nullif(v_ctext, ''), 'Signed up for the BLEUSKM Studios newsletter on bleuskm.com.'), v_at, v_origin = 'import');
  end if;
  if v_film is not null and (v_kind = 'film_notify' or coalesce((v_consent ->> 'film_updates')::boolean, false)) then
    v_aud := private.film_audience(v_film, v_prod);
    perform private.subscribe(v_contact, v_aud, v_csource,
      coalesce(nullif(v_ctext, ''), 'Signed up for updates on ' || v_film || ' on bleuskm.com.'), v_at, v_origin = 'import');
  end if;
  -- Operational audiences (no marketing consent implied).
  if v_kind in ('casting', 'crew', 'inquiry', 'client_inquiry') then
    select id into v_aud from public.audiences
    where key = case v_kind when 'casting' then 'casting-applicants' when 'crew' then 'crew-applicants' else 'inquiries' end;
    insert into public.contact_subscriptions (contact_id, audience_id, status, consent_source, consented_at)
    values (v_contact, v_aud, 'subscribed', v_csource, now())
    on conflict (contact_id, audience_id) do nothing;
  end if;

  v_summary := case v_kind
    when 'casting' then 'Applied for ' || coalesce(nullif(p ->> 'role', ''), 'a role') || coalesce(' in ' || v_film, '')
    when 'crew' then 'Applied for crew' || coalesce(': ' || nullif(p ->> 'role', ''), '')
    when 'newsletter' then 'Signed up for the newsletter'
    when 'film_notify' then 'Signed up for updates on ' || coalesce(v_film, 'a film')
    when 'inquiry' then 'Sent a project inquiry'
    when 'client_inquiry' then 'Sent a client inquiry'
    when 'self_tape' then 'Sent a self-tape' || coalesce(' for ' || v_film, '')
    when 'contract' then 'Signed a contract on the website'
    else 'Sent a website form' end;
  -- The website's crew form mirror of an application that casting_apply
  -- already saved: link to it instead of a second timeline entry.
  if v_kind = 'crew' and v_origin = 'website' then
    select i.subject_id into v_app
    from public.intake_submissions i
    where i.contact_id = v_contact
      and i.kind = 'crew'
      and i.subject_table = 'casting_applications'
      and i.id <> v_sub
      and i.received_at > now() - interval '30 minutes'
      and lower(coalesce(i.film_title, '')) = lower(coalesce(v_film, p -> 'payload' ->> 'Film Interest', ''))
      and lower(coalesce(i.payload ->> 'role', '')) = lower(coalesce(p ->> 'role', ''))
    order by i.received_at desc
    limit 1;
  end if;
  if v_app is not null then
    update public.intake_submissions
       set subject_table = 'casting_applications', subject_id = v_app
     where id = v_sub;
  else
    perform private.log_activity(v_section, v_prod, v_contact, 'intake.' || v_kind, v_summary,
                                 'intake_submissions', v_sub, jsonb_build_object('film', v_film, 'origin', v_origin), v_at);
  end if;

  return jsonb_build_object('submission_id', v_sub, 'contact_id', v_contact, 'duplicate', false);
end;
$$;


revoke all on function public.studio_intake(jsonb) from public, anon, authenticated;
grant execute on function public.studio_intake(jsonb) to service_role;
