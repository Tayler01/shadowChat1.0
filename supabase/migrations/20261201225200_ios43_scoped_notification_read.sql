begin;

-- Only the owner-operated TestFlight grant can extend rich Mark Read while
-- the production rich-presentation switch remains off. No device credentials
-- or notification content are stored in this table.
create table private.ios43_notification_read_grants (
  installation_id uuid primary key references public.notification_installations(id) on delete cascade,
  recipient_id uuid not null,
  installation_key uuid not null,
  valid_from timestamptz not null,
  expires_at timestamptz not null,
  check (expires_at > valid_from and expires_at <= valid_from + interval '24 hours')
);
alter table private.ios43_notification_read_grants enable row level security;
revoke all on table private.ios43_notification_read_grants from public, anon, authenticated, service_role;

create function public.ios43_notification_read_granted(
  target_recipient uuid, target_installation_id uuid, target_installation_key uuid, target_event_id uuid
) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select from private.ios43_notification_read_grants g
    join public.notification_installations i on i.id = g.installation_id
      and i.user_id = g.recipient_id and i.installation_key = g.installation_key
    join public.notification_delivery_targets_v2 t on t.installation_id = i.id and t.event_id = target_event_id
    where g.recipient_id = target_recipient and g.installation_id = target_installation_id
      and g.installation_key = target_installation_key and i.revoked_at is null
      and i.platform = 'ios' and i.build_number = '43' and i.environment = 'production'
      and i.rich_notification_version = 1 and i.community_scope_version = 1
      and t.created_at >= g.valid_from and t.transport = 'expo'
      and now() >= g.valid_from and now() < g.expires_at
  );
$$;
revoke all on function public.ios43_notification_read_granted(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ios43_notification_read_granted(uuid,uuid,uuid,uuid) to service_role;

create or replace function public.mark_notification_read_by_credential_v2(
  target_installation_key uuid, target_credential text, target_event_id uuid
)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  install_id uuid;
  recipient uuid;
  activity_type text;
  activity_entity uuid;
  already_read timestamptz;
begin
  if target_installation_key is null or target_event_id is null or target_credential is null
      or octet_length(target_credential) <> 64 or target_credential !~ '^[0-9a-f]{64}$' then return false; end if;
  -- Enrollment and revocation take this same generation lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_installation_key::text, 0));
  select c.installation_id, c.user_id into install_id, recipient
  from private.resolve_notification_installation_credential_v2(target_installation_key, target_credential) c;
  if not found or not public.is_active_member_for_service(recipient) then return false; end if;

  select n.type, n.entity_id, n.read_at into activity_type, activity_entity, already_read
  from public.notification_events n
  join public.notification_envelopes_v2 e on e.event_id = n.id and e.user_id = n.user_id
  join public.notification_delivery_targets_v2 t on t.event_id = e.event_id and t.installation_id = install_id
  join public.notification_installations i on i.id = t.installation_id and i.user_id = recipient
  join public.notification_preferences p on p.user_id = recipient
  join public.notification_v2_runtime_config runtime on runtime.singleton
  join auth.users account on account.id = recipient
  where n.id = target_event_id and n.user_id = recipient and n.resolved_at is null
    and account.deleted_at is null and (account.banned_until is null or account.banned_until <= now())
    and (runtime.rich_presentation_enabled or public.ios43_notification_read_granted(recipient, i.id, i.installation_key, n.id))
    and i.community_scope_version = 1 and i.rich_notification_version = 1
    and exists (select 1 from private.notification_native_tokens token where token.installation_id = i.id
      and token.user_id = recipient and token.environment = i.environment and token.provider = 'expo'
      and token.enabled and token.disabled_at is null)
    and t.transport = 'expo' and t.status in ('accepted','delivered')
    -- Presentation expires after 90 seconds. An accepted notification already in
    -- Notification Center has a seven-day action window, measured from delivery.
    and t.created_at > now() - interval '7 days'
    and 'mark_read' = any(e.action_keys) and e.privacy_level in ('full','sender_only')
    and e.category_key in ('dm','general_chat','mentions_replies','shadow_pin','connections','presence','reactions_hype')
    and p.notifications_enabled and p.notification_quick_actions_enabled
    and p.notification_preview_mode in ('full','sender_only') and (p.mute_until is null or p.mute_until <= now())
    and not private.users_have_block(recipient, coalesce(n.actor_id, e.actor_id))
    and case n.type
      when 'dm_message' then p.dm_enabled
      when 'group_message' then p.group_enabled and not p.general_chat_muted
      when 'mention' then p.mention_enabled and not p.general_chat_muted
      when 'reply' then p.reply_enabled and not p.general_chat_muted
      when 'shadow_pin_post' then p.shadow_pin_new_post_enabled
      when 'shadow_pin_comment' then p.shadow_pin_comment_enabled
      when 'shadow_pin_reply' then p.shadow_pin_reply_enabled
      when 'connection_request' then p.connection_notifications_enabled
      when 'connection_accepted' then p.connection_notifications_enabled
      when 'presence_active' then p.presence_push_enabled
      when 'reaction' then p.reaction_enabled
      when 'hype_event' then p.hype_enabled
      else false end
    and not exists (select 1 from public.notification_conversation_mutes mute where mute.user_id = recipient
      and mute.conversation_id = n.conversation_id and (mute.muted_until is null or mute.muted_until > now()))
    and (n.conversation_id is null or exists (select 1 from public.dm_conversations c
      where c.id = n.conversation_id and recipient = any(c.participants)))
  for update of n for share of p;
  if not found then return false; end if;

  if already_read is null then
    perform private.acknowledge_notification_source(target_event_id, recipient);
  end if;
  update public.notification_events set read_at = coalesce(read_at, now()), presented_at = coalesce(presented_at, now())
    where id = target_event_id and user_id = recipient and (read_at is null or presented_at is null);
  update public.activity_events set read_at = now()
    where user_id = recipient and type = activity_type and entity_id = activity_entity and read_at is null;
  return true;
end;
$$;

commit;
