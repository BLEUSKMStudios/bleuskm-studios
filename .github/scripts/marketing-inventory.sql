-- Read-only inventory of the live marketing records, for the production-only
-- restructure (step 1). Run by .github/workflows/studio-marketing-inventory.yml
-- only when Zaria starts and approves it.
--
-- It runs in one READ ONLY transaction and ends with ROLLBACK, so it cannot
-- change anything. The log is public: it prints totals, statuses and on/off
-- switches only. Never titles, captions, names, emails, links, notes or ids.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset footer off
begin transaction isolation level repeatable read read only;

\echo '== Records in each table'
select 'mkt_settings' as "table", count(*) as records from public.mkt_settings union all
select 'mkt_brand_versions' as "table", count(*) as records from public.mkt_brand_versions union all
select 'mkt_pillars' as "table", count(*) as records from public.mkt_pillars union all
select 'mkt_campaigns' as "table", count(*) as records from public.mkt_campaigns union all
select 'mkt_campaign_links' as "table", count(*) as records from public.mkt_campaign_links union all
select 'mkt_series' as "table", count(*) as records from public.mkt_series union all
select 'mkt_ideas' as "table", count(*) as records from public.mkt_ideas union all
select 'mkt_content' as "table", count(*) as records from public.mkt_content union all
select 'mkt_content_variants' as "table", count(*) as records from public.mkt_content_variants union all
select 'mkt_content_revisions' as "table", count(*) as records from public.mkt_content_revisions union all
select 'mkt_approvals' as "table", count(*) as records from public.mkt_approvals union all
select 'mkt_assets' as "table", count(*) as records from public.mkt_assets union all
select 'mkt_asset_versions' as "table", count(*) as records from public.mkt_asset_versions union all
select 'mkt_asset_credits' as "table", count(*) as records from public.mkt_asset_credits union all
select 'mkt_asset_links' as "table", count(*) as records from public.mkt_asset_links union all
select 'campaigns' as "table", count(*) as records from public.campaigns union all
select 'campaign_recipients' as "table", count(*) as records from public.campaign_recipients union all
select 'ag_settings' as "table", count(*) as records from public.ag_settings union all
select 'ag_agents' as "table", count(*) as records from public.ag_agents union all
select 'ag_playbooks' as "table", count(*) as records from public.ag_playbooks union all
select 'ag_references' as "table", count(*) as records from public.ag_references union all
select 'ag_tasks' as "table", count(*) as records from public.ag_tasks union all
select 'ag_runs' as "table", count(*) as records from public.ag_runs union all
select 'ag_steps' as "table", count(*) as records from public.ag_steps union all
select 'ag_outputs' as "table", count(*) as records from public.ag_outputs union all
select 'ag_evidence' as "table", count(*) as records from public.ag_evidence union all
select 'ag_usage' as "table", count(*) as records from public.ag_usage
order by 1;

\echo '== Marketing campaigns by status'
select status, count(*) from public.mkt_campaigns group by 1 order by 1;

\echo '== Content by status'
select status, count(*) from public.mkt_content group by 1 order by 1;

\echo '== Content with a planned date (a date on a calendar; it triggers nothing)'
select count(*) filter (where planned_at >= now()) as upcoming, count(*) filter (where planned_at < now()) as past,
       count(*) filter (where planned_at is null) as no_date from public.mkt_content;

\echo '== Captions by platform'
select case when platform in ('instagram', 'tiktok', 'echos', 'newsletter') then platform else 'other' end as platform, count(*) from public.mkt_content_variants group by 1 order by 1;

\echo '== Approval history by decision'
select decision, count(*) from public.mkt_approvals group by 1 order by 1;

\echo '== Approved wording that no longer matches its fingerprint (expect 0)'
select count(*) from public.mkt_content
 where status in ('approved', 'ready_to_publish', 'published') and approved_hash is distinct from private.mkt_content_hash(id, title);

\echo '== Ideas by status'
select status, count(*) from public.mkt_ideas group by 1 order by 1;

\echo '== Assets by source and usage rights'
select source_kind, usage_rights, count(*) from public.mkt_assets group by 1, 2 order by 1, 2;

\echo '== Uploaded asset files (database records and storage)'
select (select count(*) from public.mkt_asset_versions where storage_path is not null) as recorded_files,
       (select count(*) from storage.objects where bucket_id = 'marketing-assets') as stored_files,
       (select pg_size_pretty(coalesce(sum(size_bytes), 0)) from public.mkt_asset_versions where storage_path is not null) as recorded_size,
       (select count(*) from public.mkt_asset_versions v where v.storage_path is not null
          and not exists (select 1 from storage.objects o where o.bucket_id = 'marketing-assets' and o.name = v.storage_path)) as missing_files;

\echo '== Studio OS newsletters by status'
select status, count(*) from public.campaigns group by 1 order by 1;

\echo '== Newsletter recipients by result'
select status, count(*) from public.campaign_recipients group by 1 order by 1;

\echo '== Subscriptions by group type'
select a.kind, s.status, count(*) as subscriptions, count(*) filter (where s.consented_at is null) as without_consent_date
  from public.contact_subscriptions s join public.audiences a on a.id = s.audience_id group by 1, 2 order by 1, 2;

\echo '== Newsletter and film-notification overlap (people subscribed to each)'
with p as (select s.contact_id, bool_or(a.kind = 'newsletter') as news, bool_or(a.kind = 'film') as film
             from public.contact_subscriptions s join public.audiences a on a.id = s.audience_id
            where s.status = 'subscribed' and a.kind in ('newsletter', 'film') group by 1)
select count(*) filter (where news and not film) as newsletter_only, count(*) filter (where film and not news) as film_only,
       count(*) filter (where news and film) as both from p;

\echo '== The Collective: switches'
select case when enabled then 'ON' else 'off' end as collective, case when briefing_enabled then 'ON' else 'off' end as daily_briefing from public.ag_settings;
select key as agent, case when enabled then 'ON' else 'off' end as switch from public.ag_agents order by sort;

\echo '== The Collective: tasks by status'
select status, count(*) from public.ag_tasks group by 1 order by 1;

\echo '== The Collective: tasks that would run or resume if it were switched on'
select count(*) from public.ag_tasks where status in ('queued', 'running', 'blocked', 'waiting', 'awaiting_approval', 'paused_budget');

\echo '== The LOVE ME LIKE THIS closing task'
select coalesce((select status from public.ag_tasks where id = 'd2154b6b-fa43-4acc-8b13-cc4852983546'), 'not found') as status;

\echo '== The Collective: proposals by status'
select status, count(*) from public.ag_outputs group by 1 order by 1;

\echo '== Change log and timeline rows to export'
select (select count(*) from public.audit_log where table_name like 'mkt\_%' or table_name like 'ag\_%' or table_name in ('campaigns', 'campaign_recipients')) as change_log,
       (select count(*) from public.activity where section = 'marketing') as timeline;

\echo '== People with marketing access (accounts, not names)'
select section_key, level, count(distinct user_id) as people from public.access_grants where section_key in ('marketing', 'business_dev', 'publicity') group by 1, 2 order by 1, 2;

rollback;
\echo 'Done. Nothing was changed.'
