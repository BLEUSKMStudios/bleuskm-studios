-- Roles, production members and invitations.
--
--  * profiles.hub_role says what kind of account someone has: coordinator
--    (administrative assistant / production coordinator), team (employees and
--    collaborators), cast, crew or network. The studio owner is still
--    profiles.is_owner. Section access is still access_grants: a role never
--    opens a section by itself. The coordinator role comes with a standard
--    set of ordinary grants, which the owner can change in the grid.
--  * production_members says who belongs to a production (used by the
--    internal communications network for channel membership).
--  * hub_invitations holds one-time invitation links. Only the hash of a link
--    is stored. The owner can invite anyone; a coordinator can invite only
--    cast, crew and network members.
--  * The studio@ mailbox stays with the owner: emails filed from it (password
--    resets, billing, private correspondence) are hidden from everyone else.
--  * A coordinator can't permanently delete key records other people made.
--
-- Additive. Existing accounts become "team" and keep their access unchanged.

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column hub_role text not null default 'team'
  constraint profiles_hub_role check (hub_role in ('coordinator', 'team', 'cast', 'crew', 'network'));

-- 'owner', or the person's role while their account is active. Null otherwise.
create function private.hub_role(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when p.is_owner then 'owner' else p.hub_role end
  from public.profiles p where p.id = p_user and p.status = 'active';
$$;

create function private.is_coordinator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.hub_role(auth.uid()) = 'coordinator', false);
$$;

-- Owner or an active coordinator: may invite people and manage production members.
create function private.can_manage_people()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.hub_role(auth.uid()) in ('owner', 'coordinator'), false);
$$;

-- Which roles the signed-in person may hand out.
create function private.may_invite_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case private.hub_role(auth.uid())
    when 'owner' then p_role in ('coordinator', 'team', 'cast', 'crew', 'network')
    when 'coordinator' then p_role in ('cast', 'crew', 'network')
    else false end;
$$;

revoke all on function private.hub_role(uuid), private.is_coordinator(), private.can_manage_people(), private.may_invite_role(text) from public;
grant execute on function private.hub_role(uuid), private.is_coordinator(), private.can_manage_people(), private.may_invite_role(text)
  to authenticated, service_role;

-- Coordinators see who has an account (to invite and add to productions).
-- Changing accounts stays with the owner (existing policies).
create policy profiles_select_people on public.profiles for select to authenticated
  using (private.can_manage_people());

-- ---------------------------------------------------------------------------
-- Standard access that comes with a role (ordinary grants)
-- ---------------------------------------------------------------------------
create table private.role_grants (
  hub_role    text not null,
  scope       text not null check (scope in ('studio', 'production')),
  section_key text not null references public.sections (key) on delete cascade,
  level       public.access_level not null,
  primary key (hub_role, scope, section_key)
);
revoke all on private.role_grants from public, anon, authenticated;

-- Budget is left out on purpose: the owner adds it if she wants to.
insert into private.role_grants (hub_role, scope, section_key, level) values
  ('coordinator', 'studio', 'casting', 'edit'),
  ('coordinator', 'studio', 'crew', 'edit'),
  ('coordinator', 'studio', 'scheduling', 'edit'),
  ('coordinator', 'studio', 'locations', 'edit'),
  ('coordinator', 'studio', 'documents', 'edit'),
  ('coordinator', 'studio', 'communications', 'edit'),
  ('coordinator', 'studio', 'contacts', 'edit'),
  ('coordinator', 'studio', 'development', 'view'),
  ('coordinator', 'production', 'casting', 'edit'),
  ('coordinator', 'production', 'crew', 'edit'),
  ('coordinator', 'production', 'scheduling', 'edit'),
  ('coordinator', 'production', 'locations', 'edit'),
  ('coordinator', 'production', 'documents', 'edit'),
  ('coordinator', 'production', 'communications', 'edit'),
  ('coordinator', 'production', 'script_breakdown', 'edit'),
  ('coordinator', 'production', 'set_records', 'edit'),
  ('coordinator', 'production', 'tasks', 'edit'),
  ('coordinator', 'production', 'post', 'edit'),
  ('coordinator', 'production', 'development', 'view'),
  ('coordinator', 'production', 'distribution', 'view');

-- Replaces a person's grants with exactly their role's standard access.
create function private.apply_role_access(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := (select hub_role from public.profiles where id = p_user and not is_owner);
begin
  if v_role is null then return; end if;
  delete from public.access_grants where user_id = p_user;
  insert into public.access_grants (user_id, production_id, section_key, level)
  select p_user, null, g.section_key, g.level from private.role_grants g
  where g.hub_role = v_role and g.scope = 'studio'
  union all
  select p_user, p.id, g.section_key, g.level
  from private.role_grants g cross join public.productions p
  where g.hub_role = v_role and g.scope = 'production';
end;
$$;
revoke all on function private.apply_role_access(uuid) from public;

-- Owner only: sets a person's role. Their section access becomes the role's
-- standard access (none for cast, crew, network and team).
create function public.set_hub_role(p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_owner() then
    raise exception 'Only the studio owner can change roles' using errcode = 'insufficient_privilege';
  end if;
  update public.profiles set hub_role = p_role where id = p_user and not is_owner;
  if not found then raise exception 'Unknown account' using errcode = 'no_data_found'; end if;
  perform private.apply_role_access(p_user);
end;
$$;
revoke all on function public.set_hub_role(uuid, text) from public, anon;
grant execute on function public.set_hub_role(uuid, text) to authenticated;

-- A new production is opened to every active coordinator straight away.
create function private.coordinators_join_production()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.access_grants (user_id, production_id, section_key, level)
  select p.id, new.id, g.section_key, g.level
  from public.profiles p join private.role_grants g on g.hub_role = p.hub_role and g.scope = 'production'
  where p.hub_role = 'coordinator' and p.status = 'active' and not p.is_owner
  on conflict do nothing;
  return null;
end;
$$;
revoke all on function private.coordinators_join_production() from public;
create trigger productions_open_to_coordinators after insert on public.productions
  for each row execute function private.coordinators_join_production();

-- ---------------------------------------------------------------------------
-- Who belongs to a production
-- ---------------------------------------------------------------------------
create table public.production_members (
  id            uuid primary key default gen_random_uuid(),
  production_id uuid not null references public.productions (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('cast', 'crew', 'team')),
  team_id       uuid references public.production_team (id) on delete set null,
  status        text not null default 'active' check (status in ('active', 'revoked')),
  added_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  unique (production_id, user_id)
);
create index production_members_user_idx on public.production_members (user_id) where status = 'active';
create index production_members_team_idx on public.production_members (team_id);

create function private.production_member_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.production_id <> old.production_id or new.user_id <> old.user_id) then
    raise exception 'A membership belongs to one person and one production' using errcode = 'check_violation';
  end if;
  if new.team_id is not null and (tg_op = 'INSERT' or new.team_id is distinct from old.team_id)
     and not exists (select 1 from public.production_team t where t.id = new.team_id and t.production_id = new.production_id) then
    raise exception 'That roster entry is on another production' using errcode = 'check_violation';
  end if;
  new.revoked_at := case when new.status = 'revoked' then coalesce(new.revoked_at, now()) end;
  return new;
end;
$$;
revoke all on function private.production_member_guard() from public;
create trigger production_members_guard before insert or update on public.production_members
  for each row execute function private.production_member_guard();
create trigger production_members_touch before update on public.production_members
  for each row execute function private.touch_updated_at();
create trigger audit_production_members after insert or update or delete on public.production_members
  for each row execute function private.write_audit();

alter table public.production_members enable row level security;
revoke all on public.production_members from anon, authenticated;
grant select on public.production_members to authenticated;
grant insert (production_id, user_id, kind, team_id, status) on public.production_members to authenticated;
grant update (kind, team_id, status) on public.production_members to authenticated;
create policy production_members_select on public.production_members for select to authenticated
  using (user_id = auth.uid() or private.can_manage_people());
create policy production_members_insert on public.production_members for insert to authenticated
  with check (private.can_manage_people() and private.can_see_production(production_id));
create policy production_members_update on public.production_members for update to authenticated
  using (private.can_manage_people() and private.can_see_production(production_id))
  with check (private.can_manage_people() and private.can_see_production(production_id));

-- Released from (or taken off) the roster: no longer a member.
create function private.roster_release_revokes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or (new.status = 'released' and old.status <> 'released') then
    update public.production_members set status = 'revoked' where team_id = old.id and status = 'active';
    -- A waiting invitation no longer opens this production either.
    delete from public.hub_invitation_productions where team_id = old.id;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function private.roster_release_revokes() from public;
create trigger production_team_release before update of status or delete on public.production_team
  for each row execute function private.roster_release_revokes();

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------
create table public.hub_invitations (
  id               uuid primary key default gen_random_uuid(),
  email            text not null check (email = lower(email) and length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'),
  full_name        text not null check (length(btrim(full_name)) between 1 and 120),
  hub_role         text not null check (hub_role in ('coordinator', 'team', 'cast', 'crew', 'network')),
  job_title        text check (length(job_title) <= 120),
  contact_id       uuid references public.contacts (id) on delete set null,
  token_hash       text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status           text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  expires_at       timestamptz not null,
  emailed_at       timestamptz,
  invited_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  accepted_user_id uuid references public.profiles (id) on delete set null,
  accepted_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint hub_invitations_link check (status <> 'pending' or token_hash is not null)
);
-- One open invitation per email address.
create unique index hub_invitations_open on public.hub_invitations (email) where status = 'pending';

create table public.hub_invitation_productions (
  invitation_id uuid not null references public.hub_invitations (id) on delete cascade,
  production_id uuid not null references public.productions (id) on delete cascade,
  kind          text not null check (kind in ('cast', 'crew', 'team')),
  team_id       uuid references public.production_team (id) on delete set null,
  primary key (invitation_id, production_id)
);

create function private.hub_invitation_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status <> 'pending' then
    raise exception 'This invitation is closed; send a new one' using errcode = 'check_violation';
  end if;
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' and new.status <> 'pending' then
      raise exception 'A new invitation is pending' using errcode = 'check_violation';
    end if;
    if new.status = 'accepted' then
      raise exception 'Only the invited person can accept' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.expires_at > now() + interval '31 days' then
    raise exception 'An invitation lasts up to 30 days' using errcode = 'check_violation';
  end if;
  if new.status <> 'pending' then new.token_hash := null; end if;  -- the link stops working
  return new;
end;
$$;
revoke all on function private.hub_invitation_guard() from public;
create trigger hub_invitations_guard before insert or update on public.hub_invitations
  for each row execute function private.hub_invitation_guard();
create trigger hub_invitations_touch before update on public.hub_invitations
  for each row execute function private.touch_updated_at();

-- Audited without the link's hash.
create function private.audit_hub_invitation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, table_name, record_id, old_row, new_row)
  values (auth.uid(), tg_op, tg_table_name, coalesce(new.id, old.id)::text,
    case when tg_op <> 'INSERT' then to_jsonb(old) - 'token_hash' end,
    case when tg_op <> 'DELETE' then to_jsonb(new) - 'token_hash' end);
  return null;
end;
$$;
revoke all on function private.audit_hub_invitation() from public;
create trigger audit_hub_invitations after insert or update or delete on public.hub_invitations
  for each row execute function private.audit_hub_invitation();

alter table public.hub_invitations enable row level security;
alter table public.hub_invitation_productions enable row level security;
revoke all on public.hub_invitations, public.hub_invitation_productions from anon, authenticated;
grant select (id, email, full_name, hub_role, job_title, contact_id, status, expires_at, emailed_at, invited_by,
              accepted_user_id, accepted_at, created_at, updated_at) on public.hub_invitations to authenticated;
grant insert (email, full_name, hub_role, job_title, contact_id, token_hash, expires_at) on public.hub_invitations to authenticated;
grant update (token_hash, expires_at, status, emailed_at) on public.hub_invitations to authenticated;
grant select, insert, delete on public.hub_invitation_productions to authenticated;

create policy hub_invitations_select on public.hub_invitations for select to authenticated
  using (private.may_invite_role(hub_role));
create policy hub_invitations_insert on public.hub_invitations for insert to authenticated
  with check (private.may_invite_role(hub_role));
create policy hub_invitations_update on public.hub_invitations for update to authenticated
  using (private.may_invite_role(hub_role)) with check (private.may_invite_role(hub_role));
create policy hub_invitation_productions_select on public.hub_invitation_productions for select to authenticated
  using (exists (select 1 from public.hub_invitations i where i.id = invitation_id));
create policy hub_invitation_productions_insert on public.hub_invitation_productions for insert to authenticated
  with check (private.can_see_production(production_id)
    and exists (select 1 from public.hub_invitations i where i.id = invitation_id and i.status = 'pending'));
create policy hub_invitation_productions_delete on public.hub_invitation_productions for delete to authenticated
  using (exists (select 1 from public.hub_invitations i where i.id = invitation_id and i.status = 'pending'));

-- Server only: turns an accepted link into a role and production memberships,
-- all or nothing. The account (p_user) was just created for this email.
create function public.accept_hub_invitation(p_token_hash text, p_user uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.hub_invitations%rowtype;
begin
  select * into i from public.hub_invitations where token_hash = p_token_hash for update;
  if i.id is null or i.status <> 'pending' or i.expires_at <= now() then
    raise exception 'This invitation is no longer open' using errcode = 'check_violation';
  end if;
  -- The person who invited them must still be allowed to.
  if private.hub_role(i.invited_by) is null
     or (private.hub_role(i.invited_by) <> 'owner'
         and not (private.hub_role(i.invited_by) = 'coordinator' and i.hub_role in ('cast', 'crew', 'network'))) then
    raise exception 'This invitation is no longer open' using errcode = 'check_violation';
  end if;
  update public.profiles set hub_role = i.hub_role, full_name = i.full_name, job_title = coalesce(i.job_title, job_title)
  where id = p_user and email = i.email and not is_owner and status = 'active';
  if not found then raise exception 'The account does not match the invitation' using errcode = 'check_violation'; end if;
  perform private.apply_role_access(p_user);
  insert into public.production_members (production_id, user_id, kind, team_id, added_by)
  select ip.production_id, p_user, ip.kind, ip.team_id, i.invited_by
  from public.hub_invitation_productions ip where ip.invitation_id = i.id
  on conflict (production_id, user_id) do update
    set status = 'active', kind = excluded.kind, team_id = coalesce(excluded.team_id, public.production_members.team_id);
  update public.hub_invitations set status = 'accepted', accepted_user_id = p_user, accepted_at = now() where id = i.id;
  return i.hub_role;
end;
$$;
revoke all on function public.accept_hub_invitation(text, uuid) from public, anon, authenticated;
grant execute on function public.accept_hub_invitation(text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- The studio@ mailbox is the owner's
-- ---------------------------------------------------------------------------
-- Every address delivers to studio@'s inbox. Only mail written to a department
-- address (casting@, crew@, films@, newsletter@, clients@) is shared with
-- staff who have Communications access. Everything else is owner only.
alter table public.comm_messages add column owner_only boolean not null default false;

create function private.shared_mailbox(p_to text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_to, '') ~* '(^|[\s,;<])(casting|crew|films|newsletter|clients)@bleuskm\.com($|[\s,;>])';
$$;
revoke all on function private.shared_mailbox(text) from public;
grant execute on function private.shared_mailbox(text) to authenticated, service_role;

create function private.comm_message_privacy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.channel = 'zoho' and new.production_id is null then
    if new.direction = 'inbound' then
      new.owner_only := not private.shared_mailbox(new.to_addresses);
    else
      -- Written from studio@, or a reply to an owner-only email (it quotes it).
      new.owner_only := new.owner_only or coalesce(new.identity_key, '') = 'studio'
        or exists (select 1 from public.comm_messages m where m.id = new.related_id and m.owner_only);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.comm_message_privacy() from public;
create trigger comm_messages_privacy before insert or update on public.comm_messages
  for each row execute function private.comm_message_privacy();

-- Apply the rule to emails already filed (inbound first, then the replies).
update public.comm_messages set owner_only = true
where channel = 'zoho' and production_id is null and direction = 'inbound' and not private.shared_mailbox(to_addresses);
update public.comm_messages set owner_only = owner_only
where channel = 'zoho' and production_id is null and direction = 'outbound';

create policy comm_messages_owner_mail on public.comm_messages as restrictive for all to authenticated
  using (not owner_only or private.is_owner()) with check (not owner_only or private.is_owner());

-- Their timeline entries (which show the subject) follow the same rule.
create function private.activity_is_owner_mail(p_table text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_table = 'comm_messages' and exists (select 1 from public.comm_messages m where m.id = p_id and m.owner_only);
$$;
revoke all on function private.activity_is_owner_mail(text, uuid) from public;
grant execute on function private.activity_is_owner_mail(text, uuid) to authenticated, service_role;
create policy activity_owner_mail on public.activity as restrictive for select to authenticated
  using (private.is_owner() or not coalesce(private.activity_is_owner_mail(subject_table, subject_id), false));

-- ---------------------------------------------------------------------------
-- Deleting: a coordinator deletes only what they added themselves
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['contacts', 'contact_subscriptions', 'audiences', 'documents', 'scripts', 'production_team', 'locations',
                           'casting_calls', 'contract_requests', 'call_sheets', 'campaigns', 'comm_messages', 'email_templates',
                           'production_notes', 'deliverables'] loop
    execute format('create policy coordinator_delete on public.%I as restrictive for delete to authenticated
                    using (not private.is_coordinator() or created_by = auth.uid())', t);
  end loop;
  foreach t in array array['casting_materials', 'casting_messages'] loop
    execute format('create policy coordinator_delete on public.%I as restrictive for delete to authenticated
                    using (not private.is_coordinator())', t);
  end loop;
end;
$$;
