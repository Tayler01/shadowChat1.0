import {
  ARENA_RADIUS, arenaGuide, createArena, insideTell, stepArena,
  type Arena, type ArenaAction, type ArenaEvent, type ArenaTell,
} from '../src/features/games/shadow-runner/moonfall/arena'
import type { Weapon } from '../src/features/games/shadow-runner/moonfall/contract'

const still = { x: 0, z: 0 }
const forward = { x: 0, z: -1 }
const weapons: Weapon[] = ['blade', 'glaive', 'hammer']

function step(a: Arena, seconds: number, ...actions: ArenaAction[]) {
  return stepArena(a, seconds, still, actions)
}

// Isolate weapon timing inside melee range, with no interference from the AI.
function melee(weapon: Weapon = 'blade') {
  const a = createArena(4, false, weapon)
  a.hero.z = a.boss.z + 1.5
  a.sim.nextAttack = 100
  return a
}

function firstSweep(lead: number, story = false) {
  const a = createArena(4, story, 'blade')
  stepArena(a, 0.8, forward, [])
  const cues = step(a, 0.6)
  expect(cues.find(e => e.type === 'windup')?.attack).toBe('sweep')
  step(a, a.tells[0].eta - lead)
  return a
}

describe('Free movement and lock-on', () => {
  it('normalizes diagonal input, constrains both actors, and keeps their shoulders apart at the rim', () => {
    const a = createArena(4, false, 'blade')
    const b = createArena(4, false, 'blade')
    stepArena(a, 0.2, { x: 1, z: 1 }, [])
    stepArena(b, 0.2, { x: 10, z: 10 }, [])
    expect(a.hero.x).toBeCloseTo(b.hero.x)
    let separation = Infinity
    let radius = 0
    for (let i = 0; i < 400; i++) {
      stepArena(a, 1 / 30, { x: Math.cos(i / 15), z: Math.sin(i / 13) }, [])
      const { hero, boss } = a
      separation = Math.min(separation, Math.hypot(hero.x - boss.x, hero.z - boss.z))
      radius = Math.max(radius, Math.hypot(hero.x, hero.z), Math.hypot(boss.x, boss.z))
      expect(hero.yaw).toBeCloseTo(Math.atan2(boss.x - hero.x, boss.z - hero.z))
    }
    expect(radius).toBeLessThanOrEqual(ARENA_RADIUS + 1e-8)
    expect(separation).toBeGreaterThanOrEqual(1.18 - 1e-8)
  })

  it('reproduces the same inputs from a serialized pause at different display rates', () => {
    const a = createArena(8, false, 'hammer')
    stepArena(a, 0.5, forward, ['light'])
    const b = JSON.parse(JSON.stringify(a)) as Arena
    const cues = stepArena(a, 3, forward, ['heavy'])
    const frames = Array.from({ length: 90 }, (_, i) => stepArena(b, 1 / 30, forward, i ? [] : ['heavy'])).flat()
    expect(frames).toEqual(cues)
    expect(a).toEqual(b)
  })
})

describe('Stamina, armor and weapon timing', () => {
  it.each([['light', 0.22], ['heavy', 0.5]] as const)('%s hits once on the animation contact frame', (action, time) => {
    const a = melee()
    step(a, time - 0.01, action)
    expect(a.boss.hp).toBe(a.boss.maxHp)
    expect(step(a, 0.02).map(e => e.type)).toContain('hit')
    expect(step(a, 1).map(e => e.type)).not.toContain('hit')
  })

  it('lets a glaive reach across the distance missed by the other weapons', () => {
    const result = weapons.map(w => {
      const a = melee(w)
      a.hero.z = a.boss.z + 2.45
      return step(a, 0.25, 'light').some(e => e.type === 'hit')
    })
    expect(result).toEqual([false, true, false])
  })

  it('rewards two quick hits followed by a third cut or a crushing finisher', () => {
    const a = melee()
    const first = step(a, 0.5, 'light').find(e => e.type === 'hit')!
    step(a, 0.5, 'light')
    const b = JSON.parse(JSON.stringify(a)) as Arena
    const third = step(a, 0.5, 'light').find(e => e.type === 'hit')!
    expect(third.amount).toBeGreaterThan(first.amount!)
    step(b, 0.8, 'heavy')
    expect(b.armor).toBeLessThan(a.armor)
    expect(b.combo).toBe(3)
    step(b, 2)
    expect(b.combo).toBe(0)
    expect(b.bestCombo).toBe(3)
  })

  it('breaks armor, opens a damage window and restores the boss stance', () => {
    const a = melee('hammer')
    step(a, 0.5, 'light')
    step(a, 0.5, 'light')
    const armored = step(a, 0.8, 'heavy').find(e => e.type === 'hit')!
    const cues = [...step(a, 0.8, 'heavy'), ...step(a, 0.8, 'heavy')]
    expect(cues.filter(e => e.type === 'break')).toHaveLength(1)
    expect(a.boss.pose).toBe('stagger')
    expect(step(a, 0.8, 'heavy').find(e => e.type === 'hit')!.amount).toBeGreaterThan(armored.amount!)
    step(a, 1.2)
    expect(a.armor).toBe(100)
    expect(a.stagger).toBe(0)
  })

  it('cannot start a costly move without stamina, and walking regenerates it', () => {
    const a = melee()
    a.stamina = 4
    expect(step(a, 0, 'heavy', 'dodge', 'light')).toEqual([])
    stepArena(a, 1, forward, [])
    expect(a.stamina).toBeGreaterThan(24)
    expect(step(a, 0, 'dodge')[0].type).toBe('dodge')
  })

  it('buffers one late attack without duplicating a tap or chaining stale input', () => {
    const a = melee()
    step(a, 0.1, 'light')
    step(a, 0.45, 'heavy')
    expect(a.hero.pose).toBe('fighter')
    step(a, 0.4, 'light')
    const cues = step(a, 1, 'heavy', 'heavy')
    expect(cues.filter(e => e.type === 'heavy')).toHaveLength(1)
    expect(cues.filter(e => e.type === 'hit')).toHaveLength(1)
    expect(a.hero.pose).toBe('fighter')
  })
})

describe('Defending an actual telegraphed attack', () => {
  it.each([false, true])('keeps a same-frame tap through the final parry tick (story=%s)', story => {
    const lastTick = story ? 42 : 27
    const sweep = (ticks: number) => {
      const a = firstSweep(0.5, story)
      const remaining = Math.ceil(a.tells[0].eta * 120 - 1e-9)
      step(a, (remaining - ticks) / 120)
      return a
    }
    const onTime = sweep(lastTick)
    step(onTime, 0.1, 'guard', 'release')
    const cues = step(onTime, (lastTick - 12) / 120)
    expect(cues.filter(e => e.type === 'parry')).toHaveLength(1)
    expect(onTime.damage).toBe(0)
    step(onTime, 1 / 120)
    expect(onTime.hero.pose).toBe('fighter')

    const early = sweep(lastTick + 1)
    step(early, 0.1, 'guard', 'release')
    step(early, (lastTick - 11) / 120, 'guard', 'release')
    expect(early.parries).toBe(0)
    expect(early.damage).toBeGreaterThan(0)
  })

  it('a quick tap can parry, even when press and release arrive together', () => {
    const a = firstSweep(0.09)
    const cues = step(a, 0.3, 'guard', 'release')
    expect(cues.filter(e => e.type === 'parry')).toHaveLength(1)
    expect(a.parries).toBe(1)
    expect(a.damage).toBe(0)
    expect(a.charge).toBe(20)
    expect(a.hero.pose).toBe('fighter')
    expect(arenaGuide(a)).toBe('Counter now')
    expect(step(a, 0.5, 'light').find(e => e.type === 'hit')!.amount).toBeGreaterThan(10)
  })

  it('holding early pays stamina, repeated guard inputs cannot reset the parry window', () => {
    const a = firstSweep(0.55)
    step(a, 0.4, 'guard')
    const cues = step(a, 0.3, 'guard', 'guard')
    expect(cues.some(e => e.type === 'block')).toBe(true)
    expect(a.stamina).toBe(72)
    expect(a.damage).toBe(0)
    expect(a.parries).toBe(0)
  })

  it('extends the parry window in story mode', () => {
    const normal = firstSweep(0.3)
    const story = firstSweep(0.3, true)
    step(normal, 0.45, 'guard')
    step(story, 0.45, 'guard')
    expect(normal.parries).toBe(0)
    expect(story.parries).toBe(1)
  })

  it('a precisely timed sidestep charges the ultimate, a blind one does not', () => {
    const a = firstSweep(0.2)
    const cues = step(a, 0.4, 'dodge')
    expect(cues.filter(e => e.type === 'perfect')).toHaveLength(1)
    expect(a.damage).toBe(0)
    expect(a.dodges).toBe(1)
    expect(a.charge).toBe(16)
    const b = melee()
    step(b, 0.4, 'dodge')
    expect(b.charge).toBe(0)
  })
})

describe('Ground warnings and escalation', () => {
  it('uses the same geometric bounds as the displayed warnings', () => {
    const t: ArenaTell = {
      x: 0, z: 0, kind: 'line', attack: 'charge', yaw: Math.PI / 2, radius: 0.8,
      length: 3, halfAngle: 0, inner: 0, duration: 1, eta: 1, linger: 0, parryable: true,
    }
    expect(insideTell(t, { x: 2, z: 0.79 })).toBe(true)
    expect(insideTell(t, { x: 2, z: 0.81 })).toBe(false)
    expect(insideTell(t, { x: -0.1, z: 0 })).toBe(false)
    expect(insideTell(t, { x: 3.1, z: 0 })).toBe(false)
    expect(insideTell({ ...t, kind: 'ring', inner: 0.35 }, still)).toBe(false)
    expect(insideTell({ ...t, kind: 'ring', inner: 0.35 }, { x: 0.6, z: 0 })).toBe(true)
    expect(insideTell({ ...t, kind: 'cone', halfAngle: 1 }, { x: 0, z: 0.5 })).toBe(false)
  })

  it('locks the telegraph instead of tracking the player during windup', () => {
    const a = firstSweep(0.75)
    const { yaw, x, z } = a.tells[0]
    stepArena(a, 0.45, { x: 1, z: 0 }, [])
    expect(a.tells[0]).toMatchObject({ yaw, x, z })
    expect(a.boss.yaw).toBe(yaw)
  })

  it('persists the Jester’s burning circles and expires them after the stated lifetime', () => {
    const a = createArena(4, false, 'blade')
    a.boss.hp = 100
    const cues = step(a, 1.4)
    expect(cues.filter(e => e.type === 'phase')).toHaveLength(1)
    expect(a.tells.some(t => t.attack === 'rain' && t.linger > 0)).toBe(true)
    step(a, 1.3, 'guard')
    expect(a.damage).toBeGreaterThan(0)
    const damage = a.damage
    step(a, 1)
    expect(a.damage).toBeGreaterThan(damage)
    step(a, 1.6)
    expect(a.tells.every(t => t.attack !== 'rain')).toBe(true)
  })

  it('resolves an overlapping Sovereign volley as a single impact', () => {
    const a = melee()
    a.chapter = 9
    a.phase = 2
    a.sim.pattern = 3
    a.sim.nextAttack = 0
    step(a, 0.2)
    expect(a.tells).toHaveLength(3)
    const cues = step(a, 1.1)
    expect(cues.filter(e => e.type === 'slam')).toHaveLength(1)
    expect(cues.filter(e => e.type === 'hurt')).toHaveLength(1)
  })
})

describe('Ultimate effects', () => {
  it('Echo Storm closes distance, hits three times and cannot spend the same charge twice', () => {
    const a = createArena(4, false, 'blade')
    expect(step(a, 0, 'special')).toEqual([])
    a.charge = 100
    const cues = step(a, 0.9, 'special', 'special')
    expect(cues.filter(e => e.type === 'hit')).toHaveLength(3)
    expect(a.hero.z).toBeLessThan(0)
    expect(a.specials).toBe(1)
    expect(a.charge).toBe(0)
    expect(a.special).toBe(0)
  })

  it('Moonfall restores health and cancels both active and pending attacks', () => {
    const a = createArena(4, false, 'glaive')
    a.boss.hp = 200
    step(a, 3.5)
    expect(a.tells.some(t => !t.eta)).toBe(true)
    const before = a.hero.hp
    a.charge = 100
    step(a, 0.5, 'special')
    expect(a.hero.hp).toBe(Math.min(before + 18, a.hero.maxHp))
    expect(a.tells).toEqual([])
  })

  it('Kingsbane forces a stagger through intact armor', () => {
    const a = melee('hammer')
    a.charge = 100
    const cues = step(a, 0.55, 'special')
    expect(cues.filter(e => e.type === 'break')).toHaveLength(1)
    expect(a.armor).toBe(0)
    expect(a.stagger).toBeGreaterThan(2.6)
  })
})

// A replay reads forecasts and positions, just like the HUD. No simulated
// result is forced, and the opponent is never paused during these trials.
type Strategy = 'counter' | 'light' | 'heavy' | 'mash'
function replay(chapter: number, story: boolean, weapon: Weapon, strategy: Strategy, fps = 30) {
  const a = createArena(chapter, story, weapon)
  const events: ArenaEvent[] = []
  let holding = false
  for (let tick = 0; tick < fps * 90 && a.status === 'running'; tick++) {
    const { hero, boss } = a
    const dx = boss.x - hero.x
    const dz = boss.z - hero.z
    const d = Math.hypot(dx, dz)
    let move = d > 1.55 ? { x: dx / d, z: dz / d } : still
    const actions: ArenaAction[] = []
    if (strategy === 'light' || strategy === 'heavy') actions.push(strategy)
    else if (strategy === 'mash') actions.push('light', 'heavy', 'special')
    else {
      const danger = a.tells.find(t => t.eta > 0 && insideTell(t, hero))
      const fire = a.tells.find(t => !t.eta && insideTell(t, hero))
      if (holding && !danger) {
        actions.push('release')
        holding = false
      }
      if (a.charge >= 100) actions.push('special')
      if (danger && danger.eta < 0.22) {
        if (danger.parryable) {
          if (!holding) actions.push('guard')
          holding = true
        } else {
          move = { x: -dz / d, z: dx / d }
          if (hero.pose !== 'evade') actions.push('dodge')
        }
      } else if (fire) move = { x: -dz / d, z: dx / d }
      else if (hero.pose === 'fighter' && d < 1.95 && a.stamina >= 30) {
        const heavy = a.armor > 0 && !a.stagger
        if (!danger || danger.eta > (heavy ? 0.85 : 0.55)) actions.push(heavy ? 'heavy' : 'light')
      }
    }
    events.push(...stepArena(a, 1 / fps, move, actions))
  }
  return { a, events }
}

describe.each([4, 8, 9])('Arena chapter index %i', chapter => {
  it.each(weapons)('%s can win both phases at multiple refresh rates in both modes', weapon => {
    for (const story of [false, true]) {
      for (const fps of [24, 30, 60, 120]) {
        const { a, events } = replay(chapter, story, weapon, 'counter', fps)
        expect(a.status).toBe('won')
        expect(a.boss.hp).toBe(0)
        expect(a.hero.hp).toBeGreaterThan(0)
        expect(a.parries + a.dodges).toBeGreaterThan(0)
        expect(a.specials).toBeGreaterThan(0)
        expect(a.time).toBeGreaterThan(24)
        expect(a.time).toBeLessThan(50)
        expect(events.filter(e => e.type === 'phase')).toHaveLength(1)
        expect(events.filter(e => e.type === 'win')).toHaveLength(1)
        expect(step(a, 1, 'light', 'special')).toEqual([])
      }
    }
  })

  it.each(weapons)('%s cannot win by pursuing and mashing attacks', weapon => {
    for (const story of [false, true]) {
      for (const style of ['light', 'heavy', 'mash'] as const) {
        for (const fps of [24, 30, 60, 120]) {
          const { a, events } = replay(chapter, story, weapon, style, fps)
          expect(a.status).toBe('lost')
          expect(a.hero.hp).toBe(0)
          expect(a.boss.hp).toBeGreaterThan(0)
          expect(events.filter(e => e.type === 'fail')).toHaveLength(1)
          expect(step(a, 1, 'special')).toEqual([])
        }
      }
    }
  })
})
