-- Explicit new binary capability. The server flag is independent of basic push delivery.
begin;
alter table public.notification_installations add column rich_notification_version smallint
  check (rich_notification_version = 1);
alter table public.notification_v2_runtime_config add column rich_presentation_enabled boolean not null default false;

create or replace function private.reset_notification_community_scope_on_registration_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.community_scope_version := null;
  new.rich_notification_version := null;
  return new;
end;
$$;

create function public.set_notification_installation_rich_capability_v1(
  target_installation_key uuid, target_credential text, target_user_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if target_installation_key is null or target_user_id is null or target_credential is null
    or octet_length(target_credential) <> 64 or target_credential !~ '^[0-9a-f]{64}$'
  then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_installation_key::text, 0));
  update public.notification_installations i set rich_notification_version = 1
  from private.notification_installation_credentials c
  where c.installation_id = i.id and c.user_id = i.user_id and c.revoked_at is null
    and c.credential_hash = pg_catalog.encode(extensions.digest(target_credential,'sha256'),'hex')
    and i.user_id = target_user_id and i.installation_key = target_installation_key
    and i.community_scope_version = 1 and i.revoked_at is null and i.platform in ('ios','android')
    and not exists (select 1 from public.notification_installations replacement
      where replacement.installation_key=i.installation_key and replacement.id<>i.id and replacement.revoked_at is null);
  return found;
end;
$$;

create function public.redeem_scoped_native_notification_enrollment_ticket_v3(
  target_ticket text, target_request_id text, target_installation_key uuid, target_verifier text,
  target_installation_credential text, target_platform text, target_community_scope_version integer,
  target_app_version text default null, target_build_number text default null, target_locale text default null,
  target_time_zone text default null, target_channel_schema_version integer default 1, target_token text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare enrollment jsonb;
begin
  enrollment := public.redeem_scoped_native_notification_enrollment_ticket_v2(
    target_ticket, target_request_id, target_installation_key, target_verifier, target_installation_credential,
    target_platform, target_community_scope_version, target_app_version, target_build_number,
    target_locale, target_time_zone, target_channel_schema_version, target_token);
  if not public.set_notification_installation_rich_capability_v1(
    target_installation_key, target_installation_credential, (enrollment->>'user_id')::uuid) then
    raise exception 'Rich notification enrollment could not be bound';
  end if;
  return enrollment || pg_catalog.jsonb_build_object('rich_notification_version',1);
end;
$$;
revoke all on function public.set_notification_installation_rich_capability_v1(uuid,text,uuid),
  public.redeem_scoped_native_notification_enrollment_ticket_v3(text,text,uuid,text,text,text,integer,text,text,text,text,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.set_notification_installation_rich_capability_v1(uuid,text,uuid),
  public.redeem_scoped_native_notification_enrollment_ticket_v3(text,text,uuid,text,text,text,integer,text,text,text,text,integer,text)
  to anon;
commit;
