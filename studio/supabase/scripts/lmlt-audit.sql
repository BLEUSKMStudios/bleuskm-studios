-- Read-only audit of the Love Me Like This casting and crew calls.
-- Prints settings only: no applicants' details and no early-access codes.
\pset footer off
\pset format unaligned
\pset fieldsep ' | '
select '== CALLS ==';
select c.public_slug, c.status, c.title,
       to_char(c.opens_at at time zone 'America/Chicago', 'Mon DD YYYY HH12:MI AM') || ' CT' as opens,
       to_char(c.deadline at time zone 'America/Chicago', 'Mon DD YYYY HH12:MI AM') || ' CT' as closes,
       cardinality(c.early_access_codes) as early_access_code_count,
       (select count(*) from public.casting_applications a where a.call_id = c.id) as applications_so_far
from public.casting_calls c where c.public_slug in ('love-me-like-this', 'love-me-like-this-crew') order by 1;
select '== ROLES ==';
select c.public_slug, r.sort, r.name, r.status, coalesce(r.role_type, '-'),
       coalesce(r.age_min::text, '-') || '-' || coalesce(r.age_max::text, '-') as ages,
       coalesce(to_char(r.deadline at time zone 'America/Chicago', 'Mon DD HH12:MI AM'), 'call deadline') as role_deadline,
       length(coalesce(r.summary, '')) as summary_chars, length(coalesce(r.description, '')) as description_chars,
       length(coalesce(r.requirements, '')) as requirements_chars
from public.casting_roles r join public.casting_calls c on c.id = r.call_id
where c.public_slug in ('love-me-like-this', 'love-me-like-this-crew') order by 1, 2, 3;
select '== UPLOAD BUCKET ==';
select id, public, file_size_limit, array_to_string(allowed_mime_types, ', ') from storage.buckets where id = 'casting-materials';
select '== UPLOAD RULES ==';
select policyname, cmd, array_to_string(roles, ',') from pg_policies where schemaname = 'storage' and tablename = 'objects' and (qual like '%casting%' or with_check like '%casting%') order by 1;
select '== PUBLIC FUNCTIONS ==';
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon_can_run
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('casting_public_call', 'casting_apply', 'casting_attach_files') order by 1;
select '== ROLE TEXT (public, as shown in the popup) ==';
select c.public_slug, r.name, coalesce(r.summary, '') as summary, replace(coalesce(r.description, ''), E'\n', ' / ') as character, replace(coalesce(r.requirements, ''), E'\n', ' / ') as seeking
from public.casting_roles r join public.casting_calls c on c.id = r.call_id
where c.public_slug in ('love-me-like-this', 'love-me-like-this-crew') order by 1, r.sort, 2;
select '== CALL TEXT ==';
select public_slug, coalesce(instructions, '') as instructions, coalesce(location, '') as location, coalesce(compensation, '') as compensation
from public.casting_calls where public_slug in ('love-me-like-this', 'love-me-like-this-crew') order by 1;
