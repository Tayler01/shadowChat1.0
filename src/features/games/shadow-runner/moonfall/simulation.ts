import { LANE, type Action, type Cue, type Lane, type Run, type Thing, type Weapon } from './contract'
import { buildCourse } from './courses'
import { weaponInfo } from './weapons'

const HZ = 120
const DT = 1 / HZ
const JUMP = 0.8
const SLIDE = 0.7
const STRIKE = 0.5
const SHIFT = 22 / HZ
const BUFFER = 0.14
export const REPLY_WINDOW = .69
export const REPLY_ACTIVE = REPLY_WINDOW-.09
export function canAnswer(r:Run) {
  return r.answerTime>0 && r.answerTime<=REPLY_ACTIVE && r.lane===r.answerLane && !r.rush
}
export const HEAL_MARKS = 18
export const RUSH_COST = 100
export const RUSH_DURATION = 4
const RUSH_BOOST = 0.35
const SHIELD_OPEN = 1.45
const SHIELD_CLOSE = .72
const strikeOpening = (weapon: Weapon) => weapon === 'glaive' ? .74 : .6

export function createRun(chapter: number, storyMode: boolean, weapon: Weapon = 'blade'): Run {
  const { speed, length, things, boss } = buildCourse(chapter, storyMode)
  const maxHealth = storyMode ? 5 : 3
  return {
    chapter, storyMode, weapon, power: 0, charge: 0, rush: 0, rushes: 0, drained: false, flow: 0, bestFlow: 0,
    status: 'running', time: 0, distance: 0, length,
    speed: speed * (storyMode ? 0.8 : 1), x: 0, lane: 0, y: 0,
    jump: 0, slide: 0, strike: 0, hurt: 0, health: maxHealth, maxHealth,
    damage: 0, marks: 0, totalMarks: things.filter(thing => thing.kind === 'mark').length,
    score: 0, combo: 0, bestCombo: 0, perfects: 0, defeats: 0,
    answerTime:0, answers:0, answerLane:0,
    bossName: boss?.name ?? '', bossHp: boss?.hp ?? 0, bossMax: boss?.hp ?? 0,
    bossActive: false, failedBoss: false, things,
    timers: {
      tick: 0, remainder: 0, next: 0, bossAt: things.find(thing => thing.kind === 'boss')?.at ?? 0,
      chargeUnits: 0, rushTicks: 0, rushSeal: false,
      shift: 0, fromX: 0, invulnerable: 0,
      bufferedStrike: false, bufferedJump: false, diving: false,
    },
  }
}

function act(run: Run, action: Action, cues: Cue[], buffered = false) {
  const timers = run.timers
  if (action === 'rush') {
    if (run.charge < RUSH_COST || run.rush > 0) return
    run.charge = 0
    timers.chargeUnits = 0
    timers.rushSeal = false
    run.answerTime=0
    run.rush = RUSH_DURATION
    run.rushes++
    cues.push({ type: 'rush' })
    return
  }
  if (action === 'left' || action === 'right') {
    const lane = run.lane + (action === 'left' ? -1 : 1)
    if (lane < -1 || lane > 1) return
    run.lane = lane as Lane
    timers.fromX = run.x
    timers.shift = SHIFT * Math.abs((lane * LANE - run.x) / LANE)
    return
  }
  if (action === 'strike') {
    if (run.answerTime>0 && run.lane===run.answerLane && !run.rush) {
      // Two contacts, one voice. The response is optional and cannot
      // consume another seal or win the fight by tapping in the wrong lane.
      if (!canAnswer(run)) return
      run.answerTime=0
      run.answers++
      run.score+=150
      run.strike=STRIKE
      timers.bufferedStrike=false
      cues.push({type:'reply'})
      if(run.health<run.maxHealth) run.health++
      return
    }
    if (run.strike > 0) {
      if (run.strike <= BUFFER) timers.bufferedStrike = true
      return
    }
    run.strike = STRIKE
    timers.bufferedStrike = false
    // The first blow sends a pulse into the oncoming shield. It recovers
    // before melee range and never counts as a second hit. A swing queued
    // on a preceding obstacle cannot break a shield on the next row.
    const target = approach(run)
    if (target && target.lane === run.lane && target.thing?.shield !== undefined) {
      if (!buffered && target.thing.shield && target.eta >= SHIELD_CLOSE && target.eta <= SHIELD_OPEN) {
        target.thing.shield = false
        run.strike = .27
        cues.push({ type: 'shatter', thing: target.thing })
      } else if (!target.thing.shield && target.eta > strikeOpening(run.weapon)) {
        // A premature follow-up gives the guard time to raise the shield.
        target.thing.shield = true
      }
    }
  } else if (action === 'jump') {
    if (run.jump > 0) {
      if (run.jump <= BUFFER) timers.bufferedJump = true
      return
    }
    run.slide = 0
    run.jump = JUMP
    timers.bufferedJump = false
  } else {
    timers.bufferedJump = false
    if (run.jump > 0) {
      // Fold the ascent onto the same point on the descending arc.
      run.jump = Math.min(run.jump, JUMP - run.jump)
      timers.diving = true
      return
    }
    if (run.slide > 0) return
    timers.diving = false
    run.slide = SLIDE
  }
  cues.push({ type: action })
}

function countdown(seconds: number, dt = DT) {
  return seconds <= dt + 1e-9 ? 0 : seconds - dt
}

function motion(run: Run, cues: Cue[]) {
  const timers = run.timers
  if (timers.shift > 0) {
    timers.shift = countdown(timers.shift)
    const dx = run.lane * LANE - timers.fromX
    const t = 1 - timers.shift / (SHIFT * Math.abs(dx / LANE))
    run.x = timers.shift === 0 ? run.lane * LANE : timers.fromX + dx * t * t * (3 - 2 * t)
  }
  run.answerTime=countdown(run.answerTime)
  run.hurt = countdown(run.hurt)
  timers.invulnerable = countdown(timers.invulnerable)
  run.slide = countdown(run.slide)
  run.strike = countdown(run.strike)
  run.jump = countdown(run.jump, timers.diving ? 3 * DT : DT)
  if (!run.strike && timers.bufferedStrike) act(run, 'strike', cues, true)
  if (!run.jump && timers.diving) act(run, 'slide', cues)
  if (!run.jump && timers.bufferedJump) act(run, 'jump', cues)
  const progress = run.jump / JUMP
  run.y = 4 * 1.65 * progress * (1 - progress)
}

function chain(run: Run, points: number) {
  run.combo += points
  run.bestCombo = Math.max(run.bestCombo, run.combo)
}

// A full trail contributes 176%, regardless of chapter length. Evasion
// and accurate combat earn the rest. Rush never feeds its own meter.
function earn(run: Run, units: number, cues: Cue[]) {
  if (run.charge >= RUSH_COST || run.rush > 0) return
  run.timers.chargeUnits += units
  run.charge = Math.min(RUSH_COST, Math.floor(run.timers.chargeUnits * 176 / run.totalMarks))
  if (run.charge === RUSH_COST) cues.push({ type: 'ready' })
}

function collect(run: Run, thing: Thing, cues: Cue[]) {
  thing.gone = true
  run.marks++
  run.score += 10
  if (!run.rush && run.weapon === 'glaive' && run.power > 0) {
    run.power--
    if (run.power % 3 === 0) {
      chain(run, 1)
      run.score += 30
    }
  }
  cues.push({ type: 'mark', thing, rush: run.rush > 0 })
  earn(run, 1, cues)
  if (run.marks % HEAL_MARKS === 0) {
    if (run.drained) run.drained = false
    else if (run.health < run.maxHealth) {
      run.health++
      cues.push({ type: 'heal' })
    }
  }
}

function hurt(run: Run, thing: Thing, cues: Cue[]) {
  if (run.timers.invulnerable > 0) return
  if (run.weapon === 'hammer' && run.power > 0) {
    run.power = 0
    cues.push({ type: 'block', thing })
    return
  }
  run.power = 0
  run.flow = 0
  run.damage++
  run.health--
  run.hurt = 0.43
  run.timers.invulnerable = run.storyMode ? 2.2 : 1.2
  run.combo = 0
  if (thing.shield) {
    run.drained = true
    run.charge = Math.max(0, run.charge - 25)
    run.timers.chargeUnits = run.charge * run.totalMarks / 176
  }
  cues.push({ type: 'hurt', thing })
}

function hit(run: Run, thing: Thing, eta: number, cues: Cue[], source: 'manual' | 'counter' | 'rush' = 'manual') {
  const rush = source === 'rush'
  const { timing, tolerance } = weaponInfo(run.weapon)
  // Tap timing is measured at input, independent of weapon reach and display rate.
  const perfect = rush ? thing.kind === 'boss'
    : source === 'manual' && Math.abs(STRIKE - run.strike + eta - timing) <= tolerance + 1e-9
  // Rush and a charged Echo still rescue the courier. A manual strike
  // against intact plating has to find the exact weapon opening.
  if (thing.shield && source === 'manual' && !perfect) return
  thing.gone = true
  const echo = !rush && run.weapon === 'blade' && run.power > 0
  if (echo) run.power = 0
  if (perfect) {
    run.perfects++
    if (!rush) run.power = run.weapon === 'glaive' ? 9 : 1
  }
  if (thing.kind === 'boss') {
    run.bossHp--
    if (source==='manual' && !run.rush) {
      run.answerTime=REPLY_WINDOW
      run.answerLane=thing.lane
    }
  }
  if (thing.kind === 'sentry' || run.bossHp === 0) run.defeats++
  chain(run, perfect ? 2 : 1)
  const armorBonus = thing.shield === undefined || source !== 'manual' ? 0 : thing.shield ? 100 : 40
  const points = (perfect ? 200 : 100) + Math.min(10, run.combo - 1) * 10 + armorBonus
  run.score += echo && source === 'manual' ? 2 * points : points
  cues.push({ type: perfect ? 'perfect' : 'hit', thing, echo, rush })
  if (source === 'manual') earn(run, perfect ? 6 : 4, cues)
}

function finish(run: Run, cues: Cue[]) {
  run.bossActive = false
  run.rush = 0
  if (run.health === 0 || run.failedBoss) {
    run.status = 'lost'
    cues.push({ type: 'fail' })
  } else {
    run.status = 'won'
    // Both modes share one personal best. Extra story hearts should not
    // give story mode a higher scoring ceiling.
    run.score += 500 + 300 * run.health / run.maxHealth
    cues.push({ type: 'win' })
  }
}

// Collision and coaching must agree on the target. Only Shadow Rush can
// sweep through a solid obstacle into an adjacent lane.
function rowAt(run: Run, index: number, rushing: boolean) {
  const { things } = run
  let end = index
  let active = false
  let spent = false
  let obstacle: Thing | undefined
  let guard: Thing | undefined
  while (end < things.length && things[end].at === things[index].at) {
    const thing = things[end++]
    if (thing.gone) {
      spent = true
      continue
    }
    active = true
    if (thing.lane === run.lane) obstacle = thing
    if (thing.kind === 'sentry' && Math.abs(thing.lane - run.lane) === 1 && (run.weapon === 'glaive' || rushing)) {
      guard = thing
    }
  }
  if (obstacle?.kind === 'boss' || obstacle?.kind === 'sentry') guard = obstacle
  else if (obstacle && !rushing) guard = undefined
  return { end, active, obstacle, guard, spent }
}

// Account for the exact end of the speed burst before forecasting later rows.
function impact(run: Run, at: number) {
  const base = (at - run.distance) / run.speed
  if (!run.rush) return base
  return base <= run.rush * (1 + RUSH_BOOST)
    ? base / (1 + RUSH_BOOST)
    : base - run.rush * RUSH_BOOST
}

// Resolve all obstacles at the same distance together. A single late dodge
// can escape the whole row, and a single mistake can only cost one heart.
function contacts(run: Run, cues: Cue[]) {
  const { things, timers } = run
  const grace = run.storyMode ? 0.19 : 0.105
  while (timers.next < things.length) {
    const first = things[timers.next]
    const eta = impact(run, first.at)
    if (first.kind === 'mark') {
      if (eta > 0.06) return
      const pulled = run.rush > 0 || (run.weapon === 'glaive' && run.power > 0)
      const overhead = run.weapon === 'hammer' && run.strike > 0
      const aligned = Math.abs(run.x - first.lane * LANE) <= (run.storyMode ? 1.4 : 1.05)
      if (pulled || (aligned && (overhead || run.y + 1.55 >= (first.y ?? 0)))) {
        collect(run, first, cues)
      } else if (eta > -0.09) return
      timers.next++
      continue
    }
    if (eta > weaponInfo(run.weapon).reach) return
    const rushing = run.rush > 0 && eta <= run.rush
    const { end, active, obstacle, guard, spent } = rowAt(run, timers.next, rushing)
    if (!active) {
      timers.next = end
      continue
    }
    if (rushing && first.kind !== 'boss') {
      if (eta > 0.1) return
      if (guard) hit(run, guard, eta, cues, 'rush')
      if (obstacle && !obstacle.gone) {
        obstacle.gone = true
        run.score += 25
        cues.push({ type: 'shatter', thing: obstacle, rush: true })
      }
      timers.next = end
      continue
    }
    if (rushing && first.kind === 'boss' && !timers.rushSeal && obstacle) {
      if (eta > 0.1) return
      timers.rushSeal = true
      hit(run, obstacle, eta, cues, 'rush')
    } else if (!spent && run.strike > 0 && (run.strike <= 0.36 || eta <= 0.08)) {
      // A second boss pass during Rush still requires a deliberate strike.
      if (guard) hit(run, guard, eta, cues)
      else if (run.weapon === 'hammer' && obstacle?.kind === 'hurdle') {
        obstacle.gone = true
        chain(run, 1)
        run.score += 70
        cues.push({ type: 'shatter', thing: obstacle })
        earn(run, 2, cues)
      }
    }
    // An early hit removes only its own target. Other lanes remain solid
    // until the runner crosses the row, even when the first item was hit.
    if (eta > 0 && !(first.kind === 'boss' && first.gone)) return
    if (obstacle && !obstacle.gone && !rushing) {
      const vaulted = obstacle.kind === 'hurdle' && run.jump > 0
      const ducked = obstacle.kind === 'beam' && run.slide > 0
      if (vaulted || ducked) {
        run.score += 25
        // Center the apex or pass the beam at the lowest point of a slide.
        // This optional line rewards timing without shortening the safe window.
        const centered = vaulted ? Math.abs(run.jump-.4)<=.103 : Math.abs(run.slide-.35)<=.103
        run.flow = centered ? run.flow+1 : 0
        if (centered) {
          run.bestFlow = Math.max(run.bestFlow,run.flow)
          run.score += 50*Math.min(4,run.flow)
          cues.push({type:'flow',thing:obstacle})
        }
        earn(run, 2, cues)
      } else if (eta > -grace) return
      else if (run.weapon === 'blade' && run.power && obstacle.kind === 'sentry') {
        run.strike = 0.36
        hit(run, obstacle, eta, cues, 'counter')
      } else hurt(run, obstacle, cues)
    }
    timers.next = end
    if (first.kind === 'boss') {
      first.gone = true
      run.bossActive = run.bossHp > 0
      if (run.bossActive) {
        const next = things.find((thing, i) => i >= end && thing.kind === 'boss')
        if (next) next.gone = false
        else run.failedBoss = true
      }
    }
    if (!run.health || run.failedBoss) {
      finish(run, cues)
      return
    }
  }
}

/**
 * Input applies at the start of the supplied interval. Whole simulation ticks
 * keep the same gesture replay reproducible across different display rates.
 */
export function step(run: Run, dt: number, actions: Action[]): Cue[] {
  const cues: Cue[] = []
  const ticks = dt * HZ
  if (run.status !== 'running' || !Number.isFinite(ticks) || ticks < 0) return cues
  for (const action of actions) act(run, action, cues)
  const timers = run.timers
  const fraction = timers.remainder + (ticks % 1)
  const carry = Math.floor(fraction + 1e-9)
  const count = Math.floor(ticks) + carry
  timers.remainder = Math.max(0, fraction - carry)
  for (let i = 0; i < count && run.status === 'running'; i++) {
    run.time = ++timers.tick / HZ
    if (run.rush) timers.rushTicks++
    run.distance = Math.min(run.length, (run.time + timers.rushTicks * DT * RUSH_BOOST) * run.speed)
    run.bossActive = run.bossHp > 0 && impact(run, timers.bossAt) <= 2.5
    motion(run, cues)
    contacts(run, cues)
    // Carry momentum through the opening of the first wave after Rush.
    // Strip its shield in time to cue the strike, even if speed returns
    // to normal a single tick before impact. The kill still needs a tap.
    if (run.rush && !run.storyMode) {
      const next = approach(run)
      if (next?.thing?.shield && next.eta > run.rush && next.eta <= SHIELD_OPEN) {
        for (let j = timers.next; j < run.things.length && run.things[j].at <= next.at; j++) {
          const guard = run.things[j]
          if (guard.at === next.at && guard.shield && !guard.gone) {
            guard.shield = false
            cues.push({ type: 'shatter', thing: guard, rush: true })
          }
        }
      }
    }
    run.rush = countdown(run.rush)
    if (run.status === 'running' && run.distance >= run.length) finish(run, cues)
  }
  return cues
}

type Gesture = Exclude<Action, 'rush'>
const tips: Record<Gesture, { action: Gesture, text: string }> = {
  left: { action: 'left', text: 'Swipe left' },
  right: { action: 'right', text: 'Swipe right' },
  jump: { action: 'jump', text: 'Swipe up to jump' },
  slide: { action: 'slide', text: 'Swipe down to slide' },
  strike: { action: 'strike', text: 'Tap to strike' },
}
const doubleLeft = { action: 'left', text: 'Swipe left twice' } as const
const doubleRight = { action: 'right', text: 'Swipe right twice' } as const

export interface Approach {
  at: number
  /** Seconds to impact. Negative during a last-moment save. */
  eta: number
  /** Recommended player lane. Glaives can hit a neighbouring target. */
  lane: Lane
  thing: Thing | undefined
}

/** Current target for the renderer, even before the coaching window opens. */
export function approach(run: Run): Approach | null {
  if (run.status !== 'running') return null
  const { things } = run
  let index = run.timers.next
  while (index < things.length) {
    const first = things[index]
    if (first.kind === 'mark') {
      index++
      continue
    }
    const eta = impact(run, first.at)
    const { end, active, obstacle, guard } = rowAt(run, index, run.rush > 0 && eta <= run.rush)
    if (!active) {
      index = end
      continue
    }
    let lane = run.lane
    let thing = guard ?? obstacle
    if (obstacle?.kind === 'wall' || first.kind === 'boss') {
      // The last mark before each row is always in its suggested lane.
      lane = things[index - 1].lane
      thing = undefined
      for (let i = index; i < end; i++) {
        if (things[i].lane === lane && !things[i].gone) thing = things[i]
      }
    }
    return { at: first.at, eta, lane, thing }
  }
  return null
}

/** Offer a gesture only during a window where doing it immediately works. */
export function hint(run: Run): (Approach & { action: Gesture, text: string }) | null {
  const target = approach(run)
  if (!target) return null
  const { eta, lane, thing } = target
  if (run.rush && eta <= run.rush && thing?.kind !== 'boss') return null
  if (lane !== run.lane) {
    // Reaching a guarded lane can take two swipes and a third gesture.
    // Give the player time for all three before the target reaches them.
    const lead = (run.storyMode ? 2.05 : 1.65) + (thing ? 0.4 : 0)
    if (eta > lead) return null
    const two = Math.abs(lane - run.lane) === 2
    const tip = lane < run.lane ? (two ? doubleLeft : tips.left) : (two ? doubleRight : tips.right)
    return { ...target, ...tip }
  }
  if (run.rush && eta <= run.rush && !run.timers.rushSeal) return null
  if (thing?.shield && !run.strike) {
    if (eta >= SHIELD_CLOSE && eta <= SHIELD_OPEN) return { ...target, action: 'strike', text: 'Tap to break shield' }
    const { timing, tolerance } = weaponInfo(run.weapon)
    if (Math.abs(eta - timing) <= tolerance) return { ...target, action: 'strike', text: 'Tap to pierce' }
    return null
  }
  if (thing?.kind === 'hurdle' && run.jump === 0) {
    if (run.weapon === 'hammer') {
      if (eta <= 0.6 && !run.strike) return { ...target, action: 'strike', text: 'Tap to shatter' }
    } else if (eta <= 0.68) return { ...target, ...tips.jump }
  }
  if (thing?.kind === 'beam' && eta <= 0.64 && !run.slide) return { ...target, ...tips.slide }
  if ((thing?.kind === 'sentry' || thing?.kind === 'boss') && eta <= strikeOpening(run.weapon) && !run.strike) {
    if (thing.shield === false) return { ...target, action: 'strike', text: 'Tap to finish' }
    return { ...target, ...tips.strike }
  }
  return null
}
