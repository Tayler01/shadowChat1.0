import { LANE, type Action, type Cue, type Run, type Weapon } from '../src/features/games/shadow-runner/moonfall/contract'
import { CHAPTERS } from '../src/features/games/shadow-runner/moonfall/courses'
import { approach, createRun, HEAL_MARKS, hint, step } from '../src/features/games/shadow-runner/moonfall/simulation'
import { WEAPONS, weaponInfo } from '../src/features/games/shadow-runner/moonfall/weapons'

function guidedRun(chapter: number, story: boolean, reaction: number, hz = 60, weapon: Weapon = 'blade') {
  const run = createRun(chapter, story, weapon)
  const cues: Cue[] = []
  let pending: Action | undefined
  let at = 0
  // This replay sees only what the player sees on the HUD. Delay each
  // gesture separately, including both swipes when crossing two lanes.
  for (let frame = 0; frame < 120 * hz && run.status === 'running'; frame++) {
    const next = hint(run)?.action
    if (next !== pending) {
      pending = next
      at = run.time + reaction
    }
    const action = pending && run.time >= at ? pending : null
    if (action) pending = undefined
    cues.push(...step(run, 1 / hz, action ? [action] : []))
  }
  return { run, cues }
}

describe('The Last Dispatch campaign', () => {
  it('has ten original courses and fresh mutable objects on each attempt', () => {
    expect(new Set(CHAPTERS).size).toBe(10)
    expect(() => createRun(10, false)).toThrow(RangeError)
    const first = createRun(0, false)
    const second = createRun(0, false)
    step(first, 4.8, ['left'])
    expect(first.marks).toBe(3)
    expect(second.things.some(thing => thing.gone)).toBe(false)
    expect(second.time).toBe(0)
  })

  it.each(CHAPTERS.map((title, chapter) => ({ title, chapter })))(
    '$title can be completed with every weapon at multiple frame rates in both modes',
    ({ chapter }) => {
      const standard = createRun(chapter, false)
      const duration = standard.length / standard.speed
      expect(duration).toBeGreaterThanOrEqual(45)
      expect(duration).toBeLessThanOrEqual(90)
      for (const story of [false, true]) {
        for (const { id } of WEAPONS) {
          for (const [reaction, hz] of [[0, 120], [0.3, 30], [0.55, 30]]) {
            const { run, cues } = guidedRun(chapter, story, reaction, hz, id)
            expect(cues.filter(c => c.type === 'hurt' || c.type === 'block')).toEqual([])
            expect(run.damage).toBe(0)
            expect(run.status).toBe('won')
            expect(run.bossHp).toBe(0)
            expect(run.health).toBe(run.maxHealth)
            expect(run.defeats).toBeGreaterThan(0)
            expect(run.marks).toBeGreaterThan(0)
            expect(run.marks).toBeLessThanOrEqual(run.totalMarks)
            expect(cues.filter(c => c.type === 'win')).toHaveLength(1)
            expect(hint(run)).toBeNull()
            expect(approach(run)).toBeNull()
            const score = run.score
            expect(step(run, 10, ['jump'])).toEqual([])
            expect(run.score).toBe(score)
          }
        }
      }
      step(standard, 100, [])
      expect(standard.status).toBe('lost')
    },
  )

  it.each(WEAPONS)('$name cannot bypass the boss by sidestepping every charge', ({ id }) => {
    const run = createRun(4, true, id)
    for (let frame = 0; frame < 120 * 60 && run.status === 'running'; frame++) {
      let action = hint(run)?.action
      if (run.bossActive) {
        const boss = run.things.find(t => t.kind === 'boss' && !t.gone)
        if (boss && boss.at - run.distance < run.speed * 1.75) {
          action = boss.lane === run.lane ? (run.lane === 1 ? 'left' : 'right') : undefined
        }
      }
      step(run, 1 / 60, action ? [action] : [])
    }
    expect(run.status).toBe('lost')
    expect(run.failedBoss).toBe(true)
    expect(run.health).toBeGreaterThan(0)
    expect(run.bossHp).toBe(3)
  })

  it('the three bosses take three, four and five successful strikes', () => {
    for (const [chapter, hits] of [[4, 3], [8, 4], [9, 5]]) {
      const { run, cues } = guidedRun(chapter, false, 0.35)
      expect(run.bossMax).toBe(hits)
      expect(cues.filter(c => c.type === 'perfect' && c.thing?.kind === 'boss')).toHaveLength(hits)
      expect(run.bossActive).toBe(false)
      expect(run.things.some(t => t.kind === 'boss' && !t.gone)).toBe(false)
    }
  })

  it.each(WEAPONS)('$name has a full-collection line through every course without coaching', ({ id, timing }) => {
    for (const chapter of CHAPTERS.keys()) {
      const run = createRun(chapter, false, id)
      const marks = run.things.filter(thing => thing.kind === 'mark')
      // Read each trail of three gold marks, move toward the first one,
      // and resolve the obstacle behind the last one at normal touch timings.
      for (let i = 0; i < marks.length; i += 3) {
        const lane = marks[i].lane
        const row = run.things.find(thing => thing.at > marks[i + 2].at && thing.kind !== 'mark')
        if (!row) throw new Error('Unmarked exit')
        step(run, marks[i].at / run.speed - run.time - 0.5, [])
        for (let shifts = 0; shifts < 2 && run.lane !== lane; shifts++) {
          step(run, 0.2, [lane < run.lane ? 'left' : 'right'])
        }
        const target = run.things.find(t => t.at === row.at && t.lane === lane)
        if (target && !target.gone) {
          const action = target.kind === 'beam' ? 'slide' : target.kind === 'hurdle' ? 'jump' : 'strike'
          step(run, target.at / run.speed - run.time - (action === 'strike' ? timing : 0.45), [])
          step(run, 0.05, [action])
        }
      }
      step(run, 5, [])
      expect(run.marks).toBe(marks.length)
      expect(run.status).toBe('won')
      expect(run.health).toBe(run.maxHealth)
      expect(run.damage).toBe(0)
      expect(run.perfects).toBe(run.defeats + Math.max(0, run.bossMax - 1))
    }
  })
})

describe('Courier timing and combat', () => {
  it('matches a replay across frame rates, including buffered actions after a snapshot', () => {
    const run = createRun(1, false)
    step(run, 0.375, ['strike'])
    step(run, 0.001, ['strike', 'left'])
    const copy: Run = JSON.parse(JSON.stringify(run))
    const cues = step(run, 0.5, [])
    const other = Array.from({ length: 30 }, () => step(copy, 1 / 60, [])).flat()
    expect(other).toEqual(cues)
    expect(cues).toEqual([{ type: 'strike' }])
    expect(copy).toEqual(run)
  })

  it('accepts two fast swipes, clamps the road edges and permits mid-shift reversal', () => {
    const run = createRun(0, false)
    step(run, 0.2, ['left', 'left'])
    expect(run.x).toBe(-LANE)
    step(run, 22 / 120, ['right', 'right'])
    expect(run.x).toBeCloseTo(0, 1)
    step(run, 0.2, ['left', 'left'])
    expect(run.x).toBe(-LANE)
    step(run, 1, ['right', 'right', 'right'])
    expect(run.x).toBe(LANE)
  })

  it('buffers a jump near landing, then lets a downward swipe shorten airtime', () => {
    const run = createRun(0, false)
    step(run, 0.7, ['jump'])
    expect(step(run, 0.15, ['jump'])).toEqual([{ type: 'jump' }])
    expect(run.jump).toBeGreaterThan(0.7)
    expect(step(run, 0.2, ['slide'])).toEqual([{ type: 'slide' }])
    expect(run.y).toBe(0)
    expect(run.slide).toBeGreaterThan(0)
  })

  it('allows a last-frame rescue but penalizes a late response exactly once', () => {
    const run = createRun(0, false)
    step(run, 5.05, [])
    step(run, 0.3, ['left'])
    expect(run.health).toBe(3)
    const cues = step(run, 4.2, [])
    expect(cues.filter(cue => cue.type === 'hurt')).toHaveLength(1)
    expect(run.health).toBe(2)
  })

  it('awards perfect strikes more than early swings and recovers health from marks', () => {
    const early = guidedRun(0, false, 0)
    const story = guidedRun(0, true, 0)
    const perfect = guidedRun(0, false, 0.35)
    expect(story.run.score).toBe(early.run.score)
    expect(perfect.run.score).toBeGreaterThan(early.run.score)
    expect(perfect.run.combo).toBe(2 * perfect.run.defeats)
    const run = createRun(0, false)
    step(run, 5.5, [])
    expect(run.health).toBe(2)
    const cues: Cue[] = []
    while (run.time < 35 && run.status === 'running' && run.marks < HEAL_MARKS) {
      const action = hint(run)?.action
      cues.push(...step(run, 1 / 60, action ? [action] : []))
    }
    expect(cues.filter(cue => cue.type === 'heal')).toHaveLength(1)
    expect(run.health).toBe(run.maxHealth)
  })
})

// Use the actual East Gate course. The patrol arrives at 21s, followed by
// a guard between two walls at 38s. No coaching or scripted state mutations.
function firstGuard(weapon: Weapon, lead = weaponInfo(weapon).timing) {
  const run = createRun(0, false, weapon)
  step(run, 5.5, ['left'])
  step(run, 7, ['right'])
  step(run, 4, ['jump'])
  step(run, 4.5 - lead, ['slide'])
  return run
}

function secondGuard(weapon: Weapon, lead = weaponInfo(weapon).timing) {
  const run = firstGuard(weapon)
  step(run, 21.5 - run.time, ['strike'])
  step(run, 6.5, ['right'])
  step(run, 1, ['jump'])
  step(run, 5, ['left'])
  step(run, 4 - lead, ['slide'])
  return run
}

describe('Weapon mastery', () => {
  it('keeps the starting weapon and the chapter rewards in order', () => {
    expect(createRun(0, false).weapon).toBe('blade')
    expect(WEAPONS.map(w => [w.id, w.unlock])).toEqual([['blade', 0], ['glaive', 2], ['hammer', 5]])
  })

  it.each(WEAPONS)('$name aligns its cue with the actual target and sweet spot', ({ id, timing }) => {
    const run = firstGuard(id)
    const target = hint(run)
    expect(target?.action).toBe('strike')
    expect(target?.at).toBe(21 * run.speed)
    // Input may arrive partway into the next 120 Hz simulation tick.
    expect(target?.eta).toBeCloseTo(timing + run.timers.remainder / 120, 8)
    expect(target?.thing?.kind).toBe('sentry')
    const hit = step(run, 0.6, ['strike']).find(c => c.type === 'perfect')
    expect(hit?.thing).toBe(target?.thing)
    expect(run.perfects).toBe(1)
    expect(run.power).toBe(id === 'glaive' ? 9 : 1)
  })

  it('Echo doubles a manual strike and primes again on another perfect hit', () => {
    const run = secondGuard('blade')
    expect(run.power).toBe(1)
    const before = run.score
    const cues = step(run, 0.6, ['strike'])
    expect(cues).toContainEqual(expect.objectContaining({ type: 'perfect', echo: true }))
    expect(run.score - before).toBe(2 * (200 + 30))
    expect(run.power).toBe(1)
  })

  it('Echo can instead spend one charge rescuing a missed sentry', () => {
    const run = secondGuard('blade')
    const cues = step(run, 0.6, [])
    expect(cues).toContainEqual(expect.objectContaining({ type: 'hit', echo: true }))
    expect(run.power).toBe(0)
    expect(run.perfects).toBe(1)
    expect(run.defeats).toBe(2)
    expect(run.damage).toBe(0)
  })

  it('keeps neighbouring walls solid after an early kill', () => {
    const run = secondGuard('blade', 0.55)
    expect(step(run, 0.35, ['strike']).some(c => c.type === 'hit')).toBe(true)
    expect(step(run, 0.4, ['left']).find(c => c.type === 'hurt')?.thing?.kind).toBe('wall')
    expect(run.combo).toBe(0)
    expect(run.bestCombo).toBe(3)
  })

  it('gives the glaive enough reach for an earlier opening than the sabre', () => {
    const long = firstGuard('glaive', 0.8)
    const short = firstGuard('blade', 0.8)
    step(long, 1, ['strike'])
    step(short, 1, ['strike'])
    expect(long.defeats).toBe(1)
    expect(short.defeats).toBe(0)
    expect(short.damage).toBe(1)
  })

  it('sweeps from an empty lane, then pulls a trail across the road into the combo', () => {
    const run = firstGuard('glaive')
    step(run, 0, ['left'])
    const target = approach(run)
    expect(target?.lane).toBe(-1)
    expect(target?.thing?.lane).toBe(0)
    step(run, 0.5, ['strike'])
    const before = run.marks
    step(run, 24.8 - run.time, [])
    expect(run.lane).toBe(-1)
    expect(run.marks - before).toBe(3)
    expect(run.power).toBe(6)
    expect(run.combo).toBe(3)
    step(run, 0.5, [])
    expect(run.power).toBe(0)
    expect(run.combo).toBe(0)
    expect(run.bestCombo).toBe(3)
  })

  it('prevents glaive attacks through the wall beside a guard', () => {
    const run = secondGuard('glaive')
    const cues = step(run, 0.8, ['left', 'strike'])
    expect(cues.find(c => c.type === 'hurt')?.thing?.kind).toBe('wall')
    expect(run.defeats).toBe(1)
  })

  it('breaks a low hurdle and takes its high mark, but cannot smash overhead beams', () => {
    const run = createRun(0, false, 'hammer')
    step(run, 5.5, ['left'])
    step(run, 7.2, ['right'])
    expect(hint(run)?.action).toBe('strike')
    const cues = step(run, 0.6, ['strike'])
    expect(cues.filter(c => c.type === 'shatter')).toHaveLength(1)
    expect(run.marks).toBe(9)
    expect(run.combo).toBe(1)
    step(run, 3.4, [])
    expect(hint(run)?.action).toBe('slide')
    expect(step(run, 0.6, ['strike']).find(c => c.type === 'hurt')?.thing?.kind).toBe('beam')
  })

  it('Ward absorbs just one impact and preserves the chain until the next mistake', () => {
    const run = firstGuard('hammer')
    const cues = step(run, 25.25 - run.time, ['strike'])
    expect(cues.find(c => c.type === 'block')?.thing?.kind).toBe('wall')
    expect(run.power).toBe(0)
    expect(run.damage).toBe(0)
    expect(run.combo).toBe(2)
    step(run, 3.5, [])
    expect(run.damage).toBe(1)
    expect(run.combo).toBe(0)
    expect(run.bestCombo).toBe(2)
  })
})
