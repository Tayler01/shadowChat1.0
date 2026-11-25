-- Reserving a presentation and showing it are separate events. Only the owning
-- installation may record the latter. Workers match that receipt to one target.
create or replace function public.confirm_my_notification_foreground_display(
  target_installation_key uuid, target_event_ids uuid[]
) returns void language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid := auth.uid();
begin
  if recipient is null or coalesce(cardinality(target_event_ids), 0) not between 1 and 32 then
    return;
  end if;
  update public.notification_presentation_receipts_v2 r
  set presented_at = now()
  from public.notification_installations i
  where r.installation_id = i.id and i.user_id = recipient and i.revoked_at is null
    and i.installation_key = target_installation_key and i.platform = 'web'
    and r.user_id = recipient and r.presentation_family = 'foreground'
    and r.event_id = any(target_event_ids) and r.presented_at is null;
end;
$$;
revoke all on function public.confirm_my_notification_foreground_display(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.confirm_my_notification_foreground_display(uuid, uuid[]) to authenticated;

-- The native shell uses a separate installation from its hosted WebView. Its
-- credential attests only to that phone; never fan out a WebView receipt.
create or replace function public.confirm_notification_foreground_display_by_credential_v2(
  target_installation_key uuid, target_credential text, target_event_ids uuid[]
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  installation uuid;
  recipient uuid;
begin
  if coalesce(cardinality(target_event_ids), 0) not between 1 and 32
    or target_credential is null or octet_length(target_credential) <> 64
    or target_credential !~ '^[0-9a-f]{64}$' then return false;
  end if;
  select c.installation_id, c.user_id into installation, recipient
  from private.resolve_notification_installation_credential_v2(target_installation_key, target_credential) c;
  if installation is null then return false; end if;
  insert into public.notification_presentation_receipts_v2 as r
    (event_id, user_id, installation_id, presentation_family, presented_at)
  select e.id, recipient, installation, 'foreground', now()
  from public.notification_events e
  join public.notification_installations i on i.id = installation and i.user_id = recipient
    and i.platform in ('ios', 'android') and i.revoked_at is null
  where e.user_id = recipient and e.id = any(target_event_ids)
    and e.presentation_expires_at > now() and e.resolved_at is null
  on conflict (event_id, installation_id, presentation_family) do update
    set presented_at = excluded.presented_at where r.presented_at is null;
  return true;
end;
$$;
revoke all on function public.confirm_notification_foreground_display_by_credential_v2(uuid, text, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.confirm_notification_foreground_display_by_credential_v2(uuid, text, uuid[]) to anon, authenticated;

-- Recheck current reciprocal blocks and per-conversation mutes at claim time.
create or replace function public.claim_my_notification_event(
  target_event_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  changed_count integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  update public.notification_events events
  set presented_at = now()
  where events.id = target_event_id
    and events.user_id = current_user_id
    and events.presented_at is null
    and events.read_at is null
    and events.resolved_at is null
    and (events.actor_id is null or not private.users_have_block(events.user_id, events.actor_id))
    and not exists (
      select 1 from public.notification_conversation_mutes m
      where m.user_id = events.user_id and m.conversation_id = events.conversation_id
        and (m.muted_until is null or m.muted_until > now())
    )
    and events.presentation_expires_at > now();

  get diagnostics changed_count = row_count;
  return changed_count = 1;
end;
$$;

-- Recheck current reciprocal blocks and per-conversation mutes at claim time.
create or replace function public.claim_my_notification_presentation_v2(
  target_event_id uuid,
  target_installation_key uuid,
  target_presentation_family text default 'foreground'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  resolved_installation_id uuid;
begin
  if caller_id is null then
    raise exception 'Authentication required';
  end if;
  if target_presentation_family not in ('foreground', 'web_push', 'native_push') then
    raise exception 'Invalid presentation family';
  end if;

  select installations.id
  into resolved_installation_id
  from public.notification_installations installations
  where installations.user_id = caller_id
    and installations.installation_key = target_installation_key
    and installations.revoked_at is null;

  if resolved_installation_id is null then
    return false;
  end if;

  insert into public.notification_presentation_receipts_v2 (
    event_id,
    user_id,
    installation_id,
    presentation_family,
    claimed_at
  )
  select
    events.id,
    events.user_id,
    resolved_installation_id,
    target_presentation_family,
    now()
  from public.notification_events events
  where events.id = target_event_id
    and events.user_id = caller_id
    and events.read_at is null
    and events.resolved_at is null
    and (
      target_presentation_family <> 'foreground' or (
        (events.actor_id is null or not private.users_have_block(events.user_id, events.actor_id))
        and not exists (
          select 1 from public.notification_conversation_mutes m
          where m.user_id = events.user_id and m.conversation_id = events.conversation_id
            and (m.muted_until is null or m.muted_until > now())
        )
      )
    )
    and events.presentation_expires_at > now()
  on conflict (event_id, installation_id, presentation_family) do nothing;

  return found;
end;
$$;
