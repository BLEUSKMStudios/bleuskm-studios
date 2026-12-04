-- Marketing & Publicity, PR 1A: the foundation.
--
--  * Three permission sections, granted like every other section in User
--    Access (never by department):
--      marketing     Marketing: HQ, Brand Intelligence, Creative Lab, content,
--                    campaigns, assets, publishing, social analytics.
--                    Studio level and per production.
--      business_dev  Business Development: opportunities, leads, proposals,
--                    deals, revenue. Studio level only, so client and money
--                    records never open through a production grant.
--      publicity     Publicity: press, coverage, EPKs. Studio level and per
--                    production.
--    Nobody holds them yet, so only the owner sees the new area.
--  * mkt_settings: one row of owner-controlled limits and targets (posting
--    target, idea-bank threshold, AI spending cap and model routing, research
--    limits). Stored now; the AI and research features that obey them come in
--    later PRs, and they refuse to run past these limits.
--  * mkt_brand_versions: Brand Intelligence, versioned. A save always adds a
--    new version; earlier versions can't be changed or deleted.
--  * mkt_pillars: editable content pillars, seeded with the four provisional
--    names from the brief.
--
-- Additive only: no existing table, column, row, policy or function changes.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Sections
-- ---------------------------------------------------------------------------
insert into public.sections
  (key, label, in_main_menu, grantable, applies_to_studio, applies_to_production, sort) values
  ('marketing',    'Marketing',            true, true, true, true,  86),
  ('business_dev', 'Business Development', true, true, true, false, 87),
  ('publicity',    'Publicity',            true, true, true, true,  88)
on conflict (key) do nothing;

-- Existing productions get the two production-level sections switched on
-- (new productions get them from private.init_production automatically).
insert into public.production_sections (production_id, section_key)
select p.id, s.key
from public.productions p
cross join (values ('marketing'), ('publicity')) s(key)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Settings: one row, the owner changes it, the department reads it
-- ---------------------------------------------------------------------------
create table public.mkt_settings (
  id                         boolean primary key default true check (id),
  posting_target_min         smallint not null default 2 check (posting_target_min between 0 and 50),
  posting_target_max         smallint not null default 3 check (posting_target_max between 0 and 50),
  idea_bank_threshold        smallint not null default 10 check (idea_bank_threshold between 0 and 500),
  -- AI: a monthly cap in US dollars, and which model does what. Routine work
  -- uses the cost-efficient model; complex strategy, high-value pitches,
  -- proposals and deep research use the complex model; scoring and dedupe the
  -- utility model.
  ai_monthly_cap_usd         numeric(8, 2) not null default 30 check (ai_monthly_cap_usd between 0 and 10000),
  ai_model_routine           text not null default 'claude-sonnet-5-5' check (ai_model_routine ~ '^claude-[a-z0-9-]{1,60}$'),
  ai_model_complex           text not null default 'claude-opus-5-5'   check (ai_model_complex ~ '^claude-[a-z0-9-]{1,60}$'),
  ai_model_utility           text not null default 'claude-haiku-5-5'  check (ai_model_utility ~ '^claude-[a-z0-9-]{1,60}$'),
  -- Research limits, so scheduled research can never eat the AI budget.
  research_scheduled         boolean not null default false,
  research_max_runs_per_day  smallint not null default 2 check (research_max_runs_per_day between 0 and 24),
  research_max_searches_per_run   smallint not null default 15 check (research_max_searches_per_run between 0 and 100),
  research_max_searches_per_month integer  not null default 300 check (research_max_searches_per_month between 0 and 10000),
  research_max_usd_per_run   numeric(8, 2) not null default 1.00 check (research_max_usd_per_run between 0 and 100),
  research_max_usd_per_month numeric(8, 2) not null default 10.00 check (research_max_usd_per_month between 0 and 10000),
  -- Opportunity Radar priorities: preferred markets (not restrictions) and
  -- whether exceptional remote or travel-funded work nationwide is included.
  priority_markets           text[] not null default array['Dallas–Fort Worth, TX', 'Los Angeles, CA', 'Atlanta, GA', 'New York City, NY']
                             check (cardinality(priority_markets) <= 20),
  include_nationwide_travel  boolean not null default true,
  updated_by                 uuid references public.profiles (id) on delete set null,
  updated_at                 timestamptz not null default now(),
  constraint mkt_settings_target check (posting_target_min <= posting_target_max),
  constraint mkt_settings_research_budget check (research_max_usd_per_month <= ai_monthly_cap_usd),
  constraint mkt_settings_run_budget check (research_max_usd_per_run <= research_max_usd_per_month),
  constraint mkt_settings_run_searches check (research_max_searches_per_run <= research_max_searches_per_month)
);
insert into public.mkt_settings (id) values (true) on conflict do nothing;

create function private.mkt_settings_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id := true;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if exists (select 1 from unnest(new.priority_markets) m where length(btrim(m)) not between 1 and 100) then
    raise exception 'Each market needs a name of up to 100 characters' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger mkt_settings_stamp before update on public.mkt_settings
  for each row execute function private.mkt_settings_stamp();
create trigger audit_mkt_settings after insert or update or delete on public.mkt_settings
  for each row execute function private.write_audit();

alter table public.mkt_settings enable row level security;
revoke all on public.mkt_settings from anon, authenticated;
grant select, update on public.mkt_settings to authenticated;
-- Anyone working in the department may read the limits (the features obey
-- them); only the owner may change them.
create policy mkt_settings_select on public.mkt_settings for select to authenticated
  using (private.is_owner()
         or private.has_access(null, 'marketing', 'view')
         or private.has_access(null, 'business_dev', 'view')
         or private.has_access(null, 'publicity', 'view'));
create policy mkt_settings_update on public.mkt_settings for update to authenticated
  using (private.is_owner()) with check (private.is_owner());

-- ---------------------------------------------------------------------------
-- Brand Intelligence: versioned, Studio level
-- ---------------------------------------------------------------------------
create table public.mkt_brand_versions (
  id                uuid primary key default gen_random_uuid(),
  production_id     uuid references public.productions (id) on delete cascade check (production_id is null),
  version           integer not null unique check (version > 0),
  is_current        boolean not null default true,
  identity          text not null check (length(btrim(identity)) between 1 and 5000),
  voice             text check (length(voice) <= 5000),
  visual_identity   text check (length(visual_identity) <= 5000),
  services          text check (length(services) <= 5000),
  audiences         text check (length(audiences) <= 5000),
  creative_references text check (length(creative_references) <= 5000),
  prohibited        text check (length(prohibited) <= 5000),
  instructions      text check (length(instructions) <= 10000),
  change_note       text check (length(change_note) <= 500),
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now()
);
create unique index mkt_brand_versions_one_current on public.mkt_brand_versions ((true)) where is_current;

-- A new version gets the next number and becomes the current one. Runs as
-- the table owner, because staff can't update earlier versions themselves.
create function private.mkt_brand_version_before()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('mkt_brand_versions'));
  new.version := coalesce((select max(version) from public.mkt_brand_versions), 0) + 1;
  new.is_current := true;
  new.created_at := now();
  if auth.uid() is not null then new.created_by := auth.uid(); end if;
  update public.mkt_brand_versions set is_current = false where is_current;
  return new;
end;
$$;
create trigger mkt_brand_version_before before insert on public.mkt_brand_versions
  for each row execute function private.mkt_brand_version_before();

-- Earlier versions are history: only the current-flag may move, and only
-- through the trigger above. Nothing is ever deleted.
create function private.mkt_brand_version_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Brand Intelligence versions are kept forever' using errcode = 'insufficient_privilege';
  end if;
  if (to_jsonb(new) - 'is_current') is distinct from (to_jsonb(old) - 'is_current') then
    raise exception 'A saved Brand Intelligence version can''t be changed; save a new version instead' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger mkt_brand_version_guard before update or delete on public.mkt_brand_versions
  for each row execute function private.mkt_brand_version_guard();
create trigger audit_mkt_brand_versions after insert or update or delete on public.mkt_brand_versions
  for each row execute function private.write_audit();

alter table public.mkt_brand_versions enable row level security;
revoke all on public.mkt_brand_versions from anon, authenticated;
grant select, insert on public.mkt_brand_versions to authenticated;
create policy section_select on public.mkt_brand_versions for select to authenticated
  using (private.has_access(production_id, 'marketing', 'view'));
create policy section_insert on public.mkt_brand_versions for insert to authenticated
  with check (private.has_access(production_id, 'marketing', 'edit'));

-- The first version: the studio identity from the department brief. Edit it
-- in Brand Intelligence; every edit is a new version.
insert into public.mkt_brand_versions
  (identity, voice, visual_identity, services, audiences, creative_references, prohibited, instructions, change_note)
values (
  'BLEUSKM Studios is an independent Black-centered creative studio working across filmmaking, photography, music videos, creative direction, fashion, and branded visual storytelling. Its creative identity combines Afro-surrealism and psychological realism; Black folklore, cultural history and contemporary storytelling; cinematic experimentation; luxury editorial and fashion aesthetics; and bold, rebellious, unconventional creative expression.',
  'Playful, witty and culturally aware. Intellectual and thought-provoking. Intimate and authentic with the community. Confident, never corporate.',
  'Cinematic, luxury editorial and fashion-forward. Afro-surreal imagery, symbolism and folklore. Black and gold studio identity.',
  'Fashion films, lookbooks and brand campaigns. Music videos. Photography. Creative direction. Commercial and branded video production. Editing and post-production. Original film partnerships. Sponsorships and distribution. Full-service creative production packages.',
  'Artists and musicians; fashion and lifestyle brands; creative and advertising agencies; filmmakers and collaborators; festivals, funders and press; the studio''s own audience and community.',
  null,
  'Generic corporate marketing. Repetitive inspirational quotes. Unrelated viral trends. Anything that dilutes the studio''s identity.',
  'Write as BLEUSKM Studios. Keep the identity above in every draft. Everything AI writes is a draft for the director to review; nothing is published or sent without approval. Never invent facts, numbers, clients, awards or opportunities.',
  'First version, from the Marketing & Publicity brief (Dec 3, 2026).'
);

-- ---------------------------------------------------------------------------
-- Content pillars (editable; the names are provisional)
-- ---------------------------------------------------------------------------
create table public.mkt_pillars (
  id            uuid primary key default gen_random_uuid(),
  production_id uuid references public.productions (id) on delete cascade check (production_id is null),
  name          text not null check (length(btrim(name)) between 1 and 80),
  description   text check (length(description) <= 2000),
  examples      text check (length(examples) <= 2000),
  color         text not null default '#daaf37' check (color ~ '^#[0-9a-f]{6}$'),
  sort          integer not null default 0 check (sort between 0 and 10000),
  active        boolean not null default true,
  source        text check (length(source) <= 100),
  source_id     text check (length(source_id) <= 100),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index mkt_pillars_name_key on public.mkt_pillars (lower(btrim(name)));
select private.setup_module_table('public.mkt_pillars', 'marketing');

insert into public.mkt_pillars (name, description, examples, color, sort, source, source_id) values
  ('BLEUSKM VISIONS', 'Cinematic experiments, fashion editorials, visual moodboards and artistic short-form work.',
   'Fashion editorial stills, moodboard carousels, short cinematic loops.', '#daaf37', 10, 'seed', 'pillar:visions'),
  ('ROOTS & REVERIES', 'Black folklore, cultural history, symbolism and culturally rooted storytelling.',
   'Folklore explainers, symbolism breakdowns, history-inspired visual essays.', '#c46b3f', 20, 'seed', 'pillar:roots'),
  ('FRAMEWORK', 'Original micro-shorts, experimental scenes, cinematic narratives and visual concepts.',
   'Micro-shorts, scene experiments, behind-the-frame concept pieces.', '#7f9ccf', 30, 'seed', 'pillar:framework'),
  ('THE COLLECTIVE', 'Creative community engagement, discussions, audience participation and artist spotlights.',
   'Artist spotlights, prompts and discussions, audience participation posts.', '#8fbf8a', 40, 'seed', 'pillar:collective')
on conflict do nothing;
