-- ---------------------------------------------------------------------------
-- Brand Intelligence: Creative References (director's request, Dec 4, 2026)
--
-- Adds a new Brand Intelligence version through the existing versioning
-- trigger: every other field is copied from the current version, and the
-- empty Creative References field gets the director's text. Version 1 stays
-- exactly as it is (the trigger only marks it not current).
--
-- Data only and additive: no table, column, policy or function changes. Runs
-- once: it does nothing if this text is already saved, or if someone has
-- since filled in Creative References themselves.
-- ---------------------------------------------------------------------------
insert into public.mkt_brand_versions
  (identity, voice, visual_identity, services, audiences, creative_references, prohibited, instructions, change_note, created_by)
select
  v.identity, v.voice, v.visual_identity, v.services, v.audiences,
  'Boots Riley, Jordan Peele, Ryan Coogler, Donald Glover, and Vince Staples. Afro-surrealism, Black folklore, psychological realism, retro eclecticism, experimental cinema, luxury fashion editorials, analog film photography, and Black cultural storytelling. Visual influences include atmospheric lighting, rich reds, amber, deep greens, vintage textures, film grain, and surreal imagery grounded in everyday life.'
  || E'\n\n'
  || 'These references should guide BLEUSKM''s storytelling, aesthetics, and creative direction without directly imitating another artist''s work.',
  v.prohibited, v.instructions,
  'Creative references added at the director''s request (Dec 4, 2026). Everything else carried over unchanged.',
  -- Credited to the studio owner, whose request this is.
  coalesce((select p.id from public.profiles p where p.is_owner and p.status = 'active' order by p.created_at limit 1), v.created_by)
from public.mkt_brand_versions v
where v.is_current
  and nullif(btrim(coalesce(v.creative_references, '')), '') is null
  and not exists (select 1 from public.mkt_brand_versions x where x.creative_references like 'Boots Riley, Jordan Peele, Ryan Coogler%');
