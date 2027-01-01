-- Undoes 20270102100000_email_templates_and_inquiries.sql. Roll the app back first.
-- Removes the templates it added (including edits made to them since) and the
-- "handled" marks on inquiries. Emails already sent keep their own text.
begin;
drop trigger if exists intake_submissions_handled on public.intake_submissions;
drop function if exists private.intake_handled();
drop policy if exists intake_update on public.intake_submissions;
revoke update (handled_at) on public.intake_submissions from authenticated;
alter table public.intake_submissions drop column if exists handled_at, drop column if exists handled_by;

drop trigger if exists casting_calls_seed_zzpeople on public.casting_calls;
drop function if exists private.casting_seed_people();
drop function if exists private.casting_people_templates(uuid);
drop trigger if exists casting_templates_audience on public.casting_templates;
drop function if exists private.casting_audience_default();
delete from public.casting_templates where key in
  ('cast_availability', 'follow_up', 'crew_received', 'crew_shortlist', 'crew_availability', 'crew_selected', 'crew_not_selected');
alter table public.casting_templates drop column if exists audience;

delete from public.email_templates where key in
  ('availability_request', 'production_announcement', 'follow_up', 'inquiry_reply', 'inquiry_follow_up');
alter table public.email_templates drop column if exists usage;
commit;
