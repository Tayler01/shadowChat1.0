-- Synthetic schema for a new disposable local database only. Apply this file,
-- then 20261125161000_atomic_ios_notification_presentation.sql. No provider.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema auth;
create schema private;
create function auth.jwt() returns jsonb language sql stable as $$
  select jsonb_build_object('role',current_setting('request.jwt.claim.role',true))
$$;
create table public.fixture_users(id uuid primary key,active boolean not null default true);
create function public.is_active_member_for_service(member uuid) returns boolean language sql stable as $$
 select exists(select 1 from public.fixture_users where id=member and active)
$$;
create table public.notification_events(id uuid primary key,user_id uuid not null,actor_id uuid,conversation_id uuid,
  presentation_expires_at timestamptz default now()+interval '1 hour',read_at timestamptz,resolved_at timestamptz,unique(id,user_id));
create table public.notification_installations(id uuid primary key,user_id uuid not null,installation_key uuid unique,
  platform text not null,community_scope_version int,rich_notification_version int,revoked_at timestamptz,unique(id,user_id));
create table private.fixture_credentials(installation_id uuid primary key,digest bytea,revoked_at timestamptz);
create function private.resolve_notification_installation_credential_v2(k uuid,c text)
returns table(installation_id uuid,user_id uuid) language sql stable as $$
  select i.id,i.user_id from public.notification_installations i join private.fixture_credentials cred on cred.installation_id=i.id
  where i.installation_key=k and i.revoked_at is null and cred.revoked_at is null and cred.digest=sha256(convert_to(c,'UTF8'))
$$;
create table public.notification_conversation_mutes(user_id uuid,conversation_id uuid,muted_until timestamptz);
create table private.fixture_blocks(a uuid,b uuid);
create function private.users_have_block(a1 uuid,b1 uuid) returns boolean language sql stable as $$
  select exists(select 1 from private.fixture_blocks where (a=a1 and b=b1) or (a=b1 and b=a1))
$$;
create table public.notification_outbox_v2(id uuid primary key,event_id uuid not null,user_id uuid not null,lease_token uuid,lease_expires_at timestamptz,expires_at timestamptz default now()+interval '1 hour');
create function public.validate_notification_outbox_v2_lease(b uuid, token uuid) returns boolean language sql stable as $$
  select exists(select 1 from public.notification_outbox_v2 where id=b and lease_token=token and lease_expires_at>now())
$$;
create table public.notification_presentation_receipts_v2(event_id uuid,installation_id uuid,user_id uuid,presentation_family text,presented_at timestamptz);
create table public.notification_delivery_targets_v2(id uuid primary key,outbox_id uuid,event_id uuid,installation_id uuid,transport text default 'expo',
  status text default 'pending',attempt_count int default 0,last_status_code integer,completed_at timestamptz,updated_at timestamptz,last_error text);
-- Fixed IDs make the same fixture reusable with independent database connections.
create function public.fixture_id(n integer) returns uuid language sql immutable as $$
  select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into public.fixture_users(id) values(fixture_id(1)),(fixture_id(2));
insert into public.notification_installations(id,user_id,installation_key,platform,community_scope_version,rich_notification_version)
values(fixture_id(10),fixture_id(1),fixture_id(11),'ios',1,1),(fixture_id(12),fixture_id(1),fixture_id(13),'ios',1,1),
      (fixture_id(14),fixture_id(2),fixture_id(15),'ios',1,1),(fixture_id(16),fixture_id(1),fixture_id(17),'android',1,1);
insert into private.fixture_credentials select fixture_id(n),sha256(convert_to(repeat('a',64),'UTF8')),null from unnest(array[10,12,14,16]) n;
insert into public.notification_events(id,user_id,actor_id) select fixture_id(n),fixture_id(1),fixture_id(2) from generate_series(20,39)n;
insert into public.notification_outbox_v2 select fixture_id(n+30),fixture_id(n),fixture_id(1),fixture_id(999),now()+interval '1 hour' from generate_series(20,39)n;
insert into public.notification_delivery_targets_v2(id,outbox_id,event_id,installation_id)
 select fixture_id(n+60),fixture_id(n+30),fixture_id(n),fixture_id(10) from generate_series(20,39)n
 union all select fixture_id(n+90),fixture_id(n+30),fixture_id(n),fixture_id(12) from generate_series(20,39)n;
