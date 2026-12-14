import { createAuthority, createPairing } from './authority.mjs'
import { inspectGame } from './rules.mjs'

const operations = new Set(['create', 'invite', 'redeem', 'read', 'command'])
const web = new Set([
  'https://shadochat.online',
  'https://www.shadochat.online',
  'https://shadowchat-1-0.netlify.app',
])
const loopback = (url) =>
  url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)

function allowed(origin, dev) {
  if (web.has(origin)) return true
  try {
    const url = new URL(origin)
    return dev && origin === url.origin && loopback(url)
  } catch {
    return false
  }
}

async function parseBody(req) {
  const bytes = [], reader = req.body?.getReader()
  let length = 0
  if (!reader) throw new Error('invalid_json')
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 8192) {
        await reader.cancel()
        throw new Error('body_too_large')
      }
      bytes.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  let body
  try {
    body = JSON.parse(await new Blob(bytes).text())
  } catch {
    throw new Error('invalid_json')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_json')
  return body
}

// Authentication and RPCs use different keys. No client-supplied headers or
// URLs are forwarded to the privileged client, including after redirects.
export function createEdgeHandler({ supabaseUrl, anonKey, serviceKey, fetchImpl = fetch }) {
  const target = new URL(supabaseUrl)
  const dev = loopback(target)
  if (
    target.username || target.password || target.search || target.hash || target.pathname !== '/' ||
    !(target.protocol === 'https:' || dev ||
      target.protocol === 'http:' && ['kong', 'supabase_kong_chat2-0'].includes(target.hostname))
  ) throw Error('Invalid server API origin')
  if (!anonKey || !serviceKey || anonKey === serviceKey) throw Error('Separate server credentials required')

  const rpc = async (name, payload) => {
    const result = await fetchImpl(target.origin + '/rest/v1/rpc/' + name, {
      method: 'POST',
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + serviceKey,
        apikey: serviceKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(9000),
    })
    const data = await result.json()
    if (!result.ok) throw Error(data?.message || 'database_error')
    return data
  }
  const authorityRepository = {
    getMatch: (matchId, userId) =>
      rpc('get_shadow_chess_match_for_service', { p_match_id: matchId, p_actor_id: userId }),
    getRequest: (matchId, requestId, userId) =>
      rpc('get_shadow_chess_request_for_service', {
        p_match_id: matchId,
        p_request_id: requestId,
        p_actor_id: userId,
      }),
    commit: ({ match, userId, command, nextGame, nextDrawOffer }) =>
      rpc('commit_shadow_chess_authority', {
        p_match_id: match.id,
        p_actor_id: userId,
        p_request_id: command.requestId,
        p_expected_revision: command.expectedRevision,
        p_request: command,
        p_expected_game: match.game,
        p_next_game: nextGame,
        p_next_draw_offer: nextDrawOffer,
      }),
  }
  const pairingRepository = {
    create: ({ userId, requestId, initialGame }) =>
      rpc('create_shadow_chess_for_service', {
        p_actor_id: userId,
        p_request_id: requestId,
        p_initial_game: initialGame,
      }),
    invite: ({ matchId, userId, tokenDigest }) =>
      rpc('invite_shadow_chess_for_service', {
        p_match_id: matchId,
        p_actor_id: userId,
        p_token_digest: tokenDigest,
      }),
    redeem: ({ userId, tokenDigest }) =>
      rpc('redeem_shadow_chess_for_service', { p_actor_id: userId, p_token_digest: tokenDigest }),
    get: ({ matchId, userId }) => authorityRepository.getMatch(matchId, userId),
  }

  return async (req) => {
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', 'vary': 'Origin' }
    const respond = (status, data) => new Response(JSON.stringify(data), { status, headers })
    const origin = req.headers.get('origin')
    if (origin && !allowed(origin, dev)) return respond(403, { error: 'origin_rejected' })
    if (origin) headers['access-control-allow-origin'] = origin
    if (req.method === 'OPTIONS') {
      headers['access-control-allow-methods'] = 'POST, OPTIONS'
      headers['access-control-allow-headers'] = 'authorization, content-type, apikey, x-client-info'
      return new Response(null, { status: 204, headers })
    }
    if (req.method !== 'POST') return respond(405, { error: 'method_not_allowed' })
    const op = new URL(req.url).pathname.split('/').at(-1)
    if (!operations.has(op)) return respond(404, { error: 'not_found' })
    if (req.headers.get('content-type')?.split(';')[0]?.trim()?.toLowerCase() !== 'application/json') {
      return respond(415, { error: 'expected_json' })
    }
    const authorization = req.headers.get('authorization')
    if (!/^Bearer \S+$/.test(authorization || '')) return respond(401, { error: 'unauthorized' })

    try {
      const body = await parseBody(req)
      const verified = await fetchImpl(target.origin + '/auth/v1/user', {
        redirect: 'error',
        headers: { authorization, apikey: anonKey },
        signal: AbortSignal.timeout(9000),
      })
      if (!verified.ok) {
        return verified.status >= 500
          ? respond(503, { error: 'auth_unavailable' })
          : respond(401, { error: 'unauthorized' })
      }
      const { id } = await verified.json()
      if (typeof id !== 'string' || !id) throw Error('unauthorized')
      if (await rpc('is_active_member_for_service', { target_user_id: id }) !== true) {
        throw Error('inactive_member')
      }
      // Separate read and write buckets so an extra game tab cannot
      // exhaust the player's move budget. The SQL layer also bounds creation.
      const budget = await rpc('consume_edge_request_bucket', {
        target_subject_id: id,
        request_scope: 'shadow-chess:' + op,
        window_seconds: 60,
        request_limit: op === 'read' ? 120 : op === 'command' ? 60 : 20,
        request_cost: 1,
      })
      if (budget?.allowed !== true) {
        headers['retry-after'] = String(Math.max(1, Math.ceil(Number(budget?.retry_after_seconds) || 1)))
        return respond(429, { error: 'rate_limit' })
      }
      // Keep the verified identity scoped to this request only.
      const authenticate = async () => ({ id })
      const pairing = createPairing({ authenticate, repository: pairingRepository })
      const authority = createAuthority({ authenticate, repository: authorityRepository })
      const snapshot = (match) => {
        const color = match.white_user_id === id ? 'w' : match.black_user_id === id ? 'b' : null
        if (!color) throw Error('not_a_participant')
        return {
          id: match.id,
          revision: match.revision,
          ply: match.game.moves.length,
          pairing: match.black_user_id ? 'paired' : 'waiting',
          drawOffer: match.draw_offer
            ? { ...match.draw_offer, revision: match.draw_offer.revision ?? match.revision }
            : null,
          game: inspectGame(match.game),
          connection: { kind: 'authenticated', id: match.id, color, userId: id },
        }
      }
      switch (op) {
        case 'create':
          return respond(200, snapshot(await pairing.create({ authorization, requestId: body.requestId })))
        case 'invite':
          return respond(200, await pairing.invite({ authorization, id: body.matchId }))
        case 'redeem': {
          const value = await pairing.redeem({ authorization, inviteToken: body.inviteToken })
          return respond(200, { ...snapshot(value.match), replayed: value.replayed })
        }
        case 'read':
          return respond(200, snapshot(await pairing.get({ authorization, id: body.matchId })))
        case 'command': {
          const value = await authority({ authorization, matchId: body.matchId, input: body.input })
          return respond(200, {
            ...snapshot(value.match),
            replayed: value.replayed,
            acceptedRevision: value.acceptedRevision,
          })
        }
        default:
          return respond(404, { error: 'not_found' })
      }
    } catch (error) {
      const message = String(error?.message || '')
      if (/unauthorized/.test(message)) return respond(401, { error: 'unauthorized' })
      if (/inactive_member|not_a_participant|match_unavailable|match_not_found/.test(message)) {
        return respond(403, { error: 'match_unavailable' })
      }
      if (/quota/.test(message)) return respond(429, { error: 'creation_limit' })
      if (message === 'body_too_large') return respond(413, { error: 'body_too_large' })
      if (message === 'invalid_json') return respond(400, { error: 'invalid_json' })
      if (
        /stale_revision|idempotency_conflict|creation_expired|invite_unavailable|self_join|match_waiting|match_not_waiting/
          .test(message)
      ) return respond(409, { error: 'request_conflict' })
      if (/invalid|Invalid|Cannot|Not your turn|finished|claim|offer/.test(message)) {
        return respond(422, { error: 'action_rejected' })
      }
      return respond(500, { error: 'request_failed' })
    }
  }
}
