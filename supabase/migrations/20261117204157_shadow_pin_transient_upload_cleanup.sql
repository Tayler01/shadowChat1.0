-- New creation flow only. Existing drafts, RPC signatures, TTLs and published
-- provider identities remain intact. No historical inventory or purge.
begin;

create function private.lock_shadow_pin_creator_owner(target_draft_id uuid)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare owner_id uuid;
begin
  select creator_id into owner_id from public.shadow_pin_creator_drafts where id = target_draft_id;
  if owner_id is null then raise exception 'Creator draft is unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account-deletion:' || owner_id::text,0));
  if exists(select 1 from private.account_deletion_jobs where user_id=owner_id) then
    raise exception using errcode='42501',message='Account deletion has started';
  end if;
  return owner_id;
end; $$;
revoke all on function private.lock_shadow_pin_creator_owner(uuid) from public,anon,authenticated;
grant execute on function private.lock_shadow_pin_creator_owner(uuid) to service_role;

-- Independent bounded creation quota: historical hidden drafts cannot trap a
-- member behind the old 25-draft cap. No history is enrolled or removed.
alter table public.shadow_pin_creator_drafts add column creation_workflow text
  check(creation_workflow is null or creation_workflow='transient-v1');
CREATE OR REPLACE FUNCTION public.create_shadow_pin_transient_draft(
  target_category_id uuid,
  target_title text,
  target_description text,
  target_tags text[],
  target_source_kind text,
  target_image_id uuid,
  target_client_mutation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller_id uuid := auth.uid();
  normalized_title text := trim(COALESCE(target_title, ''));
  normalized_description text := NULLIF(trim(COALESCE(target_description, '')), '');
  normalized_tags text[];
  resolved_category_id uuid := target_category_id;
  draft_row public.shadow_pin_creator_drafts%ROWTYPE;
  asset_row public.shadow_pin_draft_assets%ROWTYPE;
  target_image public.shadow_pin_images%ROWTYPE;
BEGIN
  IF caller_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account-deletion:'||caller_id::text,0));
  PERFORM private.require_active_member_request();
  IF target_client_mutation_id IS NULL THEN RAISE EXCEPTION 'client mutation id is required'; END IF;
  SELECT * INTO draft_row FROM public.shadow_pin_creator_drafts existing
    WHERE existing.creator_id=caller_id AND existing.client_mutation_id=target_client_mutation_id;
  IF draft_row.id IS NOT NULL THEN
    IF draft_row.creation_workflow IS DISTINCT FROM 'transient-v1' THEN RAISE EXCEPTION 'Attempt belongs to the legacy workflow'; END IF;
    SELECT * INTO asset_row FROM public.shadow_pin_draft_assets WHERE id=draft_row.active_asset_id
      AND draft_id=draft_row.id AND creator_id=caller_id;
    RETURN jsonb_build_object('draft',to_jsonb(draft_row),'asset',CASE WHEN asset_row.id IS NULL THEN NULL ELSE to_jsonb(asset_row) END);
  END IF;
  IF target_source_kind NOT IN ('image_upload', 'image_url', 'video_upload', 'external_video') THEN
    RAISE EXCEPTION 'Unsupported draft source';
  END IF;
  IF char_length(normalized_title) > 80 THEN RAISE EXCEPTION 'Title must be at most 80 characters'; END IF;
  IF normalized_description IS NOT NULL AND char_length(normalized_description) > 500 THEN RAISE EXCEPTION 'Description is too long'; END IF;

  SELECT COALESCE(array_agg(clean_tag ORDER BY first_ordinal), ARRAY[]::text[])
  INTO normalized_tags
  FROM (
    SELECT clean_tag, min(ordinality) AS first_ordinal
    FROM (
      SELECT
        trim(both '-' from regexp_replace(lower(trim(raw_tag)), '[^a-z0-9]+', '-', 'g')) AS clean_tag,
        ordinality
      FROM unnest(COALESCE(target_tags, ARRAY[]::text[])) WITH ORDINALITY AS input(raw_tag, ordinality)
    ) cleaned
    WHERE clean_tag <> ''
    GROUP BY clean_tag
    ORDER BY min(ordinality)
    LIMIT 8
  ) bounded;

  IF target_image_id IS NOT NULL THEN
    SELECT image.* INTO target_image
    FROM public.shadow_pin_images image
    WHERE image.id = target_image_id
      AND (
        image.creator_id = caller_id
        OR public.is_app_operator(caller_id)
      )
      AND image.deleted_at IS NULL;
    IF target_image.id IS NULL THEN RAISE EXCEPTION 'Replacement pin is unavailable'; END IF;
    resolved_category_id := COALESCE(target_category_id, target_image.category_id);
  END IF;

  IF resolved_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.shadow_pin_categories category
    WHERE category.id = resolved_category_id AND category.deleted_at IS NULL
  ) THEN RAISE EXCEPTION 'ShadowPin category is unavailable'; END IF;

  IF NOT EXISTS(SELECT 1 FROM public.shadow_pin_creator_drafts existing WHERE existing.creator_id=caller_id AND existing.client_mutation_id=target_client_mutation_id)
    AND (SELECT count(*) FROM public.shadow_pin_creator_drafts draft
      WHERE draft.creator_id = caller_id
        AND draft.state NOT IN ('published', 'abandoned')
        AND draft.expires_at > now()
        AND draft.creation_workflow='transient-v1'
        AND draft.client_mutation_id<>target_client_mutation_id) >= 10 THEN
    RAISE EXCEPTION 'Finish or remove an existing ShadowPin draft first';
  END IF;

  INSERT INTO public.shadow_pin_creator_drafts (
    creator_id, category_id, target_image_id, client_mutation_id,
    source_kind, title, description, tags, creation_workflow, expires_at
  ) VALUES (
    caller_id, resolved_category_id, target_image_id, target_client_mutation_id,
    target_source_kind, normalized_title, normalized_description, normalized_tags, 'transient-v1', now()+interval '24 hours'
  )
  ON CONFLICT (creator_id, client_mutation_id) DO NOTHING
  RETURNING * INTO draft_row;

  IF draft_row.id IS NULL THEN
    SELECT * INTO draft_row FROM public.shadow_pin_creator_drafts draft
    WHERE draft.creator_id = caller_id AND draft.client_mutation_id = target_client_mutation_id;
  END IF;

  IF target_image.id IS NOT NULL AND draft_row.active_asset_id IS NULL THEN
    INSERT INTO public.shadow_pin_draft_assets (
      draft_id, creator_id, generation, asset_kind, provider, state,
      final_image_url, final_image_path, final_thumbnail_url, final_thumbnail_path,
      final_medium_url, final_medium_path, content_type, size_bytes,
      image_width, image_height, duration_seconds, source_url,
      provider_asset_id, provider_playback_id, provider_payload,
      video_preview_url, video_playback_url, video_hls_url, video_embed_url, ready_at
    ) VALUES (
      draft_row.id, caller_id, 1,
      CASE target_image.media_type WHEN 'video' THEN 'video' WHEN 'external_video' THEN 'external_video' ELSE 'image' END,
      COALESCE(target_image.provider, 'shadow_pin_storage'), 'publish_ready',
      target_image.image_url, target_image.image_path,
      target_image.thumbnail_url, target_image.thumbnail_path,
      target_image.medium_url, target_image.medium_path,
      target_image.image_content_type,
      CASE WHEN target_image.media_type = 'video' THEN target_image.video_size_bytes ELSE target_image.image_size_bytes END,
      target_image.image_width, target_image.image_height, target_image.duration_seconds,
      target_image.source_url, target_image.provider_asset_id, target_image.provider_playback_id,
      coalesce(target_image.provider_payload,'{}'::jsonb)-'cleanup_v1', target_image.video_preview_url,
      target_image.video_playback_url, target_image.video_hls_url,
      target_image.video_embed_url, now()
    ) RETURNING * INTO asset_row;

    UPDATE public.shadow_pin_creator_drafts draft_record SET
      active_asset_id = asset_row.id, state = 'publish_ready'
    WHERE draft_record.id = draft_row.id
    RETURNING * INTO draft_row;
  ELSIF draft_row.active_asset_id IS NOT NULL THEN
    SELECT * INTO asset_row FROM public.shadow_pin_draft_assets asset_record
    WHERE asset_record.id = draft_row.active_asset_id;
  END IF;

  RETURN jsonb_build_object(
    'draft', to_jsonb(draft_row),
    'asset', CASE WHEN asset_row.id IS NULL THEN NULL ELSE to_jsonb(asset_row) END
  );
END;
$$;
revoke all on function public.create_shadow_pin_transient_draft(uuid,text,text,text[],text,uuid,uuid) from public,anon,service_role;
grant execute on function public.create_shadow_pin_transient_draft(uuid,text,text,text[],text,uuid,uuid) to authenticated;

-- Legacy restore clients must not adopt an in-flight fresh-session attempt.
CREATE OR REPLACE FUNCTION public.list_my_shadow_pin_creator_drafts(target_limit integer DEFAULT 25)
RETURNS TABLE (draft jsonb, asset jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT to_jsonb(d),CASE WHEN a.id IS NULL THEN NULL ELSE to_jsonb(a) END
  FROM public.shadow_pin_creator_drafts d LEFT JOIN public.shadow_pin_draft_assets a ON a.id=d.active_asset_id
  WHERE d.creator_id=auth.uid() AND d.creation_workflow IS NULL
  ORDER BY d.updated_at DESC,d.id DESC LIMIT greatest(1,least(coalesce(target_limit,25),50));
$$;

create function public.find_shadow_pin_transient_draft(target_draft_id uuid default null,target_client_mutation_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d public.shadow_pin_creator_drafts; a public.shadow_pin_draft_assets;
begin
  perform private.require_active_member_request();
  if target_draft_id is null and target_client_mutation_id is null then raise exception 'Exact attempt identity is required'; end if;
  select * into d from public.shadow_pin_creator_drafts where creator_id=auth.uid() and creation_workflow='transient-v1'
    and (target_draft_id is null or id=target_draft_id)
    and (target_client_mutation_id is null or client_mutation_id=target_client_mutation_id);
  if d.id is null then return null; end if;
  select * into a from public.shadow_pin_draft_assets where id=d.active_asset_id and creator_id=d.creator_id and draft_id=d.id;
  return jsonb_build_object('draft',to_jsonb(d),'asset',case when a.id is null then null else to_jsonb(a) end);
end; $$;
revoke all on function public.find_shadow_pin_transient_draft(uuid,uuid) from public,anon,service_role;
grant execute on function public.find_shadow_pin_transient_draft(uuid,uuid) to authenticated;

-- Add an early owner lock to the existing bodies, before any draft/asset locks.
-- Keep their exact signatures, OIDs, grants and bound internal calls. This is an
-- ordering-only change: no legacy eligibility, TTL or publication changes.
do $$ declare f record; modified text; begin
  for f in select p.oid,p.proname,p.prosrc,pg_get_functiondef(p.oid) definition
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'create_shadow_pin_creator_draft','update_shadow_pin_creator_draft','delete_shadow_pin_creator_draft',
      'finalize_shadow_pin_creator_draft','finalize_shadow_pin_creator_bunny_draft',
      'claim_shadow_pin_image_promotion','release_shadow_pin_image_promotion')
  loop
    if f.proname='create_shadow_pin_creator_draft' then
      modified := regexp_replace(f.prosrc,'(?i)\mbegin\M', E'BEGIN\n  PERFORM pg_advisory_xact_lock(hashtextextended(''account-deletion:''||auth.uid()::text,0));');
      if position('AND draft.expires_at > now()) >= 25' in modified)=0 then raise exception 'Unexpected legacy quota body'; end if;
      modified:=replace(modified,'AND draft.expires_at > now()) >= 25','AND draft.expires_at > now() AND draft.creation_workflow IS NULL) >= 25');
    else
      if position('target_draft_id' in f.prosrc)=0 then raise exception 'Unexpected creator RPC body'; end if;
      modified := regexp_replace(f.prosrc,'(?i)\mbegin\M', E'BEGIN\n  PERFORM private.lock_shadow_pin_creator_owner(target_draft_id);');
    end if;
    if f.proname='claim_shadow_pin_image_promotion' then
      modified:=replace(modified,'IF target_creator_id IS NULL OR target_lease_token IS NULL THEN',E'IF EXISTS(SELECT 1 FROM public.shadow_pin_draft_assets WHERE id=target_asset_id AND (provider_payload->''processing_v1''->>''expiresAt'')::timestamptz>now()) THEN RAISE EXCEPTION ''Image worker owns this asset''; END IF;\n  IF target_creator_id IS NULL OR target_lease_token IS NULL THEN');
    end if;
    if modified=f.prosrc then raise exception 'Creator RPC lock insertion failed'; end if;
    execute replace(f.definition,f.prosrc,modified);
  end loop;
end; $$;

create function private.is_shadow_pin_transient_asset(a public.shadow_pin_draft_assets)
returns boolean language sql immutable set search_path='' as $$
  select a.provider_payload->'cleanup_v1'->>'version'='transient-v1'
    and a.provider_payload->'cleanup_v1'->>'assetId'=a.id::text
    and a.provider_payload->'cleanup_v1'->>'draftId'=a.draft_id::text
    and a.provider_payload->'cleanup_v1'->>'ownerId'=a.creator_id::text;
$$;
revoke all on function private.is_shadow_pin_transient_asset(public.shadow_pin_draft_assets) from public,anon,authenticated;
grant execute on function private.is_shadow_pin_transient_asset(public.shadow_pin_draft_assets) to service_role;

create function public.reserve_shadow_pin_transient_asset(
  target_creator_id uuid,target_draft_id uuid,target_expected_revision integer,
  target_asset_id uuid,target_asset_kind text,target_content_type text default null,
  target_size_bytes bigint default null,target_source_url text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.shadow_pin_creator_drafts; a public.shadow_pin_draft_assets;
  base text; generation_number integer; expires timestamptz;
begin
  if private.lock_shadow_pin_creator_owner(target_draft_id) is distinct from target_creator_id then
    raise exception 'Creator draft is unavailable'; end if;
  select * into d from public.shadow_pin_creator_drafts where id=target_draft_id for update;
  if d.creation_workflow is distinct from 'transient-v1' or d.state in ('published','abandoned') or d.expires_at<=now()
    or d.revision<>target_expected_revision or d.promotion_lease_expires_at>now() then
    raise exception 'Creator draft cannot accept new media'; end if;
  if target_asset_kind not in ('image','video','external_video') then raise exception 'Invalid media kind'; end if;
  if (target_asset_kind='image' and d.source_kind not in ('image_upload','image_url'))
    or (target_asset_kind='video' and d.source_kind<>'video_upload')
    or (target_asset_kind='external_video' and d.source_kind<>'external_video') then raise exception 'Draft source changed'; end if;
  select * into a from public.shadow_pin_draft_assets where id=target_asset_id for update;
  if a.id is not null then
    if a.creator_id<>target_creator_id or a.draft_id<>d.id or a.asset_kind<>target_asset_kind
      or not coalesce(private.is_shadow_pin_transient_asset(a),false) or a.deleted_at is not null
      or a.provider_payload->'cleanup_v1' ? 'closedAt' then raise exception 'Media reservation is unavailable'; end if;
    return jsonb_build_object('draft',to_jsonb(d),'asset',to_jsonb(a));
  end if;
  select coalesce(max(generation),0)+1 into generation_number from public.shadow_pin_draft_assets where draft_id=d.id;
  base:=target_creator_id::text||'/'||d.id::text||'/transient-v1/'||target_asset_id::text||'/';
  expires:=least(d.expires_at,now()+interval '24 hours');
  insert into public.shadow_pin_draft_assets(id,draft_id,creator_id,generation,asset_kind,provider,state,
    storage_bucket,original_path,thumbnail_path,medium_path,content_type,size_bytes,source_url,expires_at,provider_payload)
  values(target_asset_id,d.id,target_creator_id,generation_number,target_asset_kind,
    case when target_asset_kind='image' then 'shadow_pin_storage' when target_asset_kind='video' then 'bunny_stream' else 'external' end,'reserved',
    case when target_asset_kind='image' then 'shadow-pin-drafts' end,
    case when target_asset_kind='image' then base||'original' end,
    case when target_asset_kind='image' then base||'thumbnail.webp' end,
    case when target_asset_kind='image' then base||'medium.webp' end,
    target_content_type,target_size_bytes,target_source_url,expires,
    jsonb_build_object('cleanup_v1',jsonb_build_object('version','transient-v1','assetId',target_asset_id,'draftId',d.id,'ownerId',target_creator_id,'reservedAt',now(),
      'nextAttemptAt',now(),'expiresAt',expires))) returning * into a;
  return jsonb_build_object('draft',to_jsonb(d),'asset',to_jsonb(a));
end; $$;

create function public.claim_shadow_pin_creator_processing(target_draft_id uuid,target_asset_id uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare d public.shadow_pin_creator_drafts; a public.shadow_pin_draft_assets; token uuid:=gen_random_uuid();
begin
  perform private.lock_shadow_pin_creator_owner(target_draft_id);
  select * into d from public.shadow_pin_creator_drafts where id=target_draft_id for update;
  select * into a from public.shadow_pin_draft_assets where id=target_asset_id and draft_id=d.id and creator_id=d.creator_id for update;
  if a.id is null or d.state in ('published','abandoned','preparing_publish') or d.expires_at<=now()
    or d.promotion_lease_expires_at>now() or a.deleted_at is not null or a.state in ('deleted','superseded')
    or a.provider_payload->'cleanup_v1' ? 'closedAt'
    or (a.provider_payload->'processing_v1'->>'expiresAt')::timestamptz>now() then raise exception 'Image worker is unavailable'; end if;
  update public.shadow_pin_draft_assets set provider_payload=jsonb_set(provider_payload,'{processing_v1}',
    jsonb_build_object('token',token,'expiresAt',now()+interval '5 minutes')) where id=a.id;
  return token;
end; $$;

-- One transaction validates terminal/expiry/ownership before touching either
-- generation. A failed activation cannot supersede the previously active asset.
create function public.transition_shadow_pin_creator_asset(
  target_draft_id uuid,target_asset_id uuid,target_state text,
  target_patch jsonb default '{}'::jsonb,target_activate boolean default true,
  target_worker_token uuid default null,target_promotion_token uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.shadow_pin_creator_drafts; a public.shadow_pin_draft_assets; patched public.shadow_pin_draft_assets;
begin
  perform private.lock_shadow_pin_creator_owner(target_draft_id);
  select * into d from public.shadow_pin_creator_drafts where id=target_draft_id for update;
  select * into a from public.shadow_pin_draft_assets where id=target_asset_id and draft_id=d.id and creator_id=d.creator_id for update;
  if a.id is null or a.deleted_at is not null or a.state in ('deleted','superseded')
    or a.provider_payload->'cleanup_v1' ? 'closedAt'
    or d.state in ('published','abandoned') or d.expires_at<=now()
    or (a.provider_payload ? 'cleanup_v1' and a.expires_at<=now()) then
    raise exception 'Creator draft cannot accept late media'; end if;
  if d.state='preparing_publish' or d.promotion_lease_expires_at>now() then
    if target_promotion_token is null or d.promotion_lease_token is distinct from target_promotion_token
      or d.promotion_asset_id is distinct from a.id or d.promotion_lease_expires_at<=now()
      or target_state<>'publish_ready' then raise exception 'Draft publication owns this asset'; end if;
  end if;
  if a.provider_payload ? 'processing_v1' then
    if target_worker_token is null or a.provider_payload->'processing_v1'->>'token' is distinct from target_worker_token::text
      or (a.provider_payload->'processing_v1'->>'expiresAt')::timestamptz<=now() then raise exception 'Stale image worker'; end if;
  elsif target_worker_token is not null then raise exception 'Stale image worker'; end if;
  if target_activate and exists(select 1 from public.shadow_pin_draft_assets active
    where active.id=d.active_asset_id and active.generation>a.generation) then raise exception 'Media generation was replaced'; end if;
  if target_state not in ('reserved','uploading','processing','ready','publish_ready','failed') then raise exception 'Invalid media transition'; end if;
  if target_patch - array['provider','provider_asset_id','provider_playback_id','provider_payload','final_image_url','final_image_path',
    'final_thumbnail_url','final_thumbnail_path','final_medium_url','final_medium_path','thumbnail_path','medium_path','content_type','size_bytes',
    'image_width','image_height','duration_seconds','source_url','video_preview_url','video_playback_url','video_hls_url','video_embed_url',
    'error_code','error_message','ready_at'] <> '{}'::jsonb then raise exception 'Invalid asset fields'; end if;
  if target_patch ? 'provider_payload' then
    -- Neither worker results nor clients can erase the server cleanup marker.
    target_patch:=jsonb_set(target_patch,'{provider_payload}',coalesce(target_patch->'provider_payload','{}') ||
      case when a.provider_payload ? 'cleanup_v1' then jsonb_build_object('cleanup_v1',a.provider_payload->'cleanup_v1') else '{}'::jsonb end
      ||case when a.provider_payload ? 'tus_v1' then jsonb_build_object('tus_v1',a.provider_payload->'tus_v1') else '{}'::jsonb end);
  end if;
  if coalesce(private.is_shadow_pin_transient_asset(a),false) and
    ((target_patch ? 'thumbnail_path' and target_patch->>'thumbnail_path' is distinct from a.thumbnail_path)
      or (target_patch ? 'medium_path' and target_patch->>'medium_path' is distinct from a.medium_path)) then
    raise exception 'Reserved paths are immutable'; end if;
  patched:=jsonb_populate_record(a,target_patch);
  patched.provider_payload:=patched.provider_payload-'processing_v1';
  if a.provider_payload ? 'processing_v1' and not (target_worker_token is not null and target_state in ('ready','failed')) then
    patched.provider_payload:=patched.provider_payload||jsonb_build_object('processing_v1',a.provider_payload->'processing_v1'); end if;
  update public.shadow_pin_draft_assets set state=target_state,
    provider=patched.provider,provider_asset_id=patched.provider_asset_id,provider_playback_id=patched.provider_playback_id,
    provider_payload=patched.provider_payload,final_image_url=patched.final_image_url,final_image_path=patched.final_image_path,
    final_thumbnail_url=patched.final_thumbnail_url,final_thumbnail_path=patched.final_thumbnail_path,
    final_medium_url=patched.final_medium_url,final_medium_path=patched.final_medium_path,
    thumbnail_path=patched.thumbnail_path,medium_path=patched.medium_path,
    content_type=patched.content_type,size_bytes=patched.size_bytes,image_width=patched.image_width,image_height=patched.image_height,
    duration_seconds=patched.duration_seconds,source_url=patched.source_url,video_preview_url=patched.video_preview_url,
    video_playback_url=patched.video_playback_url,video_hls_url=patched.video_hls_url,video_embed_url=patched.video_embed_url,
    error_code=patched.error_code,error_message=patched.error_message,ready_at=patched.ready_at
    where id=a.id returning * into a;
  if target_activate then
    if d.active_asset_id is not null and d.active_asset_id<>a.id then
      update public.shadow_pin_draft_assets set state='superseded' where id=d.active_asset_id and state not in ('deleted','superseded');
    end if;
    update public.shadow_pin_creator_drafts set active_asset_id=a.id,state=target_state,
      last_error_code=null,last_error_message=null where id=d.id returning * into d;
  end if;
  return jsonb_build_object('draft',to_jsonb(d),'asset',to_jsonb(a));
end; $$;

-- A known external CREATE result must remain discoverable even if abandon won
-- before the callback. Attach only an exact already-trusted identity; no state
-- activation, no lease extension and no client-derived provider URLs.
create function public.record_shadow_pin_transient_provider(
  target_asset_id uuid,target_provider_asset_id uuid,target_provider_payload jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare a public.shadow_pin_draft_assets; selected_draft uuid;
begin
  select draft_id into selected_draft from public.shadow_pin_draft_assets where id=target_asset_id;
  perform private.lock_shadow_pin_creator_owner(selected_draft);
  perform 1 from public.shadow_pin_creator_drafts where id=selected_draft for update;
  select * into a from public.shadow_pin_draft_assets where id=target_asset_id for update;
  if not coalesce(private.is_shadow_pin_transient_asset(a),false) or a.provider<>'bunny_stream'
    or (a.provider_asset_id is not null and a.provider_asset_id<>target_provider_asset_id::text)
    or not exists(select 1 from private.bunny_media_assets r where r.source_type='shadow_pin_draft_asset'
      and r.source_id=a.id and r.owner_id=a.creator_id and r.asset_id=target_provider_asset_id) then
    raise exception 'Exact trusted provider reservation is required'; end if;
  update public.shadow_pin_draft_assets set provider_asset_id=target_provider_asset_id::text,
    provider_playback_id=target_provider_asset_id::text,
    provider_payload=provider_payload||target_provider_payload||jsonb_build_object('cleanup_v1',a.provider_payload->'cleanup_v1')
      ||case when a.provider_payload ? 'tus_v1' then jsonb_build_object('tus_v1',a.provider_payload->'tus_v1') else '{}'::jsonb end
    where id=a.id;
end; $$;

-- Server-owned native TUS resource intent/receipt. No capability is returned
-- until the exact Location is durably bound; an unknown POST is never retried.
create function public.claim_shadow_pin_transient_tus(
  target_asset_id uuid,target_intent_id uuid,target_library_id text,target_size_bytes bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.shadow_pin_draft_assets; d public.shadow_pin_creator_drafts; selected_draft uuid; t jsonb;
begin
  select draft_id into selected_draft from public.shadow_pin_draft_assets where id=target_asset_id;
  perform private.lock_shadow_pin_creator_owner(selected_draft);
  select * into d from public.shadow_pin_creator_drafts where id=selected_draft for update;
  select * into a from public.shadow_pin_draft_assets where id=target_asset_id and draft_id=d.id and creator_id=d.creator_id for update;
  if not coalesce(private.is_shadow_pin_transient_asset(a),false) or a.asset_kind<>'video' or a.provider<>'bunny_stream'
    or a.provider_asset_id is null or a.deleted_at is not null or a.state not in ('reserved','uploading')
    or a.provider_payload->'cleanup_v1' ? 'closedAt' or d.state in ('published','abandoned','preparing_publish')
    or d.expires_at<=clock_timestamp() or a.expires_at<=clock_timestamp()
    or target_size_bytes is null or target_size_bytes<=0 or target_size_bytes>157286400 or target_size_bytes is distinct from a.size_bytes
    or target_intent_id is null or target_library_id !~ '^[0-9]+$'
    or not exists(select 1 from private.bunny_media_assets r where r.source_type='shadow_pin_draft_asset'
      and r.source_id=a.id and r.owner_id=a.creator_id and r.asset_id::text=a.provider_asset_id and r.library_id=target_library_id) then
    raise exception 'Exact active trusted video reservation is required'; end if;
  t:=a.provider_payload->'tus_v1';
  if t is not null then
    if t->>'version' is distinct from 'tus-v1' or t->>'assetId' is distinct from a.id::text or t->>'draftId' is distinct from d.id::text or t->>'ownerId' is distinct from a.creator_id::text
      or t->>'videoId' is distinct from a.provider_asset_id or t->>'libraryId' is distinct from target_library_id or (t->>'bytes')::bigint is distinct from target_size_bytes
      or t->>'state' is distinct from 'registered' or t->>'url' is null then raise exception 'TUS creation outcome requires reconciliation'; end if;
    return jsonb_build_object('asset',to_jsonb(a),'acquired',false);
  end if;
  t:=jsonb_build_object('version','tus-v1','state','pending','intentId',target_intent_id,'assetId',a.id,'draftId',d.id,
    'ownerId',a.creator_id,'libraryId',target_library_id,'videoId',a.provider_asset_id,'bytes',target_size_bytes,'requestedAt',clock_timestamp());
  update public.shadow_pin_draft_assets set provider_payload=jsonb_set(provider_payload,'{tus_v1}',t) where id=a.id returning * into a;
  return jsonb_build_object('asset',to_jsonb(a),'acquired',true);
end; $$;

create function public.record_shadow_pin_transient_tus(
  target_asset_id uuid,target_intent_id uuid,target_url text default null,target_error text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.shadow_pin_draft_assets; selected_draft uuid; t jsonb;
begin
  select draft_id into selected_draft from public.shadow_pin_draft_assets where id=target_asset_id;
  perform private.lock_shadow_pin_creator_owner(selected_draft);
  perform 1 from public.shadow_pin_creator_drafts where id=selected_draft for update;
  select * into a from public.shadow_pin_draft_assets where id=target_asset_id for update;
  t:=a.provider_payload->'tus_v1';
  if not coalesce(private.is_shadow_pin_transient_asset(a),false) or t->>'intentId' is distinct from target_intent_id::text
    or t->>'assetId' is distinct from a.id::text or t->>'draftId' is distinct from a.draft_id::text
    or t->>'ownerId' is distinct from a.creator_id::text or t->>'videoId' is distinct from a.provider_asset_id
    or t->>'version' is distinct from 'tus-v1' then raise exception 'Exact TUS intent is required'; end if;
  if target_url is not null then
    if length(target_url)>2048 or target_url !~ '^https://video[.]bunnycdn[.]com/tusupload/([A-Za-z0-9_-]{1,255}/)*[A-Za-z0-9_-]{1,255}$'
      or (t ? 'url' and t->>'url'<>target_url) then raise exception 'TUS resource identity cannot be reassigned'; end if;
    t:=t||jsonb_build_object('state','registered','url',target_url,'registeredAt',clock_timestamp(),'lastError',null);
  elsif not (t ? 'url') then
    t:=t||jsonb_build_object('state','unknown','lastError',left(target_error,500),'lastCheckedAt',clock_timestamp());
  end if;
  -- A late known Location must remain discoverable after cancel/expiry, while
  -- this receipt update never changes draft state or grants upload capability.
  update public.shadow_pin_draft_assets set provider_payload=jsonb_set(provider_payload,'{tus_v1}',t) where id=a.id returning * into a;
  return to_jsonb(a);
end; $$;

-- Namespace recognition is independent of a reservation row. Deleting a row or
-- marker cannot turn a new path into a legacy owner-prefix upload permission.
create function private.guard_shadow_pin_transient_storage()
returns trigger language plpgsql volatile security definer set search_path='' as $$
declare object_name text; owner_id uuid; draft_id uuid; asset_id uuid; a public.shadow_pin_draft_assets; d public.shadow_pin_creator_drafts;
  paths text[];
begin
  paths:=array[case when new.bucket_id='shadow-pin-drafts' then new.name end];
  if tg_op='UPDATE' and old.bucket_id='shadow-pin-drafts' then paths:=array_append(paths,old.name); end if;
  foreach object_name in array paths loop
    if object_name is null or split_part(object_name,'/',3)<>'transient-v1' then continue; end if;
    begin
      owner_id:=split_part(object_name,'/',1)::uuid; draft_id:=split_part(object_name,'/',2)::uuid; asset_id:=split_part(object_name,'/',4)::uuid;
    exception when invalid_text_representation then raise exception using errcode='42501',message='Invalid transient upload path'; end;
    perform pg_advisory_xact_lock(hashtextextended('account-deletion:'||owner_id::text,0));
    -- Fresh volatile query after owner lock, not a snapshot-only RLS EXISTS.
    select * into d from public.shadow_pin_creator_drafts where id=draft_id and creator_id=owner_id;
    select asset.* into a from public.shadow_pin_draft_assets asset where asset.id=asset_id and asset.draft_id=d.id and asset.creator_id=owner_id;
    if d.id is null or a.id is null or not coalesce(private.is_shadow_pin_transient_asset(a),false)
      or a.provider_payload->'cleanup_v1' ? 'closedAt' or a.deleted_at is not null
      or a.provider<>'shadow_pin_storage' or a.asset_kind<>'image' or a.storage_bucket is distinct from 'shadow-pin-drafts'
      or d.state in ('published','abandoned') or d.expires_at<=now() or a.expires_at<=now()
      or not coalesce(object_name=any(array[a.original_path,a.thumbnail_path,a.medium_path]),false) then
      raise exception using errcode='42501',message='Transient upload reservation is closed'; end if;
    if current_setting('role',true)<>'service_role' and
      (auth.uid() is distinct from owner_id or object_name is distinct from a.original_path) then
      raise exception using errcode='42501',message='Only the reserved original may be uploaded'; end if;
    if current_setting('role',true)='service_role' and object_name<>a.original_path and (
      a.provider_payload->'processing_v1'->>'token' is distinct from to_jsonb(new)->'user_metadata'->>'creatorWorkerToken'
      or not coalesce((a.provider_payload->'processing_v1'->>'expiresAt')::timestamptz>now(),false)) then
      raise exception using errcode='42501',message='Stale derivative worker'; end if;
    if tg_op='UPDATE' and current_setting('role',true)<>'service_role' then
      raise exception using errcode='42501',message='Transient originals cannot be replaced'; end if;
    if tg_op='UPDATE' and (new.bucket_id<>old.bucket_id or new.name<>old.name) then
      raise exception using errcode='42501',message='Transient uploads cannot be renamed'; end if;
  end loop;
  return new;
end; $$;
revoke all on function private.guard_shadow_pin_transient_storage() from public,anon,authenticated;
create trigger shadow_pin_transient_storage_guard before insert or update on storage.objects
  for each row execute function private.guard_shadow_pin_transient_storage();

create function private.guard_shadow_pin_terminal_draft()
returns trigger language plpgsql set search_path='' as $$
begin
  if old.state<>'published' and new.state='published' and exists(
    select 1 from public.shadow_pin_draft_assets a where a.id=new.active_asset_id and a.draft_id=new.id
      and a.creator_id=new.creator_id and coalesce(private.is_shadow_pin_transient_asset(a),false)
      and a.provider_payload->'cleanup_v1' ? 'closedAt') then
    raise exception 'Closed creation asset cannot be published'; end if;
  if old.state in ('published','abandoned') and new.state<>old.state and exists(
    select 1 from public.shadow_pin_draft_assets where draft_id=old.id and provider_payload ? 'cleanup_v1') then
    raise exception 'Terminal creation draft cannot be reactivated'; end if;
  return new;
end; $$;
revoke all on function private.guard_shadow_pin_terminal_draft() from public,anon,authenticated;
create trigger shadow_pin_terminal_draft_guard before update on public.shadow_pin_creator_drafts
  for each row execute function private.guard_shadow_pin_terminal_draft();

create function public.list_shadow_pin_transient_cleanup(target_limit integer default 25,target_provider_group text default 'all')
returns setof public.shadow_pin_draft_assets language sql security invoker set search_path='' as $$
  select a.* from public.shadow_pin_draft_assets a join public.shadow_pin_creator_drafts d on d.id=a.draft_id
  where coalesce(private.is_shadow_pin_transient_asset(a),false)
    and (target_provider_group='all' or (target_provider_group='images' and a.provider='shadow_pin_storage') or (target_provider_group='videos' and a.provider<>'shadow_pin_storage'))
    and not (d.state='published' and d.active_asset_id=a.id and a.asset_kind<>'image')
    and not coalesce(d.promotion_lease_expires_at>now(),false)
    and coalesce((a.provider_payload->'cleanup_v1'->>'nextAttemptAt')::timestamptz,a.created_at)<=now()
    and (a.provider_payload->'cleanup_v1' ? 'closedAt' or d.state='abandoned' or a.expires_at<=now()
      or a.state in ('superseded','failed') or (d.state='published' and a.asset_kind='image'))
  order by coalesce((a.provider_payload->'cleanup_v1'->>'nextAttemptAt')::timestamptz,a.created_at),a.id
  limit least(greatest(target_limit,1),50);
$$;

create function public.claim_shadow_pin_transient_cleanup(target_asset_id uuid,target_encoding_settled boolean default false,target_private_cancel boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.shadow_pin_draft_assets; d public.shadow_pin_creator_drafts; selected_draft_id uuid;
begin
  select asset.draft_id into selected_draft_id from public.shadow_pin_draft_assets asset where asset.id=target_asset_id;
  perform private.lock_shadow_pin_creator_owner(selected_draft_id);
  select * into d from public.shadow_pin_creator_drafts where id=selected_draft_id for update;
  select * into a from public.shadow_pin_draft_assets where id=target_asset_id and creator_id=d.creator_id and draft_id=d.id for update;
  if a.id is null or not coalesce(private.is_shadow_pin_transient_asset(a),false)
    or d.promotion_lease_expires_at>clock_timestamp()
    or (a.provider_payload->'processing_v1'->>'expiresAt')::timestamptz>clock_timestamp()
    or (d.state='published' and d.active_asset_id=a.id and a.asset_kind<>'image')
    or (a.asset_kind='video' and a.state='processing' and not target_encoding_settled
      and not (target_private_cancel and (d.state='abandoned' or a.expires_at<=clock_timestamp() or a.state in ('superseded','failed'))))
    or not (a.provider_payload->'cleanup_v1' ? 'closedAt' or d.state='abandoned' or a.expires_at<=clock_timestamp()
      or a.state in ('superseded','failed') or (d.state='published' and a.asset_kind='image')) then return null; end if;
  -- Irreversible write fence. Keep original/provider identities even after a
  -- successful sweep: metadata absence alone is not physical late-write proof.
  update public.shadow_pin_draft_assets set provider_payload=jsonb_set(provider_payload,'{cleanup_v1}',
    (provider_payload->'cleanup_v1')||jsonb_build_object('closedAt',coalesce(provider_payload->'cleanup_v1'->>'closedAt',clock_timestamp()::text),
      'nextAttemptAt',clock_timestamp()+interval '10 minutes')) where id=a.id returning * into a;
  return jsonb_build_object('draft',to_jsonb(d),'asset',to_jsonb(a));
end; $$;

create function public.record_shadow_pin_transient_cleanup(target_asset_id uuid,target_error text default null)
returns void language plpgsql security invoker set search_path='' as $$
declare target_draft uuid;
begin
  select draft_id into target_draft from public.shadow_pin_draft_assets where id=target_asset_id;
  perform private.lock_shadow_pin_creator_owner(target_draft);
  perform 1 from public.shadow_pin_creator_drafts where id=target_draft for update;
  update public.shadow_pin_draft_assets set
    state=case when target_error is null then 'deleted' else state end,
    deleted_at=case when target_error is null then coalesce(deleted_at,now()) else deleted_at end,
    provider_payload=jsonb_set(provider_payload,'{cleanup_v1}',(provider_payload->'cleanup_v1')||jsonb_build_object(
      'lastSweepAt',now(),'lastError',left(target_error,500),'nextAttemptAt',
      now()+case when target_error is null then interval '1 day' else interval '10 minutes' end))
    where id=target_asset_id and coalesce(private.is_shadow_pin_transient_asset(shadow_pin_draft_assets),false)
      and (target_error is not null or provider_payload->'cleanup_v1' ? 'closedAt');
end; $$;

CREATE OR REPLACE FUNCTION private.enforce_shadow_pin_draft_asset_caps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  draft_creator_id uuid;
  transient_flow boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.draft_id::text, 0));

  SELECT draft.creator_id INTO draft_creator_id
  FROM public.shadow_pin_creator_drafts draft
  WHERE draft.id = NEW.draft_id;
  IF draft_creator_id IS NULL OR draft_creator_id <> NEW.creator_id THEN
    RAISE EXCEPTION 'Draft asset owner does not match the draft';
  END IF;
  IF NEW.generation > 32 THEN
    RAISE EXCEPTION 'Draft media generation limit reached';
  END IF;
  IF (SELECT count(*) FROM public.shadow_pin_draft_assets asset
      WHERE asset.draft_id = NEW.draft_id
        AND asset.deleted_at IS NULL
        AND asset.state NOT IN ('failed', 'superseded', 'deleted')) >= 4 THEN
    RAISE EXCEPTION 'Clean up an older draft asset before adding another';
  END IF;
  SELECT creation_workflow='transient-v1' INTO transient_flow FROM public.shadow_pin_creator_drafts WHERE id=NEW.draft_id;
  IF (SELECT count(*) FROM public.shadow_pin_draft_assets asset
      WHERE asset.creator_id = NEW.creator_id
        AND asset.deleted_at IS NULL
        AND asset.state NOT IN ('failed', 'superseded', 'deleted')
        AND EXISTS(SELECT 1 FROM public.shadow_pin_creator_drafts quota_draft
          WHERE quota_draft.id=asset.draft_id AND (
            (coalesce(transient_flow,false) AND quota_draft.creation_workflow='transient-v1')
            OR (NOT coalesce(transient_flow,false) AND quota_draft.creation_workflow IS NULL)))) >= 40 THEN
    RAISE EXCEPTION 'Too many active Creator Studio assets';
  END IF;
  RETURN NEW;
END;
$$;

create index shadow_pin_transient_cleanup_candidates_idx on public.shadow_pin_draft_assets(updated_at,id)
  where provider_payload->'cleanup_v1'->>'version'='transient-v1';

-- New RPCs are service-only. Browsers keep the existing authenticated APIs;
-- authenticated Netlify/Edge handlers issue reservations on their behalf.
do $$ declare f record; begin
  for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('reserve_shadow_pin_transient_asset','transition_shadow_pin_creator_asset','claim_shadow_pin_creator_processing',
      'list_shadow_pin_transient_cleanup','claim_shadow_pin_transient_cleanup','record_shadow_pin_transient_cleanup','record_shadow_pin_transient_provider',
      'claim_shadow_pin_transient_tus','record_shadow_pin_transient_tus')
  loop
    execute format('revoke all on function %s from public,anon,authenticated',f.signature);
    execute format('grant execute on function %s to service_role',f.signature);
  end loop;
end; $$;
commit;
