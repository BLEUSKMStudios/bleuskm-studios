-- Studio OS: trusted-server guards (BLEUSKM Collective, Milestone C1, step 1)
--
-- Five checks in four guard functions decided "is this the trusted server?"
-- with  current_setting('role') not in ('authenticated', 'anon').  That was
-- safe while the only other caller was the server's own secret key, but any
-- new database login (for example the Collective's agent login) reports the
-- role 'none' and would have passed as the trusted server, and for content
-- approval, as the owner.
--
-- This migration replaces those checks with an explicit allowlist:
--   * the Supabase service role (the server's secret key, via the API), and
--   * the database owner's own session (postgres / supabase_admin), which is
--     how migrations and maintenance run.
-- Everyone else, including any future login, is treated exactly like an
-- ordinary signed-in user. Behaviour for the owner, staff, the website and
-- the server key is unchanged. Only the guard bodies are replaced; no table,
-- trigger, policy or data changes.

create function private.is_trusted_server()
returns boolean
language sql
stable
set search_path = ''
as $$
  select case coalesce(nullif(current_setting('role', true), ''), 'none')
    when 'service_role'   then true
    when 'postgres'       then true
    when 'supabase_admin' then true
    when 'none'           then session_user::text in ('postgres', 'supabase_admin')
    else false
  end;
$$;
revoke all on function private.is_trusted_server() from public;

create or replace function private.mkt_content_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server boolean := private.is_trusted_server();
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

create or replace function private.campaign_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_marketing boolean;
  v_server boolean := private.is_trusted_server();
  v_content_changed boolean;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and not v_server then
      raise exception 'Only a draft can be deleted (cancel it instead)' using errcode = 'check_violation';
    end if;
    return old;
  end if;
  select marketing into v_marketing from public.audiences where id = new.audience_id;
  if not coalesce(v_marketing, false) then
    raise exception 'Campaigns go only to marketing audiences (people who opted in)' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' then
    if not v_server then
      new.status := 'draft'; new.approved_by := null; new.approved_at := null; new.approved_hash := null;
      new.submitted_at := null; new.sent_at := null; new.send_started_at := null; new.recipient_count := 0;
    end if;
    return new;
  end if;

  if old.status in ('sent', 'cancelled') then
    raise exception 'A sent or cancelled campaign cannot be changed' using errcode = 'check_violation';
  end if;

  v_content_changed := new.subject is distinct from old.subject or new.preview_text is distinct from old.preview_text
    or new.body is distinct from old.body or new.audience_id is distinct from old.audience_id or new.identity_key is distinct from old.identity_key;
  if v_content_changed and old.status in ('sending') then
    raise exception 'The campaign is being sent; its wording is locked' using errcode = 'check_violation';
  end if;

  -- Approval: the owner only, on the exact wording.
  if not v_server and new.status is not distinct from old.status
     and (new.approved_at is distinct from old.approved_at or new.approved_by is distinct from old.approved_by or new.approved_hash is distinct from old.approved_hash) then
    raise exception 'Approval is recorded only by approving' using errcode = 'insufficient_privilege';
  end if;
  if new.status = 'approved' and old.status <> 'approved' then
    if old.status <> 'submitted' then
      raise exception 'Submit the campaign for approval first' using errcode = 'check_violation';
    end if;
    if not (private.is_owner() or v_server) then
      raise exception 'Only the owner can approve a campaign' using errcode = 'insufficient_privilege';
    end if;
    new.approved_by := coalesce(auth.uid(), new.approved_by);
    new.approved_at := now();
    new.approved_hash := private.campaign_hash(new);
  end if;
  if new.status = 'submitted' and old.status <> 'submitted' then
    if old.status <> 'draft' then raise exception 'Only a draft can be submitted' using errcode = 'check_violation'; end if;
    new.submitted_at := now();
  end if;
  if new.status = 'sending' and old.status <> 'sending' then
    if old.status <> 'approved' or old.approved_hash is distinct from private.campaign_hash(new) then
      raise exception 'Only the approved wording can be sent' using errcode = 'check_violation';
    end if;
    new.send_started_at := now();
  end if;
  if new.status = 'sent' and old.status <> 'sent' then
    if old.status <> 'sending' then raise exception 'Only a campaign being sent can finish' using errcode = 'check_violation'; end if;
    new.sent_at := now();
  end if;
  if new.status = 'draft' and old.status not in ('draft', 'submitted', 'approved') then
    raise exception 'This campaign cannot go back to draft' using errcode = 'check_violation';
  end if;

  -- Any change to the wording withdraws the submission or approval.
  if v_content_changed and new.status in ('submitted', 'approved') then
    new.status := 'draft'; new.submitted_at := null;
  end if;
  if new.status = 'draft' then
    new.approved_by := null; new.approved_at := null; new.approved_hash := null;
  end if;
  return new;
end;
$$;

create or replace function private.onboarding_package_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only signed-in staff are limited; the server key and maintenance run freely.
  if private.is_trusted_server() then return new; end if;
  if new.status is distinct from old.status then
    if old.status in ('cancelled', 'acknowledged') then
      raise exception 'This package is closed' using errcode = 'check_violation';
    end if;
    if new.status not in ('sent', 'cancelled') or (new.status = 'sent' and old.status <> 'draft') then
      raise exception 'Only the recipient''s link can record opening or acknowledgment' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.status = 'cancelled' then new.token_hash := null; end if;
  return new;
end;
$$;

create or replace function private.call_sheet_send_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid;
begin
  if tg_op = 'INSERT' then
    select production_id into v from public.call_sheets where id = new.call_sheet_id;
    if v is null then raise exception 'Unknown call sheet' using errcode = 'foreign_key_violation'; end if;
    new.production_id := v;
    if not private.is_trusted_server() then
      new.status := 'sent'; new.opened_at := null; new.confirmed_at := null;
    end if;
    return new;
  end if;
  if private.is_trusted_server() then return new; end if;
  if new.status is distinct from old.status then
    if old.status in ('cancelled', 'replaced') then raise exception 'This link is closed' using errcode = 'check_violation'; end if;
    if new.status not in ('cancelled', 'replaced') then
      raise exception 'Only the recipient''s link can record opening or confirmation' using errcode = 'insufficient_privilege';
    end if;
  end if;
  -- A replaced link keeps working only to say a newer version was sent.
  if new.status = 'cancelled' then new.token_hash := null; end if;
  return new;
end;
$$;
