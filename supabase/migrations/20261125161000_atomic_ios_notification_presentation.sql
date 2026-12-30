-- A presentation reservation is an ownership decision, not proof the person
-- saw an alert. The unread event and actual display receipts remain canonical.
begin;

alter table public.notification_installations add column ios_presentation_arbitration_version smallint
  check (ios_presentation_arbitration_version = 1);
-- Set only by the worker after an unambiguous provider rejection on this
-- managed attempt. Failed or absent acknowledgements can never set this bit.
alter table public.notification_delivery_targets_v2 add column presentation_retry_safe boolean not null default false;
create or replace function private.reset_notification_community_scope_on_registration_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.community_scope_version := null;
  new.rich_notification_version := null;
  new.ios_presentation_arbitration_version := null;
  return new;
end;
$$;

create table private.native_notification_presentation_owners (
  event_id uuid not null,
  installation_id uuid not null,
  user_id uuid not null,
  foreground_request_id uuid,
  surface text not null check (surface in ('foreground','push')),
  primary key (event_id,installation_id),
  foreign key (event_id,user_id) references public.notification_events(id,user_id) on delete cascade,
  foreign key (installation_id,user_id) references public.notification_installations(id,user_id) on delete cascade
);
create index native_notification_presentation_owners_installation_idx on private.native_notification_presentation_owners(installation_id);
alter table private.native_notification_presentation_owners enable row level security;
revoke all on private.native_notification_presentation_owners from public,anon,authenticated,service_role;

create function public.enable_notification_presentation_arbitration_v1(
  target_installation_key uuid, target_credential text, target_user_id uuid
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if target_installation_key is null or target_user_id is null or target_credential is null
    or octet_length(target_credential)<>64 or target_credential !~ '^[0-9a-f]{64}$' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_installation_key::text,0));
  update public.notification_installations i set ios_presentation_arbitration_version=1
  from private.resolve_notification_installation_credential_v2(target_installation_key,target_credential) c
  where i.id=c.installation_id and i.user_id=c.user_id and i.user_id=target_user_id
    and i.platform='ios' and i.community_scope_version=1 and i.rich_notification_version=1 and i.revoked_at is null;
  return found;
end;
$$;

create function public.claim_notification_foreground_by_credential_v1(
  target_installation_key uuid, target_credential text, target_event_id uuid,
  target_foreground_suppressed boolean default false, target_request_id uuid default null
) returns text language plpgsql security definer set search_path='' as $$
declare
  installation uuid;
  recipient uuid;
  previous_attempt boolean;
  explicit_rejection boolean;
  current_surface text;
  granted_request uuid;
begin
  if target_installation_key is null or target_event_id is null or target_credential is null
    or octet_length(target_credential)<>64 or target_credential !~ '^[0-9a-f]{64}$' then return 'unavailable'; end if;
  -- Registration, revocation, provider submission and this decision share the same device-generation lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_installation_key::text,0));
  select i.id,i.user_id into installation,recipient
  from private.resolve_notification_installation_credential_v2(target_installation_key,target_credential) c
  join public.notification_installations i on i.id=c.installation_id and i.user_id=c.user_id
  where i.platform='ios' and i.ios_presentation_arbitration_version=1 and i.revoked_at is null;
  if not found or not public.is_active_member_for_service(recipient) then return 'unavailable'; end if;
  if not exists(select 1 from public.notification_events e where e.id=target_event_id and e.user_id=recipient
    and e.read_at is null and e.resolved_at is null and e.presentation_expires_at>now()
    and (e.actor_id is null or not private.users_have_block(recipient,e.actor_id))
    and not exists(select 1 from public.notification_conversation_mutes m where m.user_id=recipient
      and m.conversation_id=e.conversation_id and (m.muted_until is null or m.muted_until>now())))
  then return 'unavailable'; end if;
  if exists(select 1 from public.notification_presentation_receipts_v2 r where r.event_id=target_event_id
    and r.installation_id=installation and r.user_id=recipient and r.presentation_family='foreground' and r.presented_at is not null)
  then return 'already_claimed'; end if;

  -- Include any provider attempt made before this client advertised its new capability.
  select true, t.status='pending' and (t.presentation_retry_safe or (t.attempt_count=1 and coalesce(t.last_status_code,0)=429))
    into previous_attempt,explicit_rejection
  from public.notification_delivery_targets_v2 t
  where t.event_id=target_event_id and t.installation_id=installation and t.transport='expo' and t.attempt_count>0;
  insert into private.native_notification_presentation_owners(event_id,installation_id,user_id,surface,foreground_request_id)
  values(target_event_id,installation,recipient,case when previous_attempt and not explicit_rejection then 'push' else 'foreground' end,target_request_id)
  on conflict (event_id,installation_id) do nothing returning surface into current_surface;
  if found and current_surface='foreground' then return 'granted'; end if;
  select o.surface,o.foreground_request_id into current_surface,granted_request from private.native_notification_presentation_owners o
    where o.event_id=target_event_id and o.installation_id=installation;
  if current_surface='foreground' then
    -- Only the same pending request from this live device/document may recover a lost RPC reply.
    if target_request_id is not null and target_request_id=granted_request then return 'granted'; end if;
    return 'already_claimed';
  end if;
  -- Only the local native delegate can report a matching willPresent suppression.
  -- A missing tray item, response timeout or unknown provider outcome is never a handoff.
  if coalesce(previous_attempt,false) and (target_foreground_suppressed is true or explicit_rejection is true) then
    update private.native_notification_presentation_owners set surface='foreground',foreground_request_id=target_request_id
    where event_id=target_event_id and installation_id=installation and surface='push';
    if found then return 'granted'; end if;
  end if;
  return 'push_owned';
end;
$$;

-- This guard also catches a currently executing, previous-generation Edge worker
-- using its original direct UPDATE/RETURNING. A return of NULL makes its CAS
-- return zero rows and it cannot submit a foreground-owned event.
create function private.guard_ios_notification_provider_attempt_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  device_key uuid;
  recipient uuid;
  capable boolean;
  owner text;
begin
  select i.installation_key into device_key from public.notification_installations i
  where i.id=new.installation_id and i.platform='ios';
  if not found then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(device_key::text,0));
  select i.user_id,i.ios_presentation_arbitration_version=1 into recipient,capable
  from public.notification_installations i join public.notification_outbox_v2 b
    on b.user_id=i.user_id and b.id=new.outbox_id and b.event_id=new.event_id
  where i.id=new.installation_id and i.revoked_at is null;
  if not found then return null; end if;
  if capable is not true and not exists(select 1 from private.native_notification_presentation_owners o
    where o.event_id=new.event_id and o.installation_id=new.installation_id and o.user_id=recipient) then return new; end if;
  -- A later registration or downgrade cannot take back a decision already made for this event.
  insert into private.native_notification_presentation_owners(event_id,installation_id,user_id,surface)
  select new.event_id,new.installation_id,recipient,case when exists(
    select 1 from public.notification_presentation_receipts_v2 r where r.event_id=new.event_id
      and r.user_id=recipient and r.installation_id=new.installation_id and r.presentation_family='foreground'
      and r.presented_at is not null) then 'foreground' else 'push' end
  on conflict(event_id,installation_id) do nothing;
  select o.surface into strict owner from private.native_notification_presentation_owners o
    where o.event_id=new.event_id and o.installation_id=new.installation_id;
  if owner='foreground' then return null; end if;
  -- The previous worker retried even an HTTP 5xx or a missing ticket. A newly
  -- managed iPhone must not replay that possible delivery after an upgrade.
  if old.attempt_count>0 and not (old.presentation_retry_safe or
      (old.attempt_count=1 and coalesce(old.last_status_code,0)=429)) then return null; end if;
  new.presentation_retry_safe:=false;
  return new;
end;
$$;
revoke all on function private.guard_ios_notification_provider_attempt_v1() from public,anon,authenticated,service_role;
create trigger guard_ios_notification_provider_attempt_v1 before update of attempt_count,status
on public.notification_delivery_targets_v2 for each row
when(old.transport='expo' and old.status='pending' and new.status='failed' and new.attempt_count=old.attempt_count+1)
execute function private.guard_ios_notification_provider_attempt_v1();

-- Reserve an entire bounded Expo request in one transaction before any HTTP
-- call. A competing foreground winner never strands a sendable sibling in a
-- half-prepared batch. A lost response leaves the attempt terminal until an
-- actual retryable provider rejection explicitly restores pending status.
create function public.begin_native_notification_submissions_v1(
  target_outbox_id uuid, target_lease_token uuid, target_targets jsonb
) returns table(target_id uuid, disposition text) language plpgsql security definer set search_path='' as $$
declare
  requested record;
  candidate record;
  install record;
  recipient uuid;
  event uuid;
  started uuid;
  managed boolean;
  request_ids uuid[];
  locked_ids uuid[] := '{}';
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then raise exception 'Service role required'; end if;
  if jsonb_typeof(target_targets) is distinct from 'array' or jsonb_array_length(target_targets) not between 1 and 2
    then raise exception 'One or two native targets required'; end if;
  if not public.validate_notification_outbox_v2_lease(target_outbox_id,target_lease_token) then return; end if;
  select b.event_id,b.user_id into event,recipient from public.notification_outbox_v2 b
    where b.id=target_outbox_id and b.lease_token=target_lease_token for share;
  if not found then return; end if;
  select array_agg(distinct req.id) into request_ids from jsonb_to_recordset(target_targets) req(id uuid,attempt integer)
    where req.id is not null and req.attempt>=0;
  if coalesce(cardinality(request_ids),0)<>jsonb_array_length(target_targets) then
    raise exception 'Invalid or duplicate native target'; end if;
  -- Older workers lock the target first by issuing UPDATE. Match that order
  -- to avoid a target/advisory lock inversion during an incremental rollout.
  for requested in select t.id,i.installation_key
    from public.notification_delivery_targets_v2 t join public.notification_installations i on i.id=t.installation_id
    where t.id=any(request_ids) and t.event_id=event and t.outbox_id=target_outbox_id and t.transport='expo' and i.user_id=recipient
    order by i.installation_key,t.id for update of t
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(requested.installation_key::text,0));
    locked_ids:=array_append(locked_ids,requested.id);
  end loop;
  if cardinality(locked_ids)<>cardinality(request_ids) then raise exception 'Native target outside requested outbox'; end if;
  -- The earlier checks may have waited on the foreground, registration or retry.
  if not exists(select 1 from public.notification_outbox_v2 b where b.id=target_outbox_id
    and b.lease_expires_at>clock_timestamp() and b.expires_at>clock_timestamp())
    or not public.validate_notification_outbox_v2_lease(target_outbox_id,target_lease_token) then return; end if;
  for requested in select req.id,req.attempt from jsonb_to_recordset(target_targets) req(id uuid,attempt integer)
    order by array_position(locked_ids,req.id)
  loop
    select t.* into strict candidate from public.notification_delivery_targets_v2 t where t.id=requested.id;
    target_id := candidate.id;
    if candidate.status <> 'pending' or candidate.attempt_count <> requested.attempt then
      disposition := 'stale'; return next; continue;
    end if;
    select i.* into strict install from public.notification_installations i where i.id=candidate.installation_id;
    if install.user_id<>recipient or install.revoked_at is not null then
      update public.notification_delivery_targets_v2 set status='cancelled',completed_at=now(),updated_at=now(),
        last_error='Installation no longer active' where id=candidate.id;
      disposition := 'cancelled'; return next; continue;
    end if;
    managed := install.platform='ios' and (install.ios_presentation_arbitration_version=1 or
      exists(select 1 from private.native_notification_presentation_owners o where o.event_id=event
        and o.installation_id=install.id and o.user_id=recipient));
    update public.notification_delivery_targets_v2 set status='failed',attempt_count=attempt_count+1,
      completed_at=now(),updated_at=now(),last_error='Provider submission outcome unknown; automatic resend suppressed'
      where id=candidate.id returning id into started;
    if started is not null then
      disposition := case when managed then 'submit_managed' else 'submit' end;
    elsif exists(select 1 from private.native_notification_presentation_owners o where o.event_id=event
      and o.installation_id=install.id and o.user_id=recipient and o.surface='foreground') then
      update public.notification_delivery_targets_v2 set status='cancelled',completed_at=now(),updated_at=now(),
        last_error='Foreground owns presentation for this installation' where id=candidate.id;
      disposition := 'foreground';
    elsif managed and candidate.attempt_count>0 then
      update public.notification_delivery_targets_v2 set status='failed',completed_at=now(),updated_at=now(),
        last_error='Previous provider acceptance unknown; automatic resend suppressed' where id=candidate.id;
      disposition := 'ambiguous';
    else
      disposition := 'stale';
    end if;
    return next;
  end loop;
end;
$$;

revoke all on function public.enable_notification_presentation_arbitration_v1(uuid,text,uuid),
  public.claim_notification_foreground_by_credential_v1(uuid,text,uuid,boolean,uuid),
  public.begin_native_notification_submissions_v1(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.enable_notification_presentation_arbitration_v1(uuid,text,uuid),
  public.claim_notification_foreground_by_credential_v1(uuid,text,uuid,boolean,uuid) to anon,authenticated;
grant execute on function public.begin_native_notification_submissions_v1(uuid,uuid,jsonb) to service_role;
commit;
