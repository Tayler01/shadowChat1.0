import type { Action, Cue, Run } from '../src/features/games/shadow-runner/moonfall/contract'
import { CHAPTERS } from '../src/features/games/shadow-runner/moonfall/courses'
import { approach, createRun, hint, RUSH_COST, RUSH_DURATION, step } from '../src/features/games/shadow-runner/moonfall/simulation'
import { WEAPONS } from '../src/features/games/shadow-runner/moonfall/weapons'

// Reach each test encounter through actual user inputs. No injected charge,
// skipped distance, synthetic enemies or forced animation timers.
function follow(run: Run, until: number) {
  const cues: Cue[] = []
  while (run.time < until - 1e-6 && run.status === 'running') {
    const gesture = hint(run)?.action
    cues.push(...step(run, 1 / 60, gesture ? [gesture] : []))
  }
  return cues
}

function firstBoss() {
  const run = createRun(4, false)
  follow(run, run.timers.bossAt / run.speed - 0.75)
  expect(run.charge).toBe(RUSH_COST)
  expect(run.bossActive).toBe(true)
  expect(run.lane).toBe(0)
  return run
}

describe('Shadow Rush', () => {
  it('charges from successful play, never from empty strikes or rapid button presses', () => {
    const run = createRun(0, false)
    for (let i = 0; i < 30; i++) step(run, 0.05, ['strike', 'rush', 'strike'])
    expect(run.charge).toBe(0)
    expect(run.rushes).toBe(0)
    const cues = follow(run, 24.5)
    expect(cues.filter(cue => cue.type === 'ready')).toHaveLength(1)
    expect(run.charge).toBe(100)
    step(run, 0, ['strike', 'strike'])
    expect(run.rush).toBe(0)
    expect(step(run, 0, ['rush', 'rush'])).toEqual([{ type: 'rush' }])
    expect(run.charge).toBe(0)
    expect(run.rush).toBe(RUSH_DURATION)
    expect(step(run, 0, ['rush'])).toEqual([])
    expect(run.rushes).toBe(1)
  })

  it('dashes through a wall and hurdle while pulling gold from the neighbouring lane', () => {
    const run = createRun(0, false)
    follow(run, 24.5)
    const { marks, distance, score } = run
    step(run, 0, ['left', 'rush'])
    expect(hint(run)).toBeNull()
    expect(approach(run)?.eta).toBeCloseTo(0.5 / 1.35)
    const cues = step(run, RUSH_DURATION, [])
    const smashed = cues.filter(c => c.type === 'shatter' && c.rush)
    expect(smashed.map(c => c.thing?.kind)).toEqual(['wall', 'hurdle'])
    const gold = cues.filter(c => c.type === 'mark' && c.rush)
    expect(gold.map(c => c.thing?.lane)).toEqual([1, 1, 1])
    expect(run.lane).toBe(0)
    expect(run.marks - marks).toBe(3)
    expect(run.score - score).toBe(80)
    expect(run.damage).toBe(0)
    expect(run.charge).toBe(0)
    expect(run.rush).toBe(0)
    expect(run.distance - distance).toBeCloseTo(run.speed * RUSH_DURATION * 1.35)
    const normal = run.distance
    step(run, 1, [])
    expect(run.distance - normal).toBeCloseTo(run.speed)
  })

  it.each([true, false])('counters one sentry behind the beam, adjacent lane %s', adjacent => {
    const run = createRun(0, false)
    follow(run, 34)
    const { defeats, perfects } = run
    const cues = step(run, 4, adjacent ? ['left', 'rush'] : ['rush'])
    expect(cues.find(c => c.type === 'shatter')?.thing?.kind).toBe('beam')
    const hits = cues.filter(c => c.type === 'hit' && c.rush)
    expect(hits).toHaveLength(1)
    expect(hits[0].thing?.lane).toBe(0)
    expect(run.lane).toBe(adjacent ? -1 : 0)
    expect(run.defeats).toBe(defeats + 1)
    expect(run.perfects).toBe(perfects)
    expect(run.damage).toBe(0)
  })

  it('automatically breaks just one matched seal, then coaches the next manual strike', () => {
    const run = firstBoss()
    const before = run.perfects
    const cues = step(run, 1, ['rush'])
    expect(cues.filter(c => c.type === 'perfect' && c.rush)).toHaveLength(1)
    expect(run.perfects).toBe(before + 1)
    expect(run.bossHp).toBe(2)
    expect(run.timers.rushSeal).toBe(true)
    step(run, 1.4, ['left'])
    expect(hint(run)?.action).toBe('strike')
    const manual = JSON.parse(JSON.stringify(run)) as Run
    step(run, 1.6, [])
    expect(run.bossHp).toBe(2)
    expect(run.damage).toBe(0)
    step(manual, 1.6, ['strike'])
    expect(manual.bossHp).toBe(1)
  })

  it('directs a misplaced runner to the boss and leaves its seal intact if ignored', () => {
    const run = firstBoss()
    step(run, 0, ['rush', 'left'])
    expect(hint(run)?.action).toBe('right')
    step(run, 1, [])
    expect(run.bossHp).toBe(run.bossMax)
    expect(run.timers.rushSeal).toBe(false)
    step(run, 2.2, [])
    expect(run.bossHp).toBe(run.bossMax - 1)
  })

  it('replays identically across display rates, including speed restoration', () => {
    const run = createRun(0, false)
    follow(run, 34)
    step(run, 0, ['rush', 'left'])
    const copy = JSON.parse(JSON.stringify(run)) as Run
    const cues = step(run, 5, [])
    const frames = Array.from({ length: 300 }, () => step(copy, 1 / 60, [])).flat()
    expect(frames).toEqual(cues)
    expect(copy).toEqual(run)
  })

  it.each(WEAPONS)('$name can earn and spend Rush on all routes without damage', ({ id }) => {
    for (const chapter of CHAPTERS.keys()) {
      for (const story of [false, true]) {
        const run = createRun(chapter, story, id)
        let waiting: Action | undefined
        let due = 0
        let ready = 0
        for (let f = 0; f < 30 * 120 && run.status === 'running'; f++) {
          const next = hint(run)?.action
          if (next !== waiting) {
            waiting = next
            due = run.time + 0.3
          }
          const actions: Action[] = []
          if (waiting && run.time >= due) {
            actions.push(waiting)
            waiting = undefined
          }
          if (run.charge === RUSH_COST) actions.push('rush')
          ready += step(run, 1 / 30, actions).filter(c => c.type === 'ready').length
        }
        expect(run.status).toBe('won')
        expect(run.damage).toBe(0)
        expect(run.bossHp).toBe(0)
        expect(run.marks).toBeLessThanOrEqual(run.totalMarks)
        expect(run.rushes).toBe(ready)
        expect(run.rushes).toBeGreaterThanOrEqual(2)
        expect(run.rushes).toBeLessThanOrEqual(3)
        expect(run.rush).toBe(0)
        expect(step(run, 1, ['rush'])).toEqual([])
      }
    }
  })
})
