-- BLEUSKM Collective: one Content draft per requested post.
--
-- Zaria, Dec 11 2026: "Two requested Instagram posts must produce two
-- independently editable Instagram drafts, linked to the same campaign. TikTok
-- versions should only be generated when explicitly requested."
--
-- A content_draft proposal now carries `posts` (one platform each). Accepting
-- it creates one mkt_content draft (with its one platform version) per post,
-- all linked to the same campaign: the one the director picks, the one the
-- proposal names, or a new planning campaign. Proposals saved in the C1 shape
-- (`variants`) are still accepted the old way. Nothing else changes: same
-- director-only check, same draft status, nothing is published or scheduled.
-- Picking a campaign (or the calendar date) no longer marks the proposal as
-- "accepted with edits"; only a changed title does.
--
-- Rollback: supabase/rollback/20261212090000_collective_separate_posts.down.sql

create or replace function public.collective_decide(p_output uuid, p_decision text, p_edits jsonb default null, p_reason text default null)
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
  v_post jsonb;
  v_i integer := 0;
  v_n integer;
  v_campaign uuid;
  v_choice text;
  v_ids uuid[] := '{}';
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

  elsif o.kind = 'content_draft' and jsonb_typeof(b -> 'posts') = 'array' then
    -- One post = one platform = one independently editable Content draft.
    -- All of a proposal's drafts share one campaign (the director's choice).
    v_n := least(jsonb_array_length(b -> 'posts'), 6);
    if v_n < 1 then raise exception 'This proposal has no posts' using errcode = 'check_violation'; end if;
    v_choice := coalesce(nullif(b ->> 'campaign_choice', ''),
                         (select id::text from public.mkt_campaigns where id::text = nullif(b ->> 'campaign_id', '')),
                         case when v_n > 1 then 'new' else 'none' end);
    if v_choice = 'new' then
      insert into public.mkt_campaigns (type, name, category, status, notes, source, source_id)
      values (case when o.line = 'for_hire' then 'commercial_acquisition' when o.line = 'originals' then 'original_film'
                   when o.line = 'editorial' then 'evergreen_editorial' else 'studio_brand' end,
              left(coalesce(b ->> 'title', o.title), 200), nullif(b ->> 'category', ''), 'planning',
              'From the BLEUSKM Collective: groups the ' || v_n || ' drafts accepted from one proposal. Planning only.',
              'collective', o.id::text || ':campaign')
      on conflict (source, source_id) where source is not null do nothing
      returning id into v_campaign;
      if v_campaign is null then
        select id into v_campaign from public.mkt_campaigns where source = 'collective' and source_id = o.id::text || ':campaign';
      end if;
    elsif v_choice <> 'none' then
      select id into v_campaign from public.mkt_campaigns where id::text = v_choice;
      if v_campaign is null then raise exception 'That campaign no longer exists' using errcode = 'no_data_found'; end if;
    end if;
    v_notes := concat_ws(chr(10) || chr(10),
      'From the BLEUSKM Collective. Draft: still needs your normal review and approval before publishing.',
      case when b ? 'suggested_date' then 'Suggested date: ' || (b ->> 'suggested_date') end,
      nullif(b ->> 'assets_and_rights', ''),
      case when v_ledger is not null then 'Source ledger:' || chr(10) || v_ledger end,
      nullif(b ->> 'credits', ''));
    v_table := 'mkt_content';
    for v_post in select value from jsonb_array_elements(b -> 'posts') with ordinality as e(value, n) where e.n <= 6 order by e.n loop
      v_i := v_i + 1;
      v_id := null;
      insert into public.mkt_content (title, category, campaign_id, idea_id, series_id, status, planned_at, notes, source, source_id)
      values (left(coalesce(nullif(v_post ->> 'title', ''),
                            coalesce(b ->> 'title', o.title) || case when v_n > 1 then ' (' || v_i || ' of ' || v_n || ')' else '' end), 200),
              coalesce(nullif(b ->> 'category', ''), 'evergreen_editorial'),
              v_campaign,
              (select id from public.mkt_ideas where id::text = nullif(b ->> 'idea_id', '')),
              (select id from public.mkt_series where id::text = nullif(b ->> 'series_id', '')),
              'draft',
              case when coalesce((b ->> 'use_suggested_date')::boolean, false) and b ? 'suggested_date'
                   then ((b ->> 'suggested_date') || ' 12:00')::timestamp at time zone 'America/Chicago' end,
              left(v_notes, 10000), 'collective', o.id::text || ':post-' || v_i)
      on conflict (source, source_id) where source is not null do nothing
      returning id into v_id;
      if v_id is null then
        select id into v_id from public.mkt_content where source = 'collective' and source_id = o.id::text || ':post-' || v_i;
      else
        insert into public.mkt_content_variants (content_id, platform, format, caption, script, hashtags, cta, carousel_outline, media_notes, source, source_id)
        values (v_id, v_post ->> 'platform', nullif(v_post ->> 'format', ''), left(v_post ->> 'caption', 5000), left(v_post ->> 'script', 20000),
                left(v_post ->> 'hashtags', 2000), left(v_post ->> 'cta', 500), left(v_post ->> 'carousel_outline', 10000),
                left(v_post ->> 'media_notes', 5000), 'collective', o.id::text || ':post-' || v_i || ':' || (v_post ->> 'platform'))
        on conflict do nothing;
      end if;
      v_ids := v_ids || v_id;
    end loop;
    v_id := v_ids[1];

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

  -- Choosing a campaign or putting the date on the calendar is a decision, not an edit of the proposal.
  update public.ag_outputs set status = case when coalesce(p_edits, '{}') - 'campaign_choice' - 'use_suggested_date' = '{}' then 'accepted' else 'edited_accepted' end,
         edited_body = case when coalesce(p_edits, '{}') - 'campaign_choice' - 'use_suggested_date' = '{}' then null else b end,
         decided_by = auth.uid(), decided_at = now(), promoted_table = v_table, promoted_id = v_id
   where id = o.id;
  -- Work waiting on this acceptance can start, and receives the accepted proposal.
  update public.ag_tasks set status = 'queued', next_attempt_at = now(), input_refs = input_refs || o.id
   where wait_for_task = o.task_id and status = 'blocked';
  if v_table is not null then
    perform private.log_activity('marketing', null, null, 'collective.accepted',
      left('Accepted from the Collective: ' || o.title, 500), v_table, v_id, jsonb_build_object('proposal', o.id, 'agent', o.agent_key));
  end if;
  return jsonb_build_object('ok', true, 'status', 'accepted', 'promoted_table', v_table, 'promoted_id', v_id,
                            'promoted_ids', to_jsonb(case when cardinality(v_ids) > 0 then v_ids else array_remove(array[v_id], null) end),
                            'campaign_id', v_campaign);
end;
$$;

