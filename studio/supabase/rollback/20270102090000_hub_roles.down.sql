-- Undoes 20270102090000_hub_roles.sql. Roll the app back first, and roll back
-- any later migration that uses these roles (internal communications) before this.
-- Accounts and their section access stay. Roles, production memberships and
-- invitations are deleted. Two things to do by hand first if they matter:
--   * mail filed from studio@ becomes visible again to staff with Communications access;
--   * a coordinator keeps their section access but loses the delete limits.
begin;
do $$
declare t text;
begin
  foreach t in array array['contacts', 'contact_subscriptions', 'audiences', 'documents', 'scripts', 'production_team', 'locations',
                           'casting_calls', 'contract_requests', 'call_sheets', 'campaigns', 'comm_messages', 'email_templates',
                           'production_notes', 'deliverables', 'casting_materials', 'casting_messages'] loop
    execute format('drop policy if exists coordinator_delete on public.%I', t);
  end loop;
end;
$$;
drop policy if exists activity_owner_mail on public.activity;
drop function if exists private.activity_is_owner_mail(text, uuid);
drop policy if exists comm_messages_owner_mail on public.comm_messages;
drop trigger if exists comm_messages_privacy on public.comm_messages;
drop function if exists private.comm_message_privacy();
drop function if exists private.shared_mailbox(text);
alter table public.comm_messages drop column if exists owner_only;

drop function if exists public.accept_hub_invitation(text, uuid);
drop trigger if exists production_team_release on public.production_team;
drop function if exists private.roster_release_revokes();
drop table if exists public.hub_invitation_productions;
drop table if exists public.hub_invitations;
drop function if exists private.audit_hub_invitation();
drop function if exists private.hub_invitation_guard();
drop table if exists public.production_members;
drop function if exists private.production_member_guard();

drop trigger if exists productions_open_to_coordinators on public.productions;
drop function if exists private.coordinators_join_production();
drop function if exists public.set_hub_role(uuid, text);
drop function if exists private.apply_role_access(uuid);
drop table if exists private.role_grants;
drop policy if exists profiles_select_people on public.profiles;
drop function if exists private.may_invite_role(text);
drop function if exists private.can_manage_people();
drop function if exists private.is_coordinator();
drop function if exists private.hub_role(uuid);
alter table public.profiles drop column if exists hub_role;
commit;
