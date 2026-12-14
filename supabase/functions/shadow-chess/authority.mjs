import { agreeDraw, applyMove, claimDraw, createGame, inspectGame, resign } from './rules.mjs'

function requireValue(ok, message) {
  if (!ok) throw new Error(message)
}
const canonical = (value) =>
  JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))))
export function normalizeRequest(input) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input), 'invalid_request')
  requireValue(
    typeof input.requestId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(input.requestId),
    'invalid_request_id',
  )
  requireValue(
    Number.isSafeInteger(input.expectedRevision) && input.expectedRevision >= 0,
    'invalid_revision',
  )
  const result = { requestId: input.requestId, expectedRevision: input.expectedRevision, type: input.type }
  if (input.type === 'move') {
    requireValue(
      typeof input.uci === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(input.uci),
      'invalid_move',
    )
    result.uci = input.uci
  } else if (input.type === 'claim-draw') {
    requireValue(['fifty-moves', 'threefold-repetition'].includes(input.reason), 'invalid_reason')
    result.reason = input.reason
    if (input.intendedMove !== undefined) {
      requireValue(
        typeof input.intendedMove === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(input.intendedMove),
        'invalid_intention',
      )
      result.intendedMove = input.intendedMove
    }
  } else {requireValue(
      ['resign', 'offer-draw', 'accept-draw', 'decline-draw'].includes(input.type),
      'invalid_action',
    )}
  return result // Client actor IDs, board state and result fields never enter commit arguments.
}

/** Trusted server only. authenticate MUST verify token with Auth, never decode unverified claims. */
export function createAuthority({ authenticate, repository }) {
  return async ({ authorization, matchId, input }) => {
    const user = await authenticate(authorization)
    requireValue(user?.id, 'unauthorized')
    requireValue(typeof matchId === 'string' && uuid.test(matchId), 'invalid_match_id')
    const command = normalizeRequest(input)
    const match = await repository.getMatch(matchId, user.id)
    requireValue(match, 'match_not_found')
    const color = match.white_user_id === user.id ? 'w' : match.black_user_id === user.id ? 'b' : null
    requireValue(color, 'not_a_participant')
    requireValue(match.black_user_id, 'match_waiting')
    // Replay must be checked before revalidating a completed game or old revision.
    const prior = await repository.getRequest(matchId, command.requestId, user.id)
    if (prior) {
      requireValue(
        prior.actor_id === user.id && canonical(prior.request) === canonical(command),
        'idempotency_conflict',
      )
      return repository.commit({
        match,
        userId: user.id,
        command,
        nextGame: match.game,
        nextDrawOffer: match.draw_offer,
      })
    }
    requireValue(match.revision === command.expectedRevision, 'stale_revision')
    const status = inspectGame(match.game)
    requireValue(!status.result, 'game_finished')
    let nextGame = match.game, nextDrawOffer = match.draw_offer
    if (command.type === 'move') {
      nextGame = applyMove(match.game, command.uci, { color, expectedRevision: status.revision })
    } else if (command.type === 'resign') nextGame = resign(match.game, color)
    else if (command.type === 'claim-draw') {
      nextGame = claimDraw(match.game, command.reason, { color, intendedMove: command.intendedMove })
    } else if (command.type === 'offer-draw') {
      requireValue(!match.draw_offer, 'draw_offer_pending')
      nextDrawOffer = { by: color }
    } else {
      requireValue(match.draw_offer && match.draw_offer.by !== color, 'no_opponent_draw_offer')
      if (command.type === 'accept-draw') nextGame = agreeDraw(match.game)
      nextDrawOffer = null
    }
    if (inspectGame(nextGame).result || (command.type === 'move' && nextDrawOffer?.by !== color)) {
      nextDrawOffer = null
    }
    return repository.commit({ match, userId: user.id, command, nextGame, nextDrawOffer })
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digest = async (token) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('')
function token() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+', '-')
    .replaceAll('/', '_').replace(/=+$/, '')
}

/** Server-only entry points; authenticate must use verified Auth and active membership. */
export function createPairing({ authenticate, repository }) {
  const actor = async (authorization) => {
    const user = await authenticate(authorization)
    if (!user?.id) throw new Error('unauthorized')
    return user.id
  }
  const matchId = (value) => {
    if (typeof value !== 'string' || !uuid.test(value)) throw new Error('invalid_match_id')
    return value
  }
  return {
    create: async ({ authorization, requestId }) => {
      const userId = await actor(authorization)
      if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(requestId)) {
        throw new Error('invalid_request_id')
      }
      return repository.create({ userId, requestId, initialGame: createGame() })
    },
    invite: async ({ authorization, id }) => {
      const userId = await actor(authorization), idValue = matchId(id), inviteToken = token()
      const result = await repository.invite({
        matchId: idValue,
        userId,
        tokenDigest: await digest(inviteToken),
      })
      return { ...result, inviteToken } // Return directly over HTTPS; never log or persist plaintext token.
    },
    redeem: async ({ authorization, inviteToken }) => {
      const userId = await actor(authorization)
      if (typeof inviteToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(inviteToken)) {
        throw new Error('invite_unavailable')
      }
      return repository.redeem({ userId, tokenDigest: await digest(inviteToken) })
    },
    get: async ({ authorization, id }) =>
      repository.get({ matchId: matchId(id), userId: await actor(authorization) }),
  }
}
