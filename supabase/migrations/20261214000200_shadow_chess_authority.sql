-- Shadow Chess has its own authority and receipts. Only participant invalidation
-- signals cross Realtime. No direct client writes, invite secrets or seat claims.
begin;

create table public.shadow_chess_matches (
  id uuid primary key default gen_random_uuid(),
  white_user_id uuid not null references public.users(id) on delete cascade,
  black_user_id uuid references public.users(id) on delete cascade,
  revision bigint not null default 0 check (revision between 0 and 9007199254740991),
  game jsonb not null check (jsonb_typeof(game) = 'object' and game ?& array['version','initialFen','moves','result']
    and game->>'version' = '1' and jsonb_typeof(game->'initialFen')='string' and jsonb_typeof(game->'moves') = 'array'),
  draw_offer jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (white_user_id <> black_user_id)
);
create index shadow_chess_white_updated on public.shadow_chess_matches(white_user_id, updated_at desc);
create index shadow_chess_black_updated on public.shadow_chess_matches(black_user_id, updated_at desc);
create table private.shadow_chess_requests (
  match_id uuid not null references public.shadow_chess_matches(id) on delete cascade,
  request_id text not null check (request_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  actor_id uuid not null references public.users(id) on delete cascade,
  request jsonb not null,
  accepted_revision bigint not null,
  primary key(match_id, request_id)
);
alter table public.shadow_chess_matches enable row level security;
alter table private.shadow_chess_requests enable row level security;
revoke all on public.shadow_chess_matches from public, anon, authenticated;
revoke all on private.shadow_chess_requests from public, anon, authenticated;
grant select (id,revision) on public.shadow_chess_matches to authenticated;
grant select, insert, update, delete on public.shadow_chess_matches to service_role;
grant select, insert, delete on private.shadow_chess_requests to service_role;
create index shadow_chess_requests_actor on private.shadow_chess_requests(actor_id);

create table private.shadow_chess_invites (
  token_digest text primary key check(token_digest ~ '^[0-9a-f]{64}$'),
  match_id uuid not null references public.shadow_chess_matches(id) on delete cascade,
  expires_at timestamptz not null,
  redeemed_by uuid references public.users(id) on delete cascade,
  redeemed_at timestamptz,
  revoked boolean not null default false,
  check((redeemed_by is null)=(redeemed_at is null))
);
create unique index shadow_chess_one_pending_invite on private.shadow_chess_invites(match_id)
  where redeemed_by is null and not revoked;
alter table private.shadow_chess_invites enable row level security;
revoke all on private.shadow_chess_invites from public,anon,authenticated;
grant select,insert,update,delete on private.shadow_chess_invites to service_role;
create index shadow_chess_invite_match on private.shadow_chess_invites(match_id);
create index shadow_chess_invite_actor on private.shadow_chess_invites(redeemed_by);
create index shadow_chess_invite_expiry on private.shadow_chess_invites(expires_at) where redeemed_by is null;

create index shadow_chess_waiting_expiry on public.shadow_chess_matches(created_at) where black_user_id is null;
create table private.shadow_chess_creations (
  actor_id uuid not null references public.users(id) on delete cascade,
  request_id text not null check(request_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  match_id uuid references public.shadow_chess_matches(id) on delete set null,
  initial_game jsonb not null,
  created_at timestamptz not null default now(),
  primary key(actor_id,request_id)
);
create index shadow_chess_creation_daily on private.shadow_chess_creations(actor_id,created_at);
alter table private.shadow_chess_creations enable row level security;
revoke all on private.shadow_chess_creations from public,anon,authenticated;
grant select,insert,update,delete on private.shadow_chess_creations to service_role;
create index shadow_chess_creation_match on private.shadow_chess_creations(match_id);

create policy chess_participant_read on public.shadow_chess_matches for select to authenticated using (
  (select private.is_active_member()) and ((select auth.uid())=white_user_id or (select auth.uid())=black_user_id)
  and (black_user_id is not null or created_at > now() - interval '24 hours')
  and not private.users_have_block(white_user_id,black_user_id)
);

-- Acquire both users in the same order as deletion startup. The two row locks
-- also serialize with the FK checks on a concurrent personal block. Never lock
-- the block list or grant the game additional privileges on profiles.
create function private.lock_shadow_chess_players(p_first uuid, p_second uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare member_id uuid;
begin
  for member_id in select distinct id from unnest(array[p_first,p_second]) id where id is not null order by id loop
    perform pg_advisory_xact_lock(hashtextextended('account-deletion:'||member_id::text,0));
  end loop;
  perform id from public.users where id in (p_first,p_second) order by id for update;
  if not public.is_active_member_for_service(p_first) or not public.is_active_member_for_service(p_second)
    then raise exception using errcode='42501',message='inactive_member'; end if;
end; $$;
revoke all on function private.lock_shadow_chess_players(uuid,uuid) from public,anon,authenticated;
grant execute on function private.lock_shadow_chess_players(uuid,uuid) to service_role;

create function public.get_shadow_chess_match_for_service(p_match_id uuid,p_actor_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare m public.shadow_chess_matches%rowtype;
begin
  if not public.is_active_member_for_service(p_actor_id) then raise exception using errcode='42501',message='inactive_member'; end if;
  select * into m from public.shadow_chess_matches where id=p_match_id;
  if not found or (p_actor_id is distinct from m.white_user_id and p_actor_id is distinct from m.black_user_id)
    or (m.black_user_id is null and m.created_at<=clock_timestamp()-interval '24 hours')
    or not public.is_active_member_for_service(m.white_user_id)
    or (m.black_user_id is not null and not public.is_active_member_for_service(m.black_user_id))
    or private.users_have_block(m.white_user_id,m.black_user_id) then raise exception using errcode='42501',message='match_unavailable'; end if;
  return to_jsonb(m);
end; $$;

-- A lost creation reply returns the original seat, even when its opponent
-- has already joined. A cleaned-up request id must not create another game.
create function public.create_shadow_chess_for_service(p_actor_id uuid,p_request_id text,p_initial_game jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare m public.shadow_chess_matches%rowtype; prior private.shadow_chess_creations%rowtype;
begin
  if p_actor_id is null or p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{1,80}$' then raise exception 'invalid_request'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account-deletion:'||p_actor_id::text,0));
  if not public.is_active_member_for_service(p_actor_id) then raise exception using errcode='42501',message='inactive_member'; end if;
  select * into prior from private.shadow_chess_creations where actor_id=p_actor_id and request_id=p_request_id;
  if found then
    if prior.initial_game is distinct from p_initial_game then raise exception 'idempotency_conflict'; end if;
    if prior.match_id is null then raise exception 'creation_expired'; end if;
    select * into m from public.shadow_chess_matches where id=prior.match_id;
    if not found or (m.black_user_id is null and m.created_at<=clock_timestamp()-interval '24 hours') then raise exception 'creation_expired'; end if;
    if (m.black_user_id is not null and not public.is_active_member_for_service(m.black_user_id))
      or private.users_have_block(m.white_user_id,m.black_user_id) then raise exception using errcode='42501',message='match_unavailable'; end if;
    return to_jsonb(m);
  end if;
  if p_initial_game->'moves' is distinct from '[]'::jsonb or p_initial_game->'result' is distinct from 'null'::jsonb then raise exception 'invalid_initial_game'; end if;
  if (select count(*) from private.shadow_chess_creations where actor_id=p_actor_id and created_at>clock_timestamp()-interval '24 hours')>=20 then raise exception 'creation_daily_quota'; end if;
  if (select count(*) from public.shadow_chess_matches where white_user_id=p_actor_id and black_user_id is null and created_at>clock_timestamp()-interval '24 hours')>=5 then raise exception 'waiting_match_quota'; end if;
  insert into public.shadow_chess_matches(white_user_id,black_user_id,game) values(p_actor_id,null,p_initial_game) returning * into m;
  insert into private.shadow_chess_creations(actor_id,request_id,match_id,initial_game) values(p_actor_id,p_request_id,m.id,p_initial_game);
  return to_jsonb(m);
end; $$;
revoke all on function public.create_shadow_chess_for_service(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.create_shadow_chess_for_service(uuid,text,jsonb) to service_role;

create function public.invite_shadow_chess_for_service(p_match_id uuid,p_actor_id uuid,p_token_digest text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare m public.shadow_chess_matches%rowtype; expiry timestamptz;
begin
  if p_actor_id is null or p_token_digest is null or p_token_digest !~ '^[0-9a-f]{64}$' then raise exception 'invalid_request'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account-deletion:'||p_actor_id::text,0));
  if not public.is_active_member_for_service(p_actor_id) then raise exception using errcode='42501',message='inactive_member'; end if;
  select * into m from public.shadow_chess_matches where id=p_match_id for update;
  if not found or p_actor_id is distinct from m.white_user_id then raise exception using errcode='42501',message='match_unavailable'; end if;
  if m.black_user_id is not null or m.game->'result' is distinct from 'null'::jsonb then raise exception 'match_not_waiting'; end if;
  expiry:=m.created_at+interval '24 hours';
  if expiry<=clock_timestamp() then raise exception 'creation_expired'; end if;
  -- Minting a replacement link revokes previous pending links, without exposing their tokens.
  update private.shadow_chess_invites set revoked=true where match_id=m.id and redeemed_by is null and not revoked;
  insert into private.shadow_chess_invites(token_digest,match_id,expires_at) values(p_token_digest,m.id,expiry);
  return jsonb_build_object('matchId',m.id,'expiresAt',expiry);
end; $$;

create function public.redeem_shadow_chess_for_service(p_actor_id uuid,p_token_digest text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare invitation private.shadow_chess_invites%rowtype; m public.shadow_chess_matches%rowtype;
begin
  if p_actor_id is null or p_token_digest is null or p_token_digest !~ '^[0-9a-f]{64}$' then raise exception 'invite_unavailable'; end if;
  select * into invitation from private.shadow_chess_invites where token_digest=p_token_digest;
  if not found then raise exception 'invite_unavailable'; end if;
  select * into m from public.shadow_chess_matches where id=invitation.match_id;
  if not found then raise exception 'invite_unavailable'; end if;
  perform private.lock_shadow_chess_players(p_actor_id,m.white_user_id);
  select * into m from public.shadow_chess_matches where id=invitation.match_id for update;
  if not found then raise exception 'invite_unavailable'; end if;
  select * into invitation from private.shadow_chess_invites where token_digest=p_token_digest for update;
  if not found then raise exception 'invite_unavailable'; end if;
  if p_actor_id=m.white_user_id then raise exception 'self_join'; end if;
  if private.users_have_block(p_actor_id,m.white_user_id) then raise exception using errcode='42501',message='invite_unavailable'; end if;
  if invitation.revoked then raise exception 'invite_unavailable'; end if;
  if invitation.redeemed_by is not null then
    if invitation.redeemed_by=p_actor_id and m.black_user_id=p_actor_id then return jsonb_build_object('match',to_jsonb(m),'replayed',true); end if;
    raise exception 'invite_unavailable';
  end if;
  if m.created_at<=clock_timestamp()-interval '24 hours' or invitation.expires_at<=clock_timestamp() or m.black_user_id is not null or m.game->'result' is distinct from 'null'::jsonb then raise exception 'invite_unavailable'; end if;
  update public.shadow_chess_matches set black_user_id=p_actor_id,revision=revision+1,updated_at=clock_timestamp() where id=m.id returning * into m;
  update private.shadow_chess_invites set redeemed_by=p_actor_id,redeemed_at=clock_timestamp() where token_digest=p_token_digest;
  return jsonb_build_object('match',to_jsonb(m),'replayed',false);
end; $$;

revoke all on function public.get_shadow_chess_match_for_service(uuid,uuid) from public,anon,authenticated;

revoke all on function public.invite_shadow_chess_for_service(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.redeem_shadow_chess_for_service(uuid,text) from public,anon,authenticated;
grant execute on function public.get_shadow_chess_match_for_service(uuid,uuid) to service_role;

grant execute on function public.invite_shadow_chess_for_service(uuid,uuid,text) to service_role;
grant execute on function public.redeem_shadow_chess_for_service(uuid,text) to service_role;

-- Only a trusted rules service may call this. SQL enforces transaction/identity,
-- not chess legality: candidate next state MUST be derived by the core first.
create function public.commit_shadow_chess_authority(
  p_match_id uuid, p_actor_id uuid, p_request_id text, p_expected_revision bigint,
  p_request jsonb, p_expected_game jsonb, p_next_game jsonb, p_next_draw_offer jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_match public.shadow_chess_matches%rowtype;
  prior private.shadow_chess_requests%rowtype;
begin
  if p_actor_id is null or p_request_id is null or p_request_id !~ '^[A-Za-z0-9_-]{1,80}$'
     or p_expected_revision is null or p_expected_revision < 0 or p_request is null then
    raise exception 'invalid_request';
  end if;
  -- Check seat ownership before taking locks on either member. Player ids
  -- cannot change once both seats are assigned.
  select * into current_match from public.shadow_chess_matches where id=p_match_id;
  if not found or (p_actor_id is distinct from current_match.white_user_id and p_actor_id is distinct from current_match.black_user_id)
    then raise exception using errcode='42501',message='not_a_participant'; end if;
  if current_match.black_user_id is null then raise exception 'match_waiting'; end if;
  perform private.lock_shadow_chess_players(current_match.white_user_id,current_match.black_user_id);
  select * into current_match from public.shadow_chess_matches where id=p_match_id for update;
  if not found then raise exception 'match_not_found'; end if;
  if p_actor_id is distinct from current_match.white_user_id and p_actor_id is distinct from current_match.black_user_id then
    raise exception using errcode='42501',message='not_a_participant';
  end if;
  if current_match.black_user_id is null then raise exception 'match_waiting'; end if;
  if not public.is_active_member_for_service(current_match.white_user_id) or not public.is_active_member_for_service(current_match.black_user_id)
    then raise exception using errcode='42501',message='inactive_member'; end if;
  if private.users_have_block(current_match.white_user_id,current_match.black_user_id) then
    raise exception using errcode='42501',message='match_unavailable';
  end if;
  select * into prior from private.shadow_chess_requests where match_id=p_match_id and request_id=p_request_id;
  if found then
    if prior.actor_id <> p_actor_id or prior.request <> p_request then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('match',to_jsonb(current_match),'replayed',true,'acceptedRevision',prior.accepted_revision);
  end if;
  if current_match.revision <> p_expected_revision or current_match.game is distinct from p_expected_game then raise exception 'stale_revision'; end if;
  if current_match.game->'result' is distinct from 'null'::jsonb then raise exception 'game_finished'; end if;
  if p_next_game is null or jsonb_typeof(p_next_game) <> 'object'
    or p_next_game->>'version' is distinct from '1' or jsonb_typeof(p_next_game->'moves') is distinct from 'array'
    or p_next_game->'initialFen' is distinct from current_match.game->'initialFen'
    or not (p_next_game ? 'result') then raise exception 'invalid_next_state'; end if;
  update public.shadow_chess_matches set game=p_next_game,draw_offer=p_next_draw_offer,
    revision=revision+1,updated_at=clock_timestamp() where id=p_match_id returning * into current_match;
  insert into private.shadow_chess_requests(match_id,request_id,actor_id,request,accepted_revision)
    values(p_match_id,p_request_id,p_actor_id,p_request,current_match.revision);
  return jsonb_build_object('match',to_jsonb(current_match),'replayed',false,'acceptedRevision',current_match.revision);
end; $$;
revoke all on function public.commit_shadow_chess_authority(uuid,uuid,text,bigint,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.commit_shadow_chess_authority(uuid,uuid,text,bigint,jsonb,jsonb,jsonb,jsonb) to service_role;
-- Do not expose the private schema through PostgREST just to retrieve receipts.
create function public.get_shadow_chess_request_for_service(p_match_id uuid,p_request_id text,p_actor_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if not public.is_active_member_for_service(p_actor_id) or not exists(
    select 1 from public.shadow_chess_matches where id=p_match_id and p_actor_id in(white_user_id,black_user_id)
      and public.is_active_member_for_service(white_user_id) and public.is_active_member_for_service(black_user_id)
      and not private.users_have_block(white_user_id,black_user_id)
  ) then raise exception using errcode='42501',message='not_a_participant'; end if;
  return (select to_jsonb(r) from private.shadow_chess_requests r where match_id=p_match_id and request_id=p_request_id);
end; $$;
revoke all on function public.get_shadow_chess_request_for_service(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.get_shadow_chess_request_for_service(uuid,text,uuid) to service_role;

create function public.cleanup_shadow_chess_waiting_for_service(p_limit integer default 100)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare removed_matches integer; removed_invites integer;
begin
  if p_limit is null or p_limit<1 or p_limit>500 then raise exception 'invalid_cleanup_limit'; end if;
  with candidates as (
    select id from public.shadow_chess_matches where black_user_id is null and created_at<=clock_timestamp()-interval '24 hours'
    order by created_at,id for update skip locked limit p_limit
  ), removed as (delete from public.shadow_chess_matches m using candidates c where m.id=c.id returning m.id)
  select count(*) into removed_matches from removed;
  with candidates as (
    select token_digest from private.shadow_chess_invites where redeemed_by is null and expires_at<=clock_timestamp()-interval '7 days'
    order by expires_at,token_digest for update skip locked limit p_limit
  ), removed as (delete from private.shadow_chess_invites i using candidates c where i.token_digest=c.token_digest returning i.token_digest)
  select count(*) into removed_invites from removed;
  return jsonb_build_object('waitingMatches',removed_matches,'unusedInvites',removed_invites);
end; $$;
revoke all on function public.cleanup_shadow_chess_waiting_for_service(integer) from public,anon,authenticated;
grant execute on function public.cleanup_shadow_chess_waiting_for_service(integer) to service_role;

-- Supabase provides this publication and the existing notification scheduler
-- installs pg_cron. Standalone local SQL fixtures need neither extension.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables)
    and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='shadow_chess_matches') then
    alter publication supabase_realtime add table public.shadow_chess_matches;
  end if;
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('shadow-chess-waiting-cleanup','17 * * * *',
      'select public.cleanup_shadow_chess_waiting_for_service(500)');
  end if;
end; $$;
commit;
