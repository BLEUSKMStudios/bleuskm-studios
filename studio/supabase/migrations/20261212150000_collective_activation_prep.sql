-- BLEUSKM Collective: activation preparation (descriptions only).
--
-- Brings the Content Producer's and its playbooks' descriptions in line with
-- 20261212090000 (one separate draft per post, TikTok only when requested),
-- so Agent HQ describes what the agents actually do. Text only: no tools,
-- permissions, limits, models, kinds or on/off switches change, and every
-- agent stays disabled.
--
-- Rollback: supabase/rollback/20261212150000_collective_activation_prep.down.sql

update public.ag_agents
   set role = 'Platform-ready drafts: carousel treatments, Reel scripts and captions, one separate draft per post.',
       responsibilities = 'Turns accepted ideas, concepts and THE ARCHIVE studies into Content drafts: one separate, independently editable draft per requested post, each for one platform, linked to the same campaign. Writes only for the platforms the director names (TikTok only when she asks for it), using only real BLEUSKM footage and photography from the Asset Library or a shot list for what still needs shooting.',
       updated_at = now()
 where key = 'content_producer';

update public.ag_playbooks
   set description = 'Content drafts, one per requested post and platform: carousel treatment or Reel script, caption, hashtags, CTA and media notes that name real assets or a shot list. Exactly the posts and platforms the director asked for.'
 where key = 'content_draft';

update public.ag_playbooks
   set description = 'Turns an accepted THE ARCHIVE study into Instagram posts (a carousel, plus any further posts the director asked for), each its own draft, carrying the study''s source ledger and credits unchanged.'
 where key = 'content_archive_carousel';
