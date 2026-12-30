-- A reading position is not a receipt for a new reaction on an old message.
-- Accept bounded, visible sources rather than clearing everything before an
-- anchor. Reuse the reader's existing SELECT and UPDATE (read_at) policies.
begin;

create function public.acknowledge_my_viewed_chat_events(
  expected_reader uuid,
  target_conversation_id uuid,
  viewed_message_ids uuid[],
  viewed_reactions jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  reader_id uuid := auth.uid();
  receipt jsonb;
begin
  if reader_id is null or reader_id is distinct from expected_reader
     or not private.is_active_member() then
    raise exception using errcode = '42501', message = 'Active reader required';
  end if;
  if viewed_message_ids is null or cardinality(viewed_message_ids) not between 1 and 48
     or jsonb_typeof(viewed_reactions) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Invalid viewed source batch';
  end if;
  if jsonb_array_length(viewed_reactions) > 128 or octet_length(viewed_reactions::text) > 65536 then
    raise exception using errcode = '22023', message = 'Too many viewed reactions';
  end if;

  with visible as materialized (
    select m.id, m.hype_count
    from public.messages m
    where target_conversation_id is null and m.id = any(viewed_message_ids)
    union all
    select m.id, null::integer
    from public.dm_messages m
    join public.dm_conversations c on c.id = m.conversation_id
    where m.conversation_id = target_conversation_id and m.id = any(viewed_message_ids)
      and reader_id = any(c.participants)
      and not exists (
        select from unnest(c.participants) peer(id)
        where private.users_have_block(reader_id, peer.id)
      )
  ),
  proofs as materialized (
    select * from jsonb_to_recordset(viewed_reactions)
      as proof(source_id uuid, actor_id uuid, emoji text, reaction_id uuid, kind text, hype_count integer)
  ),
  -- A message Hype is permanent. The current count must still equal the
  -- rendered seal, so a later Hype cannot ride on an older visible count.
  -- Read only canonical message events; room bells and playback stay separate.
  hypes as materialized (
    select e.id, e.message_id
    from visible v
    join public.message_hypes h on h.message_id = v.id
    join public.hype_events e on e.id = h.event_id and e.message_id = v.id and e.event_type = 'message'
    where target_conversation_id is null and v.hype_count > 0
      and exists (select from proofs p where p.kind = 'hype' and p.source_id = v.id and p.hype_count = v.hype_count)
  ),
  -- Message rows aggregate by emoji and actor. Return canonical IDs for
  -- unread matches missing an ID, so the client can recheck the chip. Only
  -- an exact ID is a receipt. Neither device time nor a re-add can match it.
  reactions as materialized (
    select r.id, v.id as source_id, r.user_id as actor_id, r.emoji, proof.reaction_id
    from proofs proof
    join visible v on v.id = proof.source_id
    join public.message_reactions r on r.user_id = proof.actor_id and r.emoji = proof.emoji
      and (proof.reaction_id is null or proof.reaction_id = r.id)
      and (
        (target_conversation_id is null and r.message_id = v.id)
        or (target_conversation_id is not null and r.dm_message_id = v.id)
      )
    where proof.kind is null
  ),
  candidates as (
    select r.source_id, r.actor_id, r.emoji, r.id as reaction_id
    from reactions r
    where r.reaction_id is null and (
      exists (select from public.activity_events e where e.user_id = reader_id
        and e.type = 'reaction' and e.entity_id = r.id and e.read_at is null)
      or exists (select from public.notification_events e where e.user_id = reader_id
        and e.type = 'reaction' and e.entity_id = r.id and e.read_at is null and e.resolved_at is null)
    )
    limit 128
  ),
  activity as (
    update public.activity_events e set read_at = now()
    where e.user_id = reader_id and e.read_at is null
      and (
        (target_conversation_id is null and e.type in ('mention', 'reply')
          and e.message_id in (select id from visible))
        or (e.conversation_id = target_conversation_id and e.type = 'dm_message'
          and e.dm_message_id in (select id from visible))
        or (e.type = 'reaction' and e.entity_id in (select id from reactions where reaction_id = id))
        or (e.type = 'hype_event' and (e.entity_id, e.message_id) in (select id, message_id from hypes))
      )
    returning e.id
  ),
  notifications as (
    update public.notification_events e set read_at = now()
    where e.user_id = reader_id and e.read_at is null and e.resolved_at is null
      and (
        (target_conversation_id is null and e.type in ('group_message', 'mention', 'reply')
          and e.message_id in (select id from visible))
        or (e.conversation_id = target_conversation_id and e.type = 'dm_message'
          and e.dm_message_id in (select id from visible))
        or (e.type = 'reaction' and e.entity_id in (select id from reactions where reaction_id = id))
        or (e.type = 'hype_event' and (e.entity_id, e.message_id) in (select id, message_id from hypes))
      )
    returning e.id
  )
  select jsonb_build_object(
    'activity_count', (select count(*) from activity),
    'reaction_candidates', coalesce((select jsonb_agg(c) from candidates c), '[]'::jsonb),
    'notification_ids', coalesce((select jsonb_agg(id) from notifications), '[]'::jsonb)
  ) into receipt;
  return receipt;
end;
$$;

revoke all on function public.acknowledge_my_viewed_chat_events(uuid, uuid, uuid[], jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.acknowledge_my_viewed_chat_events(uuid, uuid, uuid[], jsonb)
  to authenticated;

commit;
