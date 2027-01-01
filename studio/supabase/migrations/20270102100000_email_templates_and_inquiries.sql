-- Email templates people choose and send, crew wording for crew applicants,
-- and keeping track of which project inquiries were handled.
--
-- Additive: no existing template is changed or removed.

-- ---------------------------------------------------------------------------
-- Studio-wide templates
-- ---------------------------------------------------------------------------
-- automatic: sent by a website form when switched on. manual: chosen and sent by a person.
alter table public.email_templates
  add column usage text not null default 'manual' check (usage in ('automatic', 'manual'));
update public.email_templates set usage = 'automatic' where key like 'confirm\_%';

insert into public.email_templates (key, name, identity_key, subject, body, usage) values
  ('availability_request', 'Availability request', 'crew',
   '{{film}}: please confirm your availability',
   E'Hi {{first_name}},\n\nWe are setting the schedule for {{film}} and would like to confirm your availability{{#position}} as {{position}}{{/position}}.\n\nDates: [Add the dates and times here.]\n\nPlease reply to this email with the dates you can and can''t do.\n\nThank you,\n{{sender}}\nBLEUSKM Studios', 'manual'),
  ('production_announcement', 'Production announcement', 'crew',
   '{{film}}: production update',
   E'Hi {{first_name}},\n\nHere is an update on {{film}}.\n\n[Add the update here.]\n\nIf you have questions, reply to this email.\n\nThank you,\n{{sender}}\nBLEUSKM Studios', 'manual'),
  ('follow_up', 'Follow-up', 'crew',
   'Following up: {{film}}',
   E'Hi {{first_name}},\n\nI''m following up on {{film}}.\n\n[Add what you are waiting for here.]\n\nCould you reply when you have a moment?\n\nThank you,\n{{sender}}\nBLEUSKM Studios', 'manual'),
  ('inquiry_reply', 'Project inquiry: first reply', 'clients',
   'Your inquiry to BLEUSKM Studios',
   E'Hi {{first_name}},\n\nThank you for reaching out to BLEUSKM Studios. We have read your inquiry and would like to know more about your project.\n\n[Add your questions or next step here.]\n\nThank you,\n{{sender}}\nBLEUSKM Studios', 'manual'),
  ('inquiry_follow_up', 'Project inquiry: follow-up', 'clients',
   'Following up on your inquiry to BLEUSKM Studios',
   E'Hi {{first_name}},\n\nI''m following up on your inquiry to BLEUSKM Studios. Are you still looking for help with your project?\n\nIf so, reply to this email and we will pick up where we left off.\n\nThank you,\n{{sender}}\nBLEUSKM Studios', 'manual')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Applicant templates: cast wording, crew wording, or both
-- ---------------------------------------------------------------------------
alter table public.casting_templates
  add column audience text not null default 'both' check (audience in ('cast', 'crew', 'both'));
update public.casting_templates set audience = 'cast'
where key in ('received', 'shortlist', 'callback', 'audition', 'offer', 'not_selected',
              'selftape_invite', 'selftape_reminder', 'selftape_received', 'selected');

create function private.casting_audience_default()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key in ('received', 'shortlist', 'callback', 'audition', 'offer', 'not_selected',
                 'selftape_invite', 'selftape_reminder', 'selftape_received', 'selected') then
    new.audience := 'cast';
  end if;
  return new;
end;
$$;
revoke all on function private.casting_audience_default() from public;
create trigger casting_templates_audience before insert on public.casting_templates
  for each row execute function private.casting_audience_default();

create function private.casting_people_templates(p_production uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.casting_templates (production_id, key, name, subject, body, sets_status, sort, audience)
  select p_production, t.key, t.name, t.subject, t.body, t.sets_status::public.casting_application_status, t.sort, t.audience
  from (values
    ('cast_availability', 'Availability request',
     '{{film}}: please confirm your availability',
     E'Hi {{first_name}},\n\nWe are considering you for {{role}} in {{film}} and would like to confirm your availability.\n\nDates: [Add the dates and times here.]\n\nPlease reply to this email with the dates you can and can''t do.\n\nWarmly,\nBLEUSKM Studios Casting',
     null, 28, 'cast'),
    ('follow_up', 'Follow-up',
     'Following up: {{role}} on {{film}}',
     E'Hi {{first_name}},\n\nWe are following up about {{role}} on {{film}}.\n\n[Add what you are waiting for here.]\n\nCould you reply when you have a moment?\n\nWarmly,\nBLEUSKM Studios',
     null, 70, 'both'),
    ('crew_received', 'Crew: application received',
     'We received your application for {{film}}',
     E'Hi {{first_name}},\n\nThank you for applying as {{role}} on {{film}}. We review every application and will reach out from this address if there is a fit.\n\nThank you,\nBLEUSKM Studios Crew',
     null, 110, 'crew'),
    ('crew_shortlist', 'Crew: shortlisted / next steps',
     '{{film}}: next steps for {{role}}',
     E'Hi {{first_name}},\n\nThank you for applying as {{role}} on {{film}}. We would like to keep you in consideration.\n\n[Add what you need from them here, such as a portfolio, references or a call.]\n\nThank you,\nBLEUSKM Studios Crew',
     'shortlisted', 120, 'crew'),
    ('crew_availability', 'Crew: availability request',
     '{{film}}: please confirm your availability',
     E'Hi {{first_name}},\n\nWe are considering you as {{role}} on {{film}} and would like to confirm your availability.\n\nDates: [Add the dates and times here.]\n\nPlease reply to this email with the dates you can and can''t do.\n\nThank you,\nBLEUSKM Studios Crew',
     null, 130, 'crew'),
    ('crew_selected', 'Crew: selected',
     'Welcome to the crew of {{film}}',
     E'Hi {{first_name}},\n\nWe are delighted to let you know you have been selected as {{role}} on {{film}}.\n\nYour agreement and onboarding materials will follow from this address. Please reply with any questions.\n\nThank you,\nBLEUSKM Studios Crew',
     'selected', 140, 'crew'),
    ('crew_not_selected', 'Crew: not selected',
     'Your application for {{film}}',
     E'Hi {{first_name}},\n\nThank you for applying as {{role}} on {{film}}, and for the time you put into your application. We have decided to move forward with someone else for this position.\n\nWe would be glad to hear from you for future BLEUSKM productions.\n\nThank you,\nBLEUSKM Studios Crew',
     'not_selected', 150, 'crew')
  ) as t(key, name, subject, body, sets_status, sort, audience)
  where not exists (select 1 from public.casting_templates x where x.production_id = p_production and x.key = t.key);
$$;
revoke all on function private.casting_people_templates(uuid) from public;

create function private.casting_seed_people()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.casting_people_templates(new.production_id);
  return new;
end;
$$;
revoke all on function private.casting_seed_people() from public;
-- After the two older seeding triggers (names sort alphabetically).
create trigger casting_calls_seed_zzpeople after insert on public.casting_calls
  for each row execute function private.casting_seed_people();

do $$
declare r record;
begin
  for r in select distinct production_id from public.casting_templates loop
    perform private.casting_people_templates(r.production_id);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Project inquiries: who handled them and when
-- ---------------------------------------------------------------------------
alter table public.intake_submissions
  add column handled_at timestamptz,
  add column handled_by uuid references public.profiles (id) on delete set null;
grant update (handled_at) on public.intake_submissions to authenticated;
create policy intake_update on public.intake_submissions for update to authenticated
  using (private.has_access(production_id, section, 'edit'))
  with check (private.has_access(production_id, section, 'edit'));

create function private.intake_handled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.handled_at is distinct from old.handled_at then
    new.handled_by := case when new.handled_at is null then null else auth.uid() end;
    if new.handled_at is not null then new.handled_at := now(); end if;
  end if;
  return new;
end;
$$;
revoke all on function private.intake_handled() from public;
create trigger intake_submissions_handled before update of handled_at on public.intake_submissions
  for each row execute function private.intake_handled();
