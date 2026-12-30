import type { Action, Cue, Lane, Run, Weapon } from '../src/features/games/shadow-runner/moonfall/contract'
import { CHAPTERS } from '../src/features/games/shadow-runner/moonfall/courses'
import { createRun, HEAL_MARKS, hint, step } from '../src/features/games/shadow-runner/moonfall/simulation'
import { WEAPONS } from '../src/features/games/shadow-runner/moonfall/weapons'

// Walk up to the encounter using only the on-screen directions. Never set
// distance, weapon power or health directly.
function follow(run: Run, time: number) {
  while (run.status === 'running' && run.time < time - 1 / 120) {
    const action = hint(run)?.action
    step(run, Math.min(time - run.time, 1 / 60), action ? [action] : [])
  }
  expect(run.status).toBe('running')
}

function firstShield(weapon: Weapon = 'blade') {
  const run = createRun(1, false, weapon)
  const guard = run.things.find(t => t.shield)!
  follow(run, guard.at / run.speed - 1.5)
  step(run, .1, [])
  expect(run.damage).toBe(0)
  expect(hint(run)?.text).toBe('Tap to break shield')
  return { run, guard }
}

describe('Road formations', () => {
  it('has at least one two-sided formation and a close pair in every district', () => {
    for (const chapter of CHAPTERS.keys()) {
      const run = createRun(chapter, false)
      const encounters = run.things.filter(t => t.kind === 'sentry')
      const positions = [...new Set(encounters.map(t => t.at))]
      expect(positions.length).toBeLessThan(encounters.length)
      expect(positions.some((at, i) => i > 0 && (at - positions[i - 1]) / run.speed <= 2.01)).toBe(true)
      expect(encounters.some(t => t.shield)).toBe(chapter !== 0)
    }
  })

  it.each([-1, 1] as Lane[])('offers an independent way through the East Gate pincer in lane %i', lane => {
    const run = createRun(0, false)
    const pair = run.things.filter(t => t.kind === 'sentry' && t.at === run.speed * 44)
    expect(pair.map(t => t.lane)).toEqual([-1, 1])
    follow(run, 42)
    if (lane === 1) step(run, 0, ['right', 'right'])
    step(run, 43.75 - run.time, [])
    const hits = step(run, .6, ['strike']).filter(c => c.type === 'perfect')
    expect(hits).toHaveLength(1)
    expect(hits[0].thing?.lane).toBe(lane)
    expect(pair.filter(t => t.gone)).toHaveLength(1)
    expect(run.damage).toBe(0)
  })

  it('allows a slide between both Market guards instead of taking either fight', () => {
    const r = createRun(1, false)
    const beam = r.things.find(t => t.kind === 'beam' && t.lane === 0 &&
      r.things.filter(s => s.at === t.at && s.kind === 'sentry').length === 2)!
    follow(r, beam.at / r.speed - 1.2)
    const before = r.defeats
    step(r, .85, ['right'])
    const cues = step(r, .55, ['slide'])
    expect(cues.some(c => c.type === 'flow')).toBe(true)
    expect(r.defeats).toBe(before)
    expect(r.damage).toBe(0)
  })
})

describe('Shield vanguard', () => {
  it('keeps the same scenery and removes the extra beat for Story mode', () => {
    for (const chapter of CHAPTERS.keys()) {
      const standard = createRun(chapter, false)
      const story = createRun(chapter, true)
      expect(story.things.some(t => t.shield)).toBe(false)
      expect(story.things.map(t => t.at)).toEqual(standard.things.map(t => t.at))
    }
  })

  it.each(WEAPONS)('$name can open and finish separately or pierce in a single precise swing', ({ id, timing }) => {
    const { run, guard } = firstShield(id)
    const precise: Run = JSON.parse(JSON.stringify(run))
    const kills = run.defeats
    const opening = step(run, .35, ['strike'])
    expect(opening.filter(c => c.type === 'shatter')).toHaveLength(1)
    expect(guard.shield).toBe(false)
    expect(guard.gone).toBe(false)
    expect(run.defeats).toBe(kills)
    step(run, guard.at / run.speed - run.time - timing, [])
    expect(hint(run)?.text).toBe('Tap to finish')
    const followUp = step(run, .6, ['strike'])
    expect(followUp.find(c => c.type === 'perfect')?.thing).toBe(guard)
    expect(run.defeats).toBe(kills + 1)
    step(precise, guard.at / precise.speed - precise.time - timing, [])
    expect(hint(precise)?.text).toBe('Tap to pierce')
    const pierce = step(precise, .6, ['strike'])
    expect(pierce.some(c => c.type === 'shatter')).toBe(false)
    expect(precise.defeats).toBe(kills + 1)
    expect(precise.score).toBe(run.score + 60)
    expect(precise.damage + run.damage).toBe(0)
  })

  it('rejects a mistimed lone blow and punishes an early follow-up just once', () => {
    for (const quick of [false, true]) {
      const {run,guard} = firstShield()
      const kills = run.defeats
      if (quick) {
        step(run, .36, ['strike'])
        expect(guard.shield).toBe(false)
      } else step(run, .8, [])
      const cues = step(run, 1.5, ['strike'])
      expect(guard.shield).toBe(true)
      expect(cues.filter(c => c.type === 'hurt')).toHaveLength(1)
      expect(run.defeats).toBe(kills)
    }
  })

  it('retains the broken shield in a replay and does not leak it to another attempt', () => {
    const {run} = firstShield()
    step(run, .72, ['strike'])
    const copy: Run = JSON.parse(JSON.stringify(run))
    const cues = step(run, .75, ['strike'])
    const other = Array.from({length:45}, (_, i) => step(copy, 1 / 60, i ? [] : ['strike'])).flat()
    expect(other).toEqual(cues)
    expect(copy).toEqual(run)
    expect(firstShield().guard.shield).toBe(true)
  })

  it('loses Rush and skips exactly one trail heart after hitting intact plating', () => {
    const r = createRun(6, false)
    const first = r.things.find(t => t.shield)!
    const at = first.at / r.speed
    follow(r, at - 1.55)
    step(r, at - r.time, [])
    const before = r.charge
    const hit = step(r, .2, [])
    expect(hit.find(c => c.type === 'hurt')?.thing).toBe(first)
    expect(r.drained).toBe(true)
    expect(r.charge).toBe(Math.max(0, before - 25))
    for (const goal of [HEAL_MARKS, 2 * HEAL_MARKS]) {
      while (r.marks < goal && r.status === 'running') {
        const key = hint(r)?.action
        step(r, 1 / 60, key ? [key] : [])
      }
      expect(r.marks).toBe(goal)
      expect(r.drained).toBe(false)
      expect(r.health).toBe(goal === HEAL_MARKS ? 2 : 3)
    }
  })

  it('opens the first shield at the Rush boundary but still requires a manual finisher', () => {
    const r = createRun(9, false, 'glaive')
    let waiting: Action | undefined
    let due = 0
    const cues: Cue[] = []
    for (let i = 0; i < 3000 && r.status === 'running'; i++) {
      const key = hint(r)?.action
      if (key !== waiting) {
        waiting = key
        due = r.time + .3
      }
      const actions: Action[] = []
      if (waiting && r.time >= due) {
        actions.push(waiting)
        waiting = undefined
      }
      if (r.charge === 100) actions.push('rush')
      cues.push(...step(r, 1 / 30, actions))
    }
    const pulse = cues.find(c => c.rush && c.type === 'shatter' && c.thing?.kind === 'sentry')
    expect(pulse).toBeDefined()
    expect(cues.some(c => c.thing === pulse?.thing && !c.rush &&
      (c.type === 'hit' || c.type === 'perfect'))).toBe(true)
    expect(r.status).toBe('won')
    expect(r.damage).toBe(0)
  })
})
