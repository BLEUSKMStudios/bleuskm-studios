-- Removes the Asset Library (20261210090000_marketing_assets.sql).
-- DESTRUCTIVE: deletes every asset record, version, credit and attachment.
-- Stored files in the marketing-assets bucket are NOT deleted by SQL; empty
-- the bucket in the Supabase dashboard (Storage) first, then run this.
-- Production documents and deliverables that were linked are never touched.
begin;
drop table if exists public.mkt_asset_links;
drop table if exists public.mkt_asset_credits;
alter table if exists public.mkt_assets drop constraint if exists mkt_assets_current_version;
drop table if exists public.mkt_asset_versions;
drop table if exists public.mkt_assets;
drop function if exists private.mkt_asset_guard();
drop function if exists private.mkt_asset_version_before();
drop function if exists private.mkt_asset_version_after();
drop function if exists private.mkt_asset_version_keep();
drop function if exists private.mkt_asset_link_guard();
drop function if exists private.mkt_link_kind(text);
delete from storage.buckets where id = 'marketing-assets'
  and not exists (select 1 from storage.objects where bucket_id = 'marketing-assets');
commit;
