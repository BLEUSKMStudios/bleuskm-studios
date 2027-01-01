-- Removes the internal communications network, with every message and file
-- record in it. Back up the chat_ tables first if anything must be kept.
begin;
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists chat_own_topic on realtime.messages';
  end if;
end;
$$;
drop trigger if exists chat_profile_sync on public.profiles;
drop trigger if exists chat_owner_sync on public.profiles;
drop trigger if exists chat_production_member_sync on public.production_members;
drop trigger if exists chat_grant_sync_write on public.access_grants;
drop trigger if exists chat_grant_sync_delete on public.access_grants;
drop trigger if exists chat_department_sync on public.production_team;
drop trigger if exists audit_log_chat_private on public.audit_log;
drop table public.chat_push_key, public.chat_push_subscriptions, public.chat_availability, public.chat_acks, public.chat_attachments, public.chat_members cascade;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and p.proname like 'chat\_%' loop
    execute format('drop function %s cascade', f);
  end loop;
end;
$$;
drop table public.chat_messages, public.chat_channels cascade;
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'chat-files';
delete from storage.buckets where id = 'chat-files';
commit;
