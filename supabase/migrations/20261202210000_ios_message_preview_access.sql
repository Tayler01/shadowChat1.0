begin;

-- Canonical message access is evaluated at delivery and again on expansion.
create function private.ios_message_text_for_target(
  recipient uuid, installation uuid, generation uuid, event uuid, expansion boolean, mode text
) returns text language sql stable security invoker set search_path = '' as $$
  select case when mode = 'sender_only' then '' else
    case coalesce(dm.message_type::text, gm.message_type::text)
      when 'image' then 'Sent an image' when 'video' then 'Sent a video'
      when 'file' then 'Sent a file' when 'audio' then 'Sent a voice message'
      else coalesce(nullif(btrim(coalesce(dm.content,gm.content)), ''), 'Sent a message') end
    end
  from public.notification_events n
  join public.notification_installations i on i.id=installation and i.user_id=recipient
    and i.installation_key=generation and i.platform='ios' and i.revoked_at is null
  join public.notification_preferences p on p.user_id=recipient and p.notifications_enabled
    and p.notification_preview_mode=mode and (p.mute_until is null or p.mute_until<=now())
  join public.notification_delivery_targets_v2 t on t.event_id=n.id and t.installation_id=i.id and t.transport='expo'
  left join public.dm_messages dm on n.type='dm_message' and dm.id=n.dm_message_id
    and dm.conversation_id=n.conversation_id and dm.sender_id=n.actor_id
  left join public.dm_conversations c on c.id=dm.conversation_id and recipient=any(c.participants)
  left join public.messages gm on n.type in ('group_message','mention','reply')
    and gm.id=n.message_id and gm.user_id=n.actor_id
  where n.id=event and n.entity_id=coalesce(dm.id,gm.id) and n.user_id=recipient and n.resolved_at is null
    and public.is_active_member_for_service(recipient)
    and exists(select from auth.users u where u.id=recipient and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
    and not private.users_have_block(recipient,n.actor_id)
    and exists(select from private.notification_native_tokens nt where nt.installation_id=i.id and nt.user_id=recipient
      and nt.environment=i.environment and nt.provider='expo' and nt.enabled and nt.disabled_at is null)
    and not exists(select from public.notification_installations other where other.installation_key=i.installation_key
      and other.id<>i.id and other.revoked_at is null)
    and (i.community_scope_version is null or exists(select from private.notification_installation_credentials ic
      where ic.installation_id=i.id and ic.user_id=recipient and ic.revoked_at is null))
    and case when expansion then mode='full' and i.community_scope_version=1 and i.rich_notification_version=1
      and i.build_number ~ '^[1-9][0-9]{0,8}$' and case when i.build_number ~ '^[1-9][0-9]{0,8}$' then i.build_number::integer>=44 else false end
      and t.status in ('accepted','delivered') and t.created_at>now()-interval '7 days'
      else n.read_at is null and t.status='pending' and exists(select from public.notification_outbox_v2 o
        where o.id=t.outbox_id and o.user_id=recipient and o.event_id=n.id and o.status='processing'
        and o.expires_at>now() and o.lease_expires_at>now()) end
    and ((dm.id is not null and c.id is not null and p.dm_enabled and not exists(
      select from public.notification_conversation_mutes m where m.user_id=recipient and m.conversation_id=c.id
        and (m.muted_until is null or m.muted_until>now())))
    or (gm.id is not null and not p.general_chat_muted and case n.type
      when 'group_message' then p.group_enabled when 'mention' then p.mention_enabled when 'reply' then p.reply_enabled else false end));
$$;

create function public.get_ios_notification_message_text_v1(target_recipient uuid, target_installation_id uuid,
  target_installation_key uuid, target_event_id uuid, for_expansion boolean)
returns text language sql stable security definer set search_path = '' as $$
  select private.ios_message_text_for_target(target_recipient,target_installation_id,target_installation_key,target_event_id,for_expansion,'full');
$$;

create function public.ios_notification_sender_visible_v1(target_recipient uuid, target_installation_id uuid,
  target_installation_key uuid, target_event_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.ios_message_text_for_target(target_recipient,target_installation_id,target_installation_key,target_event_id,false,'sender_only') is not null;
$$;

revoke all on function private.ios_message_text_for_target(uuid,uuid,uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
revoke all on function public.get_ios_notification_message_text_v1(uuid,uuid,uuid,uuid,boolean), public.ios_notification_sender_visible_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_ios_notification_message_text_v1(uuid,uuid,uuid,uuid,boolean), public.ios_notification_sender_visible_v1(uuid,uuid,uuid,uuid) to service_role;
commit;
