begin;

-- Keep observed versions separate from enrollment's capability-reset trigger.
-- Reports are private, credential-bound and diagnostic only.
alter table private.notification_installation_credentials
  add column last_reported_app_version text,
  add column last_reported_build_number text,
  add column version_reported_at timestamptz;

create function private.clear_notification_credential_version_report_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.last_reported_app_version := null;
  new.last_reported_build_number := null;
  new.version_reported_at := null;
  return new;
end;
$$;
revoke all on function private.clear_notification_credential_version_report_v1()
  from public, anon, authenticated, service_role;
create trigger clear_notification_credential_version_report_v1
before update of credential_hash, revoked_at on private.notification_installation_credentials
for each row when (old.credential_hash is distinct from new.credential_hash
                    or old.revoked_at is distinct from new.revoked_at)
execute function private.clear_notification_credential_version_report_v1();

create or replace function public.register_native_notification_token_by_credential_v2(
  target_installation_key uuid,
  target_credential text,
  target_token text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_installation_id uuid;
  resolved_user_id uuid;
  headers jsonb;
  reported_version text;
  reported_build text;
begin
  if target_credential is null then
    return false;
  end if;
  if octet_length(target_credential) <> 64 then
    return false;
  end if;
  if target_credential !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  if target_token is null then
    return false;
  end if;
  if octet_length(target_token) not between 20 and 512 then
    return false;
  end if;
  if target_token !~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$' then
    return false;
  end if;
  -- Lock before credential resolution, so a stale request cannot authenticate
  -- one generation then mutate a replacement after waiting on the key.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(target_installation_key::text, 0)
  );

  select resolved.installation_id, resolved.user_id
  into resolved_installation_id, resolved_user_id
  from private.resolve_notification_installation_credential_v2(
    target_installation_key,
    target_credential
  ) resolved;
  if resolved_installation_id is null then
    return false;
  end if;

  perform private.register_native_notification_token_for_user_v2(
    resolved_user_id,
    target_installation_key,
    'expo',
    'production',
    target_token
  );

  -- PostgREST normalizes request header names to lowercase. Values describe
  -- this successful refresh only and never participate in authorization.
  headers := nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb;
  reported_version := headers->>'x-shadochat-native-version';
  reported_build := headers->>'x-shadochat-native-build';
  if reported_version is null or reported_version !~ '^[0-9]{1,6}([.][0-9]{1,6}){0,3}$'
     or reported_build is null or reported_build !~ '^[0-9]{1,12}([.][0-9]{1,6}){0,2}$' then
    reported_version := null;
    reported_build := null;
  end if;

  update private.notification_installation_credentials credentials
  set
    version_reported_at = case when reported_build is not null then now() end,
    last_reported_app_version = reported_version,
    last_reported_build_number = reported_build,
    last_seen_at = now(),
    updated_at = now()
  where credentials.installation_id = resolved_installation_id
    and credentials.user_id = resolved_user_id;

  return true;
end;
$$;

commit;
