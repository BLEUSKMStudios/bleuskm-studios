-- One-row wording change approved by the owner: the Love Me Like This cast
-- instructions. Changes only casting_calls.instructions for that one call,
-- and only if it still has the old wording.
\set ON_ERROR_STOP 1
begin;
update public.casting_calls
   set instructions = 'A recent headshot is required (upload a photo or paste a link). A resume is optional. Share reels and self-tapes as links.'
 where public_slug = 'love-me-like-this'
   and instructions = 'Upload a recent headshot and resume. Reels and self-tapes as links.';
select 'Rows changed: ' || (select count(*) from public.casting_calls where public_slug = 'love-me-like-this'
  and instructions like 'A recent headshot is required%');
commit;
select 'Now: ' || instructions from public.casting_calls where public_slug = 'love-me-like-this';
