-- Marketing & Publicity, PR 1D: the Asset Library.
--
--  * mkt_assets: one record per asset (an image, video, audio file, document
--    or design), with what it is, where it came from, who made it, who owns
--    it and how it may be used. An asset is one of:
--      - a file uploaded to the private marketing-assets bucket,
--      - a Google Drive, Canva or other https link (the file stays there;
--        Studio OS stores the link and the details only), or
--      - a link to an existing production record (a Documents file or a
--        Post-Production deliverable). Nothing is copied: the library points
--        at the original, and the same record can be linked only once.
--  * mkt_asset_versions: every file or link an asset has had. A new version
--    never replaces the old one; it becomes the current one. Append-only.
--  * mkt_asset_credits: creator credits (name, role, optional contact).
--  * mkt_asset_links: an asset attached to a content draft, a campaign or an
--    Idea Bank entry, as Media (it appears in the work) or Reference.
--
-- Provenance is required and is never implied: Portfolio (real, completed
-- work), Behind the scenes, Speculative concept, AI-generated mockup, or
-- Third-party reference. The database keeps them honest:
--  * Third-party references are always Internal only.
--  * Only Portfolio and Behind-the-scenes assets may name a client; a
--    speculative or AI concept may name the brand it was made for ("concept
--    for"), and is always shown as not commissioned.
--  * Media on a content draft, campaign or idea must be cleared (or cleared
--    with restrictions), not expired, and never a third-party reference.
--  * Attachments on content are locked while it's in review, approved, ready
--    to publish, published or archived (the approved post can't change
--    underneath its approval).
--
-- Access: director only for now. Every table allows the owner and nobody
-- else (Row Level Security), whatever Marketing grants exist. The bucket has
-- no policies at all: Studio OS's server checks the database first and then
-- hands out short-lived signed links, as the Documents library does.
--
-- Additive only: no existing table, column, row, policy or function changes.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Private bucket. 50 MB per file is the Supabase Free plan's limit; larger
-- video goes in Google Drive and is added as a Drive link (approved Dec 3).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name) values ('marketing-assets', 'marketing-assets')
on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $q$update storage.buckets set public = false, file_size_limit = 52428800,
      allowed_mime_types = array[
        'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
        'video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v',
        'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4',
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain']
      where id = 'marketing-assets'$q$;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- What kind of link a URL is. Only https links are accepted at all.
create function private.mkt_link_kind(p_url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_url ~* '^https://(drive|docs)\.google\.com/' then 'drive'
    when p_url ~* '^https://((www\.)?canva\.com|canva\.link)/' then 'canva'
    else 'link' end;
$$;

-- ---------------------------------------------------------------------------
-- Assets
-- ---------------------------------------------------------------------------
create table public.mkt_assets (
  id                 uuid primary key default gen_random_uuid(),
  -- The production it belongs to (optional). Kept if the production is
  -- deleted, so the library never loses a file record.
  production_id      uuid references public.productions (id) on delete set null,
  title              text not null check (length(btrim(title)) between 1 and 200),
  description        text check (length(description) <= 5000),
  media_type         text not null check (media_type in ('image', 'video', 'audio', 'document', 'design', 'other')),
  category           text not null default 'other' check (category in (
                       'film_still', 'bts_photo', 'bts_footage', 'campaign_graphic', 'photography', 'key_art',
                       'trailer_clip', 'video', 'logo_brand', 'moodboard', 'document', 'audio', 'other')),
  provenance         text not null check (provenance in ('portfolio', 'bts', 'speculative', 'ai_mockup', 'third_party_reference')),
  service_category   text check (service_category in (
                       'original_film', 'fashion_campaign', 'music_video', 'photography', 'branded_content',
                       'commercial', 'creative_direction', 'editing_post', 'experimental', 'studio_brand', 'other')),
  -- For Portfolio and BTS: the client. For a speculative or AI concept: the
  -- brand or artist it was made for, shown as "concept for, not commissioned".
  client_name        text check (length(btrim(client_name)) between 1 and 200),
  client_contact_id  uuid references public.contacts (id) on delete set null,
  campaign_id        uuid references public.mkt_campaigns (id) on delete set null,
  series_id          uuid references public.mkt_series (id) on delete set null,
  moods              text[] not null default '{}' check (cardinality(moods) <= 20),
  tags               text[] not null default '{}' check (cardinality(tags) <= 30),
  -- Rights and credits
  creator            text check (length(creator) <= 300),
  rights_holder      text check (length(rights_holder) <= 300),
  usage_rights       text not null default 'pending' check (usage_rights in ('internal_only', 'pending', 'restricted', 'cleared')),
  license_terms      text check (length(license_terms) <= 5000),
  restrictions       text check (length(restrictions) <= 5000),
  license_expires    date,
  releases           text not null default 'unknown' check (releases in ('unknown', 'not_needed', 'pending', 'on_file')),
  -- Where the file is
  source_kind        text not null check (source_kind in ('upload', 'drive', 'canva', 'link', 'production_document', 'production_deliverable')),
  linked_document_id    uuid references public.documents (id) on delete set null,
  linked_deliverable_id uuid references public.deliverables (id) on delete set null,
  current_version_id uuid,
  status             text not null default 'active' check (status in ('active', 'archived')),
  archived_at        timestamptz,
  source             text check (length(source) <= 100),
  source_id          text check (length(source_id) <= 100),
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint mkt_assets_reference_internal check (provenance <> 'third_party_reference' or usage_rights = 'internal_only'),
  constraint mkt_assets_archived check ((status = 'archived') = (archived_at is not null)),
  constraint mkt_assets_links check (
    (source_kind = 'production_document' or linked_document_id is null)
    and (source_kind = 'production_deliverable' or linked_deliverable_id is null))
);
create index mkt_assets_list_idx on public.mkt_assets (status, created_at desc);
create index mkt_assets_production_idx on public.mkt_assets (production_id);
create index mkt_assets_campaign_idx on public.mkt_assets (campaign_id);
create index mkt_assets_series_idx on public.mkt_assets (series_id);
create index mkt_assets_moods_idx on public.mkt_assets using gin (moods);
create index mkt_assets_tags_idx on public.mkt_assets using gin (tags);
create unique index mkt_assets_source_key on public.mkt_assets (source, source_id) where source is not null;
-- A production record is linked once (no duplicates).
create unique index mkt_assets_linked_document on public.mkt_assets (linked_document_id) where linked_document_id is not null;
create unique index mkt_assets_linked_deliverable on public.mkt_assets (linked_deliverable_id) where linked_deliverable_id is not null;

create table public.mkt_asset_versions (
  id            uuid primary key default gen_random_uuid(),
  asset_id      uuid not null references public.mkt_assets (id) on delete cascade,
  version       integer not null check (version > 0),
  storage_path  text check (storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{10,16}-[A-Za-z0-9._-]{1,200}$'),
  external_url  text check (length(external_url) <= 1000 and external_url ~ '^https://[^\s]+$'),
  file_name     text check (length(file_name) between 1 and 255),
  mime_type     text check (length(mime_type) <= 150),
  size_bytes    bigint check (size_bytes between 1 and 52428800),
  note          text check (length(note) <= 500),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default clock_timestamp(),
  constraint mkt_asset_versions_one check (num_nonnulls(storage_path, external_url) = 1),
  constraint mkt_asset_versions_file check (storage_path is null or (file_name is not null and mime_type is not null and size_bytes is not null))
);
create unique index mkt_asset_versions_number on public.mkt_asset_versions (asset_id, version);
create unique index mkt_asset_versions_path on public.mkt_asset_versions (storage_path) where storage_path is not null;

alter table public.mkt_assets add constraint mkt_assets_current_version
  foreign key (current_version_id) references public.mkt_asset_versions (id) on delete set null deferrable initially deferred;

create table public.mkt_asset_credits (
  id          uuid primary key default gen_random_uuid(),
  asset_id    uuid not null references public.mkt_assets (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 200),
  role        text not null check (length(btrim(role)) between 1 and 120),
  contact_id  uuid references public.contacts (id) on delete set null,
  sort        integer not null default 0 check (sort between 0 and 10000),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index mkt_asset_credits_asset on public.mkt_asset_credits (asset_id, sort);

create table public.mkt_asset_links (
  id           uuid primary key default gen_random_uuid(),
  asset_id     uuid not null references public.mkt_assets (id) on delete cascade,
  content_id   uuid references public.mkt_content (id) on delete cascade,
  campaign_id  uuid references public.mkt_campaigns (id) on delete cascade,
  idea_id      uuid references public.mkt_ideas (id) on delete cascade,
  role         text not null default 'media' check (role in ('media', 'reference')),
  note         text check (length(note) <= 500),
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint mkt_asset_links_one check (num_nonnulls(content_id, campaign_id, idea_id) = 1)
);
create unique index mkt_asset_links_content on public.mkt_asset_links (content_id, asset_id) where content_id is not null;
create unique index mkt_asset_links_campaign on public.mkt_asset_links (campaign_id, asset_id) where campaign_id is not null;
create unique index mkt_asset_links_idea on public.mkt_asset_links (idea_id, asset_id) where idea_id is not null;
create index mkt_asset_links_asset on public.mkt_asset_links (asset_id);

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------
create function private.mkt_asset_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'archived' then
      raise exception 'Archive the asset before deleting it' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.mkt_asset_links where asset_id = old.id) then
      raise exception 'This asset is attached to content, a campaign or an idea. Remove it there first' using errcode = 'check_violation';
    end if;
    return old;
  end if;

  new.title := regexp_replace(btrim(new.title), '\s+', ' ', 'g');
  new.client_name := nullif(btrim(new.client_name), '');

  if tg_op = 'INSERT' then
    new.status := 'active';
    new.archived_at := null;
    new.current_version_id := null;            -- set only by adding a version
    if new.source_kind = 'production_document' and new.linked_document_id is null
       or new.source_kind = 'production_deliverable' and new.linked_deliverable_id is null then
      raise exception 'Choose the production record to link' using errcode = 'check_violation';
    end if;
  else
    if new.source_kind is distinct from old.source_kind and not (
         new.source_kind in ('upload', 'drive', 'canva', 'link') and old.source_kind in ('upload', 'drive', 'canva', 'link')) then
      raise exception 'An asset''s source can''t change' using errcode = 'check_violation';
    end if;
    if new.linked_document_id is distinct from old.linked_document_id and new.linked_document_id is not null
       or new.linked_deliverable_id is distinct from old.linked_deliverable_id and new.linked_deliverable_id is not null then
      raise exception 'A linked asset can''t be pointed at another record; link that record separately' using errcode = 'check_violation';
    end if;
    if new.current_version_id is distinct from old.current_version_id and new.current_version_id is not null
       and not exists (select 1 from public.mkt_asset_versions where id = new.current_version_id and asset_id = new.id) then
      raise exception 'That version belongs to another asset' using errcode = 'check_violation';
    end if;
    if new.status = 'archived' and old.status <> 'archived' then new.archived_at := now(); end if;
    if new.status = 'active' then new.archived_at := null; end if;
  end if;

  if new.provenance not in ('portfolio', 'bts') and new.client_contact_id is not null then
    raise exception 'Only portfolio and behind-the-scenes work can name a client. For a concept, name the brand it was made for instead' using errcode = 'check_violation';
  end if;
  if new.provenance = 'third_party_reference' then
    new.usage_rights := 'internal_only';
  end if;

  if tg_op = 'UPDATE' and (new.usage_rights in ('internal_only', 'pending') or new.provenance = 'third_party_reference'
       or (new.license_expires is not null and new.license_expires < current_date))
     and exists (select 1 from public.mkt_asset_links where asset_id = new.id and role = 'media') then
    raise exception 'This asset is attached as media. Change those attachments to Reference (or remove them) before limiting its use' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger mkt_asset_guard before insert or update on public.mkt_assets
  for each row execute function private.mkt_asset_guard();
create trigger mkt_asset_guard_delete before delete on public.mkt_assets
  for each row execute function private.mkt_asset_guard();
create trigger mkt_assets_touch before update on public.mkt_assets
  for each row execute function private.touch_updated_at();
create trigger mkt_assets_source before insert or update on public.mkt_assets
  for each row execute function private.check_source();
create trigger mkt_assets_author before insert or update on public.mkt_assets
  for each row execute function private.stamp_created_by();
create trigger audit_mkt_assets after insert or update or delete on public.mkt_assets
  for each row execute function private.write_audit();

-- Versions: numbered in order, only on file or link assets, the file must sit
-- in the asset's own folder, and the newest becomes the current one.
create function private.mkt_asset_version_before()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  select source_kind into v_kind from public.mkt_assets where id = new.asset_id for update;
  if v_kind is null then
    raise exception 'Unknown asset' using errcode = 'foreign_key_violation';
  end if;
  if v_kind in ('production_document', 'production_deliverable') then
    raise exception 'A linked production file keeps its versions in its own record' using errcode = 'check_violation';
  end if;
  if new.storage_path is not null and split_part(new.storage_path, '/', 1) <> new.asset_id::text then
    raise exception 'A file must be stored in its own asset''s folder' using errcode = 'check_violation';
  end if;
  new.version := coalesce((select max(version) from public.mkt_asset_versions where asset_id = new.asset_id), 0) + 1;
  new.created_at := clock_timestamp();
  new.created_by := coalesce(auth.uid(), new.created_by);
  return new;
end;
$$;
create trigger mkt_asset_version_before before insert on public.mkt_asset_versions
  for each row execute function private.mkt_asset_version_before();

create function private.mkt_asset_version_after()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.mkt_assets
     set current_version_id = new.id,
         source_kind = case when new.storage_path is not null then 'upload' else private.mkt_link_kind(new.external_url) end
   where id = new.asset_id;
  return null;
end;
$$;
create trigger mkt_asset_version_after after insert on public.mkt_asset_versions
  for each row execute function private.mkt_asset_version_after();

-- Versions are history: never changed. They go only with their asset (which
-- can be deleted only once it's archived and attached nowhere).
create function private.mkt_asset_version_keep()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.mkt_assets where id = old.asset_id) then
    return old;
  end if;
  raise exception 'Asset versions are kept; add a new version instead' using errcode = 'insufficient_privilege';
end;
$$;
create trigger mkt_asset_version_keep before update or delete on public.mkt_asset_versions
  for each row execute function private.mkt_asset_version_keep();
create trigger audit_mkt_asset_versions after insert or delete on public.mkt_asset_versions
  for each row execute function private.write_audit();

create trigger mkt_asset_credits_author before insert or update on public.mkt_asset_credits
  for each row execute function private.stamp_created_by();
create trigger audit_mkt_asset_credits after insert or update or delete on public.mkt_asset_credits
  for each row execute function private.write_audit();

-- Attachments: active assets only; media must be usable; content attachments
-- are locked once the content is submitted or approved.
create function private.mkt_asset_link_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_asset record;
  v_status text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if r.content_id is not null then
    select status into v_status from public.mkt_content where id = r.content_id;
    if v_status in ('in_review', 'approved', 'ready_to_publish', 'published', 'archived') then
      raise exception 'This content is %. Its media can be changed only while it''s a draft (withdraw it or bring it back to draft first)',
        replace(v_status, '_', ' ') using errcode = 'check_violation';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if tg_op = 'UPDATE' and (new.asset_id, new.content_id, new.campaign_id, new.idea_id)
       is distinct from (old.asset_id, old.content_id, old.campaign_id, old.idea_id) then
    raise exception 'An attachment can''t be moved; remove it and attach again' using errcode = 'check_violation';
  end if;

  select status, usage_rights, provenance, license_expires into v_asset from public.mkt_assets where id = new.asset_id;
  if tg_op = 'INSERT' and v_asset.status = 'archived' then
    raise exception 'Archived assets can''t be attached. Restore it first' using errcode = 'check_violation';
  end if;
  if new.role = 'media' then
    if v_asset.provenance = 'third_party_reference' then
      raise exception 'Third-party material can be attached only as a reference, never as media' using errcode = 'check_violation';
    end if;
    if v_asset.usage_rights not in ('cleared', 'restricted') then
      raise exception 'Only cleared assets can be attached as media. Mark its usage as cleared first, or attach it as a reference' using errcode = 'check_violation';
    end if;
    if v_asset.license_expires is not null and v_asset.license_expires < current_date then
      raise exception 'This asset''s license has expired. Attach it as a reference, or update the license first' using errcode = 'check_violation';
    end if;
  end if;
  new.note := nullif(btrim(new.note), '');
  return new;
end;
$$;
create trigger mkt_asset_link_guard before insert or update or delete on public.mkt_asset_links
  for each row execute function private.mkt_asset_link_guard();
create trigger mkt_asset_links_author before insert or update on public.mkt_asset_links
  for each row execute function private.stamp_created_by();
create trigger audit_mkt_asset_links after insert or update or delete on public.mkt_asset_links
  for each row execute function private.write_audit();

-- ---------------------------------------------------------------------------
-- Access: the director (owner) only, for now
-- ---------------------------------------------------------------------------
alter table public.mkt_assets enable row level security;
alter table public.mkt_asset_versions enable row level security;
alter table public.mkt_asset_credits enable row level security;
alter table public.mkt_asset_links enable row level security;
revoke all on public.mkt_assets, public.mkt_asset_versions, public.mkt_asset_credits, public.mkt_asset_links from anon, authenticated;
grant select, insert, update, delete on public.mkt_assets, public.mkt_asset_credits, public.mkt_asset_links to authenticated;
grant select, insert on public.mkt_asset_versions to authenticated;

create policy director_only on public.mkt_assets for all to authenticated
  using (private.is_owner()) with check (private.is_owner());
create policy director_only on public.mkt_asset_versions for all to authenticated
  using (private.is_owner()) with check (private.is_owner());
create policy director_only on public.mkt_asset_credits for all to authenticated
  using (private.is_owner()) with check (private.is_owner());
create policy director_only on public.mkt_asset_links for all to authenticated
  using (private.is_owner()) with check (private.is_owner());

revoke all on function private.mkt_link_kind(text) from public;
grant execute on function private.mkt_link_kind(text) to authenticated, service_role;
