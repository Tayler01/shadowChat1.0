-- Keep per-device recovery available while a foreground display is unconfirmed.
begin;
alter table public.notification_delivery_targets drop constraint notification_delivery_targets_status_check;
alter table public.notification_delivery_targets add constraint notification_delivery_targets_status_check
  check (status in ('pending','delivered','failed','suppressed'));

create or replace function public.claim_notification_delivery_targets(
  target_event_id uuid, target_subscription_ids uuid[], target_lease_token uuid
)
returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare claimed_ids uuid[];
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then raise exception 'Service role required'; end if;
  if target_lease_token is null or cardinality(target_subscription_ids) > 100 then
    raise exception 'A lease token and at most 100 device targets are required';
  end if;
  insert into public.notification_delivery_targets (notification_event_id, subscription_id, status)
  select events.id, subscriptions.id,
    case when exists (
      select 1 from public.notification_delivery_attempts attempts
      where attempts.notification_event_id = events.id and attempts.subscription_id = subscriptions.id and attempts.delivered
    ) then 'delivered' else 'pending' end
  from public.notification_events events
  join public.push_subscriptions subscriptions on subscriptions.user_id = events.user_id
  where events.id = target_event_id and subscriptions.id = any(target_subscription_ids)
    and subscriptions.enabled and events.read_at is null and events.resolved_at is null
    and greatest(events.presentation_expires_at, events.created_at + interval '5 minutes') > now()
  on conflict (notification_event_id, subscription_id) do nothing;

  -- A claim is not a presentation. Only exact-installation UI confirmation
  -- can retire this device's pending push. Never race an active provider lease.
  update public.notification_delivery_targets t set status='suppressed', updated_at=now()
  from public.push_subscriptions s
  where t.notification_event_id=target_event_id and t.subscription_id=s.id
    and t.subscription_id=any(target_subscription_ids) and t.status='pending'
    and (t.lease_until is null or t.lease_until <= now()) and exists (
      select 1 from public.notification_presentation_receipts_v2 r
      where r.event_id=target_event_id and r.user_id=s.user_id and r.installation_id=s.installation_id
        and r.presentation_family='foreground' and r.presented_at is not null);
  with claimed as (
    update public.notification_delivery_targets targets
    set lease_token = target_lease_token, lease_until = now() + interval '120 seconds', updated_at = now()
    where targets.notification_event_id = target_event_id
      and targets.subscription_id = any(target_subscription_ids)
      and targets.status = 'pending'
      and (targets.lease_until is null or targets.lease_until <= now())
      and exists (select 1 from public.notification_events events
        join public.push_subscriptions subscriptions on subscriptions.user_id = events.user_id
        where events.id = target_event_id and subscriptions.id = targets.subscription_id
        and subscriptions.enabled and events.read_at is null and events.resolved_at is null
        and (subscriptions.foreground_until is null or subscriptions.foreground_until<=now()
             or events.created_at + interval '12 seconds' <= now())
        and greatest(events.presentation_expires_at, events.created_at + interval '5 minutes') > now())
    returning targets.subscription_id
  ) select coalesce(array_agg(subscription_id), '{}'::uuid[]) into claimed_ids from claimed;
  return claimed_ids;
end;
$$;

create or replace function private.sync_notification_delivery_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  should_queue boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.type in (
      'dm_message',
      'group_message',
      'mention',
      'reply',
      'reaction',
      'hype_event',
      'shadow_pin_post',
      'shadow_pin_comment',
      'shadow_pin_reply',
      'connection_request',
      'connection_accepted',
      'presence_active',
      'shadow_checkers_turn',
      'shadow_checkers_invite'
    )
      and new.sent_at is null
      and new.read_at is null
      and new.resolved_at is null then
      select
        exists (
          select 1
          from public.notification_preferences preferences
          where preferences.user_id = new.user_id
            and preferences.notifications_enabled
            and case
              when new.type = 'dm_message' then preferences.dm_enabled
              when new.type = 'group_message' then
                preferences.group_enabled and not preferences.general_chat_muted
              when new.type = 'mention' then
                preferences.mention_enabled and not preferences.general_chat_muted
              when new.type = 'reply' then
                preferences.reply_enabled and not preferences.general_chat_muted
              when new.type = 'reaction' then preferences.reaction_enabled
              when new.type = 'hype_event' then
                preferences.hype_enabled and not preferences.general_chat_muted
              when new.type = 'shadow_pin_post' then preferences.shadow_pin_new_post_enabled
              when new.type = 'shadow_pin_comment' then preferences.shadow_pin_comment_enabled
              when new.type = 'shadow_pin_reply' then preferences.shadow_pin_reply_enabled
              when new.type in ('connection_request', 'connection_accepted') then
                preferences.connection_notifications_enabled
              when new.type = 'presence_active' then preferences.presence_push_enabled
              when new.type = 'shadow_checkers_turn' then preferences.checkers_turn_enabled
              when new.type = 'shadow_checkers_invite' then true
              else false
            end
        )
        and exists (
          select 1
          from public.push_subscriptions subscriptions
          where subscriptions.user_id = new.user_id
            and subscriptions.enabled
        )
      into should_queue;

      if should_queue then
        insert into public.notification_delivery_jobs (
          notification_event_id,
          user_id,
          available_at,
          expires_at
        ) values (
          new.id,
          new.user_id,
          now() + interval '20 seconds',
          case when new.type='shadow_checkers_invite' then new.presentation_expires_at
            else greatest(new.presentation_expires_at, new.created_at + interval '5 minutes') end
        )
        on conflict (notification_event_id) do nothing;
      end if;
    end if;
    return new;
  end if;

  if new.read_at is not null or new.resolved_at is not null then
    update public.notification_delivery_targets targets
    set status = 'failed', lease_token = null, lease_until = null, updated_at = now()
    where targets.notification_event_id = new.id and targets.status = 'pending';
  end if;

  update public.notification_delivery_jobs jobs
  set
    status = case
      when new.sent_at is not null and not exists (
        select 1 from public.notification_delivery_targets targets
        where targets.notification_event_id = new.id and targets.status = 'pending'
      ) then 'delivered'
      when new.read_at is not null or new.resolved_at is not null then 'cancelled'
      else jobs.status
    end,
    completed_at = case
      when (new.sent_at is not null and not exists (
        select 1 from public.notification_delivery_targets targets
        where targets.notification_event_id = new.id and targets.status = 'pending'
      )) or new.read_at is not null or new.resolved_at is not null
        then coalesce(jobs.completed_at, now())
      else jobs.completed_at
    end,
    updated_at = now()
  where jobs.notification_event_id = new.id
    and jobs.status in ('pending', 'processing', 'failed');

  return new;
end;
$$;
commit;
