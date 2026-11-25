begin;

alter table public.notification_preferences
  add column notification_quick_actions_enabled boolean not null default false;

-- The native client supplies only its event and its text. Receiving a push
-- does not confer posting rights: use the same tables, RLS, moderation and
-- triggers as the signed-in composer, with the streamlined membership gate.
create function private.post_notification_reply(target_event_id uuid, reply_text text)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
  event record;
  prefs record;
  receipt record;
  client_key text := 'notification-reply:' || target_event_id::text;
  body text;
  local_time time;
  sent_id uuid;
begin
  if member_id is null or target_event_id is null or not exists (
    select 1 from public.get_streamlined_membership_acknowledgement() a
    where a.user_id = member_id and a.adult_declared and a.terms_accepted and a.privacy_acknowledged
  ) then
    raise exception 'Notification reply unavailable' using errcode = '42501';
  end if;

  -- Match the native input's trim, including nonbreaking and Unicode spaces.
  if reply_text is null or octet_length(reply_text) > 65536 then
    raise exception 'Enter a reply of 1 to 2000 characters' using errcode = '22023';
  end if;
  body := btrim(reply_text, E' \t\n\r\f' || chr(11) || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
  if char_length(body) not between 1 and 2000 then
    raise exception 'Enter a reply of 1 to 2000 characters' using errcode = '22023';
  end if;

  -- Serialize duplicate taps and OS redelivery. The event remains owned by the
  -- caller and the canonical sender/client key indexes protect both timelines.
  select n.type, n.entity_id, n.message_id, n.dm_message_id, n.conversation_id,
         n.actor_id, n.read_at, n.resolved_at, n.created_at into event
  from public.notification_events n
  where n.id = target_event_id and n.user_id = member_id
  for update;
  if not found then
    raise exception 'Notification reply unavailable' using errcode = '42501';
  end if;
  if event.type = 'dm_message' and event.conversation_id is not null
     and event.dm_message_id = event.entity_id and event.message_id is null then
    select m.id, m.content, m.reply_to = event.dm_message_id
        and m.conversation_id = event.conversation_id and m.message_type = 'text' as matches
      into receipt from public.dm_messages m
      where m.sender_id = member_id and m.client_message_id = client_key;
  elsif event.type in ('group_message','mention','reply') and event.message_id = event.entity_id
     and event.dm_message_id is null and event.conversation_id is null then
    select m.id, m.content, m.reply_to = event.message_id and m.message_type = 'text' as matches
      into receipt from public.messages m
      where m.user_id = member_id and m.client_message_id = client_key;
  else
    raise exception 'Notification reply unavailable' using errcode = '42501';
  end if;
  if receipt.id is not null then
    if receipt.matches is true and receipt.content = body then return receipt.id; end if;
    raise exception 'A different reply already used this notification' using errcode = '23505';
  end if;
  -- A first send is bounded independently of the short foreground TTL. The
  -- confirmed receipt above still reconciles retries after this window.
  if event.read_at is not null or event.resolved_at is not null or event.created_at <= now() - interval '7 days' then
    raise exception 'Notification reply unavailable' using errcode = '42501';
  end if;

  select p.quiet_hours_start, p.quiet_hours_end, p.quiet_hours_timezone into prefs
  from public.notification_preferences p
  where p.user_id = member_id and p.notification_quick_actions_enabled
    and p.notification_preview_mode = 'full' and p.notifications_enabled
    and (p.mute_until is null or p.mute_until <= now())
    and (event.type = 'dm_message' or not p.general_chat_muted)
    and case event.type when 'dm_message' then p.dm_enabled when 'mention' then p.mention_enabled
      when 'reply' then p.reply_enabled when 'group_message' then p.group_enabled else false end
  for share;
  if not found then
    raise exception 'Notification reply unavailable' using errcode = '42501';
  end if;
  if prefs.quiet_hours_start <> prefs.quiet_hours_end then
    begin
      local_time := (now() at time zone coalesce(prefs.quiet_hours_timezone, 'UTC'))::time;
    exception when invalid_parameter_value then
      local_time := (now() at time zone 'UTC')::time;
    end;
    if (prefs.quiet_hours_start < prefs.quiet_hours_end and local_time >= prefs.quiet_hours_start
        and local_time < prefs.quiet_hours_end)
      or (prefs.quiet_hours_start > prefs.quiet_hours_end and
          (local_time >= prefs.quiet_hours_start or local_time < prefs.quiet_hours_end)) then
      raise exception 'Notification reply unavailable' using errcode = '42501';
    end if;
  end if;

  if event.type = 'dm_message' then
    insert into public.dm_messages (conversation_id, sender_id, client_message_id, content, message_type, reply_to)
      select m.conversation_id, member_id, client_key, body, 'text', m.id
      from public.dm_messages m
      join public.dm_conversations c on c.id = m.conversation_id
      where m.id = event.dm_message_id and c.id = event.conversation_id
        and member_id = any(c.participants) and m.sender_id = any(c.participants)
        and m.sender_id <> member_id and (event.actor_id is null or m.sender_id = event.actor_id)
        and not exists (
          select 1 from public.notification_conversation_mutes mute
          where mute.user_id = member_id and mute.conversation_id = c.id
            and (mute.muted_until is null or mute.muted_until > now())
        )
      returning id into sent_id;
  else
    insert into public.messages (user_id, client_message_id, content, message_type, reply_to)
      select member_id, client_key, body, 'text', m.id from public.messages m
      where m.id = event.message_id and m.user_id <> member_id
        and (event.actor_id is null or m.user_id = event.actor_id)
      returning id into sent_id;
  end if;
  if sent_id is null then
    raise exception 'Notification reply unavailable' using errcode = '42501';
  end if;
  return sent_id;
end;
$$;

-- Called only by the two narrow action completion routines after validating
-- their own recipient authority. Never advance over another person's unseen
-- message. Normal foreground reads keep their existing read-through semantics.
create function private.acknowledge_notification_source(target_event_id uuid, recipient uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  event record;
  cursor_row public.user_read_cursors%rowtype;
  next_message record;
begin
  select n.type,n.entity_id,n.dm_message_id,n.conversation_id,n.message_id,n.actor_id into event
  from public.notification_events n where n.id = target_event_id and n.user_id = recipient;
  if not found then return; end if;
  if event.type = 'dm_message' and event.dm_message_id = event.entity_id then
    update public.dm_messages m set
      read_by = array_append(coalesce(m.read_by, '{}'::uuid[]), recipient),
      read_at = coalesce(m.read_at, now())
    from public.dm_conversations c
    where m.id = event.dm_message_id and m.conversation_id = c.id and c.id = event.conversation_id
      and recipient = any(c.participants) and m.sender_id = any(c.participants) and m.sender_id <> recipient
      and (event.actor_id is null or event.actor_id = m.sender_id) and not private.users_have_block(recipient, m.sender_id)
      and not (recipient = any(coalesce(m.read_by, '{}'::uuid[])));
  elsif event.type in ('group_message','mention','reply') and event.message_id = event.entity_id then
    select c.* into cursor_row from public.user_read_cursors c
      where c.user_id = recipient and c.surface = 'general_chat' and c.scope_id = 'main' for update;
    if not found then return; end if;
    select m.id,m.created_at into next_message from public.messages m
      where m.created_at >= cursor_row.last_read_at and m.user_id <> recipient
        and not private.users_have_block(recipient, m.user_id)
        and (m.created_at > cursor_row.last_read_at or cursor_row.last_read_message_id is null
          or m.id > cursor_row.last_read_message_id)
      order by m.created_at,m.id limit 1;
    if next_message.id = event.message_id then
      update public.user_read_cursors set last_read_at = next_message.created_at, last_read_message_id = next_message.id,
        updated_at = now() where user_id = recipient and surface = 'general_chat' and scope_id = 'main';
    end if;
  end if;
end;
$$;
revoke all on function private.acknowledge_notification_source(uuid,uuid) from public,anon,authenticated,service_role;

-- The only elevated operation is acknowledging the exact message. It checks
-- both the authenticated recipient and the matching canonical reply receipt.
create function private.confirm_notification_reply(target_event_id uuid, sent_id uuid)
returns uuid language plpgsql security definer strict set search_path = ''
as $$
declare
  recipient uuid := auth.uid();
begin
  if exists (select 1 from public.notification_events n
      where n.id = target_event_id and n.user_id = recipient and n.read_at is null and n.resolved_at is null
        and (exists (select 1 from public.dm_messages m where n.type = 'dm_message'
          and m.id = sent_id and m.sender_id = recipient and m.reply_to = n.dm_message_id
          and m.conversation_id = n.conversation_id and m.client_message_id = 'notification-reply:' || n.id::text)
        or exists (select 1 from public.messages m where n.type in ('group_message','mention','reply')
          and m.id = sent_id and m.user_id = recipient and m.reply_to = n.message_id
          and m.client_message_id = 'notification-reply:' || n.id::text))) then
    perform private.acknowledge_notification_source(target_event_id, recipient);
    if not public.mark_my_notification_event_read(target_event_id) then
      raise exception 'Notification reply unavailable' using errcode = '42501';
    end if;
  end if;
  return sent_id;
end;
$$;
revoke all on function private.post_notification_reply(uuid,text), private.confirm_notification_reply(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function private.post_notification_reply(uuid,text), private.confirm_notification_reply(uuid,uuid) to authenticated;
-- Bind private names at definition time: members have no private schema USAGE.
-- Function arguments are evaluated as the caller, so the INSERT stays under RLS.
create function public.reply_to_my_notification(target_event_id uuid, reply_text text)
returns uuid language sql security invoker set search_path = ''
begin atomic
  select private.confirm_notification_reply(target_event_id, private.post_notification_reply(target_event_id, reply_text));
end;
revoke all on function public.reply_to_my_notification(uuid,text) from public, anon, service_role;
grant execute on function public.reply_to_my_notification(uuid,text) to authenticated;

commit;
