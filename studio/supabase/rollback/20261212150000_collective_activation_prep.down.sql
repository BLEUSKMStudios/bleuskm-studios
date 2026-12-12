-- Restores the C1 wording from 20261211100000_collective.sql.
update public.ag_agents
   set role = 'Platform-ready drafts: carousel treatments, Reel scripts, captions and variants.',
       responsibilities = 'Turns accepted ideas, concepts and studies into Content drafts with per-platform variants, using only real BLEUSKM footage and photography from the Asset Library or a shot list for what still needs shooting.'
 where key = 'content_producer';
update public.ag_playbooks
   set description = 'A Content draft with per-platform variants: carousel treatment, Reel script, caption, hashtags, CTA and media notes that name real assets or a shot list.'
 where key = 'content_draft';
update public.ag_playbooks
   set description = 'Turns an accepted THE ARCHIVE study into a carousel treatment and caption, carrying its source ledger and credits.'
 where key = 'content_archive_carousel';
