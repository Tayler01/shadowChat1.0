import { createCardInstance } from '../src/features/games/shadow-war/engine/cards'
import {
  getPlacementFromHand,
  formationPreview,
  resolveRound,
} from '../src/features/games/shadow-war/engine/resolver'
import {
  armyDeck,
  hasValor,
  finished,
  loadCampaign,
  opponentOrder,
  playOrder,
  replenish,
  startCampaign,
  suggestOrder,
} from '../src/features/games/shadow-war/engine/campaign'
const unit = (id: string, n = 1) => createCardInstance(id, 1, 'test', n)
const line = (a: string, b: string, c: string) => ({ left: unit(a), center: unit(b, 2), right: unit(c, 3) })

it('requires reserves at 1–0 and 0–1, even if two lanes held', () => {
  const a = line('knight', 'knight', 'sovereign'),
    b = line('knight', 'knight', 'scout')
  for (const [p, q] of [
    [a, b],
    [b, a],
  ]) {
    const params = { playerOnePlacement: p, playerTwoPlacement: q }
    expect(resolveRound(params)).toMatchObject({ needsSuddenWar: true, roundWinner: null })
    expect(
      resolveRound({
        ...params,
        suddenWar: { playerOneCard: unit('warden'), playerTwoCard: unit('shieldbearer') },
      }).roundWinner
    ).toBe('draw')
  }
})
it('previews guaranteed support while keeping ambush and enemy effects secret', () => {
  const a = line('rider', 'herald', 'falconer')
  expect(formationPreview(a)).toEqual({ left: 10, center: 3, right: 6 })
  expect(formationPreview(line('warden', 'warden', 'rider'))).toEqual({ left: 5, center: 9, right: 8 })
  const result = resolveRound({ playerOnePlacement: a, playerTwoPlacement: line('spy', 'knight', 'sovereign') })
  expect(result.laneResults[2].playerOneStrength).toBe(12)
  expect(result.roundWinner).toBe('player_one')
})
it('refills before recycling this turn, including a double scout bonus', () => {
  const cards = armyDeck('test')
  const state = {
    userId: 'test',
    deck: [],
    hand: cards.slice(0, 5),
    discard: cards.slice(5),
    scoutBonusDraws: 0,
  }
  const next = replenish(
    state,
    { left: cards[0].instanceId, center: cards[1].instanceId, right: cards[2].instanceId },
    cards[3],
    2,
    'deck'
  )
  expect(next.hand).toHaveLength(7)
  expect(next.discard).toEqual(cards.slice(0, 4))
})
it('commits a legal move using only its own hand and completes a recoverable campaign', () => {
  const game = startCampaign('captain', 'Marshal')
  expect(
    getPlacementFromHand(
      game.rival.hand,
      opponentOrder(game.rival.hand, 'Marshal', () => 0.4)
    )
  ).toBeTruthy()
  expect(loadCampaign('{"id":1}')).toBeNull()
  for (let i = 0; i < 14; i++) {
    let g = startCampaign('round' + i, i % 2 ? 'Knight' : 'Squire', i % 2 ? 3 : 5)
    let turns = 0
    while (!finished(g) && turns++ < 40) {
      const state = loadCampaign(JSON.stringify(g))
      expect(state).toBeTruthy()
      const reserved = state!.order
      if (reserved) {
        expect(() => playOrder(g, reserved.center)).toThrow()
        g = playOrder(g, g.you.hand.find((c) => !Object.values(reserved).includes(c.instanceId))!.instanceId)
      } else {
        g = playOrder(g, suggestOrder(g.you.hand))
      }
    }
    expect(finished(g)).toBe(true)
    expect(loadCampaign(JSON.stringify(g))).toBeNull()
  }
})
it('awards exactly one Valor charge per army and preserves both charges through a saved reserve', () => {
  for (const side of ['scotland', 'england'] as const) {
    const game = startCampaign('valor', 'Knight', 3, side)
    for (const state of [game.you, game.rival]) {
      const deck = armyDeck(state.userId)
      state.hand = ['knight', 'sovereign', 'champion', 'archer', 'rider'].map(
        (id) =>
          deck.splice(
            deck.findIndex((c) => c.cardId === id),
            1
          )[0]
      )
      state.deck = deck
    }
    const order = ({ hand: h }: typeof game.you) => ({
      left: h[0].instanceId,
      center: h[1].instanceId,
      right: h[2].instanceId,
    })
    game.enemyOrder = order(game.rival)
    expect(() => playOrder(game, order(game.you), 'left')).toThrow(/unavailable/)
    game.round = 2
    expect(hasValor(game, 'you')).toBe(true)
    expect(() => playOrder(game, order(game.you), 'center')).toThrow(/rank/)
    const sealed = playOrder(game, order(game.you), 'left')
    expect(sealed.pending?.valor).toEqual({ player_one: 'left', player_two: 'left' })
    expect(sealed.pending?.laneResults[0]).toMatchObject({
      playerOneStrength: 8,
      playerTwoStrength: 8,
      winner: 'contested',
    })
    const saved = loadCampaign(JSON.stringify(sealed))!
    expect(saved.side).toBe(side)
    expect(() => playOrder(saved, saved.you.hand[4].instanceId, 'left')).toThrow(/unavailable/)
    const next = playOrder(saved, saved.you.hand[4].instanceId)
    expect(next.last?.laneResults).toEqual(sealed.pending?.laneResults)
    expect(next.last?.suddenWar).toMatchObject({ playerOneStrength: 6, playerTwoStrength: 6 })
    expect(next.last?.roundWinner).toBe('draw')
    expect(next.spent).toEqual({ you: true, rival: true })
    expect(() => playOrder(next, suggestOrder(next.you.hand), 'left')).toThrow(/unavailable/)
  }
})
it('keeps an unused charge and applies upgrades equally without changing rank triggers', () => {
  const a = line('rider', 'falconer', 'scout'),
    b = line('spy', 'knight', 'sovereign')
  const q = resolveRound({ playerOnePlacement: a, playerTwoPlacement: b, valor: { player_one: 'left' } })
  const r = resolveRound({ playerOnePlacement: b, playerTwoPlacement: a, valor: { player_two: 'left' } })
  expect(q.laneResults[0].playerOneStrength).toBe(10)
  expect(r.laneResults[0].playerTwoStrength).toBe(10)
  expect(a.left.rank).toBe(6)
  const g = { ...startCampaign('unspent'), round: 2 }
  const play = playOrder(g, suggestOrder(g.you.hand))
  expect(play.spent.you).toBe(false)
})
