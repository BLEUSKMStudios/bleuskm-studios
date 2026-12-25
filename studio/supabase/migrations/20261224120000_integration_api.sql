-- Read-only integration API for Rocky's dashboard (production-only
-- restructure, steps 2 and 3).
--
-- The API signs in as rocky_dashboard_readonly, a login with NO table
-- privileges. It can run one function, integration_api.call, which checks the
-- access token, its scope, the productions it may see and the rate limits
-- inside the database, writes the access log, and returns approved fields
-- only. Without a valid token the login can read nothing.
--
-- Never returned: names, emails, phone numbers, message text, notes, ratings,
-- files, links to files, contracts, budgets.
--
-- Additive: new schemas, functions and one login, plus an updated_at column on
-- production_stages and intake_submissions so changes can be noticed. No
-- existing data, policy or permission changes. It starts switched OFF, with no
-- token and no production shared. The login has no password: Zaria sets it
-- separately, outside this repository.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'rocky_dashboard_readonly') then
    create role rocky_dashboard_readonly nologin noinherit;
  end if;
end;
$$;
alter role rocky_dashboard_readonly set statement_timeout = '5s';

-- ---------------------------------------------------------------------------
-- When did it last change? Two production tables had no answer.
-- ---------------------------------------------------------------------------
alter table public.production_stages  add column updated_at timestamptz not null default now();
alter table public.intake_submissions add column updated_at timestamptz not null default now();
create trigger production_stages_touch before update on public.production_stages
  for each row execute function private.touch_updated_at();
create trigger intake_submissions_touch before update on public.intake_submissions
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- The API's own records. Schema "integration" is not reachable from the web
-- (PostgREST serves only public) and nobody is granted anything on it.
-- ---------------------------------------------------------------------------
create schema integration;
create schema integration_api;
revoke all on schema integration, integration_api from public;
grant usage on schema integration_api to rocky_dashboard_readonly;

create table integration.clients (
  id                uuid primary key default gen_random_uuid(),
  name              text not null unique check (name ~ '^[a-z][a-z0-9-]{2,60}$'),
  enabled           boolean not null default false,
  limit_per_minute  integer not null default 60   check (limit_per_minute between 1 and 600),
  limit_per_day     integer not null default 2000 check (limit_per_day between 1 and 100000),
  updated_at        timestamptz not null default now()
);
insert into integration.clients (name) values ('rocky-dashboard-readonly');

-- Productions this client may see. A new production is hidden until added.
create table integration.client_productions (
  client_id      uuid not null references integration.clients (id) on delete cascade,
  production_id  uuid not null references public.productions (id) on delete cascade,
  granted_at     timestamptz not null default now(),
  primary key (client_id, production_id)
);

-- Tokens: the SHA-256 hash only. The token itself is shown once and never stored.
create table integration.credentials (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references integration.clients (id) on delete cascade,
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes        text[] not null check (cardinality(scopes) > 0 and scopes <@ array[
                  'summary:read', 'tasks:read', 'submissions:read', 'inquiries:read', 'projects:read']),
  issued_by     uuid references public.profiles (id) on delete set null,
  issued_at     timestamptz not null default now(),
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  last_used_at  timestamptz,
  constraint credentials_lifetime check (expires_at > issued_at and expires_at <= issued_at + interval '90 days 1 minute')
);

-- Who asked for what, when, and the outcome. Never the token or the data.
create table integration.access_log (
  id             bigint generated always as identity primary key,
  at             timestamptz not null default now(),
  client_id      uuid references integration.clients (id) on delete set null,
  credential_id  uuid references integration.credentials (id) on delete set null,
  actor_id       uuid,                     -- set for changes made in Settings
  request_id     uuid,
  endpoint       text not null check (length(endpoint) <= 60),
  outcome        text not null check (length(outcome) <= 40),
  records        integer,
  address_hash   text check (address_hash ~ '^[0-9a-f]{32}$')
);
create index access_log_at on integration.access_log (at desc);

create table integration.rate_counters (
  key           text not null,
  window_start  timestamptz not null,
  n             integer not null default 1,
  primary key (key, window_start)
);

create function integration.log_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Rows leave only through the 12-month clean-up, or by clearing a reference
  -- when a deleted credential or client is cascaded.
  if tg_op = 'DELETE' then
    if old.at < now() - interval '12 months' then return old; end if;
  elsif (new.id, new.at, new.endpoint, new.outcome, new.records, new.request_id, new.actor_id, new.address_hash)
        is not distinct from (old.id, old.at, old.endpoint, old.outcome, old.records, old.request_id, old.actor_id, old.address_hash)
    and (new.client_id is null or new.client_id = old.client_id)
    and (new.credential_id is null or new.credential_id = old.credential_id) then
    return new;
  end if;
  raise exception 'The integration access log can''t be changed' using errcode = 'check_violation';
end;
$$;
create trigger access_log_append_only before update or delete on integration.access_log
  for each row execute function integration.log_append_only();

-- Counts this call in its window and returns the running total.
create function integration.hit(p_key text, p_seconds integer)
returns integer
language sql
set search_path = ''
as $$
  insert into integration.rate_counters as c (key, window_start)
  values (p_key, to_timestamp(floor(extract(epoch from now()) / p_seconds) * p_seconds))
  on conflict (key, window_start) do update set n = c.n + 1
  returning n;
$$;

create function integration.wait_seconds(p_seconds integer)
returns integer
language sql
stable
set search_path = ''
as $$ select greatest(1, ceil(p_seconds - mod(extract(epoch from now()), p_seconds))::integer); $$;

-- ---------------------------------------------------------------------------
-- The approved fields, and nothing else. "changed" also moves when something
-- shown with the record changes (its production, call or role), or when the
-- production is newly shared, so a client polling for changes never misses it.
-- ---------------------------------------------------------------------------
create function integration.records(p_client uuid, p_kind text)
returns table (id uuid, project_id uuid, changed timestamptz, body jsonb)
language sql
stable
set search_path = ''
as $$
  with shared as (
    select p.id, p.slug, p.title, p.type, p.status, p.current_stage, p.start_date, p.end_date,
           greatest(p.updated_at, cp.granted_at) as changed, cp.granted_at
      from integration.client_productions cp
      join public.productions p on p.id = cp.production_id
     where cp.client_id = p_client
  )
  select s.id, s.id,
         greatest(s.changed, (select max(st.updated_at) from public.production_stages st where st.production_id = s.id)),
         jsonb_build_object('title', s.title, 'type', s.type, 'status', s.status, 'current_stage', s.current_stage,
           'start_date', s.start_date, 'end_date', s.end_date,
           'stages', (select coalesce(jsonb_agg(jsonb_build_object('stage', st.stage, 'status', st.status) order by st.stage), '[]')
                        from public.production_stages st
                       where st.production_id = s.id and st.stage not in ('marketing', 'analytics')),
           'path', '/productions/' || s.slug)
    from shared s where p_kind = 'projects'
  union all
  select t.id, s.id, greatest(t.updated_at, s.changed),
         jsonb_build_object('title', t.title, 'status', t.status, 'stage', t.stage, 'due_on', t.due_on,
           'completed_on', t.completed_on, 'project', jsonb_build_object('id', s.id, 'title', s.title),
           'path', '/tracking/' || t.id)
    from public.production_tasks t join shared s on s.id = t.production_id
   where p_kind = 'tasks'
  union all
  select a.id, s.id, greatest(a.updated_at, s.changed, r.updated_at, c.updated_at),
         jsonb_build_object('kind', case when c.public_slug ~ '-crew$' then 'crew' else 'cast' end,
           'status', a.status, 'role', r.name, 'project', jsonb_build_object('id', s.id, 'title', s.title),
           'received_at', a.submitted_at, 'path', '/productions/' || s.slug || '/casting/applicants/' || a.id)
    from public.casting_applications a
    join shared s on s.id = a.production_id
    join public.casting_roles r on r.id = a.role_id
    join public.casting_calls c on c.id = a.call_id
   where p_kind = 'submissions'
  union all
  -- The general crew form. A crew application to a call also leaves an intake
  -- row; that one is linked to the application above and isn't counted twice.
  select i.id, s.id, greatest(i.updated_at, s.changed),
         jsonb_build_object('kind', 'crew_general', 'status', 'received', 'role', null,
           'project', case when s.id is not null then jsonb_build_object('id', s.id, 'title', s.title) end,
           'received_at', i.received_at, 'path', '/contacts' || coalesce('/' || i.contact_id, ''))
    from public.intake_submissions i left join shared s on s.id = i.production_id
   where p_kind = 'submissions' and i.kind = 'crew' and i.status <> 'spam'
     and i.subject_table is distinct from 'casting_applications'
     and (i.production_id is null or s.id is not null)
  union all
  select i.id, s.id, greatest(i.updated_at, s.changed),
         jsonb_build_object('kind', case i.kind when 'client_inquiry' then 'project_inquiry' else 'general_inquiry' end,
           -- One of the form's own choices, or Other. Never what a visitor typed.
           'type', case when i.kind = 'inquiry' then 'General'
                        when rtrim(i.payload ->> 'Project Type', '"') = any (array['Creative Direction', 'Music Video Production',
                          'Short Film Production', 'Feature Film', 'Photography + Visuals', 'Post-Production',
                          'Brand Development + Content', 'Branded Film / Commercial', 'Documentary'])
                        then rtrim(i.payload ->> 'Project Type', '"') else 'Other' end,
           'status', 'received', 'received_at', i.received_at, 'path', '/contacts' || coalesce('/' || i.contact_id, ''))
    from public.intake_submissions i left join shared s on s.id = i.production_id
   where p_kind = 'inquiries' and i.kind in ('inquiry', 'client_inquiry') and i.status <> 'spam'
     and (i.production_id is null or s.id is not null);
$$;

create function integration.summary(p_client uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with d as (select (now() at time zone 'America/Chicago')::date as today),
  p as (select * from integration.records(p_client, 'projects')),
  t as (select r.project_id, r.body ->> 'status' as status, (r.body ->> 'due_on')::date as due from integration.records(p_client, 'tasks') r),
  s as (select r.project_id, r.body ->> 'kind' as kind, r.body ->> 'status' as status, (r.body ->> 'received_at')::timestamptz as at
          from integration.records(p_client, 'submissions') r),
  q as (select r.body ->> 'type' as type, (r.body ->> 'received_at')::timestamptz as at from integration.records(p_client, 'inquiries') r)
  select jsonb_build_object(
    'projects', jsonb_build_object('total', (select count(*) from p),
      'by_status', (select coalesce(jsonb_object_agg(k, n), '{}') from (select body ->> 'status' as k, count(*) as n from p group by 1) x)),
    'tasks', (select jsonb_build_object('open', count(*) filter (where status <> 'done'),
      'overdue', count(*) filter (where status <> 'done' and due < d.today),
      'due_next_7_days', count(*) filter (where status <> 'done' and due between d.today and d.today + 7),
      'blocked', count(*) filter (where status = 'blocked')) from d left join t on true),
    'submissions', jsonb_build_object('total', (select count(*) from s),
      'awaiting_review', (select count(*) from s where status = 'submitted'),
      'received_last_7_days', (select count(*) from s where at >= now() - interval '7 days'),
      'by_kind', (select coalesce(jsonb_object_agg(k, n), '{}') from (select kind as k, count(*) as n from s group by 1) x),
      'by_status', (select coalesce(jsonb_object_agg(k, n), '{}') from (select status as k, count(*) as n from s group by 1) x)),
    'inquiries', jsonb_build_object(
      'received_last_7_days', (select count(*) from q where at >= now() - interval '7 days'),
      'received_last_30_days', (select count(*) from q where at >= now() - interval '30 days'),
      'by_type', (select coalesce(jsonb_object_agg(k, n), '{}') from (select type as k, count(*) as n from q group by 1) x)),
    'by_project', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.body ->> 'title',
        'open_tasks', (select count(*) from t where t.project_id = p.id and t.status <> 'done'),
        'submissions', (select count(*) from s where s.project_id = p.id)) order by p.body ->> 'title', p.id), '[]') from p));
$$;

-- ---------------------------------------------------------------------------
-- The one function the API login can run. It returns a refusal instead of
-- raising, so refused calls stay in the access log and the counters.
-- ---------------------------------------------------------------------------
create function integration_api.call(p_token_hash text, p_endpoint text, p_params jsonb default '{}',
                                     p_request uuid default null, p_address_hash text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c integration.credentials;
  cl integration.clients;
  v_n integer;
  v_day integer;
  v_as_of timestamptz := now();
  v_since timestamptz;
  v_after_t timestamptz;
  v_after_i uuid;
  v_limit integer;
  v_project uuid;
  v_ids boolean;
  v_total integer;
  v_rows jsonb;
  v_more boolean;
  v_address text := case when p_address_hash ~ '^[0-9a-f]{32}$' then p_address_hash end;
begin
  if p_endpoint is null or p_endpoint not in ('health', 'summary', 'tasks', 'submissions', 'inquiries', 'projects') then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  -- 1. The token. Unknown, expired and revoked all look the same outside.
  select * into c from integration.credentials where token_hash = p_token_hash;
  if c.id is null or c.revoked_at is not null or c.expires_at <= now() then
    v_n := integration.hit('address:' || coalesce(v_address, 'unknown'), 600);
    if v_n <= 11 then
      insert into integration.access_log (client_id, credential_id, request_id, endpoint, outcome, address_hash)
      values (c.client_id, c.id, p_request, p_endpoint,
              case when v_n = 11 then 'too_many_failures' when c.id is null then 'unknown_token'
                   when c.revoked_at is not null then 'revoked_token' else 'expired_token' end, v_address);
    end if;
    if v_n > 10 then return jsonb_build_object('ok', false, 'code', 'rate_limited', 'retry_after', integration.wait_seconds(600)); end if;
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  select * into cl from integration.clients where id = c.client_id;
  if not cl.enabled then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;

  -- 2. Rate limits, per client (two tokens during a change share one budget).
  v_n := integration.hit('minute:' || cl.id, 60);
  v_day := integration.hit('day:' || cl.id, 86400);
  if v_n > cl.limit_per_minute or v_day > cl.limit_per_day then
    if v_n = cl.limit_per_minute + 1 or v_day = cl.limit_per_day + 1 then
      insert into integration.access_log (client_id, credential_id, request_id, endpoint, outcome, address_hash)
      values (cl.id, c.id, p_request, p_endpoint, 'rate_limited', v_address);
    end if;
    return jsonb_build_object('ok', false, 'code', 'rate_limited',
      'retry_after', integration.wait_seconds(case when v_day > cl.limit_per_day then 86400 else 60 end));
  end if;
  if v_day = 1 then  -- first call of the day: tidy up
    delete from integration.rate_counters where window_start < now() - interval '2 days';
    delete from integration.access_log where at < now() - interval '12 months';
  end if;

  -- 3. The scope.
  if p_endpoint <> 'health' and not (p_endpoint || ':read' = any (c.scopes)) then
    insert into integration.access_log (client_id, credential_id, request_id, endpoint, outcome, address_hash)
    values (cl.id, c.id, p_request, p_endpoint, 'insufficient_scope', v_address);
    return jsonb_build_object('ok', false, 'code', 'insufficient_scope');
  end if;
  update integration.credentials set last_used_at = now() where id = c.id;

  if p_endpoint = 'health' then
    insert into integration.access_log (client_id, credential_id, request_id, endpoint, outcome, address_hash)
    values (cl.id, c.id, p_request, p_endpoint, 'ok', v_address);
    return jsonb_build_object('ok', true, 'as_of', v_as_of, 'client', cl.name, 'scopes', to_jsonb(c.scopes), 'expires_at', c.expires_at);
  elsif p_endpoint = 'summary' then
    v_rows := integration.summary(cl.id);
    insert into integration.access_log (client_id, credential_id, request_id, endpoint, outcome, address_hash)
    values (cl.id, c.id, p_request, p_endpoint, 'ok', v_address);
    return jsonb_build_object('ok', true, 'as_of', v_as_of, 'data', v_rows);
  end if;

  -- 4. The lists. Pages are ordered by (changed, id) up to a fixed as_of; the
  -- ids view is ordered by id alone, so a record edited meanwhile can't slip.
  begin
    v_since   := (p_params ->> 'updated_since')::timestamptz;
    v_as_of   := least(coalesce((p_params ->> 'as_of')::timestamptz, now()), now());
    v_after_t := (p_params ->> 'after_changed')::timestamptz;
    v_after_i := (p_params ->> 'after_id')::uuid;
    v_limit   := least(greatest(coalesce((p_params ->> 'limit')::integer, 50), 1), 100);
    v_project := (p_params ->> 'project_id')::uuid;
    v_ids     := coalesce(p_params ->> 'view', 'full') = 'ids';
  exception when others then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end;
  if v_project is not null and not exists (
    select 1 from integration.client_productions where client_id = cl.id and production_id = v_project) then
    insert into integration.access_log (client_id, credential_id, request_id, endpoint, outcome, address_hash)
    values (cl.id, c.id, p_request, p_endpoint, 'hidden_project', v_address);
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  with m as materialized (
    select r.* from integration.records(cl.id, p_endpoint) r
     where (v_project is null or r.project_id = v_project)
       and (v_ids or r.changed <= v_as_of)
       and (v_since is null or r.changed >= v_since)
  ), page as (
    select * from m
     where v_after_i is null or case when v_ids then m.id > v_after_i else (m.changed, m.id) > (v_after_t, v_after_i) end
     order by case when not v_ids then m.changed end, m.id
     limit v_limit + 1
  ), numbered as (
    select page.*, row_number() over (order by case when not v_ids then page.changed end, page.id) as rn from page
  )
  select (select count(*) from m), count(*) > v_limit,
         coalesce(jsonb_agg(case when v_ids then '{}'::jsonb else body end
           || jsonb_build_object('id', id, 'updated_at', changed) order by rn) filter (where rn <= v_limit), '[]')
    into v_total, v_more, v_rows from numbered;

  insert into integration.access_log (client_id, credential_id, request_id, endpoint, outcome, records, address_hash)
  values (cl.id, c.id, p_request, p_endpoint, 'ok', jsonb_array_length(v_rows), v_address);
  return jsonb_build_object('ok', true, 'as_of', v_as_of, 'total', v_total, 'has_more', v_more, 'data', v_rows);
end;
$$;
revoke all on all functions in schema integration, integration_api from public;
grant execute on function integration_api.call(text, text, jsonb, uuid, text) to rocky_dashboard_readonly;

-- ---------------------------------------------------------------------------
-- Settings, Integrations: Zaria's own signed-in session with her second
-- factor. Nobody else, and never the server key.
-- ---------------------------------------------------------------------------
create function integration.require_director()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not private.is_owner() or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') <> 'aal2' then
    raise exception 'Only the studio owner, signed in with the second step, can manage integrations' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke all on function integration.require_director() from public;

create function public.integration_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare cl integration.clients;
begin
  perform integration.require_director();
  select * into cl from integration.clients where name = 'rocky-dashboard-readonly';
  return jsonb_build_object('client', cl.name, 'enabled', cl.enabled,
    'productions', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'shared', cp.production_id is not null) order by p.title), '[]')
                      from public.productions p left join integration.client_productions cp on cp.production_id = p.id and cp.client_id = cl.id),
    'credentials', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'scopes', scopes, 'issued_at', issued_at, 'expires_at', expires_at,
                      'revoked_at', revoked_at, 'last_used_at', last_used_at) order by issued_at desc), '[]')
                      from integration.credentials where client_id = cl.id),
    'answered_24h', (select count(*) from integration.access_log where client_id = cl.id and outcome = 'ok' and at > now() - interval '24 hours'),
    'recent', (select coalesce(jsonb_agg(to_jsonb(l) order by l.at desc), '[]') from (
                 select at, endpoint, outcome from integration.access_log where outcome <> 'ok' order by at desc limit 30) l));
end;
$$;

create function public.integration_set_access(p_enabled boolean, p_productions uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_client uuid;
begin
  perform integration.require_director();
  update integration.clients set enabled = coalesce(p_enabled, false), updated_at = now()
   where name = 'rocky-dashboard-readonly' returning id into v_client;
  delete from integration.client_productions where client_id = v_client and not (production_id = any (coalesce(p_productions, '{}')));
  insert into integration.client_productions (client_id, production_id)
  select v_client, p.id from public.productions p where p.id = any (coalesce(p_productions, '{}')) on conflict do nothing;
  insert into integration.access_log (client_id, actor_id, endpoint, outcome, records)
  values (v_client, auth.uid(), 'settings', case when p_enabled then 'access_on' else 'access_off' end,
          (select count(*) from integration.client_productions where client_id = v_client));
end;
$$;

-- Takes the hash only: the token is made in the app, shown once, and never
-- reaches the database. A token it replaces keeps working for at most 7 days.
create function public.integration_issue_token(p_token_hash text, p_days integer, p_scopes text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_client uuid; v_id uuid;
begin
  perform integration.require_director();
  if p_days is null or p_days not in (30, 90) then
    raise exception 'A token lasts 30 or 90 days' using errcode = 'check_violation';
  end if;
  select id into v_client from integration.clients where name = 'rocky-dashboard-readonly' for update;
  if (select count(*) from integration.credentials where client_id = v_client and revoked_at is null and expires_at > now()) >= 2 then
    raise exception 'Two tokens are already active. Revoke one first.' using errcode = 'check_violation';
  end if;
  update integration.credentials set expires_at = least(expires_at, now() + interval '7 days')
   where client_id = v_client and revoked_at is null and expires_at > now();
  insert into integration.credentials (client_id, token_hash, scopes, issued_by, expires_at)
  values (v_client, p_token_hash, p_scopes, auth.uid(), now() + make_interval(days => p_days)) returning id into v_id;
  insert into integration.access_log (client_id, credential_id, actor_id, endpoint, outcome) values (v_client, v_id, auth.uid(), 'settings', 'token_issued');
  return v_id;
end;
$$;

create function public.integration_revoke_token(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_client uuid;
begin
  perform integration.require_director();
  update integration.credentials set revoked_at = now() where id = p_id and revoked_at is null returning client_id into v_client;
  if v_client is null then return; end if;
  insert into integration.access_log (client_id, credential_id, actor_id, endpoint, outcome) values (v_client, p_id, auth.uid(), 'settings', 'token_revoked');
end;
$$;
revoke all on function public.integration_overview(), public.integration_set_access(boolean, uuid[]),
  public.integration_issue_token(text, integer, text[]), public.integration_revoke_token(uuid) from public, anon, service_role;
grant execute on function public.integration_overview(), public.integration_set_access(boolean, uuid[]),
  public.integration_issue_token(text, integer, text[]), public.integration_revoke_token(uuid) to authenticated;
