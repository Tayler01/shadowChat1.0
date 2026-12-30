import { insideTell } from '../src/features/games/shadow-runner/moonfall/arena'
import { LANE, type Run, type Thing, type Weapon } from '../src/features/games/shadow-runner/moonfall/contract'
import {
  cloneJourneyRun, journeyCheckpoint, journeyPrompt, startJourney, stepJourney, TICK,
  type JourneyAction,
} from '../src/features/games/shadow-runner/moonfall/journey'
import { createRun } from '../src/features/games/shadow-runner/moonfall/simulation'

const still = { x: 0, z: 0 }
const forward = { x: 0, z: -1 }
const back = { x: 0, z: 1 }

function fresh(chapter = 0, weapon: Weapon = 'blade', story = false) {
  const r = createRun(chapter, story, weapon)
  startJourney(r)
  return r
}

// Isolate the last few metres of an encounter. Use the actual level row,
// damage and enemy AI, including any nearby second guard.
function face(weapon: Weapon = 'blade', shield = false, story = false) {
  const r = fresh(shield ? 1 : 0, weapon, story)
  const j = r.journey!
  const foe = j.foes.find(a => a.shield === shield)!
  r.x = foe.x
  r.distance = foe.at - 1.8
  stepJourney(r, TICK, still)
  return { r, j, foe }
}

describe('On foot across the district roads', () => {
  it('waits for the player, accepts partial and diagonal input, stops and retreats', () => {
    const r = fresh()
    stepJourney(r, 6, still)
    expect(r.distance).toBe(0)
    stepJourney(r, 1, { x: 0, z: -.34 })
    expect(r.journey!.speed).toBeCloseTo(3.06)
    stepJourney(r, .25, { x: .6, z: -.8 })
    expect(r.x).toBeGreaterThan(.3)
    expect(r.x).toBeLessThan(LANE)
    stepJourney(r, .5, still)
    const stopped = r.distance
    stepJourney(r, 1, still)
    expect(r.distance).toBe(stopped)
    expect(r.journey!.moving).toBe(false)
    stepJourney(r, 2, back)
    expect(r.distance).toBe(0)
    stepJourney(r, 2, { x: -1, z: 0 })
    expect(r.x).toBe(-2.8)
    expect(r.distance).toBe(0)
  })

  it('slides around walls and crosses rails and beams in either direction without farming rewards', () => {
    const r = fresh()
    stepJourney(r, 6, forward)
    expect(r.distance).toBeCloseTo(44.32)
    expect(journeyPrompt(r).action).toBe('left')
    stepJourney(r, .4, { x: -1, z: -1 })
    stepJourney(r, 4.5, forward)
    expect(journeyPrompt(r).action).toBe('right')
    stepJourney(r, .3, { x: 1, z: 0 })
    stepJourney(r, 4.5, forward)
    expect(journeyPrompt(r).action).toBe('jump')
    stepJourney(r, .8, forward, ['slide'])
    expect(journeyPrompt(r).action).toBe('jump')
    stepJourney(r, 4.5, forward, ['jump'])
    expect(journeyPrompt(r).action).toBe('slide')
    stepJourney(r, 1, forward, ['slide'])
    const earned = [r.marks, r.score, r.charge]
    stepJourney(r, 2, back)
    expect(r.distance).toBeCloseTo(153.68)
    expect(journeyPrompt(r).action).toBe('slide')
    stepJourney(r, 1.5, back, ['slide'])
    expect(r.distance).toBeLessThan(145)
    stepJourney(r, 2, forward)
    expect([r.marks, r.score, r.charge]).toEqual(earned)
  })

  it.each([0, 4, 8, 9])('keeps the chapter %i gate closed after luring its defender away', chapter => {
    const r = fresh(chapter)
    const a = r.journey!.foes.find(f => chapter === 0 ? f.anchor : f.kind === 'boss')!
    r.distance = a.origin - 7
    r.x = a.x
    stepJourney(r, 1.3, still)
    expect(a.at).toBeLessThan(a.origin - 3)
    stepJourney(r, 3, back)
    stepJourney(r, 3, still)
    expect(a.at).toBeCloseTo(a.origin, 1)
    // Return on the opposite shoulder. Search for the seam beside a guard.
    stepJourney(r, 4, forward)
    stepJourney(r, .55, { x: 1, z: -.4 }, ['dodge'])
    stepJourney(r, 3, forward)
    expect(r.distance).toBeLessThanOrEqual(a.origin + 2.5)
    expect(a.hp).toBe(a.maxHp)
    expect(r.status).not.toBe('won')
  })
})

describe('Fights while travelling', () => {
  it.each([
    { name: 'strafe', axis: { x: 1, z: 0 }, speed: 3.5 },
    { name: 'retreat', axis: back, speed: 3.1 },
    { name: 'approach', axis: forward, speed: 4.55 },
  ])('matches the $name stride without rotating the controls', ({ axis, speed }) => {
    const r = fresh()
    const j = r.journey!
    const a = j.foes[0]
    r.distance = a.origin - 4.5
    stepJourney(r, TICK, still)
    expect(j.target).toBe(0)
    stepJourney(r, .16, axis)
    expect(Math.abs(j.speed - speed)).toBeLessThan(.08)
    expect(Math.sign(j.vx)).toBe(axis.x)
    expect(Math.sign(j.vz)).toBe(axis.z)
  })

  it('resumes an attack from a serialized snapshot on a different frame rate', () => {
    const { r } = face()
    stepJourney(r, .55, still)
    const copy = cloneJourneyRun(r)
    const expected = stepJourney(r, 1, still, ['light']).events
    const actual = Array.from({ length: 30 }, (_, i) => stepJourney(copy, 1 / 30, still, i ? [] : ['light']).events).flat()
    expect(actual).toEqual(expected)
    expect(copy.journey).toEqual(r.journey)
    expect(copy.score).toBe(r.score)
  })

  it.each([['light', .22], ['heavy', .5]] as const)('%s deals damage on the first physics tick at contact', (action, time) => {
    const { r, foe } = face()
    const ticks = Math.ceil(time / TICK)
    stepJourney(r, TICK * (ticks - 1), still, [action])
    expect(foe.hp).toBe(foe.maxHp)
    const result = stepJourney(r, TICK, still)
    expect(result.events.filter(e => e.type === 'hit')).toHaveLength(1)
    expect(foe.hp).toBeLessThan(foe.maxHp)
    expect(stepJourney(r, .25, still).events.some(e => e.type === 'hit')).toBe(false)
  })

  it('blocks quick attacks with armor and breaks the shield on a heavy impact', () => {
    const { r, j, foe } = face('hammer', true)
    expect(journeyPrompt(r).action).toBe('heavy')
    const light = stepJourney(r, .5, still, ['light'])
    expect(light.events.some(e => e.type === 'block')).toBe(true)
    expect(foe.hp).toBe(foe.maxHp)
    const heavy = stepJourney(r, .5, still, ['heavy'])
    expect(heavy.events.some(e => e.type === 'break')).toBe(true)
    expect(foe.armor).toBe(0)
    expect(r.things[foe.index].shield).toBe(false)
    expect(j.stamina).toBeLessThan(100)
  })

  it('separates the two guards, telegraphs both attacks and kills an idle hero', () => {
    const r = fresh(2)
    const j = r.journey!
    const first = j.foes.find(a => j.foes.some(b => a !== b && a.at === b.at))!
    const pair = j.foes.filter(f => f.at === first.at)
    r.distance = first.at - 3
    r.x = first.x
    const attackers = new Set<number>()
    let nearest = Infinity
    for (let n = 0; n < 900 && r.status === 'running'; n++) {
      stepJourney(r, 1 / 30, still)
      for (const a of pair) if (a.tell) attackers.add(a.index)
      const [a, b] = pair
      nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.at - b.at))
    }
    expect(nearest).toBeGreaterThan(1.09)
    expect(attackers.size).toBe(2)
    expect(r.status).toBe('lost')
    expect(j.hp).toBe(0)
    expect(stepJourney(r, 1, forward, ['heavy']).events).toEqual([])
  })

  it.each([
    { lead: .47, inputs: ['guard'], event: 'block', charge: 0 },
    { lead: .19, inputs: ['guard', 'release'], event: 'parry', charge: 20 },
    { lead: .16, inputs: ['dodge'], event: 'perfect', charge: 16 },
    { lead: .33, inputs: ['guard', 'release'], event: 'hurt', charge: 0 },
  ] as const)('rewards $event according to contact timing', ({ lead, inputs, event, charge }) => {
    const { r, j } = face()
    stepJourney(r, .55, still)
    stepJourney(r, j.tells[0].eta - lead, still)
    const result = stepJourney(r, lead + .03, still, [...inputs])
    expect(result.events.map(e => e.type)).toContain(event)
    expect(r.charge).toBe(charge)
    expect(r.damage).toBe(event === 'hurt' ? 1 : 0)
    if (event === 'parry') {
      stepJourney(r, .4, still)
      expect(journeyPrompt(r).text).toBe('Counter now')
      stepJourney(r, .25, still, ['light'])
      expect(r.answers).toBe(1)
    }
  })

  it.each(['blade', 'glaive', 'hammer'] as const)('resolves the %s special once per full charge', weapon => {
    const { r, j, foe } = face(weapon)
    foe.hp = foe.maxHp = 120
    j.hp = 64
    stepJourney(r, TICK, still, ['special'])
    expect(j.specials).toBe(0)
    r.charge = 100
    const { events } = stepJourney(r, .85, still, ['special', 'special'])
    expect(j.specials).toBe(1)
    expect(r.charge).toBe(0)
    expect(events.filter(e => e.type === 'hit')).toHaveLength(weapon === 'blade' ? 3 : 1)
    expect(j.hp).toBe(weapon === 'glaive' ? 82 : 64)
    if (weapon === 'hammer') expect(foe.stagger).toBe(2.8)
  })
})

// Follow the same marked passage a player sees. Steer, wait for an opening
// and use ordinary inputs only. No teleport, stat edits or invulnerability.
function travel(r: Run) {
  const j = r.journey!
  const gates: { x: number, at: number, kind?: Thing['kind'] }[] = []
  let lane = 0
  for (const t of r.things) {
    if (t.kind === 'mark') lane = t.lane
    else if (t.at !== gates[gates.length - 1]?.at) {
      const opening = r.things.find(o => o.at === t.at && o.lane === lane)
      gates.push({ x: lane * LANE, at: t.at, kind: opening?.kind })
    }
  }
  let checkpoint: Run | undefined
  for (let i = 0; i < 30 * 200 && r.status === 'running'; i++) {
    const gate = gates.find(g => g.at + 1.2 > r.distance)
    const aim = gate?.x ?? 0
    const moves: JourneyAction[] = []
    const target = j.foes[j.target]
    let x = Math.abs(r.x - aim) > .18 ? Math.sign(aim - r.x) : 0
    let z = -1
    if (target) {
      const d = Math.hypot(target.x - r.x, target.at - r.distance)
      x = d >= 1.59 && Math.abs(target.x - r.x) > .5 ? Math.sign(target.x - r.x) : 0
      z = d >= 1.59 && Math.abs(target.at - r.distance) > .5 ? Math.sign(r.distance - target.at) : 0
      const danger = j.tells.find(t => t.eta <= .2 && insideTell(t, { x: r.x, z: 0 }))
      if (danger) {
        if (danger.parryable && j.pose !== 'guard') moves.push('guard', 'release')
        if (!danger.parryable && j.pose !== 'evade') moves.push('dodge')
      } else if (d < 2.35 && r.charge >= 100) moves.push('special')
      else if (d < 1.92 && j.pose === 'fighter') {
        const heavy = target.armor > 0 || j.chain >= 2
        if (!j.tells.some(t => t.eta < (heavy ? .75 : .465)) && j.stamina >= (heavy ? 27 : 12)) {
          moves.push(heavy ? 'heavy' : 'light')
        }
      }
    } else if (gate && gate.at > r.distance && gate.at - r.distance < r.speed * .39 && j.pose === 'fighter') {
      if (gate.kind === 'beam') moves.push('slide')
      if (gate.kind === 'hurdle') moves.push('jump')
    }
    stepJourney(r, 1 / 30, { x, z }, moves)
    if (j.checkpoint > (checkpoint?.journey?.checkpoint ?? 0)) checkpoint = journeyCheckpoint(r)
  }
  return checkpoint
}

describe('Playable free campaign', () => {
  it.each(Array.from({ length: 10 }, (_, i) => i + 1))('clears chapter %i by steering and fighting, with working checkpoints', chapter => {
    const weapons: Weapon[] = ['blade', 'glaive', 'hammer']
    const r = fresh(chapter - 1, weapons[(chapter - 1) % 3])
    const checkpoint = travel(r)!
    expect(r.status).toBe('won')
    expect(r.damage).toBe(0)
    expect(r.marks).toBe(r.totalMarks)
    expect(r.bossHp).toBe(0)
    expect(r.defeats).toBeGreaterThan(0)
    expect(r.journey!.specials).toBeGreaterThan(0)
    expect(r.journey!.parries).toBeGreaterThan(0)
    expect(checkpoint.journey!.checkpoint).toBe(r.bossMax ? 2 : 1)
    expect(checkpoint.journey!.target).toBe(-1)
    expect(checkpoint.journey!.held).toBe(false)
    expect(checkpoint.journey!.tells).toHaveLength(0)
    const copy = cloneJourneyRun(checkpoint)
    const before = JSON.stringify(checkpoint)
    stepJourney(copy, 1, still)
    expect(copy.distance).toBe(checkpoint.distance)
    expect(JSON.stringify(checkpoint)).toBe(before)
    expect(copy.journey!.foes).not.toBe(checkpoint.journey!.foes)
    expect(copy.score).toBe(checkpoint.score)
    if (chapter === 10) {
      travel(copy)
      expect(copy.status).toBe('won')
      expect(copy.score).toBe(r.score)
    }
  })
})
