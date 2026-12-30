import type { Weapon } from './contract'

export type ArenaAction = 'light' | 'heavy' | 'dodge' | 'guard' | 'release' | 'special'
export type ArenaPoint = { x: number, z: number }
export type HeroPose = 'fighter' | 'light' | 'heavy' | 'guard' | 'evade' | 'hit' | 'special'
export type BossPose = 'fighter' | 'windup' | 'slam' | 'stagger'
export type ArenaAttack = 'sweep' | 'charge' | 'nova' | 'ring' | 'rain'

/** Face yaw = atan2(dx,dz), zero points along +Z. Elapsed pose time in seconds. */
interface Actor<Pose> extends ArenaPoint {
  yaw: number
  pose: Pose
  elapsed: number
  moving: boolean
  hp: number
  maxHp: number
}

/** Ground footprints. Radius/inner form an annulus. Cone spans yaw +/- halfAngle.
 * A line extends forward along yaw for length metres, radius is half-width.
 * eta counts down to a single impact. linger > 0 leaves a burning footprint. */
export interface ArenaTell extends ArenaPoint {
  kind: 'circle' | 'cone' | 'line' | 'ring'
  attack: ArenaAttack
  yaw: number
  radius: number
  inner: number
  halfAngle: number
  length: number
  eta: number
  duration: number
  linger: number
  parryable: boolean
}

export interface ArenaEvent extends ArenaPoint {
  type: 'light' | 'heavy' | 'dodge' | 'guard' | 'block' | 'parry' | 'perfect' | 'break'
    | 'hit' | 'hurt' | 'windup' | 'slam' | 'phase' | 'ready' | 'special' | 'win' | 'fail'
  amount?: number
  attack?: ArenaAttack
}

export interface Arena {
  chapter: number
  storyMode: boolean
  weapon: Weapon
  status: 'running' | 'won' | 'lost'
  time: number
  hero: Actor<HeroPose>
  boss: Actor<BossPose>
  bossName: string
  phase: 1 | 2
  tells: ArenaTell[]
  /** Stamina, armor and charge are percentages. */
  stamina: number
  armor: number
  charge: number
  combo: number
  bestCombo: number
  parries: number
  dodges: number
  specials: number
  damage: number
  score: number
  /** Seconds of vulnerability, invulnerability and ultimate remaining. */
  stagger: number
  invulnerable: number
  special: number
  /** Fixed-step state lives here so a replay or pause can be copied exactly. */
  sim: {
    tick: number
    fraction: number
    velocity: ArenaPoint
    dodge: ArenaPoint
    hold: boolean
    guardAt: number
    nextGuard: number
    regenAt: number
    comboUntil: number
    chain: number
    queued: ArenaAction | null
    queueUntil: number
    nextAttack: number
    pattern: number
    burnAt: number
    counterUntil: number
    attack?: ArenaAttack
    aim: number
    lunge: number
    dodgeThreat: boolean
  }
}

export const ARENA_RADIUS = 4.15
const HZ = 120
const DT = 1 / HZ
const GAP = 1.18
const STILL = { x: 0, z: 0 }

const profiles = {
  blade:  { reach: 2.15, light: 11, heavy: 24, crush: 31, name: 'Echo Storm' },
  glaive: { reach: 2.65, light: 10, heavy: 21, crush: 27, name: 'Moonfall' },
  hammer: { reach: 1.95, light: 10, heavy: 27, crush: 39, name: 'Kingsbane' },
}

export function createArena(chapter: number, storyMode: boolean, weapon: Weapon): Arena {
  const hp = storyMode ? 115 : 100
  const maxHp = Math.round((chapter === 9 ? 735 : chapter === 8 ? 685 : 620) * (storyMode ? 0.94 : 1))
  return {
    chapter, weapon, storyMode, status: 'running', time: 0,
    hero: { x: 0, z: 2.45, yaw: Math.PI, pose: 'fighter', elapsed: 0, moving: false, hp, maxHp: hp },
    boss: { x: 0, z: -2.25, yaw: 0, pose: 'fighter', elapsed: 0, moving: false, hp: maxHp, maxHp },
    bossName: chapter === 9 ? 'Relay Sovereign' : chapter === 8 ? 'Moonlit Captain' : 'Candle Jester',
    phase: 1, tells: [], stamina: 100, armor: 100, charge: 0, combo: 0, bestCombo: 0,
    parries: 0, dodges: 0, specials: 0, damage: 0, score: 0, stagger: 0, invulnerable: 0, special: 0,
    sim: {
      tick: 0, fraction: 0, velocity: { ...STILL }, dodge: { ...STILL },
      hold: false, guardAt: -1, nextGuard: 0, regenAt: 0, comboUntil: 0,
      chain: 0, queued: null, queueUntil: 0, nextAttack: 1.3, pattern: 0, burnAt: 0, counterUntil: 0,
      aim: 0, lunge: 0, dodgeThreat: false,
    },
  }
}

function distance(a: Arena) {
  return Math.hypot(a.hero.x - a.boss.x, a.hero.z - a.boss.z)
}

function confine(p: ArenaPoint) {
  const r = Math.hypot(p.x, p.z)
  if (r > ARENA_RADIUS) {
    p.x *= ARENA_RADIUS / r
    p.z *= ARENA_RADIUS / r
  }
}

function moveBy(p: ArenaPoint, yaw: number, meters: number) {
  p.x += Math.sin(yaw) * meters
  p.z += Math.cos(yaw) * meters
  confine(p)
}

function face(a: Arena) {
  const { hero, boss } = a
  hero.yaw = Math.atan2(boss.x - hero.x, boss.z - hero.z)
  boss.yaw = boss.pose === 'windup' || boss.pose === 'slam' ? a.sim.aim
    : Math.atan2(hero.x - boss.x, hero.z - boss.z)
}

function locomotion(a: Arena, move: ArenaPoint) {
  const { hero, boss, sim } = a
  const v = sim.velocity
  const n = Math.max(1, Math.hypot(move.x, move.z))
  const speed = hero.pose === 'fighter' ? 4.45 : hero.pose === 'guard' ? 2.05
    : hero.pose === 'light' ? 2.3 : hero.pose === 'heavy' ? 1.3 : 0
  v.x += (move.x * speed / n - v.x) * 0.18
  v.z += (move.z * speed / n - v.z) * 0.18
  hero.moving = Math.hypot(v.x, v.z) > 0.2
  hero.x += v.x * DT
  hero.z += v.z * DT
  if (hero.pose === 'evade') {
    const dash = Math.max(0, 1 - hero.elapsed / 0.46) * 10.8 * DT
    hero.x += sim.dodge.x * dash
    hero.z += sim.dodge.z * dash
  }
  if (a.special && a.weapon === 'blade' && distance(a) > 1.3) {
    moveBy(hero, hero.yaw, Math.min(distance(a) - 1.3, 26 * DT))
  }
  confine(hero)

  const gap = distance(a)
  boss.moving = boss.pose === 'fighter' && gap > 1.68 && a.time > 0.3
  if (boss.moving) moveBy(boss, boss.yaw, DT * (a.chapter === 8 ? 2.65 : 2.07) * (a.phase === 2 ? 1.22 : 1))
  if (boss.pose === 'slam' && boss.elapsed >= 0.267 && boss.elapsed < 0.517) {
    moveBy(boss, sim.aim, sim.lunge * DT * 4)
  }
  // Let the runner slide around a shoulder rather than cross through it.
  // If the rim pins the runner, transfer the remaining separation to the boss.
  const overlap = GAP - distance(a)
  if (overlap > 0) {
    moveBy(hero, Math.atan2(hero.x - boss.x, hero.z - boss.z), overlap)
    const left = GAP - distance(a)
    if (left > 0) moveBy(boss, Math.atan2(boss.x - hero.x, boss.z - hero.z), left)
  }
  face(a)
}

const clip: Record<HeroPose, number> = {
  fighter: Infinity, light: 0.5, heavy: 0.8, evade: 0.6,
  hit: 0.43, guard: Infinity, special: 0.8,
}

const cost = { light: 6, heavy: 18, dodge: 24 }

function pose(hero: Arena['hero'], next: HeroPose) {
  hero.pose = next
  hero.elapsed = 0
}

function gain(a: Arena, value: number, events: ArenaEvent[]) {
  if (a.charge >= 100 || a.special > 0) return
  a.charge = Math.min(100, a.charge + value)
  if (a.charge === 100) events.push({ type: 'ready', x: a.hero.x, z: a.hero.z })
}

function stagger(a: Arena, seconds: number, events: ArenaEvent[]) {
  const { boss } = a
  if (!a.stagger) events.push({ type: 'break', x: boss.x, z: boss.z })
  a.stagger = Math.max(a.stagger, seconds)
  a.armor = 0
  boss.pose = 'stagger'
  boss.elapsed = 0
  a.tells = a.tells.filter(t => t.eta <= 0)
}

function strikeBoss(a: Arena, damage: number, crush: number, events: ArenaEvent[]) {
  const { boss, sim } = a
  const bonus = a.time < sim.counterUntil
  const amount = Math.min(boss.hp, Math.round(damage * (a.special ? 1 : bonus ? 1.55 : a.stagger ? 1.3 : 0.45)))
  sim.counterUntil = 0
  boss.hp -= amount
  a.combo++
  a.bestCombo = Math.max(a.bestCombo, a.combo)
  sim.comboUntil = a.time + 1.55
  a.score += amount * 10 + Math.min(10, a.combo) * 5
  events.push({ type: 'hit', x: boss.x, z: boss.z, amount })
  if (!boss.hp) {
    a.status = 'won'
    a.score += 500 + Math.round(300 * a.hero.hp / a.hero.maxHp)
    a.tells = []
    events.push({ type: 'win', x: boss.x, z: boss.z })
  } else if (!a.stagger) {
    a.armor = Math.max(0, a.armor - crush)
    if (!a.armor) stagger(a, a.storyMode ? 2.7 : 2.2, events)
  }
}

function crossing(elapsed: number, contact: number) {
  return elapsed + 1e-9 >= contact && elapsed - DT + 1e-9 < contact
}

function ultimate(a: Arena, events: ArenaEvent[]) {
  const { hero, boss, sim } = a
  if (a.weapon === 'blade') {
    if (crossing(hero.elapsed, 0.28) || crossing(hero.elapsed, 0.46) || crossing(hero.elapsed, 0.67)) {
      strikeBoss(a, 24, 0, events)
    }
  } else if (a.weapon === 'glaive' && crossing(hero.elapsed, 0.4)) {
    // Wash the floor clean, including an attack already in flight.
    a.tells = []
    if (!a.stagger) {
      boss.pose = 'fighter'
      boss.elapsed = 0
      sim.nextAttack = a.time + 1.15
    }
    hero.hp = Math.min(hero.maxHp, hero.hp + 18)
    strikeBoss(a, 45, 0, events)
  } else if (a.weapon === 'hammer' && crossing(hero.elapsed, 0.5)) {
    strikeBoss(a, 35, 0, events)
    if (boss.hp > 0) stagger(a, 2.8, events)
  }
}

function contact(a: Arena, events: ArenaEvent[]) {
  const { hero, sim } = a
  if (hero.pose === 'special') return ultimate(a, events)
  const heavy = hero.pose === 'heavy'
  if (!heavy && hero.pose !== 'light') return
  const frame = heavy ? 0.5 : 0.22
  if (!crossing(hero.elapsed, frame)) return
  const p = profiles[a.weapon]
  if (distance(a) > p.reach + (heavy ? 0.15 : 0)) {
    sim.chain = 0
    return
  }
  // A third light cuts twice as deep. Alternating into heavy after two
  // quick hits trades the finisher for additional armor damage.
  const finisher = sim.chain === 2
  const damage = heavy ? p.heavy : p.light * (finisher ? 2 : 1)
  const crush = heavy ? p.crush + (finisher ? 15 : sim.chain ? 0 : -6) : finisher ? 14 : 5
  sim.chain = heavy || finisher ? 0 : sim.chain + 1
  gain(a, heavy || finisher ? 8 : 4, events)
  strikeBoss(a, damage, crush, events)
}

export function insideTell(t: ArenaTell, p: ArenaPoint) {
  const dx = p.x - t.x
  const dz = p.z - t.z
  const along = Math.sin(t.yaw) * dx + Math.cos(t.yaw) * dz
  if (t.kind === 'line') {
    return along >= 0 && along <= t.length && Math.abs(dx * Math.cos(t.yaw) - dz * Math.sin(t.yaw)) <= t.radius
  }
  const d = Math.hypot(dx, dz)
  if (d > t.radius || d < t.inner) return false
  return t.kind !== 'cone' || along >= d * Math.cos(t.halfAngle)
}

function guard(a: Arena, events: ArenaEvent[]) {
  pose(a.hero, 'guard')
  events.push({ type: 'guard', x: a.hero.x, z: a.hero.z })
}

export function parryWindow(a: Pick<Arena, 'storyMode'>) {
  return a.storyMode ? 0.35 : 0.23
}

function canParry(a: Arena) {
  return a.sim.guardAt >= 0 && a.time - a.sim.guardAt <= parryWindow(a) + 1e-9
}

function input(a: Arena, action: ArenaAction, move: ArenaPoint, events: ArenaEvent[]) {
  const { hero, sim } = a
  if (action === 'release') {
    sim.hold = false
    // Preserve the opening parry frames even when a tap and its release
    // arrive within one display frame. Strikes can still cancel the guard.
    if (hero.pose === 'guard' && !canParry(a)) pose(hero, 'fighter')
    return
  }
  const free = hero.pose === 'fighter' || hero.pose === 'guard'
  const canCancel = (hero.pose === 'light' && hero.elapsed >= 0.22) || (hero.pose === 'heavy' && hero.elapsed >= 0.5)
  if (action === 'guard') {
    if (sim.hold) return
    sim.hold = true
    // A second tap may hold the guard, but cannot move its opening time.
    if (a.time >= sim.nextGuard) sim.guardAt = a.time
    sim.nextGuard = a.time + 0.62
    sim.queued = null
    if (hero.pose === 'fighter' || canCancel) guard(a, events)
    return
  }
  if (action === 'special') {
    if (a.charge < 100 || a.special) return
    pose(hero, 'special')
    a.special = a.invulnerable = clip.special
    a.charge = 0
    a.specials++
    a.stamina = Math.min(100, a.stamina + 26)
    sim.velocity.x = sim.velocity.z = 0
    sim.queued = null
    events.push({ type: 'special', x: hero.x, z: hero.z })
    return
  }
  if (!free && !(action === 'dodge' && canCancel)) {
    if (clip[hero.pose] - hero.elapsed < 0.16) {
      sim.queued = action
      sim.queueUntil = a.time + 0.17
    }
    return
  }
  if (a.stamina < cost[action]) return
  a.stamina -= cost[action]
  sim.queued = null
  if (action === 'dodge') {
    const len = Math.hypot(move.x, move.z)
    sim.dodge.x = len > 0.1 ? move.x / len : Math.cos(hero.yaw)
    sim.dodge.z = len > 0.1 ? move.z / len : -Math.sin(hero.yaw)
    sim.dodgeThreat = a.tells.some(t => t.eta > 0 && t.eta <= (a.storyMode ? 0.39 : 0.27) && insideTell(t, hero))
    a.invulnerable = a.storyMode ? 0.49 : 0.39
    sim.velocity.x = sim.velocity.z = 0
    pose(hero, 'evade')
  } else pose(hero, action)
  sim.regenAt = a.time + clip[hero.pose] + 0.1
  events.push({ type: action, x: hero.x, z: hero.z })
}

function timers(a: Arena, move: ArenaPoint, events: ArenaEvent[]) {
  const { sim, hero, boss } = a
  if (hero.pose === 'guard' && !sim.hold && !canParry(a)) pose(hero, 'fighter')
  a.invulnerable = Math.max(0, a.invulnerable - DT)
  a.special = a.special <= DT + 1e-9 ? 0 : a.special - DT
  if (a.time > sim.comboUntil) {
    a.combo = 0
    sim.chain = 0
  }
  if (a.time >= sim.regenAt && hero.pose === 'fighter') {
    a.stamina = Math.min(100, a.stamina + DT * (a.storyMode ? 40 : 32))
  }
  if (hero.elapsed + 1e-9 >= clip[hero.pose]) {
    pose(hero, 'fighter')
    const queued = sim.queued
    sim.queued = null
    if (queued && a.time <= sim.queueUntil) input(a, queued, move, events)
    if (hero.pose === 'fighter' && sim.hold) guard(a, events)
  }
  if (a.stagger > 0) {
    a.stagger = Math.max(0, a.stagger - DT)
    if (!a.stagger) {
      a.armor = 100
      boss.pose = 'fighter'
      boss.elapsed = 0
      sim.nextAttack = a.time + 0.52
    }
  }
}

function hurt(a: Arena, damage: number, burn: boolean, events: ArenaEvent[]) {
  const { hero, sim } = a
  if (a.invulnerable > 0) return
  const amount = Math.min(hero.hp, damage)
  hero.hp -= amount
  a.damage += amount
  a.combo = sim.chain = 0
  sim.counterUntil = 0
  sim.queued = null
  a.invulnerable = burn ? 0.42 : 0.76
  if (!burn) {
    pose(hero, 'hit')
    moveBy(hero, hero.yaw, -0.32)
  }
  events.push({ type: 'hurt', x: hero.x, z: hero.z, amount })
  if (!hero.hp) {
    a.status = 'lost'
    a.tells = []
    events.push({ type: 'fail', x: hero.x, z: hero.z })
  }
}

function defend(a: Arena, t: ArenaTell, events: ArenaEvent[]) {
  const { hero, sim } = a
  if (a.invulnerable > 0) {
    if (hero.pose === 'evade' && sim.dodgeThreat) {
      sim.dodgeThreat = false
      a.dodges++
      a.score += 90
      sim.counterUntil = a.time + 1.3
      a.stamina = Math.min(100, a.stamina + 14)
      gain(a, 16, events)
      events.push({ type: 'perfect', x: hero.x, z: hero.z })
    }
    return
  }
  if (!insideTell(t, hero)) return
  if (hero.pose === 'guard' && t.parryable) {
    if (canParry(a)) {
      sim.guardAt = -1
      a.parries++
      a.score += 120
      sim.counterUntil = a.time + 1.3
      a.stamina = Math.min(100, a.stamina + 20)
      gain(a, 20, events)
      events.push({ type: 'parry', x: hero.x, z: hero.z })
      a.armor = Math.max(0, a.armor - 45)
      if (!a.armor) stagger(a, 2.35, events)
      return
    }
    if (a.stamina >= 28) {
      a.stamina -= 28
      events.push({ type: 'block', x: hero.x, z: hero.z })
      return
    }
  }
  const damage = (a.chapter === 9 ? 23 : a.chapter === 8 ? 21 : 18) + (a.phase === 2 ? 3 : 0)
  hurt(a, a.storyMode ? Math.round(damage * 0.82) : damage, false, events)
}

const jester: ArenaAttack[][] = [
  ['sweep', 'rain', 'sweep', 'nova', 'sweep'],
  ['rain', 'charge', 'sweep', 'rain', 'nova', 'ring'],
]
const captain: ArenaAttack[][] = [
  ['charge', 'sweep', 'nova', 'charge', 'sweep'],
  ['sweep', 'charge', 'charge', 'nova', 'sweep', 'ring'],
]
const sovereign: ArenaAttack[][] = [
  ['nova', 'ring', 'charge', 'sweep', 'rain'],
  ['rain', 'nova', 'ring', 'charge', 'sweep', 'nova', 'charge'],
]

// Every visual warning is the exact footprint used for contact. Lock it
// once so the boss cannot silently rotate a strike after the player moves.
function warn(a: Arena, events: ArenaEvent[]) {
  const { hero, boss, sim } = a
  const sequence = (a.chapter === 9 ? sovereign : a.chapter === 8 ? captain : jester)[a.phase - 1]
  let attack = sequence[sim.pattern++ % sequence.length]
  if (distance(a) > 3.1 && (attack === 'sweep' || attack === 'nova')) {
    attack = a.chapter === 4 ? 'rain' : 'charge'
  }
  const enraged = a.phase === 2
  const duration = (attack === 'rain' ? 1.34 : attack === 'sweep' ? 1.13 : 1.22)
    + (a.storyMode ? 0.29 : 0) - (enraged ? 0.11 : 0)
  const origin: ArenaTell = {
    kind: 'circle', attack, x: boss.x, z: boss.z, yaw: boss.yaw,
    radius: 3.04, inner: 0, halfAngle: 0, length: 0,
    eta: duration, duration, linger: 0, parryable: false,
  }
  sim.aim = boss.yaw
  sim.lunge = 0
  sim.attack=attack
  boss.pose = 'windup'
  boss.elapsed = 0
  boss.moving = false
  if (attack === 'charge') {
    origin.kind = 'line'
    origin.radius = 0.88
    origin.length = Math.min(8.3, distance(a) + 1.35)
    origin.parryable = true
    sim.lunge = Math.min(5.6, Math.max(0, distance(a) - 1.35))
  } else if (attack === 'sweep') {
    origin.kind = 'cone'
    origin.radius = 3.1
    origin.halfAngle = enraged ? 1.42 : 1.08
    origin.parryable = true
  } else if (attack === 'ring') {
    origin.kind = 'ring'
    origin.inner = 1.87
    origin.radius = enraged ? 5.15 : 4.55
  } else if (attack === 'rain') {
    origin.x = hero.x
    origin.z = hero.z
    origin.radius = 1.55
    origin.linger = a.storyMode ? 1.2 : enraged ? 2.45 : 1.8
  }
  a.tells.push(origin)
  if (enraged && !a.storyMode) {
    if (attack === 'rain') {
      const flank = { ...origin }
      moveBy(flank, boss.yaw + (sim.pattern % 2 ? 1 : -1) * Math.PI / 2, 2.55)
      if (Math.hypot(flank.x - origin.x, flank.z - origin.z) > 1.55) a.tells.push(flank)
    }
    if (attack === 'charge') {
      // Captain calls a parallel lance. The Sovereign splits the beam.
      const flank = { ...origin }
      if (a.chapter === 8) {
        moveBy(flank, sim.aim + (sim.pattern % 2 ? 1 : -1) * Math.PI / 2, 2.45)
        a.tells.push(flank)
      } else if (a.chapter === 9) {
        a.tells.push({ ...origin, yaw: sim.aim - 0.93 }, { ...origin, yaw: sim.aim + 0.93 })
      }
    }
  }
  events.push({ type: 'windup', attack, x: origin.x, z: origin.z })
}

function behavior(a: Arena, events: ArenaEvent[]) {
  const { boss, sim } = a
  if (a.phase === 1 && boss.hp <= boss.maxHp * 0.54) {
    a.phase = 2
    sim.pattern = 0
    events.push({ type: 'phase', x: boss.x, z: boss.z })
  }
  if (boss.pose === 'stagger') return
  if (boss.pose === 'windup') {
    const tell = a.tells.find(t => t.eta > 0)
    if (tell && tell.eta <= 0.267 + DT) {
      boss.pose = 'slam'
      boss.elapsed = 0
    }
  } else if (boss.pose === 'slam' && boss.elapsed >= 0.6) {
    boss.pose = 'fighter'
    boss.elapsed = 0
    sim.nextAttack = a.time + (a.phase === 1 ? 0.95 : 0.62) + (a.storyMode ? 0.33 : 0)
  } else if (boss.pose === 'fighter' && a.time >= sim.nextAttack) warn(a, events)
}

function threats(a: Arena, events: ArenaEvent[]) {
  let impact: ArenaTell | undefined
  for (const t of a.tells) {
    if (t.eta > 0) {
      t.eta = t.eta <= DT + 1e-9 ? 0 : t.eta - DT
      if (t.eta === 0 && (!impact || insideTell(t, a.hero))) impact = t
    } else if (t.linger > 0) {
      t.linger = Math.max(0, t.linger - DT)
      if (a.time >= a.sim.burnAt && insideTell(t, a.hero)) {
        hurt(a, a.storyMode ? 4 : 7, true, events)
        a.sim.burnAt = a.time + 0.72
      }
    }
  }
  if (impact && a.status === 'running') {
    events.push({ type: 'slam', attack: impact.attack, x: impact.x, z: impact.z })
    a.sim.burnAt = a.time + 0.36
    defend(a, impact, events)
  }
  if (a.tells.length && a.tells.some(t => !t.eta && !t.linger)) {
    a.tells = a.tells.filter(t => t.eta > 0 || t.linger > 0)
  }
}

export function arenaGuide(a: Arena) {
  if (a.status === 'won') return 'Seal broken'
  if (a.status === 'lost') return 'Guard the next blow'
  const p = profiles[a.weapon]
  if (a.special > 0) return p.name
  const danger = a.tells.find(t => t.eta > 0 && insideTell(t, a.hero))
  if (danger) {
    if (danger.parryable) return danger.eta <= parryWindow(a) ? 'Guard now' : 'Guard at impact'
    if (danger.kind === 'ring') return 'Step inside the ring'
    return danger.eta < 0.34 ? 'Dodge now' : 'Leave the warning'
  }
  if (a.tells.some(t => t.eta <= 0 && insideTell(t, a.hero))) return 'Leave the fire'
  if (a.charge >= 100) return p.name + ' ready'
  if (a.stamina < 20) return 'Back away to recover'
  if (distance(a) > p.reach) return 'Move closer'
  if (a.sim.counterUntil > a.time) return 'Counter now'
  return a.stagger ? 'Strike while exposed' : 'Heavy breaks armor'
}

export function stepArena(a: Arena, dt: number, move: ArenaPoint, actions: ArenaAction[]): ArenaEvent[] {
  const events: ArenaEvent[] = []
  if (a.status !== 'running' || !Number.isFinite(dt * HZ) || dt < 0) return events
  if (!Number.isFinite(Math.hypot(move.x, move.z))) move = STILL
  const { sim, hero, boss } = a
  for (const action of actions) input(a, action, move, events)
  const ticks = sim.fraction + dt * HZ
  const count = Math.floor(ticks + 1e-9)
  sim.fraction = Math.max(0, ticks - count)
  for (let i = 0; i < count && a.status === 'running'; i++) {
    a.time = ++sim.tick / HZ
    hero.elapsed += DT
    boss.elapsed += DT
    timers(a, move, events)
    locomotion(a, move)
    contact(a, events)
    if (a.status === 'running') {
      behavior(a, events)
      threats(a, events)
    }
  }
  return events
}
