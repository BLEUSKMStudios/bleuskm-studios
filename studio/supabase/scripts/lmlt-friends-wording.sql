-- Owner-approved wording change: remove the sentence "one of Sosa's three
-- friends may be Hispanic" from the Love Me Like This role breakdowns
-- (Sosa's Friend #1, #2 and #3). Nothing else in the roles changes: names,
-- ages, status and the rest of each text stay as they are. The website and
-- Studio OS both read these same rows.
\set ON_ERROR_STOP 1
\pset footer off
begin;
create temp table t_before on commit drop as
select r.id, r.name, r.summary, r.description, r.requirements, r.age_min, r.age_max, r.status
from public.casting_roles r join public.casting_calls c on c.id = r.call_id
where c.public_slug = 'love-me-like-this';

update public.casting_roles r
   set summary      = btrim(regexp_replace(r.summary,      '\s*[^.!?\n]*one of sosa.?s three friends may be hispanic[^.!?\n]*[.!?]?', '', 'gi')),
       description  = btrim(regexp_replace(r.description,  '\s*[^.!?\n]*one of sosa.?s three friends may be hispanic[^.!?\n]*[.!?]?', '', 'gi')),
       requirements = btrim(regexp_replace(r.requirements, '\s*[^.!?\n]*one of sosa.?s three friends may be hispanic[^.!?\n]*[.!?]?', '', 'gi'))
  from public.casting_calls c
 where c.id = r.call_id and c.public_slug = 'love-me-like-this'
   and concat_ws(' ', r.summary, r.description, r.requirements) ~* 'one of sosa.?s three friends may be hispanic';

select 'Rows changed: ' || count(*) from public.casting_roles r join t_before b on b.id = r.id
 where row(r.summary, r.description, r.requirements) is distinct from row(b.summary, b.description, b.requirements);
select 'Changed role: ' || r.name || E'\n  before: ' || concat_ws(' | ', b.summary, b.description, b.requirements)
    || E'\n  after:  ' || concat_ws(' | ', r.summary, r.description, r.requirements)
  from public.casting_roles r join t_before b on b.id = r.id
 where row(r.summary, r.description, r.requirements) is distinct from row(b.summary, b.description, b.requirements)
 order by r.name;
select 'Other fields unchanged (names, ages, status): ' || bool_and(r.name = b.name and r.age_min is not distinct from b.age_min
    and r.age_max is not distinct from b.age_max and r.status = b.status)
  from public.casting_roles r join t_before b on b.id = r.id;
select 'Mentions left in Love Me Like This roles, calls or production: ' || (
  (select count(*) from public.casting_roles r join public.casting_calls c on c.id = r.call_id
    where c.public_slug like 'love-me-like-this%' and concat_ws(' ', r.summary, r.description, r.requirements) ~* 'hispanic')
  + (select count(*) from public.casting_calls c where c.public_slug like 'love-me-like-this%' and to_jsonb(c)::text ~* 'hispanic')
  + (select count(*) from public.productions p where p.id in (select production_id from public.casting_calls where public_slug like 'love-me-like-this%')
     and to_jsonb(p)::text ~* 'hispanic'));
select 'Still mentions it: ' || r.name || ': ' || concat_ws(' | ', r.summary, r.description, r.requirements)
  from public.casting_roles r join public.casting_calls c on c.id = r.call_id
 where c.public_slug like 'love-me-like-this%' and concat_ws(' ', r.summary, r.description, r.requirements) ~* 'hispanic';
commit;
