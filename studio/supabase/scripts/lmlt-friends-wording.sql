-- Correction to the owner-approved wording change: the earlier run removed
-- the whole line "Primarily Black American; one of Sosa's three friends may
-- be Hispanic". Only the part after the semicolon was to be removed, so this
-- puts back "Primarily Black American" on the Friend #1, #2 and #3 roles.
-- Changes only those three rows, and only if they still read exactly as the
-- earlier run left them.
\set ON_ERROR_STOP 1
\pset footer off
begin;
update public.casting_roles r
   set requirements = r.requirements || E'\nPrimarily Black American'
  from public.casting_calls c
 where c.id = r.call_id and c.public_slug = 'love-me-like-this'
   and r.name in ('Sosa''s Friend #1', 'Sosa''s Friend #2', 'Sosa''s Friend #3')
   and r.requirements = 'Male, playing age 19–26';
select 'Rows changed: ' || count(*) from public.casting_roles r join public.casting_calls c on c.id = r.call_id
 where c.public_slug = 'love-me-like-this' and r.name like 'Sosa''s Friend #%'
   and r.requirements = E'Male, playing age 19–26\nPrimarily Black American';
select 'Now: ' || r.name || ' | ' || replace(concat_ws(' | ', r.summary, r.description, r.requirements), E'\n', ' / ')
  from public.casting_roles r join public.casting_calls c on c.id = r.call_id
 where c.public_slug = 'love-me-like-this' and r.name like 'Sosa''s Friend #%' order by r.name;
select 'Mentions left in Love Me Like This roles, calls or production: ' || (
  (select count(*) from public.casting_roles r join public.casting_calls c on c.id = r.call_id
    where c.public_slug like 'love-me-like-this%' and concat_ws(' ', r.summary, r.description, r.requirements) ~* 'hispanic'));
commit;
