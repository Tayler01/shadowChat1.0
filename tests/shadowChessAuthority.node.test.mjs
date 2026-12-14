import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createAuthority, createPairing } from '../supabase/functions/shadow-chess/authority.mjs'
import { createGame } from '../supabase/functions/shadow-chess/rules.mjs'
import { createEdgeHandler } from '../supabase/functions/shadow-chess/handler.mjs'

const white = '11111111-1111-4111-8111-111111111111',
  black = '22222222-2222-4222-8222-222222222222',
  other = '33333333-3333-4333-8333-333333333333'
const migrationDir = new URL('../supabase/migrations/', import.meta.url)
const migration = readdirSync(migrationDir).filter((file) => file.endsWith('_shadow_chess_authority.sql'))
  .sort().map((file) => readFileSync(new URL(file, migrationDir), 'utf8')).join('\n')
async function fixture() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema private;
    grant usage on schema public,private,auth to authenticated,service_role;
    create table public.users(id uuid primary key);
    create table private.account_deletion_jobs(user_id uuid primary key);
    create table public.user_blocks(blocker_id uuid not null references public.users(id),blocked_id uuid not null references public.users(id),primary key(blocker_id,blocked_id));
    create function private.users_have_block(first_user_id uuid,second_user_id uuid) returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.user_blocks where (blocker_id=first_user_id and blocked_id=second_user_id) or (blocker_id=second_user_id and blocked_id=first_user_id)) $$;
    grant select on public.users,private.account_deletion_jobs to service_role;
    grant update on public.users to service_role;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function private.is_active_member() returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.users where id=auth.uid()) and not exists(select 1 from private.account_deletion_jobs where user_id=auth.uid()) $$;
    create function public.is_active_member_for_service(target_user_id uuid) returns boolean language sql stable security invoker set search_path='' as $$
      select exists(select 1 from public.users where id=target_user_id) and not exists(select 1 from private.account_deletion_jobs where user_id=target_user_id) $$;
    insert into public.users values('${white}'),('${black}'),('${other}');
    create table public.game_sessions(id int primary key,game_type text);insert into public.game_sessions values(1,'shadow_checkers'),(2,'shadow_war');
  `)
  await db.exec(migration)
  const game = createGame()
  const { rows: [match] } = await db.query(
    'insert into public.shadow_chess_matches(white_user_id,black_user_id,game) values($1,$2,$3) returning *',
    [white, black, game],
  )
  const repository = {
    getMatch: async (id) =>
      (await db.query('select * from public.shadow_chess_matches where id=$1', [id])).rows[0],
    getRequest: async (id, requestId, userId) =>
      (await db.query('select public.get_shadow_chess_request_for_service($1,$2,$3) as receipt', [
        id,
        requestId,
        userId,
      ])).rows[0].receipt,
    commit: async ({ match, userId, command, nextGame, nextDrawOffer }) =>
      (await db.query('select public.commit_shadow_chess_authority($1,$2,$3,$4,$5,$6,$7,$8) as receipt', [
        match.id,
        userId,
        command.requestId,
        command.expectedRevision,
        command,
        match.game,
        nextGame,
        nextDrawOffer ?? null,
      ])).rows[0].receipt,
  }
  await db.exec('set role service_role')
  const authenticate = async (authorization) =>
    authorization === `Bearer white`
      ? { id: white }
      : authorization === `Bearer black`
      ? { id: black }
      : authorization === `Bearer other`
      ? { id: other }
      : null
  const authority = createAuthority({ authenticate, repository })
  const scalar = async (query, args) => (await db.query(query, args)).rows[0].value
  const pairing = createPairing({
    authenticate,
    repository: {
      create: ({ userId, requestId, initialGame }) =>
        scalar('select public.create_shadow_chess_for_service($1,$2,$3) as value', [
          userId,
          requestId,
          initialGame,
        ]),
      invite: ({ matchId, userId, tokenDigest }) =>
        scalar('select public.invite_shadow_chess_for_service($1,$2,$3) as value', [
          matchId,
          userId,
          tokenDigest,
        ]),
      redeem: ({ userId, tokenDigest }) =>
        scalar('select public.redeem_shadow_chess_for_service($1,$2) as value', [userId, tokenDigest]),
      get: ({ matchId, userId }) =>
        scalar('select public.get_shadow_chess_match_for_service($1,$2) as value', [matchId, userId]),
    },
  })
  return { db, match, repository, authority, pairing }
}

test('local SQL privileges: participant reads, no client writes or authority RPC, existing games untouched', async () => {
  const { db, match } = await fixture()
  try {
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${white}'`)
    assert.equal((await db.query('select count(*)::int as n from public.shadow_chess_matches')).rows[0].n, 1)
    await assert.rejects(db.query('select game from public.shadow_chess_matches'), /permission denied/)
    await assert.rejects(db.query('update public.shadow_chess_matches set revision=99'), /permission denied/)
    await assert.rejects(db.query('select * from private.shadow_chess_requests'), /permission denied/)
    await assert.rejects(
      db.query('select public.commit_shadow_chess_authority($1,$2,$3,$4,$5,$6,$7,$8)', [
        match.id,
        white,
        'bad',
        0,
        {},
        match.game,
        match.game,
        null,
      ]),
      /permission denied/,
    )
    await db.exec(`set request.jwt.claim.sub='${other}'`)
    assert.equal((await db.query('select count(*)::int as n from public.shadow_chess_matches')).rows[0].n, 0)
    await db.exec('set role anon')
    await assert.rejects(db.query('select * from public.shadow_chess_matches'), /permission denied/)
    await db.exec('reset role')
    assert.deepEqual(
      (await db.query('select game_type from public.game_sessions order by id')).rows.map((x) => x.game_type),
      ['shadow_checkers', 'shadow_war'],
    )
    await db.query('insert into private.account_deletion_jobs values($1)', [white])
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${white}'`)
    assert.equal((await db.query('select count(*)::int as n from public.shadow_chess_matches')).rows[0].n, 0)
  } finally {
    await db.close()
  }
})

test('trusted authority validates legal move, ignores forged board/actor, commits and safely replays', async () => {
  const { db, match, authority, repository } = await fixture()
  try {
    const command = {
      requestId: 'move-1',
      expectedRevision: 0,
      type: 'move',
      uci: 'e2e4',
      actorId: black,
      game: { result: { outcome: 'white' } },
    }
    const call = (authorization, input) => authority({ authorization, matchId: match.id, input })
    await assert.rejects(call('Bearer other', command), /not_a_participant/)
    await assert.rejects(call('Bearer black', command), /Not your turn/)
    await assert.rejects(call('Bearer white', { ...command, uci: 'e2e5' }), /Invalid move/)
    assert.equal((await repository.getMatch(match.id)).revision, 0)
    const accepted = await call('Bearer white', command)
    assert.equal(accepted.match.revision, 1)
    assert.deepEqual(accepted.match.game.moves, ['e2e4'])
    assert.equal(accepted.match.game.result, null)
    const replay = await call('Bearer white', command)
    assert.equal(replay.replayed, true)
    assert.equal(replay.match.revision, 1)
    await assert.rejects(call('Bearer white', { ...command, uci: 'd2d4' }), /idempotency_conflict/)
    const terminal = await call('Bearer black', { requestId: 'resign', expectedRevision: 1, type: 'resign' })
    assert.equal(terminal.match.revision, 2)
    assert.equal(terminal.match.game.moves.length, 1)
    const oldRetry = await call('Bearer white', command)
    assert.equal(oldRetry.match.revision, 2)
    assert.equal(oldRetry.acceptedRevision, 1)
    assert.equal(oldRetry.match.game.result.reason, 'resignation')
  } finally {
    await db.close()
  }
})

test('atomic SQL compare-and-swap rejects a previously validated competing candidate', async () => {
  const { db, match, repository } = await fixture()
  try {
    const command = { requestId: 'race-a', expectedRevision: 0, type: 'move', uci: 'e2e4' }
    const { applyMove } = await import('../supabase/functions/shadow-chess/rules.mjs')
    const a = { match, userId: white, command, nextGame: applyMove(match.game, 'e2e4'), nextDrawOffer: null }
    const b = {
      match,
      userId: white,
      command: { ...command, requestId: 'race-b', uci: 'd2d4' },
      nextGame: applyMove(match.game, 'd2d4'),
      nextDrawOffer: null,
    }
    assert.equal((await repository.commit(a)).match.revision, 1)
    await assert.rejects(repository.commit(b), /stale_revision/)
    assert.equal(
      (await db.query('select count(*)::int as n from private.shadow_chess_requests')).rows[0].n,
      1,
    )
    await assert.rejects(
      repository.commit({ ...a, userId: other, command: { ...command, requestId: 'outsider' } }),
      /not_a_participant/,
    )
    await db.exec('reset role')
    await db.query('insert into private.account_deletion_jobs values($1)', [white])
    await db.exec('set role service_role')
    await assert.rejects(repository.commit(a), /inactive_member/)
  } finally {
    await db.close()
  }
})

test('verified create/invite/redeem separates seats, blocks self-join and makes redemption idempotent', async () => {
  const { db, pairing, authority } = await fixture()
  try {
    await assert.rejects(
      pairing.create({ requestId: crypto.randomUUID(), authorization: 'invalid', actorId: white }),
      /unauthorized/,
    )
    const m = await pairing.create({
      requestId: crypto.randomUUID(),
      authorization: 'Bearer white',
      actorId: black,
      blackUserId: other,
      initialFen: 'invalid',
    })
    assert.equal(m.white_user_id, white)
    assert.equal(m.black_user_id, null)
    assert.equal(m.revision, 0)
    await assert.rejects(
      authority({
        authorization: 'Bearer white',
        matchId: m.id,
        input: { requestId: 'waiting', expectedRevision: 0, type: 'move', uci: 'e2e4' },
      }),
      /match_waiting/,
    )
    await assert.rejects(pairing.get({ authorization: 'Bearer other', id: m.id }), /match_unavailable/)
    await assert.rejects(pairing.invite({ authorization: 'Bearer other', id: m.id }), /match_unavailable/)
    const invite = await pairing.invite({ authorization: 'Bearer white', id: m.id })
    assert.match(invite.inviteToken, /^[A-Za-z0-9_-]{43}$/)
    const rows = (await db.query('select * from private.shadow_chess_invites where match_id=$1', [m.id])).rows
    assert.equal(JSON.stringify(rows).includes(invite.inviteToken), false)
    await assert.rejects(
      pairing.redeem({ authorization: 'Bearer white', inviteToken: invite.inviteToken }),
      /self_join/,
    )
    const joined = await pairing.redeem({
      authorization: 'Bearer black',
      inviteToken: invite.inviteToken,
      actorId: other,
    })
    assert.equal(joined.match.black_user_id, black)
    assert.equal(joined.match.revision, 1)
    assert.equal(joined.replayed, false)
    const retry = await pairing.redeem({ authorization: 'Bearer black', inviteToken: invite.inviteToken })
    assert.equal(retry.replayed, true)
    assert.equal(retry.match.revision, 1)
    await assert.rejects(
      pairing.redeem({ authorization: 'Bearer other', inviteToken: invite.inviteToken }),
      /invite_unavailable/,
    )
    await assert.rejects(pairing.invite({ authorization: 'Bearer white', id: m.id }), /match_not_waiting/)
    const played = await authority({
      authorization: 'Bearer white',
      matchId: m.id,
      input: { requestId: 'after-join', expectedRevision: 1, type: 'move', uci: 'e2e4' },
    })
    assert.equal(played.match.revision, 2)
    assert.deepEqual(played.match.game.moves, ['e2e4'])
    assert.equal(
      (await pairing.redeem({ authorization: 'Bearer black', inviteToken: invite.inviteToken })).match
        .revision,
      2,
    )
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${black}'`)
    assert.equal(
      (await db.query('select count(*)::int n from public.shadow_chess_matches where id=$1', [m.id])).rows[0]
        .n,
      1,
    )
    await assert.rejects(
      db.query('select public.redeem_shadow_chess_for_service($1,$2)', [black, 'a'.repeat(64)]),
      /permission denied/,
    )
    await assert.rejects(db.query('select * from private.shadow_chess_invites'), /permission denied/)
  } finally {
    await db.close()
  }
})

test('reciprocal blocks prevent joining and later read/actions, without exposing block-list rows', async () => {
  const { db, pairing, authority } = await fixture()
  try {
    const m = await pairing.create({ requestId: crypto.randomUUID(), authorization: 'Bearer white' })
    const invite = await pairing.invite({ authorization: 'Bearer white', id: m.id })
    for (const [blocker, blocked] of [[white, black], [black, white]]) {
      await db.exec('reset role')
      await db.query('insert into public.user_blocks values($1,$2)', [blocker, blocked])
      await db.exec('set role service_role')
      await assert.rejects(
        pairing.redeem({ authorization: 'Bearer black', inviteToken: invite.inviteToken }),
        /invite_unavailable/,
      )
      assert.equal(
        (await db.query('select redeemed_by from private.shadow_chess_invites where match_id=$1', [m.id]))
          .rows[0].redeemed_by,
        null,
      )
      await db.exec('reset role')
      await db.exec('delete from public.user_blocks')
      await db.exec('set role service_role')
    }
    await pairing.redeem({ authorization: 'Bearer black', inviteToken: invite.inviteToken })
    await db.exec('reset role')
    await db.query('insert into public.user_blocks values($1,$2)', [black, white])
    await db.exec('set role service_role')
    await assert.rejects(pairing.get({ authorization: 'Bearer white', id: m.id }), /match_unavailable/)
    await assert.rejects(
      authority({
        authorization: 'Bearer white',
        matchId: m.id,
        input: { requestId: 'blocked', expectedRevision: 1, type: 'move', uci: 'e2e4' },
      }),
      /not_a_participant|match_unavailable/,
    )
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${white}'`)
    assert.equal(
      (await db.query('select count(*)::int n from public.shadow_chess_matches where id=$1', [m.id])).rows[0]
        .n,
      0,
    )
    await db.exec(`set request.jwt.claim.sub='${black}'`)
    assert.equal(
      (await db.query('select count(*)::int n from public.shadow_chess_matches where id=$1', [m.id])).rows[0]
        .n,
      0,
    )
  } finally {
    await db.close()
  }
})

test('revoked membership, replaced/expired invites, and competing redemption cannot replace a seat', async () => {
  const { db, pairing } = await fixture()
  try {
    const m = await pairing.create({ requestId: crypto.randomUUID(), authorization: 'Bearer white' })
    const old = await pairing.invite({ authorization: 'Bearer white', id: m.id })
    const invite = await pairing.invite({ authorization: 'Bearer white', id: m.id })
    await assert.rejects(
      pairing.redeem({ authorization: 'Bearer black', inviteToken: old.inviteToken }),
      /invite_unavailable/,
    )
    await db.exec('reset role')
    await db.query('insert into private.account_deletion_jobs values($1)', [black])
    await db.exec('set role service_role')
    await assert.rejects(
      pairing.redeem({ authorization: 'Bearer black', inviteToken: invite.inviteToken }),
      /inactive_member/,
    )
    await assert.rejects(
      pairing.create({ requestId: crypto.randomUUID(), authorization: 'Bearer black' }),
      /inactive_member/,
    )
    await db.exec('reset role')
    await db.exec('delete from private.account_deletion_jobs')
    await db.query('insert into private.account_deletion_jobs values($1)', [white])
    await db.exec('set role service_role')
    await assert.rejects(
      pairing.redeem({ authorization: 'Bearer black', inviteToken: invite.inviteToken }),
      /inactive_member/,
    )
    await assert.rejects(pairing.invite({ authorization: 'Bearer white', id: m.id }), /inactive_member/)
    await db.exec('reset role')
    await db.exec('delete from private.account_deletion_jobs')
    await db.exec('set role service_role')
    await db.query(
      "update private.shadow_chess_invites set expires_at=now()-interval '1 second' where match_id=$1",
      [m.id],
    )
    await assert.rejects(
      pairing.redeem({ authorization: 'Bearer black', inviteToken: invite.inviteToken }),
      /invite_unavailable/,
    )
    const fresh = await pairing.invite({ authorization: 'Bearer white', id: m.id })
    const raced = await Promise.allSettled([
      pairing.redeem({ authorization: 'Bearer black', inviteToken: fresh.inviteToken }),
      pairing.redeem({ authorization: 'Bearer other', inviteToken: fresh.inviteToken }),
    ])
    assert.equal(raced.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal(raced.filter((x) => x.status === 'rejected').length, 1)
    const state = await pairing.get({ authorization: 'Bearer white', id: m.id })
    assert.equal(state.revision, 1)
    assert.ok([black, other].includes(state.black_user_id))
  } finally {
    await db.close()
  }
})

test('Edge validates Auth, CORS and budget before calling service-only RPCs', async () => {
  const { db } = await fixture()
  try {
    const ids = { white, black, other }
    const host = 'https://chess-fixture.example',
      origin = 'https://shadochat.online',
      url = host + '/functions/v1/shadow-chess/'
    let allowed = true
    const calls = []
    // Only the HTTP boundary is mocked. Exercise the shipped SQL and signed-in
    // handler together, including PostgREST argument names for every operation.
    const handler = createEdgeHandler({
      supabaseUrl: host,
      anonKey: 'fixture-public',
      serviceKey: 'fixture-server',
      fetchImpl: async (url, options) => {
        const target = new URL(url)
        assert.equal(target.origin, host)
        assert.equal(options.redirect, 'error')
        if (target.pathname === '/auth/v1/user') {
          assert.equal(options.headers.apikey, 'fixture-public')
          const id = ids[options.headers.authorization.slice(7)]
          return id ? Response.json({ id }) : Response.json({}, { status: 401 })
        }
        assert.equal(options.headers.authorization, 'Bearer fixture-server')
        assert.equal(options.headers.apikey, 'fixture-server')
        const route = target.pathname.split('/').at(-1)
        assert.match(route, /^[a-z_]+$/)
        const args = JSON.parse(options.body)
        calls.push([route, args])
        if (route === 'consume_edge_request_bucket') {
          return Response.json({ allowed, retry_after_seconds: 22 })
        }
        const params = Object.keys(args).map((key, i) => {
          assert.match(key, /^[a-z_]+$/)
          return key + ' => $' + (i + 1)
        })
        try {
          const row = await db.query(
            'select public.' + route + '(' + params.join(',') + ') as result',
            Object.values(args),
          )
          return Response.json(row.rows[0].result)
        } catch (error) {
          return Response.json({ message: error.message }, { status: 400 })
        }
      },
    })
    const invoke = (op, body, user = 'white', from = origin) =>
      handler(
        new Request(url + op, {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + user,
            origin: from,
            'content-type': 'application/json',
            apikey: 'fixture-public',
          },
          body: JSON.stringify(body),
        }),
      )
    const preflight = await handler(new Request(url + 'create', { method: 'OPTIONS', headers: { origin } }))
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
    assert.match(preflight.headers.get('access-control-allow-headers'), /apikey/)
    assert.equal((await invoke('read', {}, 'white', 'https://other.example')).status, 403)
    assert.equal((await invoke('read', {}, 'invalid-user')).status, 401)
    assert.equal((await invoke('read', { padding: 'large'.repeat(1800) })).status, 413)
    allowed = false
    const denied = await invoke('create', { requestId: 'denied' })
    assert.equal(denied.status, 429)
    assert.equal(denied.headers.get('retry-after'), '22')
    assert.deepEqual(calls.map(([op]) => op), ['is_active_member_for_service', 'consume_edge_request_bucket'])
    allowed = true
    const create = await invoke('create', { requestId: 'request-1', actorId: black, initialFen: 'invalid' })
    assert.equal(create.status, 200)
    const state = await create.json(), matchId = state.id
    assert.deepEqual(state.connection, { kind: 'authenticated', id: matchId, color: 'w', userId: white })
    assert.equal(state.pairing, 'waiting')
    const invite = await (await invoke('invite', { matchId })).json()
    const join = await (await invoke('redeem', invite, 'black')).json()
    assert.equal(join.pairing, 'paired')
    assert.equal(join.connection.userId, black)
    assert.equal(JSON.stringify(calls).includes(invite.inviteToken), false)
    assert.equal((await invoke('read', { matchId }, 'other')).status, 403)
    const input = { requestId: 'move-1', type: 'move', expectedRevision: 1, uci: 'e2e4', actorId: black }
    const move = await invoke('command', { matchId, input })
    assert.equal(move.status, 200)
    assert.equal((await move.json()).acceptedRevision, 2)
    assert.equal((await (await invoke('command', { matchId, input })).json()).replayed, true)
    const read = await (await invoke('read', { matchId }, 'black')).json()
    assert.equal(read.game.history[0], 'e4')
    assert.equal(read.revision, 2)
    await db.exec('reset role')
    await db.query('insert into private.account_deletion_jobs values($1)', [black])
    await db.exec('set role service_role')
    assert.equal((await invoke('read', { matchId })).status, 403)
    assert.equal((await invoke('read', { matchId }, 'black')).status, 403)
  } finally {
    await db.close()
  }
})

test('deleting either profile removes linked chess data without leaving a reusable invitation', async () => {
  const { db, pairing } = await fixture()
  try {
    const game = await pairing.create({ authorization: 'Bearer white', requestId: 'first' })
    const invitation = await pairing.invite({ authorization: 'Bearer white', id: game.id })
    await pairing.redeem({ authorization: 'Bearer black', inviteToken: invitation.inviteToken })
    await db.exec('reset role')
    await db.query('delete from public.users where id=$1', [black])
    assert.equal((await db.query('select count(*)::int n from public.shadow_chess_matches')).rows[0].n, 0)
    assert.equal((await db.query('select count(*)::int n from private.shadow_chess_invites')).rows[0].n, 0)
    await db.exec('set role service_role')
    await assert.rejects(
      pairing.create({ authorization: 'Bearer white', requestId: 'first' }),
      /creation_expired/,
    )
  } finally {
    await db.close()
  }
})

test('no rules or license drift between the app lockfile and the self-contained Edge worker', () => {
  const src = (file) =>
    readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim()
  const edge = 'supabase/functions/shadow-chess/'
  const rules = src('src/features/games/shadow-chess/rules.mjs')
  assert.equal(src(edge + 'rules.mjs'), rules.replace("from 'chess.js'", "from './chess-1.4.0.mjs'"))
  assert.equal(src(edge + 'chess-1.4.0.mjs'), src('node_modules/chess.js/dist/esm/chess.js'))
  assert.equal(src(edge + 'chess-LICENSE.txt'), src('node_modules/chess.js/LICENSE'))
  assert.equal(JSON.parse(src('node_modules/chess.js/package.json')).version, '1.4.0')
})

test('authenticated creation retries are actor-scoped and preserve one match, even after a lost response', async () => {
  const { db, pairing } = await fixture()
  try {
    const intent = { authorization: 'Bearer white', requestId: 'durable-create-1' }
    await pairing.create(intent) // Accepted response intentionally discarded.
    const recovered = await pairing.create(intent),
      parallel = await Promise.all([pairing.create(intent), pairing.create(intent)])
    assert.ok(parallel.every((m) => m.id === recovered.id))
    assert.equal((await db.query('select count(*)::int n from private.shadow_chess_creations')).rows[0].n, 1)
    const otherActor = await pairing.create({ ...intent, authorization: 'Bearer black' })
    assert.notEqual(otherActor.id, recovered.id)
    await assert.rejects(
      db.query('select public.create_shadow_chess_for_service($1,$2,$3)', [white, intent.requestId, {
        ...createGame(),
        initialFen: 'changed',
      }]),
      /idempotency_conflict/,
    )
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${white}'`)
    await assert.rejects(db.query('select * from private.shadow_chess_creations'), /permission denied/)
    await assert.rejects(
      db.query('select public.cleanup_shadow_chess_waiting_for_service(100)'),
      /permission denied/,
    )
  } finally {
    await db.close()
  }
})

test('waiting quota and bounded cleanup preserve paired games and retain retry tombstones', async () => {
  const { db, pairing, match } = await fixture()
  try {
    const waiting = []
    for (let i = 0; i < 5; i++) {
      waiting.push(await pairing.create({ authorization: 'Bearer white', requestId: `quota-${i}` }))
    }
    await assert.rejects(
      pairing.create({ authorization: 'Bearer white', requestId: 'over-quota' }),
      /waiting_match_quota/,
    )
    assert.equal(
      (await pairing.create({ authorization: 'Bearer white', requestId: 'quota-0' })).id,
      waiting[0].id,
    )
    const invitation = await pairing.invite({ authorization: 'Bearer white', id: waiting[0].id })
    await db.query(
      "update public.shadow_chess_matches set created_at=now()-interval '25 hours' where id=any($1::uuid[])",
      [[waiting[0].id, waiting[1].id, match.id]],
    )
    await assert.rejects(
      pairing.redeem({ authorization: 'Bearer black', inviteToken: invitation.inviteToken }),
      /invite_unavailable/,
    )
    await assert.rejects(
      pairing.invite({ authorization: 'Bearer white', id: waiting[0].id }),
      /creation_expired/,
    )
    await assert.rejects(
      pairing.create({ authorization: 'Bearer white', requestId: 'quota-0' }),
      /creation_expired/,
    )
    const first =
      (await db.query('select public.cleanup_shadow_chess_waiting_for_service(1) result')).rows[0].result
    assert.equal(first.waitingMatches, 1)
    const second =
      (await db.query('select public.cleanup_shadow_chess_waiting_for_service(100) result')).rows[0].result
    assert.equal(second.waitingMatches, 1)
    assert.equal(
      (await db.query('select count(*)::int n from public.shadow_chess_matches where id=$1', [match.id]))
        .rows[0].n,
      1,
    )
    await assert.rejects(
      pairing.create({ authorization: 'Bearer white', requestId: 'quota-0' }),
      /creation_expired/,
    )
    assert.equal(
      (await db.query('select count(*)::int n from private.shadow_chess_creations where match_id is null'))
        .rows[0].n,
      2,
    )
    await pairing.create({ authorization: 'Bearer white', requestId: 'after-cleanup' })
    await assert.rejects(
      db.query('select public.cleanup_shadow_chess_waiting_for_service(501)'),
      /invalid_cleanup_limit/,
    )
    for (let i = 0; i < 20; i++) {
      await db.query(
        'insert into private.shadow_chess_creations(actor_id,request_id,initial_game) values($1,$2,$3)',
        [black, `daily-${i}`, createGame()],
      )
    }
    await assert.rejects(
      pairing.create({ authorization: 'Bearer black', requestId: 'daily-over' }),
      /creation_daily_quota/,
    )
  } finally {
    await db.close()
  }
})
