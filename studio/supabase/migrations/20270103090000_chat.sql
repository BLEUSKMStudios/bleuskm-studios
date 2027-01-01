-- BLEUSKM Studio OS: the internal communications network (Messages).
--
-- Direct messages, private groups, and studio, production and department
-- channels. Additive only: no existing table, policy or record changes.
--
-- Rules
--   * You read a channel only while you are in it. Direct messages and private
--     groups are readable only by the people in them, the owner included.
--   * Who belongs to a production comes from production_members. Being added
--     there joins a person to that production's channels; being revoked there
--     removes them from every channel of that production at once.
--   * Departments stay labels: a department channel gathers the production's
--     members with that label, and opens nothing else in the hub.
--   * Every write goes through a function below, which checks the caller.
--     Signed-in people have no direct write access to any chat table.
--   * Names are shown to people who share a conversation; emails, phone
--     numbers and everything else on a profile are not.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.chat_channels (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('announcement', 'team', 'admin', 'network', 'production', 'department', 'group', 'dm')),
  name            text check (length(btrim(name)) between 1 and 80),
  topic           text check (length(topic) <= 300),
  production_id   uuid references public.productions (id) on delete cascade,
  department      text check (length(btrim(department)) between 1 and 120),
  -- Who joins automatically. manual = only people who are added.
  audience        text not null default 'manual' check (audience in ('manual', 'studio', 'staff', 'admin', 'network', 'everyone', 'cast', 'crew', 'department')),
  posting         text not null default 'everyone' check (posting in ('everyone', 'managers')),
  dm_key          text unique,            -- the two people's ids, so a pair has one conversation
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz,
  archived_at     timestamptz,
  constraint chat_channel_named check (kind = 'dm' or name is not null),
  constraint chat_channel_dm check ((kind = 'dm') = (dm_key is not null)),
  constraint chat_channel_production check (
    (kind in ('production', 'department') and production_id is not null)
    or kind = 'announcement'
    or (kind not in ('production', 'department', 'announcement') and production_id is null)),
  constraint chat_channel_department check ((kind = 'department') = (department is not null)),
  constraint chat_channel_audience check (
    audience = 'manual'
    or (production_id is null and audience in ('studio', 'staff', 'admin', 'network'))
    or (production_id is not null and audience in ('everyone', 'cast', 'crew', 'department')))
);
create unique index chat_channels_name_key on public.chat_channels (production_id, lower(name)) nulls not distinct
  where kind not in ('dm', 'group') and archived_at is null;
create index chat_channels_production_idx on public.chat_channels (production_id);

create table public.chat_members (
  channel_id   uuid not null references public.chat_channels (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  source       text not null default 'manual' check (source in ('auto', 'manual')),
  -- removed = taken out by a manager, so the automatic rules don't add them back.
  status       text not null default 'active' check (status in ('active', 'removed')),
  notify       text not null default 'all' check (notify in ('all', 'mentions', 'muted')),
  last_read_at timestamptz not null default now(),
  joined_at    timestamptz not null default now(),
  added_by     uuid references public.profiles (id) on delete set null,
  primary key (channel_id, user_id)
);
create index chat_members_user_idx on public.chat_members (user_id) where status = 'active';

create table public.chat_messages (
  id            uuid primary key default gen_random_uuid(),
  channel_id    uuid not null references public.chat_channels (id) on delete cascade,
  parent_id     uuid references public.chat_messages (id) on delete cascade,
  author_id     uuid references public.profiles (id) on delete set null,
  author_name   text not null,             -- kept if the account is ever deleted
  kind          text not null default 'text' check (kind in ('text', 'availability', 'call_sheet', 'schedule', 'document')),
  body          text not null default '' check (length(body) <= 8000),
  urgent        boolean not null default false,
  ack_required  boolean not null default false,
  mentions      uuid[] not null default '{}',
  mention_all   boolean not null default false,
  dates         date[] not null default '{}' check (coalesce(array_length(dates, 1), 0) <= 31),
  ref_table     text check (ref_table in ('call_sheets', 'schedule_events', 'documents')),
  ref_id        uuid,
  reply_count   integer not null default 0,
  last_reply_at timestamptz,
  created_at    timestamptz not null default clock_timestamp(),
  edited_at     timestamptz,
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles (id) on delete set null,
  pinned_at     timestamptz,
  pinned_by     uuid references public.profiles (id) on delete set null,
  constraint chat_message_ref check ((ref_table is null) = (ref_id is null))
);
create index chat_messages_channel_idx on public.chat_messages (channel_id, created_at desc) where parent_id is null;
create index chat_messages_parent_idx on public.chat_messages (parent_id, created_at) where parent_id is not null;
create index chat_messages_pinned_idx on public.chat_messages (channel_id) where pinned_at is not null;
create index chat_messages_ref_idx on public.chat_messages (ref_table, ref_id) where ref_id is not null;
create index chat_messages_author_idx on public.chat_messages (author_id, created_at desc);

create table public.chat_attachments (
  id          uuid primary key default gen_random_uuid(),
  message_id  uuid not null references public.chat_messages (id) on delete cascade,
  channel_id  uuid not null references public.chat_channels (id) on delete cascade,
  bucket      text not null check (bucket in ('chat-files', 'production-files')),
  path        text not null check (length(path) <= 500),
  file_name   text not null check (length(file_name) between 1 and 255),
  mime_type   text check (length(mime_type) <= 150),
  size_bytes  bigint check (size_bytes >= 0),
  document_id uuid references public.documents (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index chat_attachments_message_idx on public.chat_attachments (message_id);
create index chat_attachments_channel_idx on public.chat_attachments (channel_id, created_at desc);

create table public.chat_acks (
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  at         timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table public.chat_availability (
  message_id uuid not null references public.chat_messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  answer     text not null check (answer in ('yes', 'maybe', 'no')),
  at         timestamptz not null default now(),
  primary key (message_id, user_id, day)
);

-- Phone and computer notifications. Server key only.
create table public.chat_push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (length(endpoint) <= 1000 and endpoint ~ '^https?://'),
  p256dh     text not null check (length(p256dh) <= 200),
  auth       text not null check (length(auth) <= 100),
  device     text check (length(device) <= 120),
  created_at timestamptz not null default now()
);
create index chat_push_user_idx on public.chat_push_subscriptions (user_id);

-- The studio's own notification signing key, made by the server on first use.
create table public.chat_push_key (
  only_one    boolean primary key default true check (only_one),
  public_key  text not null,
  private_key text not null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Who may do what
-- ---------------------------------------------------------------------------
create function private.chat_is_member(p_channel uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chat_members m join public.profiles p on p.id = m.user_id and p.status = 'active'
    where m.channel_id = p_channel and m.user_id = p_user and m.status = 'active');
$$;

create function private.chat_can_read(p_channel uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.chat_is_member(p_channel, auth.uid());
$$;

-- Runs the channel: its settings, its members, urgent posts, removing posts.
--   direct message: nobody. Private group: the person who started it.
--   Administrative channel: owner and coordinator, and only from inside it.
--   Production channel: owner, or Edit access to Communications on that
--   production. Studio-wide channels: owner and coordinator.
create function private.chat_can_manage(p_channel uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when private.hub_role(p_user) is null then false
      when c.kind = 'dm' then false
      when c.kind = 'group' then c.created_by = p_user and private.chat_is_member(c.id, p_user)
      when private.hub_role(p_user) in ('cast', 'crew', 'network') then false
      when c.kind = 'admin' then private.hub_role(p_user) = 'owner'
        or (private.hub_role(p_user) = 'coordinator' and private.chat_is_member(c.id, p_user))
      when c.production_id is not null then private.user_has_access(p_user, c.production_id, 'communications', 'edit')
      else private.hub_role(p_user) in ('owner', 'coordinator') end
    from public.chat_channels c where c.id = p_channel), false);
$$;

create function private.chat_on_production(p_user uuid, p_production uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.production_members pm
    where pm.user_id = p_user and pm.production_id = p_production and pm.status = 'active');
$$;

-- May this person be in this channel at all? (Checked on every add.)
create function private.chat_eligible(p_channel uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when r.role is null then false
      when r.role = 'owner' then true
      when c.kind in ('admin', 'team') then r.role in ('coordinator', 'team')
      when c.production_id is not null then
        private.chat_on_production(p_user, c.production_id)
        or (r.role in ('coordinator', 'team') and exists (
              select 1 from public.access_grants g where g.user_id = p_user and g.production_id = c.production_id))
      when c.kind = 'announcement' then r.role <> 'network'
      else true end
    from public.chat_channels c, (select private.hub_role(p_user) as role) r
    where c.id = p_channel), false);
$$;

-- Should this person be joined automatically?
create function private.chat_should_join(p_channel uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when r.role is null or c.archived_at is not null then false
      when c.audience = 'manual' then false
      when c.audience = 'studio' then r.role in ('owner', 'coordinator', 'team')
        or (r.role in ('cast', 'crew') and exists (
              select 1 from public.production_members pm where pm.user_id = p_user and pm.status = 'active'))
      when c.audience = 'staff' then r.role in ('owner', 'coordinator', 'team')
      when c.audience = 'admin' then r.role in ('owner', 'coordinator')
      when c.audience = 'network' then r.role in ('owner', 'coordinator', 'network')
      -- Production channels from here on.
      when r.role = 'owner' then true
      when r.role = 'coordinator' then private.user_has_access(p_user, c.production_id, 'communications', 'view')
      else exists (
        select 1 from public.production_members pm
        left join public.production_team t on t.id = pm.team_id
        where pm.user_id = p_user and pm.production_id = c.production_id and pm.status = 'active'
          and (c.audience = 'everyone' or pm.kind = c.audience
            or (c.audience = 'crew' and pm.kind = 'team')
            or (c.audience = 'department' and lower(btrim(t.department)) = lower(btrim(c.department)))))
      end
    from public.chat_channels c, (select private.hub_role(p_user) as role) r
    where c.id = p_channel), false);
$$;

-- Two people may message each other directly when one of them is the owner or
-- the coordinator, or they share a working channel. (The studio-wide
-- announcements channel doesn't count: everyone is in it.)
create function private.chat_can_contact(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_a <> p_b and private.hub_role(p_a) is not null and private.hub_role(p_b) is not null
    and (private.hub_role(p_a) in ('owner', 'coordinator') or private.hub_role(p_b) in ('owner', 'coordinator')
      or exists (
        select 1 from public.chat_members a
        join public.chat_members b on b.channel_id = a.channel_id and b.user_id = p_b and b.status = 'active'
        join public.chat_channels c on c.id = a.channel_id and c.archived_at is null
        where a.user_id = p_a and a.status = 'active'
          and c.kind <> 'dm' and not (c.kind = 'announcement' and c.production_id is null)));
$$;

create function private.chat_can_post(p_channel uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.chat_is_member(p_channel, p_user) and coalesce((
    select case
      when c.archived_at is not null then false
      when c.kind = 'dm' then exists (
        select 1 from public.chat_members m where m.channel_id = c.id and m.user_id <> p_user and private.chat_can_contact(p_user, m.user_id))
      when c.posting = 'managers' then private.chat_can_manage(c.id, p_user)
      else true end
    from public.chat_channels c where c.id = p_channel), false);
$$;

-- ---------------------------------------------------------------------------
-- Instant updates: a small "something changed" signal to each member's own
-- private topic. It carries ids only, never the words of a message; the app
-- then loads what changed with the person's own access.
-- ---------------------------------------------------------------------------
create function private.chat_signal(p_users uuid[], p_payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return; end if;
  foreach u in array coalesce(p_users, '{}') loop
    execute 'select realtime.send($1, $2, $3, true)' using p_payload, 'change', 'chat:' || u::text;
  end loop;
exception when others then
  raise warning 'chat signal not sent: %', sqlerrm;   -- the app also checks by itself every few seconds
end;
$$;

create function private.chat_member_ids(p_channel uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id), '{}') from public.chat_members m
  join public.profiles p on p.id = m.user_id and p.status = 'active'
  where m.channel_id = p_channel and m.status = 'active';
$$;

do $$
begin
  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    execute $p$create policy chat_own_topic on realtime.messages for select to authenticated
      using (extension = 'broadcast' and realtime.topic() = 'chat:' || (select auth.uid())::text)$p$;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Automatic membership
-- ---------------------------------------------------------------------------
create function private.chat_sync_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_role text := private.hub_role(p_user); v_changed integer; v_n integer;
begin
  if v_role is null then return; end if;   -- deactivated: every check already refuses them
  insert into public.chat_members (channel_id, user_id, source)
  select c.id, p_user, 'auto' from public.chat_channels c
  where c.audience <> 'manual' and c.archived_at is null and private.chat_should_join(c.id, p_user)
  on conflict do nothing;
  get diagnostics v_changed = row_count;

  -- No longer matching an automatic channel, or no longer allowed in one they
  -- were added to (for example, they left the production).
  delete from public.chat_members m using public.chat_channels c
  where m.user_id = p_user and c.id = m.channel_id and c.kind not in ('dm', 'group')
    and ((m.source = 'auto' and m.status = 'active' and c.archived_at is null and not private.chat_should_join(c.id, p_user))
      or not private.chat_eligible(c.id, p_user));
  get diagnostics v_n = row_count;
  v_changed := v_changed + v_n;

  -- Cast and crew who are on no production any more also leave private groups.
  if v_role in ('cast', 'crew') and not exists (select 1 from public.production_members pm where pm.user_id = p_user and pm.status = 'active') then
    delete from public.chat_members m using public.chat_channels c
    where m.user_id = p_user and c.id = m.channel_id and c.kind = 'group';
    get diagnostics v_n = row_count;
    v_changed := v_changed + v_n;
  end if;
  if v_changed > 0 then perform private.chat_signal(array[p_user], '{"t":"channels"}'); end if;
end;
$$;

-- A production's standard channels: Announcements, General, Cast and Crew.
create function private.chat_setup_production(p_production uuid, p_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.chat_channels where production_id = p_production) then return; end if;
  insert into public.chat_channels (kind, name, topic, production_id, audience, posting, created_by) values
    ('announcement', 'Announcements', 'Call times, schedule changes and important updates.', p_production, 'everyone', 'managers', p_by),
    ('production', 'General', 'Everyone on this production.', p_production, 'everyone', 'everyone', p_by),
    ('production', 'Cast', 'Cast and the production office.', p_production, 'cast', 'everyone', p_by),
    ('production', 'Crew', 'Crew and the production office.', p_production, 'crew', 'everyone', p_by);
end;
$$;

create function private.chat_on_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.chat_sync_user(new.id);
  return null;
end;
$$;
-- Not on insert: a new account joins nothing until its role is set (accepting
-- an invitation does that), so a half-finished sign-up is in no channel.
create trigger chat_profile_sync after update of hub_role, status, is_owner on public.profiles
  for each row execute function private.chat_on_profile();
create trigger chat_owner_sync after insert on public.profiles
  for each row when (new.is_owner) execute function private.chat_on_profile();

create function private.chat_on_production_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'DELETE' and new.status = 'active' then perform private.chat_setup_production(new.production_id, auth.uid()); end if;
  perform private.chat_sync_user(coalesce(new.user_id, old.user_id));
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then perform private.chat_sync_user(old.user_id); end if;
  return null;
end;
$$;
create trigger chat_production_member_sync after insert or update or delete on public.production_members
  for each row execute function private.chat_on_production_member();

create function private.chat_on_grant() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.chat_sync_user(coalesce(new.user_id, old.user_id));
  return null;
end;
$$;
create trigger chat_grant_sync_write after insert or update on public.access_grants
  for each row when (new.section_key = 'communications') execute function private.chat_on_grant();
create trigger chat_grant_sync_delete after delete on public.access_grants
  for each row execute function private.chat_on_grant();

create function private.chat_on_department() returns trigger language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select user_id from public.production_members where team_id = new.id and status = 'active' loop
    perform private.chat_sync_user(u);
  end loop;
  return null;
end;
$$;
create trigger chat_department_sync after update of department on public.production_team
  for each row when (new.department is distinct from old.department) execute function private.chat_on_department();

create function private.chat_on_channel() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.chat_members (channel_id, user_id, source)
  select new.id, p.id, 'auto' from public.profiles p
  where p.status = 'active' and private.chat_should_join(new.id, p.id)
  on conflict do nothing;
  return null;
end;
$$;
create trigger chat_channel_sync after insert on public.chat_channels
  for each row when (new.audience <> 'manual') execute function private.chat_on_channel();

-- The access history (Settings) records channels and who is added or removed
-- by hand. Direct messages and private groups are left out: they are private.
create trigger audit_chat_channels after insert or update of name, topic, posting, archived_at, audience or delete on public.chat_channels
  for each row execute function private.write_audit();
create function private.chat_skip_private_audit() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.table_name = 'chat_channels' and coalesce(new.new_row, new.old_row) ->> 'kind' in ('dm', 'group') then return null; end if;
  return new;
end;
$$;
create trigger audit_log_chat_private before insert on public.audit_log
  for each row when (new.table_name = 'chat_channels') execute function private.chat_skip_private_audit();

create function private.chat_audit_member(p_channel uuid, p_user uuid, p_action text)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, action, table_name, record_id, production_id, new_row)
  select auth.uid(), p_action, 'chat_members', c.id::text, c.production_id, jsonb_build_object('user_id', p_user, 'channel', c.name)
  from public.chat_channels c where c.id = p_channel and c.kind not in ('dm', 'group');
$$;

-- ---------------------------------------------------------------------------
-- Writing
-- ---------------------------------------------------------------------------
create function private.chat_me() returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if private.hub_role(auth.uid()) is null then
    raise exception 'Sign in to use Messages' using errcode = 'insufficient_privilege';
  end if;
  return auth.uid();
end;
$$;

-- p_files: [{path, name, mime, size}] uploaded by the caller for this channel,
-- or [{document_id}] to share a document from the library.
create function public.chat_post(
  p_channel uuid, p_body text, p_parent uuid default null, p_mentions uuid[] default '{}', p_mention_all boolean default false,
  p_urgent boolean default false, p_ack boolean default false, p_kind text default 'text',
  p_ref_table text default null, p_ref_id uuid default null, p_dates date[] default '{}', p_files jsonb default '[]')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.chat_me();
  v_id uuid;
  v_root public.chat_messages%rowtype;
  v_manage boolean;
  v_body text := btrim(coalesce(p_body, ''));
  v_ref uuid;
  f jsonb;
  d public.documents%rowtype;
  c public.chat_channels%rowtype;
begin
  select * into c from public.chat_channels where id = p_channel;
  if c.id is null or not private.chat_is_member(p_channel, me) then
    raise exception 'That conversation isn''t available' using errcode = 'insufficient_privilege';
  end if;
  v_manage := private.chat_can_manage(p_channel, me)
    or (c.kind = 'dm' and private.hub_role(me) in ('owner', 'coordinator'));
  if p_parent is null then
    if not private.chat_can_post(p_channel, me) then
      raise exception 'You can read this conversation but not post in it' using errcode = 'insufficient_privilege';
    end if;
  else
    select * into v_root from public.chat_messages where id = p_parent and channel_id = p_channel and parent_id is null and deleted_at is null for update;
    if v_root.id is null then raise exception 'That message is no longer there' using errcode = 'check_violation'; end if;
    -- Anyone in an announcements channel may ask a question under a post.
    if c.archived_at is not null or (c.kind = 'dm' and not private.chat_can_post(p_channel, me)) then
      raise exception 'You can read this conversation but not post in it' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if jsonb_typeof(coalesce(p_files, '[]')) <> 'array' or jsonb_array_length(coalesce(p_files, '[]')) > 10 then
    raise exception 'Up to 10 files can go with a message' using errcode = 'check_violation';
  end if;
  if v_body = '' and jsonb_array_length(coalesce(p_files, '[]')) = 0 then
    raise exception 'Write a message first' using errcode = 'check_violation';
  end if;
  if length(v_body) > 8000 then raise exception 'That message is too long' using errcode = 'check_violation'; end if;
  if (p_urgent or p_ack or p_mention_all or p_kind <> 'text') and not v_manage then
    raise exception 'Only the people who run this channel can do that' using errcode = 'insufficient_privilege';
  end if;
  if p_parent is not null and (p_ack or p_urgent or p_kind <> 'text') then
    raise exception 'Post this in the channel, not as a reply' using errcode = 'check_violation';
  end if;
  if p_kind = 'availability' and coalesce(array_length(p_dates, 1), 0) = 0 then
    raise exception 'Choose at least one date' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.chat_messages where author_id = me and created_at > now() - interval '1 minute') >= 40 then
    raise exception 'That''s a lot of messages at once. Wait a minute and try again.' using errcode = 'check_violation';
  end if;
  -- A linked record must be one the sender can open, on this channel's production.
  if p_ref_table is not null then
    if p_ref_table = 'call_sheets' then
      select r.production_id into v_ref from public.call_sheets r where r.id = p_ref_id and private.user_has_access(me, r.production_id, 'scheduling', 'edit');
    elsif p_ref_table = 'schedule_events' then
      select r.production_id into v_ref from public.schedule_events r where r.id = p_ref_id and private.user_has_access(me, r.production_id, 'scheduling', 'edit');
    elsif p_ref_table = 'documents' then
      select r.production_id into v_ref from public.documents r where r.id = p_ref_id and private.user_has_access(me, r.production_id, 'documents', 'edit');
    end if;
    if not found then raise exception 'You can''t share that record' using errcode = 'insufficient_privilege'; end if;
    if v_ref is not null and v_ref is distinct from c.production_id then
      raise exception 'Share it in a channel of the same production' using errcode = 'check_violation';
    end if;
  end if;

  insert into public.chat_messages (channel_id, parent_id, author_id, author_name, kind, body, urgent, ack_required, mentions, mention_all, dates, ref_table, ref_id)
  values (p_channel, p_parent, me, (select full_name from public.profiles where id = me), p_kind, v_body, p_urgent, p_ack,
    coalesce((select array_agg(distinct m.user_id) from public.chat_members m
              where m.channel_id = p_channel and m.status = 'active' and m.user_id = any (coalesce(p_mentions, '{}')) and m.user_id <> me), '{}'),
    p_mention_all,
    case when p_kind = 'availability' then (select array_agg(distinct x order by x) from unnest(p_dates) x) else '{}' end,
    p_ref_table, p_ref_id)
  returning id into v_id;

  for f in select * from jsonb_array_elements(coalesce(p_files, '[]')) loop
    if f ? 'document_id' then
      select * into d from public.documents where id = (f ->> 'document_id')::uuid;
      if d.id is null or d.storage_path is null or not private.user_has_access(me, d.production_id, 'documents', 'edit')
         or d.category not in ('script', 'sides', 'treatment', 'schedule', 'rehearsal', 'call_sheet', 'location_info', 'guide', 'report', 'other')
         or (d.production_id is not null and d.production_id is distinct from c.production_id) then
        raise exception 'That document can''t be shared here' using errcode = 'insufficient_privilege';
      end if;
      insert into public.chat_attachments (message_id, channel_id, bucket, path, file_name, mime_type, size_bytes, document_id)
      values (v_id, p_channel, 'production-files', d.storage_path, coalesce(d.file_name, d.title), d.mime_type, d.size_bytes, d.id);
    else
      -- Only a file this person uploaded for this conversation.
      if f ->> 'path' not like p_channel::text || '/' || me::text || '/%' or f ->> 'path' like '%..%'
         or exists (select 1 from public.chat_attachments a where a.bucket = 'chat-files' and a.path = f ->> 'path') then
        raise exception 'That file can''t be attached' using errcode = 'insufficient_privilege';
      end if;
      insert into public.chat_attachments (message_id, channel_id, bucket, path, file_name, mime_type, size_bytes)
      values (v_id, p_channel, 'chat-files', f ->> 'path', left(f ->> 'name', 255), left(f ->> 'mime', 150), (f ->> 'size')::bigint);
    end if;
  end loop;

  if p_parent is null then
    update public.chat_channels set last_message_at = clock_timestamp() where id = p_channel;
  else
    update public.chat_messages set reply_count = reply_count + 1, last_reply_at = clock_timestamp() where id = p_parent;
  end if;
  update public.chat_members set last_read_at = clock_timestamp() where channel_id = p_channel and user_id = me;
  perform private.chat_signal(private.chat_member_ids(p_channel), jsonb_build_object('t', 'message', 'c', p_channel, 'm', v_id, 'p', p_parent));
  return v_id;
end;
$$;

-- The message, if the caller is in its conversation.
create function private.chat_my_message(p_message uuid)
returns public.chat_messages language plpgsql stable security definer set search_path = '' as $$
declare m public.chat_messages%rowtype;
begin
  select * into m from public.chat_messages where id = p_message;
  if m.id is null or m.deleted_at is not null or not private.chat_is_member(m.channel_id, private.chat_me()) then
    raise exception 'That message isn''t available' using errcode = 'insufficient_privilege';
  end if;
  return m;
end;
$$;

create function public.chat_edit(p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages%rowtype := private.chat_my_message(p_message);
begin
  if m.author_id is distinct from auth.uid() then raise exception 'You can only edit your own messages' using errcode = 'insufficient_privilege'; end if;
  -- People confirmed these exact words.
  if m.ack_required then raise exception 'People are asked to confirm this message, so it can''t be changed. Post an update instead.' using errcode = 'check_violation'; end if;
  if btrim(coalesce(p_body, '')) = '' then raise exception 'Write a message first' using errcode = 'check_violation'; end if;
  update public.chat_messages set body = btrim(p_body), edited_at = now() where id = m.id;
  perform private.chat_signal(private.chat_member_ids(m.channel_id), jsonb_build_object('t', 'message', 'c', m.channel_id, 'm', m.id, 'p', m.parent_id));
end;
$$;

-- Removes the words and files. Returns the stored files to clean up.
create function public.chat_delete(p_message uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages%rowtype := private.chat_my_message(p_message); v_paths text[];
begin
  if m.author_id is distinct from auth.uid() and not private.chat_can_manage(m.channel_id, auth.uid()) then
    raise exception 'You can only delete your own messages' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(array_agg(path), '{}') into v_paths from public.chat_attachments where message_id = m.id and bucket = 'chat-files';
  delete from public.chat_attachments where message_id = m.id;
  update public.chat_messages set body = '', deleted_at = now(), deleted_by = auth.uid(), pinned_at = null, pinned_by = null, mentions = '{}', mention_all = false where id = m.id;
  if m.parent_id is not null then update public.chat_messages set reply_count = greatest(reply_count - 1, 0) where id = m.parent_id; end if;
  perform private.chat_signal(private.chat_member_ids(m.channel_id), jsonb_build_object('t', 'message', 'c', m.channel_id, 'm', m.id, 'p', m.parent_id));
  return v_paths;
end;
$$;

create function public.chat_pin(p_message uuid, p_pinned boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages%rowtype := private.chat_my_message(p_message); k text;
begin
  select kind into k from public.chat_channels where id = m.channel_id;
  if k not in ('dm', 'group') and not private.chat_can_manage(m.channel_id, auth.uid()) then
    raise exception 'Only the people who run this channel can pin messages' using errcode = 'insufficient_privilege';
  end if;
  update public.chat_messages set pinned_at = case when p_pinned then now() end, pinned_by = case when p_pinned then auth.uid() end where id = m.id;
  perform private.chat_signal(private.chat_member_ids(m.channel_id), jsonb_build_object('t', 'message', 'c', m.channel_id, 'm', m.id, 'p', m.parent_id));
end;
$$;

create function public.chat_ack(p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages%rowtype := private.chat_my_message(p_message);
begin
  if not m.ack_required then raise exception 'This message doesn''t ask for a confirmation' using errcode = 'check_violation'; end if;
  insert into public.chat_acks (message_id, user_id) values (m.id, auth.uid()) on conflict do nothing;
  perform private.chat_signal(array[m.author_id, auth.uid()], jsonb_build_object('t', 'message', 'c', m.channel_id, 'm', m.id));
end;
$$;

create function public.chat_answer(p_message uuid, p_day date, p_answer text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages%rowtype := private.chat_my_message(p_message);
begin
  if m.kind <> 'availability' or not p_day = any (m.dates) then raise exception 'That date isn''t part of this request' using errcode = 'check_violation'; end if;
  insert into public.chat_availability (message_id, user_id, day, answer) values (m.id, auth.uid(), p_day, p_answer)
  on conflict (message_id, user_id, day) do update set answer = excluded.answer, at = now();
  perform private.chat_signal(array[m.author_id, auth.uid()], jsonb_build_object('t', 'message', 'c', m.channel_id, 'm', m.id));
end;
$$;

create function public.chat_read(p_channel uuid)
returns void language sql security definer set search_path = '' as $$
  update public.chat_members set last_read_at = clock_timestamp()
  where channel_id = p_channel and user_id = auth.uid() and private.chat_is_member(p_channel, auth.uid());
$$;

create function public.chat_notify(p_channel uuid, p_level text)
returns void language sql security definer set search_path = '' as $$
  update public.chat_members set notify = p_level
  where channel_id = p_channel and user_id = auth.uid() and private.chat_is_member(p_channel, auth.uid());
$$;

create function public.chat_open_dm(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := private.chat_me(); k text; v uuid;
begin
  if not private.chat_can_contact(me, p_user) then raise exception 'You can''t message this person' using errcode = 'insufficient_privilege'; end if;
  k := least(me::text, p_user::text) || ':' || greatest(me::text, p_user::text);
  insert into public.chat_channels (kind, dm_key, created_by) values ('dm', k, me) on conflict (dm_key) do nothing;
  select id into v from public.chat_channels where dm_key = k;
  insert into public.chat_members (channel_id, user_id) values (v, me), (v, p_user) on conflict do nothing;
  return v;
end;
$$;

create function public.chat_create_group(p_name text, p_users uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := private.chat_me(); v uuid; u uuid;
begin
  if coalesce(array_length(p_users, 1), 0) not between 1 and 50 then raise exception 'Choose between 1 and 50 people' using errcode = 'check_violation'; end if;
  foreach u in array p_users loop
    if u <> me and not private.chat_can_contact(me, u) then raise exception 'You can''t message one of these people' using errcode = 'insufficient_privilege'; end if;
  end loop;
  insert into public.chat_channels (kind, name, created_by) values ('group', btrim(p_name), me) returning id into v;
  insert into public.chat_members (channel_id, user_id, added_by)
  select v, x, me from (select distinct unnest(p_users || me) x) s;
  perform private.chat_signal(private.chat_member_ids(v), '{"t":"channels"}');
  return v;
end;
$$;

-- p_type: production, cast, crew, department (production channels);
--         studio, network, admin, team (studio-wide channels). Nobody is joined
--         automatically to the studio-wide ones; people are added by name.
create function public.chat_create_channel(p_type text, p_name text, p_topic text default null, p_production uuid default null,
  p_department text default null, p_managers_only boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := private.chat_me(); v uuid; v_kind text; v_aud text := 'manual';
begin
  if p_production is not null then
    if not private.user_has_access(me, p_production, 'communications', 'edit') or private.hub_role(me) in ('cast', 'crew', 'network') then
      raise exception 'You don''t run the channels of this production' using errcode = 'insufficient_privilege';
    end if;
    v_kind := case when p_type = 'department' then 'department' else 'production' end;
    v_aud := case p_type when 'production' then 'everyone' when 'cast' then 'cast' when 'crew' then 'crew' when 'department' then 'department' when 'invited' then 'manual' end;
  else
    if not private.can_manage_people() then raise exception 'Only the owner and the coordinator can add studio channels' using errcode = 'insufficient_privilege'; end if;
    v_kind := case p_type when 'network' then 'network' when 'admin' then 'admin' when 'team' then 'team' when 'studio' then 'announcement' end;
  end if;
  if v_kind is null or v_aud is null then raise exception 'Choose what kind of channel this is' using errcode = 'check_violation'; end if;
  insert into public.chat_channels (kind, name, topic, production_id, department, audience, posting, created_by)
  values (v_kind, btrim(p_name), nullif(btrim(coalesce(p_topic, '')), ''), p_production,
    case when v_kind = 'department' then btrim(p_department) end, v_aud, case when p_managers_only then 'managers' else 'everyone' end, me)
  returning id into v;
  insert into public.chat_members (channel_id, user_id, added_by) values (v, me, me) on conflict do nothing;
  perform private.chat_signal(private.chat_member_ids(v), '{"t":"channels"}');
  return v;
end;
$$;

create function public.chat_setup_production(p_production uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.user_has_access(private.chat_me(), p_production, 'communications', 'edit') then
    raise exception 'You don''t run the channels of this production' using errcode = 'insufficient_privilege';
  end if;
  perform private.chat_setup_production(p_production, auth.uid());
end;
$$;

create function public.chat_update_channel(p_channel uuid, p_name text, p_topic text, p_managers_only boolean, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.chat_can_manage(p_channel, private.chat_me()) then raise exception 'You don''t run this channel' using errcode = 'insufficient_privilege'; end if;
  update public.chat_channels set name = btrim(p_name), topic = nullif(btrim(coalesce(p_topic, '')), ''),
    posting = case when p_managers_only then 'managers' else 'everyone' end,
    archived_at = case when p_archived then coalesce(archived_at, now()) end
  where id = p_channel;
  perform private.chat_signal(private.chat_member_ids(p_channel), '{"t":"channels"}');
end;
$$;

create function public.chat_add_members(p_channel uuid, p_users uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := private.chat_me(); u uuid; n integer := 0; k text;
begin
  select kind into k from public.chat_channels where id = p_channel and archived_at is null;
  if k is null or not private.chat_can_manage(p_channel, me) then raise exception 'You don''t run this channel' using errcode = 'insufficient_privilege'; end if;
  foreach u in array coalesce(p_users, '{}') loop
    if not private.chat_eligible(p_channel, u) or (k = 'group' and u <> me and not private.chat_can_contact(me, u)) then
      raise exception 'One of these people can''t be added to this channel' using errcode = 'insufficient_privilege';
    end if;
    insert into public.chat_members (channel_id, user_id, added_by) values (p_channel, u, me)
    on conflict (channel_id, user_id) do update set status = 'active', added_by = me, last_read_at = now()
      where public.chat_members.status = 'removed';
    if found then n := n + 1; perform private.chat_audit_member(p_channel, u, 'INSERT'); end if;
  end loop;
  perform private.chat_signal(p_users, '{"t":"channels"}');
  return n;
end;
$$;

create function public.chat_remove_member(p_channel uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.chat_me(); k text;
begin
  select kind into k from public.chat_channels where id = p_channel;
  if k is null or k = 'dm' or not (private.chat_can_manage(p_channel, me) or (k = 'group' and p_user = me)) then
    raise exception 'You don''t run this channel' using errcode = 'insufficient_privilege';
  end if;
  if private.hub_role(p_user) = 'owner' and me <> p_user then raise exception 'The studio owner can''t be removed' using errcode = 'insufficient_privilege'; end if;
  update public.chat_members set status = 'removed' where channel_id = p_channel and user_id = p_user and status = 'active';
  if found then
    perform private.chat_audit_member(p_channel, p_user, 'DELETE');
    perform private.chat_signal(array[p_user], '{"t":"channels"}');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading. Names come from here, so profiles stay closed.
-- ---------------------------------------------------------------------------
create function private.chat_unread(p_channel uuid, p_user uuid, p_since timestamptz)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.chat_messages m
  left join public.chat_messages r on r.id = m.parent_id
  where m.channel_id = p_channel and m.created_at > p_since and m.author_id is distinct from p_user and m.deleted_at is null
    and (m.parent_id is null or p_user = any (m.mentions) or r.author_id = p_user
      or exists (select 1 from public.chat_messages x where x.parent_id = m.parent_id and x.author_id = p_user));
$$;

-- Everything the list on the left shows.
create function public.chat_home()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'name', case when c.kind = 'dm' then coalesce(o.full_name, 'Former member') else c.name end,
    'topic', c.topic, 'production_id', c.production_id, 'production', p.title, 'department', c.department,
    'posting', c.posting, 'notify', m.notify, 'last_read_at', m.last_read_at, 'last_message_at', c.last_message_at,
    'person', o.id, 'person_role', private.hub_role(o.id),
    'unread', case when m.notify = 'muted' then 0 else private.chat_unread(c.id, m.user_id, m.last_read_at) end,
    'mentioned', exists (select 1 from public.chat_messages x where x.channel_id = c.id and x.created_at > m.last_read_at and x.deleted_at is null
        and x.author_id is distinct from m.user_id and (m.user_id = any (x.mentions) or x.mention_all or x.urgent)),
    'can_post', private.chat_can_post(c.id, m.user_id), 'can_manage', private.chat_can_manage(c.id, m.user_id)
  ) order by p.title nulls first, c.created_at, c.name), '[]')
  from public.chat_members m
  join public.chat_channels c on c.id = m.channel_id and c.archived_at is null
  left join public.productions p on p.id = c.production_id
  left join public.chat_members om on c.kind = 'dm' and om.channel_id = c.id and om.user_id <> m.user_id
  left join public.profiles o on o.id = om.user_id
  where m.user_id = auth.uid() and private.chat_is_member(c.id, auth.uid());
$$;

-- Unread conversations plus messages still waiting for this person's confirmation (the badge).
create function public.chat_badge()
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(private.chat_unread(m.channel_id, m.user_id, m.last_read_at)), 0)::int
  from public.chat_members m join public.chat_channels c on c.id = m.channel_id and c.archived_at is null
  where m.user_id = auth.uid() and m.notify <> 'muted' and private.chat_is_member(m.channel_id, auth.uid());
$$;

create function private.chat_message_json(m public.chat_messages, p_me uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'channel_id', m.channel_id, 'parent_id', m.parent_id, 'author_id', m.author_id,
    'author', coalesce((select full_name from public.profiles where id = m.author_id), m.author_name),
    'author_role', private.hub_role(m.author_id),
    'kind', m.kind, 'body', m.body, 'urgent', m.urgent, 'ack_required', m.ack_required, 'mention_all', m.mention_all,
    'mentions', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name)) from public.profiles p where p.id = any (m.mentions)), '[]'),
    'created_at', m.created_at, 'edited_at', m.edited_at, 'deleted', m.deleted_at is not null, 'pinned', m.pinned_at is not null,
    'reply_count', m.reply_count, 'last_reply_at', m.last_reply_at, 'mine', m.author_id = p_me,
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.file_name, 'mime', a.mime_type, 'size', a.size_bytes) order by a.created_at, a.id)
                       from public.chat_attachments a where a.message_id = m.id), '[]'),
    'acked', exists (select 1 from public.chat_acks k where k.message_id = m.id and k.user_id = p_me),
    'ack_count', case when m.ack_required then (select count(*) from public.chat_acks k join public.chat_members cm
        on cm.channel_id = m.channel_id and cm.user_id = k.user_id and cm.status = 'active' where k.message_id = m.id and k.user_id is distinct from m.author_id) end,
    'ack_total', case when m.ack_required then (select count(*) from unnest(private.chat_member_ids(m.channel_id)) u where u is distinct from m.author_id) end,
    'dates', case when m.kind = 'availability' then (
      select jsonb_agg(jsonb_build_object('day', d,
        'mine', (select answer from public.chat_availability v where v.message_id = m.id and v.user_id = p_me and v.day = d),
        'yes', (select count(*) from public.chat_availability v where v.message_id = m.id and v.day = d and v.answer = 'yes'),
        'maybe', (select count(*) from public.chat_availability v where v.message_id = m.id and v.day = d and v.answer = 'maybe'),
        'no', (select count(*) from public.chat_availability v where v.message_id = m.id and v.day = d and v.answer = 'no')) order by d)
      from unnest(m.dates) d) end);
$$;

-- Newest first. p_parent = one message's replies (with the message itself).
create function public.chat_history(p_channel uuid, p_parent uuid default null, p_before timestamptz default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); r jsonb;
begin
  if not private.chat_can_read(p_channel) then return null; end if;
  select coalesce(jsonb_agg(private.chat_message_json(s, me) order by s.created_at desc), '[]') into r from (
    select m.* from public.chat_messages m
    where m.channel_id = p_channel
      and case when p_parent is null then m.parent_id is null else (m.parent_id = p_parent or m.id = p_parent) end
      and (p_before is null or m.created_at < p_before)
      and (m.deleted_at is null or m.reply_count > 0)
    order by m.created_at desc limit least(greatest(p_limit, 1), 200)) s;
  return r;
end;
$$;

create function public.chat_pins(p_channel uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.chat_message_json(m, auth.uid()) order by m.pinned_at desc), '[]')
  from public.chat_messages m where m.channel_id = p_channel and m.pinned_at is not null and private.chat_can_read(p_channel);
$$;

create function public.chat_files(p_channel uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x ->> 'at' desc), '[]') from (
    select jsonb_build_object('id', a.id, 'name', a.file_name, 'mime', a.mime_type, 'size', a.size_bytes, 'at', a.created_at, 'by', m.author_name) x
    from public.chat_attachments a join public.chat_messages m on m.id = a.message_id
    where a.channel_id = p_channel and private.chat_can_read(p_channel) order by a.created_at desc limit 200) s;
$$;

-- Messages and file names, in the caller's own conversations only.
create function public.chat_search(p_query text, p_channel uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with q as (select '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat where length(btrim(p_query)) >= 2)
  select coalesce(jsonb_agg(private.chat_message_json(m, auth.uid())
      || jsonb_build_object('channel', case when c.kind = 'dm' then 'Direct message' else c.name end, 'production', (select title from public.productions where id = c.production_id))
      order by m.created_at desc), '[]')
  from (
    select m.* from q, public.chat_members me
    join public.chat_messages m on m.channel_id = me.channel_id
    where me.user_id = auth.uid() and me.status = 'active' and private.chat_is_member(me.channel_id, auth.uid())
      and (p_channel is null or m.channel_id = p_channel) and m.deleted_at is null
      and (m.body ilike q.pat or m.author_name ilike q.pat or exists (select 1 from public.chat_attachments a where a.message_id = m.id and a.file_name ilike q.pat))
    order by m.created_at desc limit 50) m
  join public.chat_channels c on c.id = m.channel_id;
$$;

-- What needs this person: confirmations still open, unanswered availability, and recent mentions.
create function public.chat_for_me()
returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (
    select m.*, c.kind as ckind, c.name as cname, c.production_id from public.chat_members me
    join public.chat_channels c on c.id = me.channel_id and c.archived_at is null
    join public.chat_messages m on m.channel_id = c.id and m.deleted_at is null and m.author_id is distinct from auth.uid()
    where me.user_id = auth.uid() and me.status = 'active' and private.chat_is_member(c.id, auth.uid())
  ), picked as (
    select id, 'todo' as why, cname, ckind, production_id from mine where ack_required
      and not exists (select 1 from public.chat_acks k where k.message_id = mine.id and k.user_id = auth.uid())
    union all
    select id, 'todo', cname, ckind, production_id from mine where kind = 'availability' and not ack_required and dates[array_length(dates, 1)] >= current_date
      and (select count(*) from public.chat_availability v where v.message_id = mine.id and v.user_id = auth.uid()) < array_length(dates, 1)
    union all
    (select id, 'mention', cname, ckind, production_id from mine where not ack_required and kind <> 'availability' and (auth.uid() = any (mentions) or mention_all)
      order by created_at desc limit 30)
  )
  select coalesce(jsonb_agg(private.chat_message_json(m, auth.uid()) || jsonb_build_object('why', p.why,
      'channel', case when p.ckind = 'dm' then 'Direct message' else p.cname end, 'production', (select title from public.productions where id = p.production_id))
      order by m.created_at desc), '[]')
  from picked p join public.chat_messages m on m.id = p.id;
$$;

-- Who is in a conversation. Name, role and position only.
create function public.chat_people(p_channel uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', private.hub_role(p.id),
      'position', t.position, 'manages', private.chat_can_manage(p_channel, p.id)) order by p.full_name), '[]')
  from public.chat_members m join public.profiles p on p.id = m.user_id and p.status = 'active'
  join public.chat_channels c on c.id = m.channel_id
  left join public.production_members pm on pm.user_id = p.id and pm.production_id = c.production_id and pm.status = 'active'
  left join public.production_team t on t.id = pm.team_id
  where m.channel_id = p_channel and m.status = 'active'
    and (private.chat_can_read(p_channel) or private.chat_can_manage(p_channel, auth.uid()));
$$;

-- Everyone the caller may start a conversation with.
create function public.chat_contacts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', private.hub_role(p.id)) order by p.full_name), '[]')
  from public.profiles p where private.chat_can_contact(auth.uid(), p.id);
$$;

-- People a manager may still add to a channel.
create function public.chat_addable(p_channel uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', private.hub_role(p.id)) order by p.full_name), '[]')
  from public.profiles p
  where private.chat_can_manage(p_channel, auth.uid()) and private.chat_eligible(p_channel, p.id) and not private.chat_is_member(p_channel, p.id)
    and ((select kind from public.chat_channels where id = p_channel) <> 'group' or private.chat_can_contact(auth.uid(), p.id));
$$;

-- Confirmations or availability by person: for the sender and the channel's managers.
create function public.chat_responses(p_message uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.chat_messages%rowtype := private.chat_my_message(p_message);
begin
  if m.author_id is distinct from auth.uid() and not private.chat_can_manage(m.channel_id, auth.uid()) then return null; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name,
      'at', (select at from public.chat_acks k where k.message_id = m.id and k.user_id = p.id),
      'answers', (select jsonb_object_agg(day, answer) from public.chat_availability v where v.message_id = m.id and v.user_id = p.id)) order by p.full_name), '[]')
    from public.profiles p where p.id = any (private.chat_member_ids(m.channel_id)) and p.id is distinct from m.author_id);
end;
$$;

-- Channels this person runs, whether or not they are in them (names and counts, never messages).
create function public.chat_managed()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'topic', c.topic, 'production_id', c.production_id,
      'production', p.title, 'posting', c.posting, 'archived', c.archived_at is not null, 'joined', private.chat_is_member(c.id, auth.uid()),
      'members', cardinality(private.chat_member_ids(c.id))) order by p.title nulls first, c.created_at), '[]')
  from public.chat_channels c left join public.productions p on p.id = c.production_id
  where c.kind not in ('dm', 'group') and private.chat_can_manage(c.id, auth.uid());
$$;

-- Where a shared record was posted and who has confirmed it (for the record's own page).
create function public.chat_shared(p_table text, p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.chat_message_json(m, auth.uid()) || jsonb_build_object('channel', c.name) order by m.created_at desc), '[]')
  from public.chat_messages m join public.chat_channels c on c.id = m.channel_id
  where m.ref_table = p_table and m.ref_id = p_id and m.deleted_at is null and private.chat_can_read(c.id);
$$;

-- Devices to notify about a message, decided here so the server can't get it
-- wrong. Urgent posts and confirmation requests reach everyone in the channel;
-- mentions reach everyone not muted; the rest only those who want all messages.
create function public.chat_push_targets(p_message uuid, p_only_waiting boolean default false)
returns table (subscription_id uuid, user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.user_id, s.endpoint, s.p256dh, s.auth
  from public.chat_messages m
  join public.chat_channels c on c.id = m.channel_id and c.archived_at is null
  join public.chat_members cm on cm.channel_id = c.id and cm.status = 'active' and cm.user_id is distinct from m.author_id
  join public.profiles p on p.id = cm.user_id and p.status = 'active'
  join public.chat_push_subscriptions s on s.user_id = cm.user_id
  left join public.chat_messages r on r.id = m.parent_id
  where m.id = p_message and m.deleted_at is null
    and (not p_only_waiting or not exists (select 1 from public.chat_acks k where k.message_id = m.id and k.user_id = cm.user_id))
    and (m.urgent or m.ack_required
      or (cm.notify <> 'muted' and (cm.user_id = any (m.mentions) or m.mention_all or r.author_id = cm.user_id))
      or (cm.notify = 'all' and m.parent_id is null));
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security: read-only, and only inside your own conversations.
-- ---------------------------------------------------------------------------
alter table public.chat_channels enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_attachments enable row level security;
alter table public.chat_acks enable row level security;
alter table public.chat_availability enable row level security;
alter table public.chat_push_subscriptions enable row level security;
alter table public.chat_push_key enable row level security;
revoke all on public.chat_channels, public.chat_members, public.chat_messages, public.chat_attachments, public.chat_acks,
  public.chat_availability, public.chat_push_subscriptions, public.chat_push_key from anon, authenticated;
grant select on public.chat_channels, public.chat_members, public.chat_messages, public.chat_attachments to authenticated;
grant select, insert, update, delete on public.chat_push_subscriptions, public.chat_push_key to service_role;
grant select on public.chat_attachments, public.chat_messages, public.chat_channels to service_role;

create policy chat_channels_select on public.chat_channels for select to authenticated using (private.chat_can_read(id));
create policy chat_members_select on public.chat_members for select to authenticated using (private.chat_can_read(channel_id));
create policy chat_messages_select on public.chat_messages for select to authenticated using (private.chat_can_read(channel_id));
create policy chat_attachments_select on public.chat_attachments for select to authenticated using (private.chat_can_read(channel_id));
-- Read only through the functions above, or by the server.
create policy chat_acks_server_only on public.chat_acks for select to authenticated using (false);
create policy chat_availability_server_only on public.chat_availability for select to authenticated using (false);
create policy chat_push_subscriptions_server_only on public.chat_push_subscriptions for select to authenticated using (false);
create policy chat_push_key_server_only on public.chat_push_key for select to authenticated using (false);

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and p.proname like 'chat\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'chat\_%' and p.proname <> 'chat_push_targets' loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
grant execute on function private.chat_can_read(uuid) to authenticated, service_role;
grant execute on function public.chat_push_targets(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- Private storage for files sent in messages. No storage policies: the server
-- checks the person is in the conversation, then hands out a one-minute link.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name) values ('chat-files', 'chat-files') on conflict (id) do nothing;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $q$update storage.buckets set public = false, file_size_limit = 26214400 where id = 'chat-files'$q$;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- The studio's own channels. Existing accounts join by role straight away.
-- Production channels appear with the first member, or from the app.
-- ---------------------------------------------------------------------------
insert into public.chat_channels (kind, name, topic, audience, posting) values
  ('announcement', 'Studio announcements', 'News for everyone working with BLEUSKM Studios.', 'studio', 'managers'),
  ('team', 'Studio team', 'The BLEUSKM Studios team.', 'staff', 'everyone'),
  ('admin', 'Administration', 'Private: the owner and the production coordinator.', 'admin', 'everyone'),
  ('network', 'Creative network', 'Approved members of the BLEUSKM creative network.', 'network', 'everyone');
