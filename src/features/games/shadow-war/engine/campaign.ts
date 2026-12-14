import { CROSSING_RECRUITS, SHADOW_WAR_HAND_SIZE, createCardInstance } from './cards'
import { createInitialDeck, drawCards, removeCardsFromHand, shuffleDeck } from './deck'
import type { Nation } from './armies'
import {
  formationPreview,
  getPlacementFromHand,
  resolveRound,
  acceptsValor,
  SHADOW_WAR_LANES as lanes,
} from './resolver'
import type {
  ShadowWarLane as Lane,
  ShadowWarCard as Card,
  ShadowWarPlayerState as Army,
  ShadowWarPlacement as Formation,
  ShadowWarPlacementInput as Order,
  ShadowWarRoundHistoryEntry as Report,
} from './types'

export type Difficulty = 'Squire' | 'Knight' | 'Marshal'
export interface Campaign {
  id: string
  difficulty: Difficulty
  side: Nation
  spent: { you: boolean; rival: boolean }
  target: 3 | 5
  round: number
  you: Army
  rival: Army
  enemyOrder: Order
  order?: Order
  pending?: Report
  last?: Report
  blue: number
  red: number
}
export function armyDeck(owner: string) {
  return [
    ...createInitialDeck(owner),
    ...CROSSING_RECRUITS.map((c, i) => createCardInstance(c.cardId, 1, owner, i + 21)),
  ]
}
function deal(owner: string, seed: string) {
  return drawCards({
    userId: owner,
    deck: shuffleDeck(armyDeck(owner), seed + owner),
    hand: [],
    discard: [],
    scoutBonusDraws: 0,
  })
}
function asOrder(p: Formation): Order {
  return { left: p.left.instanceId, center: p.center.instanceId, right: p.right.instanceId }
}
function options(hand: Card[]) {
  const list: Formation[] = []
  for (const left of hand)
    for (const center of hand)
      for (const right of hand) {
        if (left !== center && center !== right && right !== left) list.push({ left, center, right })
      }
  return list
}
function readiness(plan: Formation) {
  const ranks = Object.values(formationPreview(plan)).sort((a, b) => b - a)
  return ranks[0] * 0.65 + ranks[1] + ranks[2] * 0.14
}
export function suggestOrder(hand: Card[]) {
  return asOrder(options(hand).sort((a, b) => readiness(b) - readiness(a))[0])
}
function reserves(hand: Card[], plan: Order) {
  const spent = new Set(Object.values(plan))
  return hand.filter((c) => !spent.has(c.instanceId)).sort((a, b) => b.rank - a.rank)
}
// Deliberately no human hand, seed, or order in the opponent's inputs. The
// Marshal tests candidate plays against plausible deals from a separate pack.
export function opponentOrder(hand: Card[], difficulty: Difficulty, dice = Math.random): Order {
  const choices = options(hand)
  if (difficulty === 'Squire') return asOrder(choices[Math.floor(dice() * choices.length)])
  const trials =
    difficulty === 'Marshal'
      ? Array.from({ length: 12 }, () => {
          const sample = shuffleDeck(armyDeck('trial'), String(dice())).slice(0, 5)
          const [left, center, right] = sample.sort((a, b) => b.rank - a.rank)
          const trial = options([left, center, right])
          return trial[Math.floor(dice() * trial.length)]
        })
      : []
  let best = -Infinity,
    choice = choices[0]
  for (const plan of choices) {
    const spare = reserves(hand, asOrder(plan))[0].rank
    let score = readiness(plan) + spare * 0.18 + dice() * (trials.length ? 1.2 : 3.5)
    for (const other of trials) {
      const result = resolveRound({ playerOnePlacement: plan, playerTwoPlacement: other })
      score += result.roundWinner === 'player_one' ? 2.75 : result.needsSuddenWar ? spare * 0.23 : 0
      score += result.postRound.playerOneScoutBonus * 0.13
    }
    if (score > best) {
      best = score
      choice = plan
    }
  }
  return asOrder(choice)
}

export function startCampaign(
  id: string,
  difficulty: Difficulty = 'Knight',
  target: 3 | 5 = 3,
  side: Nation = 'scotland'
): Campaign {
  const rival = deal('raven', id)
  return {
    id,
    difficulty,
    side,
    spent: { you: false, rival: false },
    target,
    round: 1,
    you: deal('dawn', id),
    rival,
    enemyOrder: opponentOrder(rival.hand, difficulty),
    blue: 0,
    red: 0,
  }
}
export const finished = (game: Campaign) => Math.max(game.blue, game.red) >= game.target

// As on the server, draw before returning this turn's spent cards to discard.
export function replenish(army: Army, order: Order, spare: Card | undefined, bonus: number, seed: string) {
  const spent = Object.values(order)
  if (spare) spent.push(spare.instanceId)
  const remaining = removeCardsFromHand({ ...army, discard: [] }, spent)
  const next = drawCards({ ...remaining, discard: army.discard }, SHADOW_WAR_HAND_SIZE + bonus, seed)
  return { ...next, discard: [...next.discard, ...remaining.discard] }
}
// Both players earn a single charge, even if round one was drawn.
export const hasValor = (game: Campaign, who: 'you' | 'rival') =>
  game.round >= 2 && !game.spent[who] && !game.pending && !finished(game)
function rivalValor(plan: Formation): Lane | undefined {
  const strength = formationPreview(plan)
  // Strengthen a competitive front. The opponent sees only its own formation.
  return lanes
    .filter((l) => acceptsValor(plan[l]))
    .sort((a, b) => Math.abs(strength[a] - 6) - Math.abs(strength[b] - 6))[0]
}
export function playOrder(game: Campaign, command: Order | string, boost?: Lane): Campaign {
  if (finished(game)) throw new Error('The battle is over.')
  if (Boolean(game.pending) !== (typeof command === 'string')) throw new Error('Order is out of phase.')
  const order = typeof command === 'string' ? game.order! : command
  const playerOnePlacement = getPlacementFromHand(game.you.hand, order)
  const playerTwoPlacement = getPlacementFromHand(game.rival.hand, game.enemyOrder)
  const mine = reserves(game.you.hand, order).find((c) => c.instanceId === command)
  const theirs = reserves(game.rival.hand, game.enemyOrder)
  const enemy = mine ? theirs[game.difficulty === 'Squire' ? theirs.length - 1 : 0] : undefined
  if (typeof command === 'string' && !mine) throw new Error('Pick an unused reserve.')
  if (boost !== undefined && !hasValor(game, 'you')) throw new Error('Valor is unavailable.')
  // Preserve the sealed choice while awaiting a reserve, including on resume.
  const valor = game.pending
    ? game.pending.valor
    : {
        player_one: boost,
        player_two: hasValor(game, 'rival') ? rivalValor(playerTwoPlacement) : undefined,
      }
  const spent = { you: game.spent.you || !!valor?.player_one, rival: game.spent.rival || !!valor?.player_two }
  const resolution = resolveRound({
    playerOnePlacement,
    playerTwoPlacement,
    valor,
    suddenWar: mine ? { playerOneCard: mine, playerTwoCard: enemy } : undefined,
  })
  const report = { ...resolution, roundNumber: game.round, resolvedAt: new Date().toISOString() }
  if (resolution.needsSuddenWar) return { ...game, spent, order, pending: report }
  const seed = game.id + '-' + game.round
  const you = replenish(game.you, order, mine, resolution.postRound.playerOneScoutBonus, seed + '-dawn')
  const rival = replenish(
    game.rival,
    game.enemyOrder,
    enemy,
    resolution.postRound.playerTwoScoutBonus,
    seed + '-raven'
  )
  const next = {
    ...game,
    spent,
    you,
    rival,
    order: undefined,
    pending: undefined,
    last: report,
    round: game.round + 1,
    blue: game.blue + Number(report.roundWinner === 'player_one'),
    red: game.red + Number(report.roundWinner === 'player_two'),
  }
  return finished(next) ? next : { ...next, enemyOrder: opponentOrder(rival.hand, game.difficulty) }
}

export function loadCampaign(json: string | null): Campaign | null {
  if (!json) return null
  try {
    const g: Campaign = JSON.parse(json)
    if (
      !['scotland', 'england'].includes(g.side) ||
      typeof g.spent?.you !== 'boolean' ||
      typeof g.spent.rival !== 'boolean'
    )
      return null
    if (
      ![3, 5].includes(g.target) ||
      !['Squire', 'Knight', 'Marshal'].includes(g.difficulty) ||
      finished(g) ||
      !g.id ||
      !Number.isInteger(g.round) ||
      g.round < 1 ||
      Boolean(g.order) !== Boolean(g.pending)
    )
      return null
    if (![g.blue, g.red].every((n) => Number.isInteger(n) && n >= 0) || g.blue + g.red >= g.round) return null
    for (const side of [g.you, g.rival]) {
      const ids = new Map(armyDeck(side.userId).map((c) => [c.instanceId, c]))
      if (side.hand.length < 5 || side.hand.length > 7) return null
      for (const c of [...side.hand, ...side.deck, ...side.discard]) {
        const unit = ids.get(c.instanceId)
        if (!unit || unit.cardId !== c.cardId || unit.rank !== c.rank || unit.abilityKey !== c.abilityKey)
          return null
        ids.delete(c.instanceId)
      }
      if (ids.size) return null
    }
    const rival = getPlacementFromHand(g.rival.hand, g.enemyOrder)
    if (g.order && g.pending) {
      const valor = g.pending.valor
      if (
        g.pending.roundNumber !== g.round ||
        (valor?.player_one && !g.spent.you) ||
        (valor?.player_two && !g.spent.rival)
      )
        return null
      const plan = resolveRound({
        playerOnePlacement: getPlacementFromHand(g.you.hand, g.order),
        playerTwoPlacement: rival,
        valor,
      })
      if (!plan.needsSuddenWar) return null
      g.pending = { ...g.pending, ...plan }
    }
    return g
  } catch {
    return null
  }
}
