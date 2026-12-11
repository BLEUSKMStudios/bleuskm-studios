-- The BLEUSKM Collective, Milestone C1: the agent workforce's engine.
--
-- Agents never write to Studio OS modules. They write PROPOSALS into their own
-- ag_ tables. A proposal reaches the Idea Bank, Campaigns or Content only when
-- the director (owner) accepts it in her own signed-in session, and it always
-- lands as a draft. Nothing here can send, publish, submit, sign or spend.
--
-- Agents run as a dedicated database role, collective_runtime, which has NO
-- table privileges and can only execute the functions in schema agent_api.
-- Each of those functions checks, inside the database, that the call belongs
-- to a running, leased task and that the task's agent holds the tool.
--
-- Additive only: new tables, functions and one role. No existing table,
-- policy or data is changed. The Collective starts switched OFF.

-- ---------------------------------------------------------------------------
-- The runtime role (no password, no login: the director enables the login
-- separately, at activation, outside this repository)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'collective_runtime') then
    create role collective_runtime nologin noinherit;
  end if;
end;
$$;

create schema agent_api;
revoke all on schema agent_api from public;
grant usage on schema agent_api to collective_runtime;

-- ---------------------------------------------------------------------------
-- Settings (one row). The monthly AI cap itself stays in mkt_settings, so
-- there is one place for the director to change it.
-- ---------------------------------------------------------------------------
create table public.ag_settings (
  id                    boolean primary key default true check (id),
  enabled               boolean not null default false,
  max_concurrent        smallint not null default 2 check (max_concurrent between 1 and 10),
  plan_threshold_usd    numeric(8, 2) not null default 0.50 check (plan_threshold_usd between 0 and 100),
  run_ceiling_usd       numeric(8, 2) not null default 0.50 check (run_ceiling_usd between 0 and 100),
  run_ceiling_opus_usd  numeric(8, 2) not null default 1.50 check (run_ceiling_opus_usd between 0 and 100),
  briefing_enabled      boolean not null default true,
  briefing_hour         smallint not null default 7 check (briefing_hour between 0 and 23),   -- Central time
  max_attempts          smallint not null default 3 check (max_attempts between 1 and 10),
  requests_per_minute   smallint not null default 10 check (requests_per_minute between 1 and 120),
  updated_by            uuid references public.profiles (id) on delete set null,
  updated_at            timestamptz not null default now()
);
insert into public.ag_settings (id) values (true) on conflict do nothing;

-- ---------------------------------------------------------------------------
-- The registry
-- ---------------------------------------------------------------------------
create table public.ag_agents (
  key               text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name              text not null check (length(btrim(name)) between 1 and 80),
  role              text not null check (length(role) <= 300),
  responsibilities  text not null check (length(responsibilities) <= 2000),
  kind              text not null default 'internal' check (kind in ('internal', 'external')),
  phase             text not null check (phase ~ '^C[0-9]$'),
  model_tier        text not null default 'routine' check (model_tier in ('utility', 'routine', 'complex')),
  tools             text[] not null default '{}',
  output_kinds      text[] not null default '{}',
  monthly_cap_usd   numeric(8, 2) not null default 5 check (monthly_cap_usd between 0 and 1000),
  daily_task_cap    smallint not null default 30 check (daily_task_cap between 0 and 500),
  enabled           boolean not null default false,
  sort              smallint not null default 0,
  updated_at        timestamptz not null default now(),
  constraint ag_agents_tools check (tools <@ array[
    'studio_digest', 'brand_context', 'marketing_read', 'asset_catalog', 'reference_read', 'output_read',
    'web_search', 'save_output', 'plan_tasks', 'write_briefing', 'request_handoff', 'ask_director']),
  constraint ag_agents_kinds check (output_kinds <@ array[
    'briefing', 'idea', 'campaign_concept', 'content_draft', 'treatment', 'scene_analysis',
    'director_note', 'artist_spotlight', 'source_ledger']),
  constraint ag_agents_external check (kind = 'internal' or (cardinality(tools) = 0 and not enabled))
);

create table public.ag_playbooks (
  key            text primary key check (key ~ '^[a-z][a-z0-9_]{1,60}$'),
  agent_key      text not null references public.ag_agents (key),
  name           text not null check (length(btrim(name)) between 1 and 120),
  description    text not null check (length(description) <= 2000),
  line           text not null check (line in ('originals', 'for_hire', 'editorial', 'studio')),
  output_kind    text,
  model_tier     text not null default 'routine' check (model_tier in ('utility', 'routine', 'complex')),
  opus_allowed   boolean not null default false,
  needs_evidence boolean not null default false,
  max_searches   smallint not null default 0 check (max_searches between 0 and 50),
  routable       boolean not null default true,
  enabled        boolean not null default true,
  sort           smallint not null default 0
);

-- ---------------------------------------------------------------------------
-- Reference library: material the agents may READ (for example Rocky's
-- competitive analysis). Always reference only, never approved content.
-- ---------------------------------------------------------------------------
create table public.ag_references (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (length(btrim(title)) between 1 and 200),
  origin       text not null check (origin in ('director', 'rocky', 'other')),
  kind         text not null check (kind in ('framework', 'competitive_analysis', 'editorial_concept', 'research', 'other')),
  body         text not null check (length(btrim(body)) between 1 and 100000),
  source_url   text check (source_url ~ '^https://[^\s]+$' and length(source_url) <= 1000),
  received_on  date,
  active       boolean not null default true,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- The shared task queue
-- ---------------------------------------------------------------------------
create table public.ag_tasks (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (length(btrim(title)) between 1 and 200),
  brief            text not null check (length(brief) between 1 and 8000),
  agent_key        text not null references public.ag_agents (key),
  playbook_key     text not null references public.ag_playbooks (key),
  production_id    uuid references public.productions (id) on delete cascade,
  line             text check (line in ('originals', 'for_hire', 'editorial', 'studio')),
  priority         smallint not null default 5 check (priority between 1 and 9),
  status           text not null default 'queued' check (status in (
                     'queued', 'running', 'waiting', 'blocked', 'awaiting_approval', 'paused_budget',
                     'done', 'failed', 'cancelled')),
  trigger          text not null check (trigger in ('request', 'schedule', 'event', 'plan', 'handoff')),
  requested_by     uuid references public.profiles (id) on delete set null,
  parent_id        uuid references public.ag_tasks (id) on delete cascade,
  handoff_from     uuid references public.ag_tasks (id) on delete set null,
  depth            smallint not null default 0 check (depth between 0 and 3),
  wait_for_task    uuid references public.ag_tasks (id) on delete set null,
  input_refs       uuid[] not null default '{}',
  handoff_note     text check (length(handoff_note) <= 2000),
  allow_opus       boolean not null default false,
  dedupe_key       text not null unique check (length(dedupe_key) between 1 and 200),
  question         text check (length(question) <= 2000),
  answer           text check (length(answer) <= 4000),
  estimate_usd     numeric(10, 4),
  attempts         smallint not null default 0,
  max_attempts     smallint not null default 3,
  next_attempt_at  timestamptz not null default now(),
  lease_until      timestamptz,
  lease_owner      text check (length(lease_owner) <= 100),
  last_error       text check (length(last_error) <= 500),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  finished_at      timestamptz
);
create index ag_tasks_queue_idx on public.ag_tasks (status, priority desc, next_attempt_at);
create index ag_tasks_parent_idx on public.ag_tasks (parent_id);
create index ag_tasks_wait_idx on public.ag_tasks (wait_for_task) where wait_for_task is not null;

-- Each attempt (append-only once finished)
create table public.ag_runs (
  id             uuid primary key default gen_random_uuid(),
  task_id        uuid not null references public.ag_tasks (id) on delete cascade,
  agent_key      text not null,
  attempt        smallint not null,
  lease_hash     text not null check (lease_hash ~ '^[0-9a-f]{64}$'),
  worker         text,
  started_at     timestamptz not null default clock_timestamp(),
  finished_at    timestamptz,
  outcome        text check (outcome in ('done', 'retry', 'failed', 'waiting', 'paused_budget', 'lease_expired', 'cancelled')),
  error_class    text check (error_class in ('transient', 'invalid_output', 'refusal', 'budget', 'permission', 'config', 'internal')),
  error_message  text check (length(error_message) <= 500),
  cost_usd       numeric(10, 6) not null default 0,
  security_flag  boolean not null default false
);
create index ag_runs_task_idx on public.ag_runs (task_id, started_at desc);

-- Every tool call (append-only)
create table public.ag_steps (
  id          bigint generated always as identity primary key,
  run_id      uuid not null references public.ag_runs (id) on delete cascade,
  tool        text not null check (length(tool) <= 60),
  args_hash   text check (args_hash ~ '^[0-9a-f]{64}$'),
  ok          boolean not null,
  summary     text check (length(summary) <= 500),
  at          timestamptz not null default clock_timestamp()
);
create index ag_steps_run_idx on public.ag_steps (run_id, id);

-- Proposals
create table public.ag_outputs (
  id              uuid primary key default gen_random_uuid(),
  task_id         uuid not null references public.ag_tasks (id) on delete cascade,
  run_id          uuid references public.ag_runs (id) on delete set null,
  agent_key       text not null,
  step_key        text not null check (length(step_key) between 1 and 60),
  kind            text not null check (kind in (
                    'briefing', 'idea', 'campaign_concept', 'content_draft', 'treatment', 'scene_analysis',
                    'director_note', 'artist_spotlight', 'source_ledger')),
  line            text check (line in ('originals', 'for_hire', 'editorial', 'studio')),
  title           text not null check (length(btrim(title)) between 1 and 200),
  summary         text check (length(summary) <= 2000),
  body            jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 200000),
  edited_body     jsonb check (edited_body is null or jsonb_typeof(edited_body) = 'object'),
  production_id   uuid references public.productions (id) on delete set null,
  fingerprint     text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  duplicate_of    uuid references public.ag_outputs (id) on delete set null,
  status          text not null default 'pending' check (status in (
                    'pending', 'accepted', 'edited_accepted', 'rejected', 'superseded', 'expired', 'duplicate')),
  reject_reason   text check (length(reject_reason) <= 2000),
  decided_by      uuid references public.profiles (id) on delete set null,
  decided_at      timestamptz,
  promoted_table  text check (promoted_table in ('mkt_ideas', 'mkt_campaigns', 'mkt_content')),
  promoted_id     uuid,
  expires_at      timestamptz,
  created_at      timestamptz not null default clock_timestamp(),
  updated_at      timestamptz not null default now(),
  unique (task_id, step_key)
);
create index ag_outputs_status_idx on public.ag_outputs (status, created_at desc);
create index ag_outputs_fp_idx on public.ag_outputs (fingerprint);

-- Sources behind a proposal (append-only)
create table public.ag_evidence (
  id            bigint generated always as identity primary key,
  output_id     uuid not null references public.ag_outputs (id) on delete cascade,
  url           text check (url ~ '^https://[^\s]+$' and length(url) <= 2000),
  title         text check (length(title) <= 500),
  publisher     text check (length(publisher) <= 200),
  published_on  text check (length(published_on) <= 40),
  retrieved_at  timestamptz not null default now(),
  excerpt       text check (length(excerpt) <= 500),
  source_kind   text not null check (source_kind in ('web', 'reference', 'internal')),
  internal_ref  text check (length(internal_ref) <= 200),
  fresh_until   timestamptz,
  constraint ag_evidence_where check ((source_kind = 'web') = (url is not null))
);
create index ag_evidence_output_idx on public.ag_evidence (output_id);

-- Spend ledger (append-only): a reservation before each AI call, then its settlement
create table public.ag_usage (
  id              bigint generated always as identity primary key,
  run_id          uuid references public.ag_runs (id) on delete set null,
  agent_key       text not null,
  entry           text not null check (entry in ('reserve', 'settle')),
  reservation_id  uuid not null,
  model           text not null check (model ~ '^claude-[a-z0-9-]{1,60}$'),
  input_tokens    integer not null default 0 check (input_tokens >= 0),
  output_tokens   integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens  integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  searches        integer not null default 0 check (searches >= 0),
  cost_usd        numeric(10, 6) not null check (cost_usd >= 0),
  request_id      text check (length(request_id) <= 200),
  at              timestamptz not null default clock_timestamp()
);
create index ag_usage_month_idx on public.ag_usage (at, agent_key);
create index ag_usage_reservation_idx on public.ag_usage (reservation_id, entry);

-- ---------------------------------------------------------------------------
-- Housekeeping triggers
-- ---------------------------------------------------------------------------
create function private.ag_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger ag_settings_touch before update on public.ag_settings for each row execute function private.ag_touch();
create trigger ag_agents_touch before update on public.ag_agents for each row execute function private.ag_touch();
create trigger ag_references_touch before update on public.ag_references for each row execute function private.ag_touch();
create trigger ag_tasks_touch before update on public.ag_tasks for each row execute function private.ag_touch();
create trigger ag_outputs_touch before update on public.ag_outputs for each row execute function private.ag_touch();

create function private.ag_settings_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := true;
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
create trigger ag_settings_stamp before update on public.ag_settings for each row execute function private.ag_settings_stamp();

-- The director may switch agents on and off and change their limits, but not
-- their tools, kind or output kinds (those come only from a reviewed migration).
create function private.ag_agents_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_trusted_server() then
    if new.key is distinct from old.key or new.tools is distinct from old.tools or new.kind is distinct from old.kind
       or new.output_kinds is distinct from old.output_kinds or new.phase is distinct from old.phase then
      raise exception 'Agent tools and kinds change only through a reviewed update' using errcode = 'insufficient_privilege';
    end if;
    if new.enabled and not old.enabled and new.phase not in ('C1') then
      raise exception 'This agent arrives in a later phase' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
create trigger ag_agents_guard before update on public.ag_agents for each row execute function private.ag_agents_guard();

create function private.ag_references_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
create trigger ag_references_stamp before insert or update on public.ag_references for each row execute function private.ag_references_stamp();

-- History tables: no update or delete, ever (except a finishing run).
create function private.ag_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'ag_runs' and tg_op = 'UPDATE' then
    if old.finished_at is null then
      if new.task_id is distinct from old.task_id or new.lease_hash is distinct from old.lease_hash
         or new.attempt is distinct from old.attempt or new.started_at is distinct from old.started_at then
        raise exception 'Run history is append-only' using errcode = 'insufficient_privilege';
      end if;
      return new;
    end if;
  end if;
  -- A whole task (and its history) may still be removed by its cascade.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end;
$$;
create trigger ag_runs_append_only before update or delete on public.ag_runs for each row execute function private.ag_append_only();
create trigger ag_steps_append_only before update or delete on public.ag_steps for each row execute function private.ag_append_only();
create trigger ag_evidence_append_only before update or delete on public.ag_evidence for each row execute function private.ag_append_only();
create trigger ag_usage_append_only before update or delete on public.ag_usage for each row execute function private.ag_append_only();

create trigger audit_ag_settings after insert or update or delete on public.ag_settings for each row execute function private.write_audit();
create trigger audit_ag_agents after insert or update or delete on public.ag_agents for each row execute function private.write_audit();
create trigger audit_ag_playbooks after insert or update or delete on public.ag_playbooks for each row execute function private.write_audit();
create trigger audit_ag_references after insert or update or delete on public.ag_references for each row execute function private.write_audit();

-- ---------------------------------------------------------------------------
-- Row security: everything is the director's only
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['ag_settings', 'ag_agents', 'ag_playbooks', 'ag_references', 'ag_tasks', 'ag_runs',
                           'ag_steps', 'ag_outputs', 'ag_evidence', 'ag_usage'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_owner())', t || '_owner_read', t);
  end loop;
end;
$$;
grant update (enabled, max_concurrent, plan_threshold_usd, run_ceiling_usd, run_ceiling_opus_usd, briefing_enabled,
              briefing_hour, max_attempts, requests_per_minute) on public.ag_settings to authenticated;
create policy ag_settings_owner_update on public.ag_settings for update to authenticated
  using (private.is_owner()) with check (private.is_owner());
grant update (enabled, monthly_cap_usd, daily_task_cap) on public.ag_agents to authenticated;
create policy ag_agents_owner_update on public.ag_agents for update to authenticated
  using (private.is_owner()) with check (private.is_owner());
grant update (enabled) on public.ag_playbooks to authenticated;
create policy ag_playbooks_owner_update on public.ag_playbooks for update to authenticated
  using (private.is_owner()) with check (private.is_owner());
grant insert (title, origin, kind, body, source_url, received_on, active),
      update (title, origin, kind, body, source_url, received_on, active), delete on public.ag_references to authenticated;
create policy ag_references_owner_insert on public.ag_references for insert to authenticated with check (private.is_owner());
create policy ag_references_owner_update on public.ag_references for update to authenticated
  using (private.is_owner()) with check (private.is_owner());
create policy ag_references_owner_delete on public.ag_references for delete to authenticated using (private.is_owner());
-- The server key keeps its usual read access (smoke checks count rows only).
grant select on public.ag_settings, public.ag_agents, public.ag_playbooks, public.ag_tasks, public.ag_outputs to service_role;

-- ---------------------------------------------------------------------------
-- Seed: the registry. Only the three C1 agents can be switched on.
-- ---------------------------------------------------------------------------
insert into public.ag_agents (key, name, role, responsibilities, kind, phase, model_tier, tools, output_kinds, monthly_cap_usd, sort) values
  ('chief_of_staff', 'Chief of Staff', 'Orchestrates the Collective and briefs the director.',
   'Routes the director''s requests to the right agent and playbook, splits larger asks into at most five sub-tasks, chases stalled work and writes the daily briefing. Never creates content itself.',
   'internal', 'C1', 'utility',
   array['studio_digest', 'marketing_read', 'output_read', 'plan_tasks', 'write_briefing', 'ask_director'],
   array['briefing'], 3, 1),
  ('creative_assistant', 'Creative Assistant', 'Concepts, treatments, visual direction, research-based editorial and campaign creative.',
   'Develops ideas for the Idea Bank, campaign concepts for BLEUSKM Originals and BLEUSKM For Hire, THE ARCHIVE studies (Observation, Pattern, Recognition, Ledger), treatments, director-note drafts and artist spotlights, with sources, credits and rights kept.',
   'internal', 'C1', 'routine',
   array['brand_context', 'marketing_read', 'asset_catalog', 'reference_read', 'output_read', 'web_search', 'save_output', 'request_handoff', 'ask_director'],
   array['idea', 'campaign_concept', 'treatment', 'scene_analysis', 'director_note', 'artist_spotlight', 'source_ledger'], 6, 2),
  ('content_producer', 'Content Producer', 'Platform-ready drafts: carousel treatments, Reel scripts, captions and variants.',
   'Turns accepted ideas, concepts and studies into Content drafts with per-platform variants, using only real BLEUSKM footage and photography from the Asset Library or a shot list for what still needs shooting.',
   'internal', 'C1', 'routine',
   array['brand_context', 'marketing_read', 'asset_catalog', 'reference_read', 'output_read', 'save_output', 'request_handoff', 'ask_director'],
   array['content_draft'], 5, 3),
  ('production_coordinator', 'Production Coordinator', 'Schedules, call-sheet drafts, crew logistics and production tracking.',
   'Arrives in phase C2: proposes call-sheet drafts and production tasks from the schedule, locations and roster. Never sends a call sheet.',
   'internal', 'C2', 'routine', '{}', '{}', 5, 4),
  ('growth_analyst', 'Growth Analyst', 'Metrics, conversion and campaign reporting.',
   'Arrives in phase C4: weekly funnel and campaign reports from internal counts and Brevo totals.',
   'internal', 'C4', 'utility', '{}', '{}', 2, 5),
  ('business_development', 'Business Development', 'Leads, RFPs, proposals and commercial opportunities.',
   'Arrives in phase C3 with the Opportunity Radar: ranking, the Fly-Out filter, pursuit plans and proposal drafts.',
   'internal', 'C3', 'routine', '{}', '{}', 6, 6),
  ('publicist', 'Publicist', 'Press, EPKs, festivals and media opportunities.',
   'Arrives in phase C4: press angles, EPK drafts and festival targets.',
   'internal', 'C4', 'routine', '{}', '{}', 3, 7),
  ('rocky', 'Rocky / Research Intelligence', 'External research and creative collaborator.',
   'Not a runtime inside Studio OS. Contributes through the secure, approval-gated Muse ingest (phase C3) and through reference material the director adds to the library.',
   'external', 'C3', 'routine', '{}', '{}', 0, 8);

insert into public.ag_playbooks (key, agent_key, name, description, line, output_kind, model_tier, opus_allowed, needs_evidence, max_searches, routable, sort) values
  ('cos_route', 'chief_of_staff', 'Route a request', 'Choose the agent and playbook for a director request, or split it into up to five linked sub-tasks.', 'studio', null, 'utility', false, false, 0, false, 1),
  ('cos_daily_briefing', 'chief_of_staff', 'Daily briefing', 'What is waiting on the director, deadlines in the next 14 days, what the Collective finished, risks and spend.', 'studio', 'briefing', 'routine', false, false, 0, true, 2),
  ('creative_ideas', 'creative_assistant', 'Ideas for the Idea Bank', 'Three to five distinct, on-brand ideas for one line (Originals, For Hire or editorial), each with a hook and visual direction.', 'editorial', 'idea', 'routine', false, false, 0, true, 10),
  ('creative_campaign_concept', 'creative_assistant', 'Campaign concept', 'A full campaign concept: for BLEUSKM Originals (a film) or BLEUSKM For Hire (a commercial-service campaign), with objective, audience, structure and starter ideas.', 'originals', 'campaign_concept', 'routine', true, false, 0, true, 11),
  ('creative_archive_study', 'creative_assistant', 'THE ARCHIVE study', 'A signature THE ARCHIVE editorial study: Observation, Pattern, Recognition, Ledger. Scene-analysis outline with a source ledger that separates historical fact, artistic interpretation and speculative concept.', 'editorial', 'scene_analysis', 'routine', true, true, 8, true, 12),
  ('creative_artist_spotlight', 'creative_assistant', 'Artist spotlight', 'A researched spotlight on an artist or filmmaker, with credits and sources for every factual claim.', 'editorial', 'artist_spotlight', 'routine', false, true, 8, true, 13),
  ('creative_treatment', 'creative_assistant', 'Treatment', 'A treatment for a film, music video or commercial concept: logline, tone, visual approach, structure, references (credited) and what real footage it needs.', 'originals', 'treatment', 'routine', true, false, 0, true, 14),
  ('creative_director_note', 'creative_assistant', 'Director-note draft', 'A first draft of a director''s note in the director''s voice, for her to rewrite. Never published as hers without her edit.', 'originals', 'director_note', 'routine', false, false, 0, true, 15),
  ('content_draft', 'content_producer', 'Content draft', 'A Content draft with per-platform variants: carousel treatment, Reel script, caption, hashtags, CTA and media notes that name real assets or a shot list.', 'editorial', 'content_draft', 'routine', false, false, 0, true, 20),
  ('content_archive_carousel', 'content_producer', 'THE ARCHIVE carousel', 'Turns an accepted THE ARCHIVE study into a carousel treatment and caption, carrying its source ledger and credits.', 'editorial', 'content_draft', 'routine', false, false, 0, true, 21);

insert into public.ag_references (title, origin, kind, body, received_on) values
  ('THE ARCHIVE: editorial framework', 'director', 'framework',
   'THE ARCHIVE is a signature BLEUSKM editorial system, not a generic content category. Its framework is Observation → Pattern → Recognition → Ledger.' || chr(10) ||
   '• Observation: what is actually on screen or on the record, described precisely.' || chr(10) ||
   '• Pattern: where the same move, image or idea recurs across works, artists or history.' || chr(10) ||
   '• Recognition: what the pattern means, and what BLEUSKM sees in it (clearly marked as interpretation).' || chr(10) ||
   '• Ledger: every source, credit and right behind the piece, with each claim marked as historical fact, artistic interpretation or speculative concept.' || chr(10) ||
   'Research-based work keeps verifiable sources, credits and asset rights. Studio work uses real BLEUSKM footage and photography; generated imagery is never presented as authentic production work.',
   '2026-12-11');

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create function private.ag_month_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('month', now() at time zone 'America/Chicago')) at time zone 'America/Chicago';
$$;

-- Dollars committed this month: settled calls, plus reservations not yet
-- settled (from the last two hours).
create function private.ag_spent(p_agent text default null)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select sum(cost_usd) from public.ag_usage
                   where entry = 'settle' and at >= private.ag_month_start()
                     and (p_agent is null or agent_key = p_agent)), 0)
       + coalesce((select sum(r.cost_usd) from public.ag_usage r
                   where r.entry = 'reserve' and r.at >= greatest(private.ag_month_start(), now() - interval '2 hours')
                     and (p_agent is null or r.agent_key = p_agent)
                     and not exists (select 1 from public.ag_usage s where s.entry = 'settle' and s.reservation_id = r.reservation_id)), 0);
$$;

create function private.ag_searches_this_month()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(searches), 0) from public.ag_usage where entry = 'settle' and at >= private.ag_month_start();
$$;

-- Validates a call from the runtime: the run is live, the lease is held with
-- this token, and (when a tool is named) the agent holds the tool.
create function private.ag_check(p_run uuid, p_token text, p_tool text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.ag_runs;
  t public.ag_tasks;
  a public.ag_agents;
begin
  select * into r from public.ag_runs where id = p_run;
  if r.id is null or r.finished_at is not null
     or r.lease_hash <> encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'not_leased');
  end if;
  select * into t from public.ag_tasks where id = r.task_id;
  if t.status <> 'running' or t.lease_until is null or t.lease_until < now() then
    return jsonb_build_object('ok', false, 'error', 'not_leased');
  end if;
  select * into a from public.ag_agents where key = r.agent_key;
  if not a.enabled or not coalesce((select enabled from public.ag_settings), false) then
    return jsonb_build_object('ok', false, 'error', 'disabled');
  end if;
  if p_tool is not null and not (p_tool = any (a.tools)) then
    insert into public.ag_steps (run_id, tool, ok, summary) values (r.id, left(p_tool, 60), false, 'Refused: this agent does not hold the tool');
    update public.ag_runs set security_flag = true where id = r.id;
    return jsonb_build_object('ok', false, 'error', 'not_permitted');
  end if;
  return jsonb_build_object('ok', true, 'task', to_jsonb(t), 'agent', to_jsonb(a));
end;
$$;

create function private.ag_hash(p jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce(p::text, ''), 'UTF8')), 'hex');
$$;

-- Plain-text summaries only: never contact details, files or signed links.
create function private.ag_read(p_tool text, p_args jsonb, p_task public.ag_tasks)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
  v_today date := (now() at time zone 'America/Chicago')::date;
begin
  if p_tool = 'studio_digest' then
    select jsonb_build_object(
      'today', v_today,
      'productions', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'type', p.type,
                       'stage', (select s.stage from public.production_stages s where s.production_id = p.id and s.status = 'in_progress' order by s.stage desc limit 1)))
                     from public.productions p), '[]'),
      'content_in_review', (select count(*) from public.mkt_content where status = 'in_review'),
      'content_drafts', (select count(*) from public.mkt_content where status in ('draft', 'needs_revision')),
      'content_next_14_days', coalesce((select jsonb_agg(jsonb_build_object('title', c.title, 'status', c.status,
                               'planned_for', (c.planned_at at time zone 'America/Chicago')::date) order by c.planned_at)
                             from public.mkt_content c
                             where c.planned_at >= now() and c.planned_at < now() + interval '14 days'
                               and c.status not in ('archived', 'cancelled', 'rejected')), '[]'),
      'content_deadlines_14_days', coalesce((select jsonb_agg(jsonb_build_object('title', c.title, 'deadline', c.deadline, 'status', c.status))
                                    from public.mkt_content c
                                    where c.deadline between v_today and v_today + 14
                                      and c.status not in ('published', 'archived', 'cancelled')), '[]'),
      'schedule_next_14_days', coalesce((select jsonb_agg(jsonb_build_object('title', e.title, 'starts_on', e.starts_on, 'production_id', e.production_id) order by e.starts_on)
                                from public.schedule_events e
                                where e.starts_on between v_today and v_today + 14), '[]'),
      'ideas_new', (select count(*) from public.mkt_ideas where status in ('new', 'saved')),
      'idea_bank_threshold', (select idea_bank_threshold from public.mkt_settings),
      'posting_target_per_week', (select posting_target_min || '-' || posting_target_max from public.mkt_settings),
      'collective', jsonb_build_object(
        'proposals_waiting', (select count(*) from public.ag_outputs where status = 'pending'),
        'questions_waiting', (select count(*) from public.ag_tasks where status = 'waiting'),
        'plans_waiting', (select count(*) from public.ag_tasks where status = 'awaiting_approval'),
        'failed_last_7_days', (select count(*) from public.ag_tasks where status = 'failed' and updated_at > now() - interval '7 days'),
        'finished_last_24_hours', coalesce((select jsonb_agg(jsonb_build_object('agent', t.agent_key, 'title', t.title))
                                   from public.ag_tasks t where t.status = 'done' and t.finished_at > now() - interval '24 hours'), '[]'),
        'spent_this_month_usd', private.ag_spent(null),
        'monthly_cap_usd', (select ai_monthly_cap_usd from public.mkt_settings)))
    into v;
    return v;

  elsif p_tool = 'brand_context' then
    select jsonb_build_object(
      'brand', (select jsonb_build_object('version', b.version, 'identity', b.identity, 'voice', b.voice, 'visual_identity', b.visual_identity,
                         'services', b.services, 'audiences', b.audiences, 'creative_references', b.creative_references,
                         'prohibited', b.prohibited, 'instructions', b.instructions)
                from public.mkt_brand_versions b where b.is_current),
      'pillars', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'description', p.description, 'examples', p.examples) order by p.sort)
                           from public.mkt_pillars p where p.active), '[]'))
    into v;
    return v;

  elsif p_tool = 'marketing_read' then
    select jsonb_build_object(
      'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'type', c.type, 'status', c.status,
                              'objective', left(c.objective, 400), 'start_date', c.start_date, 'end_date', c.end_date) order by c.created_at desc)
                            from (select * from public.mkt_campaigns where status in ('planning', 'active') order by created_at desc limit 30) c), '[]'),
      'series', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'cadence', s.cadence, 'platforms', s.platforms))
                         from public.mkt_series s where s.active), '[]'),
      'ideas', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'hook', i.hook, 'track', i.track, 'status', i.status,
                          'description', left(i.description, 600), 'visual_direction', left(i.visual_direction, 400)) order by i.created_at desc)
                        from (select * from public.mkt_ideas where status <> 'archived' order by created_at desc limit 40) i), '[]'),
      'content', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'status', c.status, 'category', c.category,
                            'planned_for', (c.planned_at at time zone 'America/Chicago')::date) order by c.created_at desc)
                          from (select * from public.mkt_content where status not in ('archived', 'cancelled') order by created_at desc limit 40) c), '[]'))
    into v;
    if p_args ? 'idea_id' then
      v := v || jsonb_build_object('idea', (select to_jsonb(i) - 'created_by' from public.mkt_ideas i where i.id = (p_args ->> 'idea_id')::uuid));
    end if;
    return v;

  elsif p_tool = 'asset_catalog' then
    -- Titles, provenance and rights only. No files, links or client contacts.
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'media_type', a.media_type, 'category', a.category,
             'provenance', a.provenance, 'usage_rights', a.usage_rights, 'license_expires', a.license_expires,
             'creator', a.creator, 'rights_holder', a.rights_holder, 'moods', a.moods, 'tags', a.tags,
             'usable_as_authentic_studio_work', (a.provenance in ('portfolio', 'bts') and a.usage_rights = 'cleared'
                                                 and (a.license_expires is null or a.license_expires >= v_today)))
             order by a.created_at desc), '[]')
      into v
      from (select * from public.mkt_assets where status = 'active' order by created_at desc limit 200) a;
    return jsonb_build_object('assets', v);

  elsif p_tool = 'reference_read' then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'origin', r.origin, 'kind', r.kind,
             'body', left(r.body, 20000), 'source_url', r.source_url, 'received_on', r.received_on,
             'status', 'reference only: not approved content') order by r.created_at), '[]')
      into v from public.ag_references r where r.active;
    return jsonb_build_object('references', v);

  elsif p_tool = 'output_read' then
    -- Only proposals that this task was handed, or that came from the same request.
    select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'status', o.status,
             'body', coalesce(o.edited_body, o.body),
             'evidence', coalesce((select jsonb_agg(jsonb_build_object('url', e.url, 'title', e.title, 'publisher', e.publisher, 'excerpt', e.excerpt))
                                   from public.ag_evidence e where e.output_id = o.id), '[]'))), '[]')
      into v
      from public.ag_outputs o
     where o.id = any (p_task.input_refs)
        or (p_task.parent_id is not null and o.task_id in (select id from public.ag_tasks where parent_id = p_task.parent_id))
        or o.task_id = p_task.handoff_from;
    return jsonb_build_object('outputs', v);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- agent_api: the ONLY entry points for the runtime role
-- ---------------------------------------------------------------------------

-- Claim up to p_max tasks (one per agent, within the concurrency limit).
-- Expired leases go back to the queue first.
create function agent_api.claim(p_worker text, p_max integer default 1)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ag_settings;
  t public.ag_tasks;
  v_token text;
  v_run uuid;
  v_out jsonb := '[]';
  v_capacity integer;
begin
  select * into s from public.ag_settings;
  -- Expired leases
  update public.ag_runs r set finished_at = clock_timestamp(), outcome = 'lease_expired', error_class = 'transient',
         error_message = 'The worker stopped before finishing; the step will run again.'
    from public.ag_tasks k
   where r.task_id = k.id and r.finished_at is null and k.status = 'running' and k.lease_until < now();
  update public.ag_tasks set
         status = case when attempts >= max_attempts then 'failed' else 'queued' end,
         last_error = 'The worker stopped before finishing.',
         finished_at = case when attempts >= max_attempts then now() end,
         lease_until = null, lease_owner = null, next_attempt_at = now()
   where status = 'running' and lease_until < now();

  if not coalesce(s.enabled, false) then
    return v_out;
  end if;
  v_capacity := least(greatest(coalesce(p_max, 1), 0), s.max_concurrent - (select count(*) from public.ag_tasks where status = 'running'));
  while v_capacity > 0 loop
    select k.* into t
      from public.ag_tasks k
      join public.ag_agents a on a.key = k.agent_key and a.enabled
      join public.ag_playbooks p on p.key = k.playbook_key and p.enabled
     where k.status = 'queued' and k.next_attempt_at <= now()
       and not exists (select 1 from public.ag_tasks x where x.status = 'running' and x.agent_key = k.agent_key)
     order by k.priority desc, k.created_at
     limit 1
     for update of k skip locked;
    exit when t.id is null;
    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    update public.ag_tasks set status = 'running', attempts = attempts + 1, lease_until = now() + interval '4 minutes',
           lease_owner = left(p_worker, 100)
     where id = t.id
     returning * into t;
    insert into public.ag_runs (task_id, agent_key, attempt, lease_hash, worker)
    values (t.id, t.agent_key, t.attempts, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), left(p_worker, 100))
    returning id into v_run;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'run_id', v_run, 'token', v_token, 'task', to_jsonb(t),
      'agent', (select to_jsonb(a) from public.ag_agents a where a.key = t.agent_key),
      'playbook', (select to_jsonb(p) from public.ag_playbooks p where p.key = t.playbook_key),
      'models', (select jsonb_build_object('utility', m.ai_model_utility, 'routine', m.ai_model_routine, 'complex', m.ai_model_complex)
                   from public.mkt_settings m)));
    v_capacity := v_capacity - 1;
    t := null;
  end loop;
  return v_out;
end;
$$;

create function agent_api.heartbeat(p_run uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare c jsonb := private.ag_check(p_run, p_token, null);
begin
  if not (c ->> 'ok')::boolean then return c; end if;
  update public.ag_tasks set lease_until = now() + interval '4 minutes' where id = (c -> 'task' ->> 'id')::uuid;
  return jsonb_build_object('ok', true);
end;
$$;

-- The single tool dispatcher. Every call is checked and logged.
create function agent_api.tool(p_run uuid, p_token text, p_tool text, p_args jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c jsonb;
  t public.ag_tasks;
  a public.ag_agents;
  s public.ag_settings;
  v jsonb;
  v_out_id uuid;
  v_kind text;
  v_fp text;
  v_dup uuid;
  v_e jsonb;
  v_urls text[];
  v_i integer;
  v_new uuid;
  v_ids uuid[] := '{}';
  v_status text;
  v_child jsonb;
  v_target_agent public.ag_agents;
  v_pb public.ag_playbooks;
  v_count integer;
begin
  p_args := coalesce(p_args, '{}');
  c := private.ag_check(p_run, p_token, p_tool);
  if not (c ->> 'ok')::boolean then return c; end if;
  t := jsonb_populate_record(null::public.ag_tasks, c -> 'task');
  a := jsonb_populate_record(null::public.ag_agents, c -> 'agent');
  select * into s from public.ag_settings;

  if p_tool in ('studio_digest', 'brand_context', 'marketing_read', 'asset_catalog', 'reference_read', 'output_read') then
    v := private.ag_read(p_tool, p_args, t);
    insert into public.ag_steps (run_id, tool, args_hash, ok, summary) values (p_run, p_tool, private.ag_hash(p_args), true, 'Read ' || p_tool);
    return jsonb_build_object('ok', true, 'data', v);

  elsif p_tool in ('save_output', 'write_briefing') then
    v_kind := case when p_tool = 'write_briefing' then 'briefing' else p_args ->> 'kind' end;
    if v_kind is null or not (v_kind = any (a.output_kinds)) then
      insert into public.ag_steps (run_id, tool, args_hash, ok, summary) values (p_run, p_tool, private.ag_hash(p_args), false, 'Refused: output kind not allowed for this agent');
      return jsonb_build_object('ok', false, 'error', 'kind_not_permitted');
    end if;
    if jsonb_typeof(p_args -> 'body') is distinct from 'object' or coalesce(btrim(p_args ->> 'title'), '') = '' then
      return jsonb_build_object('ok', false, 'error', 'invalid_output');
    end if;
    -- Evidence: https only; every historical fact in a ledger must cite one of these sources.
    v_urls := coalesce((select array_agg(e ->> 'url') from jsonb_array_elements(coalesce(p_args -> 'evidence', '[]')) e where e ->> 'url' is not null), '{}');
    if exists (select 1 from unnest(v_urls) u where u !~ '^https://[^\s]+$') then
      return jsonb_build_object('ok', false, 'error', 'evidence_not_https');
    end if;
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_args -> 'body' -> 'ledger') = 'array' then p_args -> 'body' -> 'ledger' else '[]' end) l
               where l ->> 'claim_kind' = 'historical_fact'
                 and (l ->> 'source_url' is null or not ((l ->> 'source_url') = any (v_urls)))) then
      return jsonb_build_object('ok', false, 'error', 'fact_without_source');
    end if;
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_args -> 'body' -> 'ledger') = 'array' then p_args -> 'body' -> 'ledger' else '[]' end) l
               where coalesce(l ->> 'claim_kind', '') not in ('historical_fact', 'artistic_interpretation', 'speculative_concept')) then
      return jsonb_build_object('ok', false, 'error', 'ledger_claim_kind');
    end if;
    if (select playbook.needs_evidence from public.ag_playbooks playbook where playbook.key = t.playbook_key)
       and cardinality(v_urls) = 0 then
      return jsonb_build_object('ok', false, 'error', 'evidence_required');
    end if;
    v_fp := private.ag_hash(jsonb_build_object('k', v_kind, 't', p_args ->> 'title', 'b', p_args -> 'body'));
    select id into v_dup from public.ag_outputs
     where fingerprint = v_fp and status in ('pending', 'accepted', 'edited_accepted') and task_id <> t.id limit 1;
    insert into public.ag_outputs (task_id, run_id, agent_key, step_key, kind, line, title, summary, body, production_id,
                                   fingerprint, duplicate_of, status, expires_at)
    values (t.id, p_run, a.key, coalesce(nullif(p_args ->> 'step_key', ''), 'main'), v_kind,
            coalesce(p_args ->> 'line', t.line), left(btrim(p_args ->> 'title'), 200), left(p_args ->> 'summary', 2000),
            p_args -> 'body', t.production_id, v_fp, v_dup,
            case when v_dup is null then 'pending' else 'duplicate' end,
            nullif(p_args ->> 'expires_at', '')::timestamptz)
    on conflict (task_id, step_key) do update
       set run_id = excluded.run_id, title = excluded.title, summary = excluded.summary, body = excluded.body,
           fingerprint = excluded.fingerprint, line = excluded.line, expires_at = excluded.expires_at
     where public.ag_outputs.status = 'pending'
    returning id into v_out_id;
    if v_out_id is null then
      return jsonb_build_object('ok', false, 'error', 'already_decided');
    end if;
    -- (A re-run of the same step replaces its proposal; evidence is added once per URL.)
    for v_e in select * from jsonb_array_elements(coalesce(p_args -> 'evidence', '[]')) loop
      if not exists (select 1 from public.ag_evidence where output_id = v_out_id
                     and coalesce(url, '') = coalesce(v_e ->> 'url', '') and coalesce(internal_ref, '') = coalesce(v_e ->> 'internal_ref', '')) then
        insert into public.ag_evidence (output_id, url, title, publisher, published_on, excerpt, source_kind, internal_ref, fresh_until)
        values (v_out_id, v_e ->> 'url', left(v_e ->> 'title', 500), left(v_e ->> 'publisher', 200), left(v_e ->> 'published_on', 40),
                left(v_e ->> 'excerpt', 500), coalesce(v_e ->> 'source_kind', case when v_e ->> 'url' is null then 'internal' else 'web' end),
                left(v_e ->> 'internal_ref', 200),
                now() + make_interval(days => coalesce((v_e ->> 'fresh_days')::integer, 90)));
      end if;
    end loop;
    insert into public.ag_steps (run_id, tool, args_hash, ok, summary)
    values (p_run, p_tool, private.ag_hash(p_args), true, 'Saved ' || v_kind || ': ' || left(p_args ->> 'title', 120));
    return jsonb_build_object('ok', true, 'output_id', v_out_id, 'duplicate_of', v_dup);

  elsif p_tool = 'plan_tasks' then
    -- Chief of Staff: up to five sub-tasks, one level deep, existing agents and playbooks only.
    if jsonb_typeof(p_args -> 'tasks') <> 'array' or jsonb_array_length(p_args -> 'tasks') not between 1 and 5 then
      return jsonb_build_object('ok', false, 'error', 'plan_size');
    end if;
    if t.depth >= 1 then
      return jsonb_build_object('ok', false, 'error', 'plan_depth');
    end if;
    v_status := case when coalesce((p_args ->> 'estimate_usd')::numeric, 0) > s.plan_threshold_usd then 'awaiting_approval' else 'queued' end;
    v_i := 0;
    select count(*) into v_count from public.ag_tasks where parent_id = t.id;
    for v_child in select * from jsonb_array_elements(p_args -> 'tasks') loop
      select * into v_target_agent from public.ag_agents where key = v_child ->> 'agent';
      select * into v_pb from public.ag_playbooks where key = v_child ->> 'playbook';
      if v_target_agent.key is null or not v_target_agent.enabled or v_pb.key is null or v_pb.agent_key <> v_target_agent.key
         or not v_pb.enabled or not v_pb.routable then
        raise exception 'Unknown or unavailable agent or playbook: % / %', v_child ->> 'agent', v_child ->> 'playbook' using errcode = 'check_violation';
      end if;
      insert into public.ag_tasks (title, brief, agent_key, playbook_key, production_id, line, priority, status, trigger,
                                   requested_by, parent_id, depth, wait_for_task, input_refs, allow_opus, dedupe_key, estimate_usd)
      values (left(coalesce(v_child ->> 'title', v_pb.name), 200), left(coalesce(v_child ->> 'brief', t.brief), 8000),
              v_target_agent.key, v_pb.key,
              coalesce(nullif(v_child ->> 'production_id', '')::uuid, t.production_id),
              coalesce(v_child ->> 'line', v_pb.line), t.priority,
              case when v_status = 'awaiting_approval' then 'awaiting_approval'
                   when (v_child ->> 'after') is not null then 'blocked' else 'queued' end,
              'plan', t.requested_by, t.id, t.depth + 1,
              case when (v_child ->> 'after') is not null then v_ids[(v_child ->> 'after')::integer + 1] end,
              t.input_refs, t.allow_opus and v_pb.opus_allowed,
              'plan:' || t.id || ':' || (v_count + v_i), (p_args ->> 'estimate_usd')::numeric / jsonb_array_length(p_args -> 'tasks'))
      returning id into v_new;
      v_ids := v_ids || v_new;
      v_i := v_i + 1;
    end loop;
    insert into public.ag_steps (run_id, tool, args_hash, ok, summary)
    values (p_run, p_tool, private.ag_hash(p_args), true, 'Planned ' || v_i || ' task(s)' || case when v_status = 'awaiting_approval' then ', waiting for the director''s OK' else '' end);
    return jsonb_build_object('ok', true, 'task_ids', to_jsonb(v_ids), 'status', v_status);

  elsif p_tool = 'request_handoff' then
    select * into v_target_agent from public.ag_agents where key = p_args ->> 'agent';
    select * into v_pb from public.ag_playbooks where key = p_args ->> 'playbook';
    if v_target_agent.key is null or not v_target_agent.enabled or v_pb.key is null or v_pb.agent_key <> v_target_agent.key or not v_pb.enabled then
      return jsonb_build_object('ok', false, 'error', 'unknown_agent_or_playbook');
    end if;
    if t.depth >= 3 then
      return jsonb_build_object('ok', false, 'error', 'handoff_depth');
    end if;
    -- Only this task's own proposals can be handed on.
    select array_agg(id) into v_ids from public.ag_outputs where task_id = t.id
       and id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p_args -> 'output_ids', '[]')) x);
    insert into public.ag_tasks (title, brief, agent_key, playbook_key, production_id, line, priority, status, trigger,
                                 requested_by, parent_id, handoff_from, depth, wait_for_task, input_refs, handoff_note, allow_opus, dedupe_key)
    values (left(coalesce(p_args ->> 'title', v_pb.name), 200), left(coalesce(p_args ->> 'brief', t.brief), 8000),
            v_target_agent.key, v_pb.key, t.production_id, coalesce(p_args ->> 'line', t.line), t.priority,
            case when coalesce((p_args ->> 'after_acceptance')::boolean, true) then 'blocked' else 'queued' end,
            'handoff', t.requested_by, t.parent_id, t.id, t.depth + 1,
            case when coalesce((p_args ->> 'after_acceptance')::boolean, true) then t.id end,
            coalesce(v_ids, '{}'), left(p_args ->> 'note', 2000), t.allow_opus and v_pb.opus_allowed,
            'handoff:' || t.id || ':' || v_pb.key)
    on conflict (dedupe_key) do nothing
    returning id into v_new;
    insert into public.ag_steps (run_id, tool, args_hash, ok, summary)
    values (p_run, p_tool, private.ag_hash(p_args), v_new is not null, 'Handoff to ' || v_target_agent.name);
    return jsonb_build_object('ok', v_new is not null, 'task_id', v_new);

  elsif p_tool = 'ask_director' then
    if coalesce(btrim(p_args ->> 'question'), '') = '' then
      return jsonb_build_object('ok', false, 'error', 'empty_question');
    end if;
    update public.ag_tasks set question = left(p_args ->> 'question', 2000) where id = t.id;
    insert into public.ag_steps (run_id, tool, args_hash, ok, summary) values (p_run, p_tool, private.ag_hash(p_args), true, 'Asked the director a question');
    return jsonb_build_object('ok', true);
  end if;

  insert into public.ag_steps (run_id, tool, args_hash, ok, summary) values (p_run, left(p_tool, 60), private.ag_hash(p_args), false, 'Unknown tool');
  return jsonb_build_object('ok', false, 'error', 'unknown_tool');
end;
$$;

-- Before every AI call: reserve the worst-case cost against every limit.
create function agent_api.budget_reserve(p_run uuid, p_token text, p_model text, p_estimate_usd numeric, p_searches integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c jsonb := private.ag_check(p_run, p_token, null);
  t public.ag_tasks;
  a public.ag_agents;
  pb public.ag_playbooks;
  s public.ag_settings;
  m public.mkt_settings;
  v_res uuid := gen_random_uuid();
  v_run_cost numeric;
  v_ceiling numeric;
  v_opus boolean;
begin
  if not (c ->> 'ok')::boolean then return c; end if;
  t := jsonb_populate_record(null::public.ag_tasks, c -> 'task');
  a := jsonb_populate_record(null::public.ag_agents, c -> 'agent');
  select * into pb from public.ag_playbooks where key = t.playbook_key;
  select * into s from public.ag_settings;
  select * into m from public.mkt_settings;
  p_estimate_usd := greatest(coalesce(p_estimate_usd, 0), 0);
  p_searches := greatest(coalesce(p_searches, 0), 0);

  if p_model not in (m.ai_model_utility, m.ai_model_routine, m.ai_model_complex) then
    return jsonb_build_object('ok', false, 'error', 'model_not_configured');
  end if;
  v_opus := p_model = m.ai_model_complex and p_model not in (m.ai_model_utility, m.ai_model_routine);
  if v_opus and not (t.allow_opus and pb.opus_allowed) then
    return jsonb_build_object('ok', false, 'error', 'opus_not_allowed');
  end if;
  if p_searches > 0 and not ('web_search' = any (a.tools)) then
    return jsonb_build_object('ok', false, 'error', 'not_permitted');
  end if;
  if private.ag_spent(null) + p_estimate_usd > m.ai_monthly_cap_usd then
    return jsonb_build_object('ok', false, 'error', 'budget', 'scope', 'month');
  end if;
  if private.ag_spent(a.key) + p_estimate_usd > a.monthly_cap_usd then
    return jsonb_build_object('ok', false, 'error', 'budget', 'scope', 'agent');
  end if;
  select coalesce(sum(case when u.entry = 'settle' then u.cost_usd end), 0)
       + coalesce(sum(case when u.entry = 'reserve' and not exists (select 1 from public.ag_usage z where z.entry = 'settle' and z.reservation_id = u.reservation_id) then u.cost_usd end), 0)
    into v_run_cost
    from public.ag_usage u where u.run_id = p_run;
  v_ceiling := case when t.allow_opus and pb.opus_allowed then s.run_ceiling_opus_usd else s.run_ceiling_usd end;
  if v_run_cost + p_estimate_usd > v_ceiling then
    return jsonb_build_object('ok', false, 'error', 'budget', 'scope', 'run');
  end if;
  if p_searches > least(pb.max_searches, m.research_max_searches_per_run)
     or private.ag_searches_this_month() + p_searches > m.research_max_searches_per_month then
    return jsonb_build_object('ok', false, 'error', 'budget', 'scope', 'searches');
  end if;
  insert into public.ag_usage (run_id, agent_key, entry, reservation_id, model, searches, cost_usd)
  values (p_run, a.key, 'reserve', v_res, p_model, p_searches, p_estimate_usd);
  return jsonb_build_object('ok', true, 'reservation_id', v_res);
end;
$$;

create function agent_api.budget_settle(p_run uuid, p_token text, p_reservation uuid, p_model text,
  p_input integer, p_output integer, p_cache_read integer, p_cache_write integer, p_searches integer,
  p_cost_usd numeric, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare c jsonb := private.ag_check(p_run, p_token, null);
begin
  if not (c ->> 'ok')::boolean then return c; end if;
  if not exists (select 1 from public.ag_usage where reservation_id = p_reservation and entry = 'reserve' and run_id = p_run) then
    return jsonb_build_object('ok', false, 'error', 'unknown_reservation');
  end if;
  insert into public.ag_usage (run_id, agent_key, entry, reservation_id, model, input_tokens, output_tokens,
                               cache_read_tokens, cache_write_tokens, searches, cost_usd, request_id)
  values (p_run, c -> 'agent' ->> 'key', 'settle', p_reservation, p_model, greatest(p_input, 0), greatest(p_output, 0),
          greatest(coalesce(p_cache_read, 0), 0), greatest(coalesce(p_cache_write, 0), 0), greatest(coalesce(p_searches, 0), 0),
          greatest(p_cost_usd, 0), left(p_request_id, 200))
  on conflict do nothing;
  update public.ag_runs set cost_usd = cost_usd + greatest(p_cost_usd, 0) where id = p_run;
  return jsonb_build_object('ok', true);
end;
$$;
create unique index ag_usage_one_settle on public.ag_usage (reservation_id) where entry = 'settle';

-- End a run. 'retry' backs off and re-queues (or fails after the last attempt).
create function agent_api.finish(p_run uuid, p_token text, p_outcome text, p_error_class text default null,
  p_error_message text default null, p_retry_in_seconds integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.ag_runs;
  t public.ag_tasks;
  v_status text;
begin
  select * into r from public.ag_runs where id = p_run;
  if r.id is null or r.finished_at is not null
     or r.lease_hash <> encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'not_leased');
  end if;
  select * into t from public.ag_tasks where id = r.task_id for update;
  if t.status <> 'running' then
    return jsonb_build_object('ok', false, 'error', 'not_leased');
  end if;
  if p_outcome not in ('done', 'retry', 'failed', 'waiting', 'paused_budget') then
    return jsonb_build_object('ok', false, 'error', 'bad_outcome');
  end if;
  v_status := case p_outcome
    when 'done' then 'done'
    when 'waiting' then 'waiting'
    when 'paused_budget' then 'paused_budget'
    when 'failed' then 'failed'
    when 'retry' then case when t.attempts >= t.max_attempts then 'failed' else 'queued' end
  end;
  update public.ag_runs set finished_at = clock_timestamp(),
         outcome = case when p_outcome = 'retry' and v_status = 'failed' then 'failed' else p_outcome end,
         error_class = p_error_class, error_message = left(p_error_message, 500)
   where id = p_run;
  update public.ag_tasks set status = v_status, lease_until = null, lease_owner = null,
         next_attempt_at = case when v_status = 'queued' then now() + make_interval(secs => greatest(coalesce(p_retry_in_seconds, 60), 0)) else next_attempt_at end,
         last_error = case when p_outcome = 'done' then null else left(p_error_message, 500) end,
         finished_at = case when v_status in ('done', 'failed') then now() end
   where id = t.id;
  return jsonb_build_object('ok', true, 'status', v_status);
end;
$$;

-- Scheduled work and housekeeping, run at each worker pass.
create function agent_api.enqueue_due()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ag_settings;
  v_local timestamp := now() at time zone 'America/Chicago';
  v_created integer := 0;
  v_expired integer;
begin
  select * into s from public.ag_settings;
  update public.ag_outputs set status = 'expired' where status = 'pending' and expires_at is not null and expires_at < now();
  get diagnostics v_expired = row_count;
  if s.enabled and s.briefing_enabled and extract(hour from v_local) >= s.briefing_hour
     and (select enabled from public.ag_agents where key = 'chief_of_staff') then
    insert into public.ag_tasks (title, brief, agent_key, playbook_key, line, priority, trigger, dedupe_key)
    values ('Daily briefing ' || to_char(v_local, 'Mon DD'),
            'Write today''s director briefing.', 'chief_of_staff', 'cos_daily_briefing', 'studio', 6, 'schedule',
            'briefing:' || to_char(v_local, 'YYYY-MM-DD'))
    on conflict (dedupe_key) do nothing;
    get diagnostics v_created = row_count;
  end if;
  return jsonb_build_object('ok', true, 'briefings_created', v_created, 'proposals_expired', v_expired);
end;
$$;

revoke all on all functions in schema agent_api from public;
grant execute on all functions in schema agent_api to collective_runtime;
revoke all on function private.ag_check(uuid, text, text), private.ag_read(text, jsonb, public.ag_tasks),
                       private.ag_spent(text), private.ag_searches_this_month(), private.ag_hash(jsonb),
                       private.ag_month_start() from public;

-- ---------------------------------------------------------------------------
-- The director's actions (signed-in owner only; enforced here)
-- ---------------------------------------------------------------------------
create function private.ag_require_director()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_owner() or private.is_trusted_server()
     or coalesce(nullif(current_setting('role', true), ''), 'none') <> 'authenticated' then
    raise exception 'Only the director, signed in, can do this' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- Ask the Collective. Routed by the Chief of Staff unless a playbook is named.
create function public.collective_request(p_text text, p_production uuid default null, p_playbook text default null,
  p_allow_opus boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pb public.ag_playbooks;
  v_id uuid;
  v_key text;
  v_recent integer;
begin
  perform private.ag_require_director();
  if coalesce(btrim(p_text), '') = '' or length(p_text) > 8000 then
    raise exception 'Write a request of up to 8,000 characters' using errcode = 'check_violation';
  end if;
  select count(*) into v_recent from public.ag_tasks where trigger = 'request' and created_at > now() - interval '1 minute';
  if v_recent >= (select requests_per_minute from public.ag_settings) then
    raise exception 'Too many requests in a minute; try again shortly' using errcode = 'check_violation';
  end if;
  if p_playbook is not null then
    select * into v_pb from public.ag_playbooks where key = p_playbook and enabled and routable;
    if v_pb.key is null then raise exception 'Unknown playbook' using errcode = 'check_violation'; end if;
  else
    select * into v_pb from public.ag_playbooks where key = 'cos_route';
  end if;
  -- The same request within the same 10 minutes is one task.
  v_key := 'request:' || encode(sha256(convert_to(lower(btrim(p_text)) || '|' || coalesce(p_production::text, '') || '|' || v_pb.key, 'UTF8')), 'hex')
           || ':' || floor(extract(epoch from now()) / 600)::bigint;
  insert into public.ag_tasks (title, brief, agent_key, playbook_key, production_id, line, trigger, requested_by, allow_opus, dedupe_key, priority)
  values (left(regexp_replace(btrim(p_text), '\s+', ' ', 'g'), 120), btrim(p_text), v_pb.agent_key, v_pb.key, p_production,
          v_pb.line, 'request', auth.uid(), coalesce(p_allow_opus, false), v_key, 7)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.ag_tasks where dedupe_key = v_key;
  end if;
  return v_id;
end;
$$;

-- Accept or reject a proposal. Accepting creates a DRAFT in the real module.
create function public.collective_decide(p_output uuid, p_decision text, p_edits jsonb default null, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ag_outputs;
  b jsonb;
  v_table text;
  v_id uuid;
  v_idea jsonb;
  v_var jsonb;
  v_i integer := 0;
  v_notes text;
  v_ledger text;
begin
  perform private.ag_require_director();
  select * into o from public.ag_outputs where id = p_output for update;
  if o.id is null then raise exception 'Unknown proposal' using errcode = 'no_data_found'; end if;
  if o.status not in ('pending', 'duplicate') then
    return jsonb_build_object('ok', true, 'status', o.status, 'promoted_table', o.promoted_table, 'promoted_id', o.promoted_id);
  end if;

  if p_decision = 'reject' then
    update public.ag_outputs set status = 'rejected', reject_reason = left(p_reason, 2000), decided_by = auth.uid(), decided_at = now()
     where id = o.id;
    update public.ag_tasks set status = 'cancelled', finished_at = now()
     where wait_for_task = o.task_id and status = 'blocked'
       and not exists (select 1 from public.ag_outputs x where x.task_id = o.task_id and x.status in ('pending', 'accepted', 'edited_accepted') and x.id <> o.id);
    return jsonb_build_object('ok', true, 'status', 'rejected');
  elsif p_decision <> 'accept' then
    raise exception 'Decision must be accept or reject' using errcode = 'check_violation';
  end if;

  b := o.body || coalesce(p_edits, '{}');
  -- The source ledger and rights travel with the draft, as text in its notes.
  select string_agg(format('[%s] %s%s', replace(l ->> 'claim_kind', '_', ' '), l ->> 'claim',
                           coalesce(' (' || (l ->> 'source_url') || ')', '')), chr(10))
    into v_ledger
    from jsonb_array_elements(case when jsonb_typeof(b -> 'ledger') = 'array' then b -> 'ledger' else '[]' end) l;

  if o.kind = 'idea' then
    insert into public.mkt_ideas (title, hook, description, category, track, tags, platforms, formats, visual_direction, origin, status, source, source_id)
    values (left(coalesce(b ->> 'title', o.title), 200), left(b ->> 'hook', 500), left(b ->> 'description', 5000),
            nullif(b ->> 'category', ''), coalesce(nullif(b ->> 'track', ''), 'evergreen'),
            coalesce((select array_agg(left(x, 60)) from jsonb_array_elements_text(coalesce(b -> 'tags', '[]')) x), '{}'),
            coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(b -> 'platforms', '[]')) x), '{}'),
            left(b ->> 'formats', 300), left(b ->> 'visual_direction', 2000), 'ai', 'new', 'collective', o.id::text)
    on conflict (source, source_id) where source is not null do nothing
    returning id into v_id;
    v_table := 'mkt_ideas';
    if v_id is null then select id into v_id from public.mkt_ideas where source = 'collective' and source_id = o.id::text; end if;

  elsif o.kind = 'campaign_concept' then
    v_notes := concat_ws(chr(10) || chr(10),
      'From the BLEUSKM Collective (' || coalesce(o.line, 'studio') || '). Concept, not yet approved for production.',
      nullif(b ->> 'concept', ''), nullif(b ->> 'structure', ''), nullif(b ->> 'rights_and_assets', ''),
      case when v_ledger is not null then 'Source ledger:' || chr(10) || v_ledger end);
    insert into public.mkt_campaigns (type, name, objective, audience, category, status, notes, source, source_id)
    values (coalesce(nullif(b ->> 'campaign_type', ''), case when o.line = 'for_hire' then 'commercial_acquisition' else 'studio_brand' end),
            left(coalesce(b ->> 'name', o.title), 200), left(b ->> 'objective', 2000), left(b ->> 'audience', 2000),
            nullif(b ->> 'category', ''), 'planning', left(v_notes, 10000), 'collective', o.id::text)
    on conflict (source, source_id) where source is not null do nothing
    returning id into v_id;
    v_table := 'mkt_campaigns';
    if v_id is null then select id into v_id from public.mkt_campaigns where source = 'collective' and source_id = o.id::text; end if;
    for v_idea in select * from jsonb_array_elements(case when jsonb_typeof(b -> 'ideas') = 'array' then b -> 'ideas' else '[]' end) loop
      insert into public.mkt_ideas (title, hook, description, track, visual_direction, origin, status, campaign_id, source, source_id)
      values (left(v_idea ->> 'title', 200), left(v_idea ->> 'hook', 500), left(v_idea ->> 'description', 5000),
              case when o.line = 'for_hire' then 'commercial' when o.line = 'originals' then 'film' else 'evergreen' end,
              left(v_idea ->> 'visual_direction', 2000), 'ai', 'new', v_id, 'collective', o.id::text || ':' || v_i)
      on conflict (source, source_id) where source is not null do nothing;
      v_i := v_i + 1;
    end loop;

  elsif o.kind = 'content_draft' then
    v_notes := concat_ws(chr(10) || chr(10),
      'From the BLEUSKM Collective. Draft: still needs your normal review and approval before publishing.',
      case when b ? 'suggested_date' then 'Suggested date: ' || (b ->> 'suggested_date') end,
      nullif(b ->> 'assets_and_rights', ''),
      case when v_ledger is not null then 'Source ledger:' || chr(10) || v_ledger end,
      nullif(b ->> 'credits', ''));
    insert into public.mkt_content (title, category, campaign_id, idea_id, series_id, status, planned_at, notes, source, source_id)
    values (left(coalesce(b ->> 'title', o.title), 200), coalesce(nullif(b ->> 'category', ''), 'evergreen_editorial'),
            (select id from public.mkt_campaigns where id = nullif(b ->> 'campaign_id', '')::uuid),
            (select id from public.mkt_ideas where id = nullif(b ->> 'idea_id', '')::uuid),
            (select id from public.mkt_series where id = nullif(b ->> 'series_id', '')::uuid),
            'draft',
            case when coalesce((p_edits ->> 'use_suggested_date')::boolean, false) and b ? 'suggested_date'
                 then ((b ->> 'suggested_date') || ' 12:00')::timestamp at time zone 'America/Chicago' end,
            left(v_notes, 10000), 'collective', o.id::text)
    on conflict (source, source_id) where source is not null do nothing
    returning id into v_id;
    v_table := 'mkt_content';
    if v_id is null then
      select id into v_id from public.mkt_content where source = 'collective' and source_id = o.id::text;
    else
      for v_var in select * from jsonb_array_elements(case when jsonb_typeof(b -> 'variants') = 'array' then b -> 'variants' else '[]' end) loop
        insert into public.mkt_content_variants (content_id, platform, custom_platform, format, caption, script, hashtags, cta, carousel_outline, media_notes, source, source_id)
        values (v_id, v_var ->> 'platform', case when v_var ->> 'platform' = 'custom' then left(v_var ->> 'custom_platform', 80) end,
                nullif(v_var ->> 'format', ''), left(v_var ->> 'caption', 5000), left(v_var ->> 'script', 20000),
                left(v_var ->> 'hashtags', 2000), left(v_var ->> 'cta', 500), left(v_var ->> 'carousel_outline', 10000),
                left(v_var ->> 'media_notes', 5000), 'collective', o.id::text || ':' || (v_var ->> 'platform'))
        on conflict do nothing;
      end loop;
    end if;
  else
    v_table := null;   -- treatments, studies, notes and briefings stay in the Collective as accepted documents
  end if;

  update public.ag_outputs set status = case when p_edits is null or p_edits = '{}' then 'accepted' else 'edited_accepted' end,
         edited_body = case when p_edits is null or p_edits = '{}' then null else b end,
         decided_by = auth.uid(), decided_at = now(), promoted_table = v_table, promoted_id = v_id
   where id = o.id;
  -- Work waiting on this acceptance can start, and receives the accepted proposal.
  update public.ag_tasks set status = 'queued', next_attempt_at = now(), input_refs = input_refs || o.id
   where wait_for_task = o.task_id and status = 'blocked';
  if v_table is not null then
    perform private.log_activity('marketing', null, null, 'collective.accepted',
      left('Accepted from the Collective: ' || o.title, 500), v_table, v_id, jsonb_build_object('proposal', o.id, 'agent', o.agent_key));
  end if;
  return jsonb_build_object('ok', true, 'status', 'accepted', 'promoted_table', v_table, 'promoted_id', v_id);
end;
$$;

create function public.collective_task_action(p_task uuid, p_action text, p_answer text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare t public.ag_tasks;
begin
  perform private.ag_require_director();
  select * into t from public.ag_tasks where id = p_task for update;
  if t.id is null then raise exception 'Unknown task' using errcode = 'no_data_found'; end if;
  if p_action = 'answer' and t.status = 'waiting' then
    update public.ag_tasks set answer = left(p_answer, 4000), status = 'queued', next_attempt_at = now(), attempts = 0 where id = t.id;
  elsif p_action = 'approve_plan' and t.status = 'awaiting_approval' then
    update public.ag_tasks set status = case when wait_for_task is null then 'queued' else 'blocked' end, next_attempt_at = now()
     where parent_id = t.parent_id and status = 'awaiting_approval';
  elsif p_action = 'retry' and t.status in ('failed', 'paused_budget') then
    update public.ag_tasks set status = 'queued', attempts = 0, next_attempt_at = now(), finished_at = null where id = t.id;
  elsif p_action = 'cancel' and t.status in ('queued', 'waiting', 'blocked', 'awaiting_approval', 'paused_budget', 'failed') then
    update public.ag_tasks set status = 'cancelled', finished_at = now() where id = t.id or (t.status = 'awaiting_approval' and parent_id = t.parent_id and status = 'awaiting_approval');
  else
    raise exception 'That action isn''t available for this task now' using errcode = 'check_violation';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.collective_request(text, uuid, text, boolean), public.collective_decide(uuid, text, jsonb, text),
                       public.collective_task_action(uuid, text, text), private.ag_require_director() from public;
grant execute on function public.collective_request(text, uuid, text, boolean), public.collective_decide(uuid, text, jsonb, text),
                          public.collective_task_action(uuid, text, text) to authenticated;
