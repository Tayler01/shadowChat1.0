import test from 'node:test'
import assert from 'node:assert/strict'
import { SPARK, objective, feedback, itinerary } from '../src/features/games/shadow-circuit/content/expedition.ts'
import { AUTHORED_LEVELS } from '../src/features/games/shadow-circuit/content/authoredLevels.ts'
import {
  playerOf,
  createState,
  step,
  snapshot,
  restore,
} from '../src/features/games/shadow-circuit/core/simulation.ts'
import { IntentBuffer } from '../src/features/games/shadow-circuit/input/intentBuffer.ts'
import { introductionAt, introductionDelay } from '../src/features/games/shadow-circuit/renderer/levelIntroduction.ts'

test('shader warmup holds the intro in place without consuming the countdown', () => {
  assert.equal(introductionDelay(16), 0)
  assert.equal(introductionDelay(875), 775)
  assert.equal(introductionAt(875 - introductionDelay(875), true).count, 3)
  assert.equal(introductionAt(2750 + 875 - introductionDelay(875), false).phase, 'countdown')
  assert.equal(introductionDelay(2500), null)
})

function move(state, direction) {
  let next = step(SPARK, state, direction)
  const text = feedback(SPARK, state, next)
  for (let i = 1; i < 4; i++) next = step(SPARK, next, null)
  return { next, text }
}
test('a blocked first tap releases its cooldown on idle ticks without starting time', () => {
  const { next, text } = move(createState(SPARK), 3)
  assert.match(text, /Blocked/)
  assert.equal(next.started, false)
  assert.equal(next.elapsed, 0)
  assert.equal(playerOf(next).readyAt, next.tick)
  assert.equal(move(next, 1).next.chips, 1)
})
test('training teaches the lock, key, socket and exit through a restorable input-only route', () => {
  let state = createState(SPARK)
  const walk = (d) => {
    const { next, text } = move(state, d)
    state = restore(SPARK, snapshot(next))
    return text
  }
  assert.match(objective(SPARK, state), /right/)
  assert.match(walk(1), /Chip collected/)
  walk(1)
  assert.match(walk(1), /blue key/)
  walk(0)
  assert.match(walk(0), /Blue key/)
  assert.match(objective(SPARK, state), /blue lock/)
  walk(2)
  walk(2)
  assert.match(walk(1), /lock opened/)
  assert.equal(state.keys[0], 0)
  walk(1)
  assert.match(walk(1), /Socket open/)
  walk(1)
  walk(0)
  walk(0)
  assert.equal(state.outcome, 'won')
  assert.equal(state.moves, 12)
})
test('water is a real mistake with no accidental clear', () => {
  const state = [1, 1, 2].reduce((s, d) => move(s, d).next, createState(SPARK))
  assert.equal(state.outcome, 'dead')
  assert.match(state.reason, /flippers/)
})
test('play follows a valid checkpoint and stops at pack boundaries', () => {
  const original = { ...SPARK, id: 'campaign:0', campaignId: 'mscc-original' }
  const levels = [SPARK, original, ...AUTHORED_LEVELS]
  assert.equal(itinerary(levels, null).recommended, SPARK)
  const profile = { results: [{ levelId: SPARK.id, contentHash: SPARK.contentHash }] }
  const route = itinerary(levels, profile)
  assert.equal(route.recommended, original)
  assert.equal(route.next(SPARK), original)
  assert.equal(route.next(original), undefined)
  assert.equal(
    itinerary(levels, { ...profile, checkpoint: { levelId: AUTHORED_LEVELS[0].id } }).recommended,
    AUTHORED_LEVELS[0],
  )
})
test('cancel only drops movement for the owning pointer, including an unconsumed tap', () => {
  const input = new IntentBuffer()
  input.press(-1, 2)
  assert.equal(input.press(4, 1), false)
  input.cancel(4)
  assert.equal(input.take(), 2)
  input.release(-1)
  input.press(4, 3)
  input.cancel(4)
  assert.equal(input.take(), null)
})

test('the first move follows the nearest quarter turn in the current view', () => {
  for (const [heading, direction] of [
    [0, 'right'],
    [0.55, 'up'],
    [2, 'left'],
    [3, 'down'],
    [3.9, 'right'],
  ]) {
    assert.ok(objective(SPARK, createState(SPARK), heading).includes(direction))
  }
})

test('selecting a soundtrack does not request any bytes until music is permitted', async () => {
  const { CircuitAudio } = await import('../src/features/games/shadow-circuit/audio/circuitAudio.ts')
  const fetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    throw new Error('unexpected fetch')
  }
  const audio = new CircuitAudio()
  try {
    audio.loadRecording({ url: 'https://example.invalid/track', bytes: 0, sha256: '' })
    audio.configure({ music: true, sfx: true })
    await audio.unlock({ music: false, sfx: false, volume: 0 })
    assert.equal(calls, 0)
  } finally {
    audio.dispose()
    globalThis.fetch = fetch
  }
})
