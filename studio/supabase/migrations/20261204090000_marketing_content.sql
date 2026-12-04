-- Marketing & Publicity, PR 1B: campaigns, the idea bank, series and content.
--
--  * mkt_campaigns: the seven campaign types. Studio level, or tied to one
--    production (a film's campaign), with dates, budget and status.
--  * mkt_campaign_links: a campaign's related contacts and email campaigns.
--  * mkt_series: recurring content series.
--  * mkt_ideas: the idea bank (manual now; AI-made ideas arrive in PR 1F).
--  * mkt_content: content items and their status, from Idea to Published.
--  * mkt_content_variants: one version per platform (Instagram, TikTok,
--    Echos, newsletter, or a custom platform).
--  * mkt_content_revisions: draft history. A full snapshot is kept whenever
--    the wording changes. Append-only.
--  * mkt_approvals: every submission and decision. Append-only.
--
-- Director approval is enforced here, not in the browser:
--  * Only the owner can approve, reject or ask for a revision, and only
--    content that was submitted for review.
--  * An approval is tied to a SHA-256 fingerprint of the exact title and every
--    platform version. Any later edit sends the item to Needs Revision and
--    clears the approval automatically.
--  * Published needs proof: a public https link, and only from Ready to
--    Publish with the approved wording. Published content is locked.
--
-- Additive only: no existing table, column, row, policy or function changes.
-- Section: Marketing (Studio level, or per production for a film's items).
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Campaigns
-- ---------------------------------------------------------------------------
create table public.mkt_campaigns (
  id            uuid primary key default gen_random_uuid(),
  production_id uuid references public.productions (id) on delete cascade,
  type          text not null check (type in ('studio_brand', 'evergreen_editorial', 'original_film', 'commercial_acquisition',
                                                'partnership', 'press_publicity', 'community_engagement')),
  name          text not null check (length(btrim(name)) between 1 and 200),
  objective     text check (length(objective) <= 2000),
  audience      text check (length(audience) <= 2000),
  category      text check (category in ('studio_branding', 'evergreen_editorial', 'community_engagement', 'film_promotion',
                                         'commercial_services', 'partnership', 'publicity', 'other')),
  start_date    date,
  end_date      date,
  budget_usd    numeric(10, 2) check (budget_usd between 0 and 10000000),
  status        text not null default 'planning' check (status in ('planning', 'active', 'paused', 'completed', 'cancelled')),
  notes         text check (length(notes) <= 10000),
  source        text check (length(source) <= 100),
  source_id     text check (length(source_id) <= 100),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint mkt_campaigns_dates check (end_date is null or start_date is null or end_date >= start_date)
);
create index mkt_campaigns_status_idx on public.mkt_campaigns (status, start_date);
select private.setup_module_table('public.mkt_campaigns', 'marketing');

create table public.mkt_campaign_links (
  id                uuid primary key default gen_random_uuid(),
  production_id     uuid references public.productions (id) on delete cascade,
  campaign_id       uuid not null references public.mkt_campaigns (id) on delete cascade,
  contact_id        uuid references public.contacts (id) on delete cascade,
  email_campaign_id uuid references public.campaigns (id) on delete cascade,
  note              text check (length(note) <= 500),
  source            text check (length(source) <= 100),
  source_id         text check (length(source_id) <= 100),
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint mkt_campaign_links_one check (num_nonnulls(contact_id, email_campaign_id) = 1)
);
create unique index mkt_campaign_links_contact on public.mkt_campaign_links (campaign_id, contact_id) where contact_id is not null;
create unique index mkt_campaign_links_email on public.mkt_campaign_links (campaign_id, email_campaign_id) where email_campaign_id is not null;
select private.setup_module_table('public.mkt_campaign_links', 'marketing');

-- A link always sits at its campaign's level (Studio or that production).
create function private.mkt_campaign_link_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select production_id into new.production_id from public.mkt_campaigns where id = new.campaign_id;
  return new;
end;
$$;
create trigger mkt_campaign_links_scope before insert or update on public.mkt_campaign_links
  for each row execute function private.mkt_campaign_link_scope();

-- ---------------------------------------------------------------------------
-- Series and the idea bank (Studio level)
-- ---------------------------------------------------------------------------
create table public.mkt_series (
  id             uuid primary key default gen_random_uuid(),
  production_id  uuid references public.productions (id) on delete cascade check (production_id is null),
  name           text not null check (length(btrim(name)) between 1 and 200),
  pillar_id      uuid references public.mkt_pillars (id) on delete set null,
  description    text check (length(description) <= 5000),
  cadence        text check (length(cadence) <= 100),
  platforms      text[] not null default '{}' check (platforms <@ array['instagram', 'tiktok', 'echos', 'newsletter', 'custom']),
  template_notes text check (length(template_notes) <= 10000),
  active         boolean not null default true,
  source         text check (length(source) <= 100),
  source_id      text check (length(source_id) <= 100),
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index mkt_series_name_key on public.mkt_series (lower(btrim(name)));
select private.setup_module_table('public.mkt_series', 'marketing');

create table public.mkt_ideas (
  id            uuid primary key default gen_random_uuid(),
  production_id uuid references public.productions (id) on delete cascade check (production_id is null),
  title         text not null check (length(btrim(title)) between 1 and 200),
  hook          text check (length(hook) <= 500),
  description   text check (length(description) <= 5000),
  pillar_id     uuid references public.mkt_pillars (id) on delete set null,
  category      text check (category in ('studio_branding', 'evergreen_editorial', 'community_engagement', 'film_promotion',
                                         'commercial_services', 'partnership', 'publicity', 'other')),
  track         text not null default 'evergreen' check (track in ('evergreen', 'film', 'commercial')),
  tags          text[] not null default '{}' check (cardinality(tags) <= 20),
  platforms     text[] not null default '{}' check (platforms <@ array['instagram', 'tiktok', 'echos', 'newsletter', 'custom']),
  formats       text check (length(formats) <= 300),
  visual_direction text check (length(visual_direction) <= 2000),
  origin        text not null default 'manual' check (origin in ('manual', 'ai')),
  status        text not null default 'new' check (status in ('new', 'saved', 'in_series', 'used', 'archived')),
  series_id     uuid references public.mkt_series (id) on delete set null,
  campaign_id   uuid references public.mkt_campaigns (id) on delete set null,
  source        text check (length(source) <= 100),
  source_id     text check (length(source_id) <= 100),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index mkt_ideas_status_idx on public.mkt_ideas (status, created_at desc);
select private.setup_module_table('public.mkt_ideas', 'marketing');

-- The first idea, from the director (Dec 4, 2026): a future evergreen post,
-- no publication date.
insert into public.mkt_ideas (title, description, category, track, tags, platforms, formats, visual_direction, status, source, source_id)
select 'THE MIND BEHIND BLEUSKM',
  'An editorial scrapbook-style founder introduction carousel featuring Zaria Lashae, her creative background, the origins of BLEUSKM Studios, BTS from The Final Hand, photography, and the creative community we''re building.',
  'studio_branding', 'evergreen', array['founder', 'future evergreen'], array['instagram', 'tiktok'],
  'Instagram carousel and TikTok photo mode',
  'Black, oxblood, muted gold, archival imagery, film grain, and editorial typography.',
  'saved', 'seed', 'idea:mind-behind-bleuskm'
where not exists (select 1 from public.mkt_ideas where source = 'seed' and source_id = 'idea:mind-behind-bleuskm');

-- ---------------------------------------------------------------------------
-- Content items
-- ---------------------------------------------------------------------------
create table public.mkt_content (
  id               uuid primary key default gen_random_uuid(),
  production_id    uuid references public.productions (id) on delete cascade,
  title            text not null check (length(btrim(title)) between 1 and 200),
  category         text not null default 'evergreen_editorial'
                   check (category in ('studio_branding', 'evergreen_editorial', 'community_engagement', 'film_promotion',
                                       'commercial_services', 'partnership', 'publicity', 'other')),
  custom_category  text check (length(custom_category) <= 80),
  pillar_id        uuid references public.mkt_pillars (id) on delete set null,
  series_id        uuid references public.mkt_series (id) on delete set null,
  campaign_id      uuid references public.mkt_campaigns (id) on delete set null,
  idea_id          uuid references public.mkt_ideas (id) on delete set null,
  status           text not null default 'draft'
                   check (status in ('idea', 'draft', 'in_review', 'approved', 'ready_to_publish', 'published',
                                     'archived', 'rejected', 'needs_revision', 'cancelled')),
  planned_at       timestamptz,
  deadline         date,
  notes            text check (length(notes) <= 10000),
  review_note      text check (length(review_note) <= 2000),
  submitted_at     timestamptz,
  submitted_hash   text check (submitted_hash ~ '^[0-9a-f]{64}$'),
  approved_by      uuid references public.profiles (id) on delete set null,
  approved_at      timestamptz,
  approved_hash    text check (approved_hash ~ '^[0-9a-f]{64}$'),
  published_at     timestamptz,
  published_url    text check (length(published_url) <= 1000 and published_url ~* '^https://[^\s]+$'),
  source           text check (length(source) <= 100),
  source_id        text check (length(source_id) <= 100),
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index mkt_content_status_idx on public.mkt_content (status, planned_at);
create index mkt_content_campaign_idx on public.mkt_content (campaign_id);
select private.setup_module_table('public.mkt_content', 'marketing');

create table public.mkt_content_variants (
  id               uuid primary key default gen_random_uuid(),
  production_id    uuid references public.productions (id) on delete cascade,
  content_id       uuid not null references public.mkt_content (id) on delete cascade,
  platform         text not null check (platform in ('instagram', 'tiktok', 'echos', 'newsletter', 'custom')),
  custom_platform  text check (length(btrim(custom_platform)) between 1 and 80),
  format           text check (format in ('post', 'carousel', 'reel', 'story', 'video', 'article', 'email', 'other')),
  caption          text check (length(caption) <= 5000),
  script           text check (length(script) <= 20000),
  hashtags         text check (length(hashtags) <= 2000),
  cta              text check (length(cta) <= 500),
  carousel_outline text check (length(carousel_outline) <= 10000),
  media_notes      text check (length(media_notes) <= 5000),
  source           text check (length(source) <= 100),
  source_id        text check (length(source_id) <= 100),
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint mkt_content_variants_custom check ((platform = 'custom') = (custom_platform is not null))
);
create unique index mkt_content_variants_platform on public.mkt_content_variants
  (content_id, platform, lower(coalesce(custom_platform, '')));
select private.setup_module_table('public.mkt_content_variants', 'marketing');

-- Draft history and the approval log: written only by the triggers below.
create table public.mkt_content_revisions (
  id            uuid primary key default gen_random_uuid(),
  production_id uuid,                          -- no foreign key: history is never rewritten
  content_id    uuid not null,                 -- no foreign key: history outlives a deleted draft
  fingerprint   text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  status        text not null,
  snapshot      jsonb not null,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default clock_timestamp()
);
create index mkt_content_revisions_content on public.mkt_content_revisions (content_id, created_at desc);

create table public.mkt_approvals (
  id            uuid primary key default gen_random_uuid(),
  production_id uuid,                          -- no foreign key: history is never rewritten
  subject_table text not null check (subject_table in ('mkt_content')),
  subject_id    uuid not null,                 -- no foreign key: the log outlives what it describes
  subject_title text not null,
  decision      text not null check (decision in ('submitted', 'withdrawn', 'approved', 'rejected', 'needs_revision',
                                                  'changed_after_approval', 'ready_to_publish', 'published')),
  fingerprint   text check (fingerprint ~ '^[0-9a-f]{64}$'),
  note          text check (length(note) <= 2000),
  decided_by    uuid references public.profiles (id) on delete set null,
  decided_at    timestamptz not null default clock_timestamp()
);
create index mkt_approvals_subject on public.mkt_approvals (subject_table, subject_id, decided_at desc);

-- ---------------------------------------------------------------------------
-- The fingerprint: the exact title and every platform version, in a fixed
-- order. Runs as the table owner so it always sees every version.
-- ---------------------------------------------------------------------------
create function private.mkt_content_hash(p_id uuid, p_title text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(sha256(convert_to(concat_ws(chr(30), p_title, coalesce((
    select string_agg(concat_ws(chr(31), v.platform, coalesce(v.custom_platform, ''), coalesce(v.format, ''),
             coalesce(v.caption, ''), coalesce(v.script, ''), coalesce(v.hashtags, ''), coalesce(v.cta, ''),
             coalesce(v.carousel_outline, ''), coalesce(v.media_notes, '')),
           chr(30) order by v.platform, lower(coalesce(v.custom_platform, '')))
    from public.mkt_content_variants v where v.content_id = p_id), '')), 'UTF8')), 'hex');
$$;
revoke all on function private.mkt_content_hash(uuid, text) from public;

-- ---------------------------------------------------------------------------
-- Status rules and approval
-- ---------------------------------------------------------------------------
create function private.mkt_content_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server boolean := coalesce(nullif(current_setting('role', true), ''), 'none') not in ('authenticated', 'anon');
  v_owner boolean := private.is_owner() or v_server;
  v_hash text;
  v_from text;
  v_to text;
begin
  if tg_op = 'DELETE' then
    -- (a production being deleted removes its items through the cascade)
    if old.status in ('approved', 'ready_to_publish', 'published') and not v_server and pg_trigger_depth() < 2 then
      raise exception 'Approved or published content can''t be deleted (archive it instead)' using errcode = 'check_violation';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if not v_server then
      if new.status not in ('idea', 'draft') then new.status := 'draft'; end if;
      new.submitted_at := null; new.submitted_hash := null; new.review_note := null;
      new.approved_by := null; new.approved_at := null; new.approved_hash := null;
      new.published_at := null; new.published_url := null;
    end if;
    return new;
  end if;

  v_from := old.status;
  v_to := new.status;
  v_hash := private.mkt_content_hash(new.id, new.title);

  -- Approval and publication facts are set only by the steps below.
  if not v_server and (new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at
      or new.approved_hash is distinct from old.approved_hash or new.submitted_hash is distinct from old.submitted_hash
      or new.submitted_at is distinct from old.submitted_at)
  then
    raise exception 'Approval is recorded only by approving' using errcode = 'insufficient_privilege';
  end if;

  if v_from = 'published' then
    if v_to not in ('published', 'archived') or v_hash is distinct from old.approved_hash
       or new.published_url is distinct from old.published_url or new.published_at is distinct from old.published_at then
      raise exception 'Published content is locked; archive it, or duplicate it to make a new version' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if v_from = 'archived' and v_to = 'archived' and v_hash is distinct from private.mkt_content_hash(old.id, old.title) then
    raise exception 'Bring archived content back to draft before editing it' using errcode = 'check_violation';
  end if;

  if v_to is distinct from v_from then
    -- Allowed moves. The owner's decisions are checked separately below.
    if not (
         (v_from = 'idea'             and v_to in ('draft', 'archived', 'cancelled'))
      or (v_from = 'draft'            and v_to in ('idea', 'in_review', 'archived', 'cancelled'))
      or (v_from = 'in_review'        and v_to in ('draft', 'approved', 'rejected', 'needs_revision', 'cancelled'))
      or (v_from = 'approved'         and v_to in ('ready_to_publish', 'draft', 'archived', 'cancelled'))
      or (v_from = 'ready_to_publish' and v_to in ('approved', 'published', 'draft', 'archived', 'cancelled'))
      or (v_from = 'needs_revision'   and v_to in ('draft', 'in_review', 'archived', 'cancelled'))
      or (v_from = 'rejected'         and v_to in ('draft', 'archived'))
      or (v_from in ('archived', 'cancelled') and v_to = 'draft')
    ) then
      raise exception 'Content can''t move from % to %', replace(v_from, '_', ' '), replace(v_to, '_', ' ') using errcode = 'check_violation';
    end if;

    if v_to in ('approved', 'rejected', 'needs_revision') and v_from = 'in_review' then
      if not v_owner then
        raise exception 'Only the owner can approve content or send it back' using errcode = 'insufficient_privilege';
      end if;
      if v_to = 'approved' then
        if v_hash is distinct from old.submitted_hash then
          raise exception 'The wording changed after it was submitted; submit it again' using errcode = 'check_violation';
        end if;
        new.approved_by := coalesce(auth.uid(), new.approved_by);
        new.approved_at := now();
        new.approved_hash := v_hash;
        new.review_note := null;
      end if;
    end if;

    if v_to = 'in_review' then
      if not exists (select 1 from public.mkt_content_variants where content_id = new.id) then
        raise exception 'Add at least one platform version before submitting' using errcode = 'check_violation';
      end if;
      new.submitted_at := now();
      new.submitted_hash := v_hash;
      new.review_note := null;
    end if;

    if v_to = 'ready_to_publish' and (old.approved_hash is null or v_hash is distinct from old.approved_hash) then
      raise exception 'Only the approved wording can be made ready to publish' using errcode = 'check_violation';
    end if;

    if v_to = 'published' then
      if v_hash is distinct from old.approved_hash then
        raise exception 'Only the approved wording can be published' using errcode = 'check_violation';
      end if;
      if new.published_url is null then
        raise exception 'Record the public link to the post to mark it published' using errcode = 'check_violation';
      end if;
      new.published_at := coalesce(new.published_at, now());
      if new.published_at > now() + interval '1 hour' then
        raise exception 'The publish date can''t be in the future' using errcode = 'check_violation';
      end if;
    elsif new.published_url is distinct from old.published_url or new.published_at is distinct from old.published_at then
      if not v_server then
        raise exception 'The public link is recorded only when marking it published' using errcode = 'check_violation';
      end if;
    end if;

    if v_to in ('draft', 'idea', 'needs_revision', 'rejected', 'cancelled', 'archived') then
      new.approved_by := null; new.approved_at := null; new.approved_hash := null;
      if v_to <> 'needs_revision' and v_to <> 'rejected' then new.review_note := null; end if;
      if v_to in ('draft', 'idea') then new.submitted_at := null; new.submitted_hash := null; end if;
    end if;
  elsif new.published_url is distinct from old.published_url or new.published_at is distinct from old.published_at then
    if not v_server then
      raise exception 'The public link is recorded only when marking it published' using errcode = 'check_violation';
    end if;
  end if;

  -- Any change to the wording after submission or approval sends it back.
  if new.status in ('in_review') and v_hash is distinct from new.submitted_hash
     or new.status in ('approved', 'ready_to_publish') and v_hash is distinct from new.approved_hash then
    new.status := 'needs_revision';
    new.review_note := 'Changed after it was ' || case when v_from = 'in_review' then 'submitted' else 'approved' end || '. Submit it again for approval.';
    new.approved_by := null; new.approved_at := null; new.approved_hash := null;
  end if;
  return new;
end;
$$;
create trigger mkt_content_guard before insert or update on public.mkt_content
  for each row execute function private.mkt_content_guard();
create trigger mkt_content_guard_delete before delete on public.mkt_content
  for each row execute function private.mkt_content_guard();

-- After a save: keep the draft history and log every decision.
create function private.mkt_content_after()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := private.mkt_content_hash(new.id, new.title);
  v_last text;
  v_decision text;
begin
  select fingerprint into v_last from public.mkt_content_revisions
    where content_id = new.id order by created_at desc, id desc limit 1;
  if v_last is distinct from v_hash then
    insert into public.mkt_content_revisions (production_id, content_id, fingerprint, status, snapshot, created_by)
    values (new.production_id, new.id, v_hash, new.status,
      (to_jsonb(new) - 'source' - 'source_id') || jsonb_build_object('variants', coalesce((
        select jsonb_agg(to_jsonb(v) - 'source' - 'source_id' - 'production_id' order by v.platform, v.custom_platform)
        from public.mkt_content_variants v where v.content_id = new.id), '[]'::jsonb)),
      auth.uid());
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    v_decision := case
      when new.status = 'in_review' then 'submitted'
      when new.status = 'needs_revision' and old.status <> 'in_review' then 'changed_after_approval'
      when new.status in ('draft', 'idea') and old.status in ('in_review', 'approved', 'ready_to_publish') then 'withdrawn'
      when new.status in ('approved', 'rejected', 'needs_revision', 'ready_to_publish', 'published') then new.status
      else null end;
    if new.status = 'approved' and old.status = 'ready_to_publish' then v_decision := null; end if;
    if v_decision is not null then
      insert into public.mkt_approvals (production_id, subject_table, subject_id, subject_title, decision, fingerprint, note, decided_by)
      values (new.production_id, 'mkt_content', new.id, new.title, v_decision,
              case when v_decision in ('approved', 'ready_to_publish', 'published') then new.approved_hash else v_hash end,
              new.review_note, auth.uid());
      if v_decision in ('submitted', 'approved', 'rejected', 'needs_revision', 'changed_after_approval', 'published') then
        perform private.log_activity('marketing', new.production_id, null, 'content.' || v_decision,
          case v_decision
            when 'submitted' then 'Content submitted for approval: '
            when 'approved' then 'Content approved: '
            when 'rejected' then 'Content rejected: '
            when 'needs_revision' then 'Revision requested: '
            when 'changed_after_approval' then 'Content changed after approval: '
            else 'Content published: ' end || new.title,
          'mkt_content', new.id, '{}'::jsonb);
      end if;
    end if;
  end if;
  return null;
end;
$$;
create trigger mkt_content_after after insert or update on public.mkt_content
  for each row execute function private.mkt_content_after();

-- Platform versions sit at their content item's level, are locked once it is
-- published, and every change re-checks the item (fingerprint and history).
create function private.mkt_variant_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_production uuid;
  v_id uuid := case when tg_op = 'DELETE' then old.content_id else new.content_id end;
begin
  select status, production_id into v_status, v_production from public.mkt_content where id = v_id;
  if v_status = 'published' then
    raise exception 'Published content is locked; duplicate it to make a new version' using errcode = 'check_violation';
  end if;
  if v_status = 'archived' then
    raise exception 'Bring archived content back to draft before editing it' using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and new.content_id is distinct from old.content_id then
    raise exception 'A platform version can''t move to another content item' using errcode = 'check_violation';
  end if;
  new.production_id := v_production;
  new.custom_platform := nullif(btrim(new.custom_platform), '');
  return new;
end;
$$;
create trigger mkt_variant_guard before insert or update on public.mkt_content_variants
  for each row execute function private.mkt_variant_guard();
create trigger mkt_variant_guard_delete before delete on public.mkt_content_variants
  for each row execute function private.mkt_variant_guard();

create function private.mkt_variant_after()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Touching the item runs its guard: an edit after submission or approval
  -- sends it back to Needs Revision, and the draft history gets a snapshot.
  update public.mkt_content set updated_at = now()
   where id = case when tg_op = 'DELETE' then old.content_id else new.content_id end;
  return null;
end;
$$;
create trigger mkt_variant_after after insert or update or delete on public.mkt_content_variants
  for each row execute function private.mkt_variant_after();

-- A content item's production follows its campaign when it has one.
create function private.mkt_content_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign_production uuid;
begin
  if new.campaign_id is not null then
    select production_id into v_campaign_production from public.mkt_campaigns where id = new.campaign_id;
    if v_campaign_production is not null then new.production_id := v_campaign_production; end if;
  end if;
  if new.category <> 'other' then new.custom_category := null; end if;
  return new;
end;
$$;
create trigger mkt_content_a_scope before insert or update on public.mkt_content
  for each row execute function private.mkt_content_scope();

-- Moving content to another production carries its platform versions along.
create function private.mkt_content_carry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.production_id is distinct from old.production_id then
    update public.mkt_content_variants set production_id = new.production_id where content_id = new.id;
  end if;
  return null;
end;
$$;
create trigger mkt_content_carry after update on public.mkt_content
  for each row execute function private.mkt_content_carry();

-- ---------------------------------------------------------------------------
-- History and the approval log: readable with Marketing access, written only
-- by the triggers, never changed or deleted.
-- ---------------------------------------------------------------------------
create function private.mkt_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'This history can''t be changed or deleted' using errcode = 'insufficient_privilege';
end;
$$;
create trigger mkt_content_revisions_append_only before update or delete on public.mkt_content_revisions
  for each row execute function private.mkt_append_only();
create trigger mkt_approvals_append_only before update or delete on public.mkt_approvals
  for each row execute function private.mkt_append_only();
create trigger audit_mkt_approvals after insert on public.mkt_approvals
  for each row execute function private.write_audit();

alter table public.mkt_content_revisions enable row level security;
alter table public.mkt_approvals enable row level security;
revoke all on public.mkt_content_revisions, public.mkt_approvals from anon, authenticated;
grant select on public.mkt_content_revisions, public.mkt_approvals to authenticated;
create policy section_select on public.mkt_content_revisions for select to authenticated
  using (private.has_access(production_id, 'marketing', 'view'));
create policy section_select on public.mkt_approvals for select to authenticated
  using (private.has_access(production_id, 'marketing', 'view'));
