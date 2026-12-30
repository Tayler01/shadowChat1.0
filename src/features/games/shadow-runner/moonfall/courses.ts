import type { Kind, Lane, Thing } from './contract'

type Obstacle = Exclude<Kind, 'mark'> | null
type Row = [Obstacle, Obstacle, Obstacle]
interface Beat {
  after: number
  trail: Lane
  row: Row
  shield?: boolean
}

interface Course {
  title: string
  speed: number
  beats: Beat[]
  boss?: { name: string, hp: number }
}

// Each beat is authored in seconds from the preceding row at standard speed.
// Story mode slows the courier, keeping the same architecture and sight lines.
function corridor(after: number, trail: Lane, obstacle: Obstacle = null): Beat {
  const row: Row = ['wall', 'wall', 'wall']
  row[trail + 1] = obstacle
  return { after, trail, row }
}
const turn = (after: number, trail: Lane) => corridor(after, trail)
const jump = (after: number, trail: Lane = 0): Beat => ({ after, trail, row: ['hurdle', 'hurdle', 'hurdle'] })
const slide = (after: number, trail: Lane = 0): Beat => ({ after, trail, row: ['beam', 'beam', 'beam'] })
const duel = (after: number, trail: Lane = 0) => corridor(after, trail, 'sentry')
const vanguard = (after: number, trail: Lane = 0): Beat => ({ ...duel(after, trail), shield: true })
// Two guards close the flanks. Cut a path through either formation, or
// clear the unmarked middle when there is a beam or low gate there.
function pincer(after: number, trail: -1 | 1, middle: 'wall' | 'beam' | 'hurdle' = 'wall'): Beat {
  return { after, trail, row: ['sentry', middle, 'sentry'] }
}
// A moving column. The first guard commits Ren to a side while two shorter
// beats force a cut back into the centre and then out through the far flank.
function column(after: number, side: -1 | 1, pace: number): Beat[] {
  return [vanguard(after, side), duel(pace), duel(pace, side === 1 ? -1 : 1)]
}
function patrol(after: number, trail: Lane = 0): Beat {
  const row: Row = [null, null, null]
  row[trail + 1] = 'sentry'
  return { after, trail, row }
}
// Confront the guard for the marked line, thread the empty centre lane
// for a glaive sweep, or evade on the far side.
function flank(after: number, trail: -1 | 1, escape: 'beam' | 'hurdle'): Beat {
  return { after, trail, row: trail === -1 ? ['sentry', null, escape] : [escape, null, 'sentry'] }
}
// Two equally viable responses. Gold marks follow the more lucrative choice.
function fork(after: number, trail: -1 | 1, marked: Obstacle, other: Obstacle): Beat {
  return { after, trail, row: trail === -1 ? [marked, 'wall', other] : [other, 'wall', marked] }
}
function charge(after: number, trail: Lane): Beat {
  const row: Row = [null, null, null]
  row[trail + 1] = 'boss'
  return { after, trail, row }
}

const courses: Course[] = [
  {
    // Teach one gesture at a time. A free exit beside the first guard rewards
    // an adventurous player before the first mandatory counter.
    title: 'East Gate Run', speed: 9,
    beats: [
      turn(5, -1), turn(4, 0), jump(4), slide(4), patrol(4),
      turn(4, 1), jump(3.5, 1), turn(3, 0), slide(3), duel(3.5),
      // After the tutorial, cut between two guards and turn into a doublet.
      turn(3, -1), pincer(3, -1), duel(2.8), duel(1.95),
    ],
  },
  {
    // Vault from roof to roof. Alternate landing behind a guard and under an awning.
    title: 'Lantern Market Roofs', speed: 9.5,
    beats: [
      jump(4), turn(3, 1), jump(2.5, 1), patrol(2.4, 1), slide(2.8, 1),
      turn(2.8, 0), jump(2.3), slide(2.3), turn(3, -1), jump(2.3, -1),
      pincer(2.4, -1, 'beam'), jump(2.5, -1), turn(3, 0), slide(2.2),
      turn(2.4, 1), vanguard(2.2, 1), duel(1.85, 1), jump(2.4, 1),
      duel(2.4), jump(2.1), slide(2.1), duel(2.1),
    ],
  },
  {
    // A bridge with a missing middle. The first fork lets the player choose
    // how to cross, then collapsing spans demand two fast lateral swipes.
    title: 'Ivy Viaduct', speed: 10,
    beats: [
      turn(4, 1), turn(2.6, 0), turn(2.4, -1), fork(3, -1, 'hurdle', 'beam'),
      turn(3, 1), corridor(2.5, 1, 'hurdle'), turn(2.4, 0), patrol(2.1),
      turn(2.5, -1), { ...pincer(2.6, 1), shield: true }, fork(2.3, 1, 'beam', 'hurdle'),
      turn(2.3, 0), turn(2, -1), jump(2.2, -1), flank(2.2, -1, 'hurdle'),
      turn(2.6, 1), jump(2.1, 1), turn(2.3, -1), jump(2, -1),
      turn(2.1, 0), slide(2), jump(2), ...column(2.4, 1, 1.95), slide(2, -1),
    ],
  },
  {
    // Four sets of descending chimes. Each low bell hides a patrol behind it.
    title: 'Bell Tower Archives', speed: 10.5,
    beats: [
      slide(4), slide(2.2), patrol(2.2), turn(2.8, -1), slide(2, -1), slide(2, -1),
      pincer(2, -1, 'hurdle'), duel(1.85), duel(1.85, 1), slide(2.1, 1), jump(2.1, 1),
      flank(2.1, 1, 'beam'), fork(3.2, -1, 'sentry', 'beam'), slide(2, -1), patrol(2, -1),
      turn(2.8, 0), corridor(2, 0, 'beam'), jump(2), slide(2), vanguard(2),
      ...column(3, 1, 1.8), slide(2, -1), pincer(2, -1),
    ],
  },
  {
    title: 'Candle Fair Ruins', speed: 10.5,
    boss: { name: 'Candle Jester', hp: 3 },
    beats: [
      turn(4, 1), fork(2.6, 1, 'sentry', 'hurdle'), turn(2.5, 0), slide(2.1),
      fork(2.6, -1, 'sentry', 'beam'), fork(2.5, 1, 'hurdle', 'beam'),
      turn(2.5, 0), patrol(2.2), jump(2.1), pincer(2.3, -1), slide(2, -1),
      fork(2.8, 1, 'sentry', 'beam'), flank(2, 1, 'hurdle'), turn(2.3, 0), jump(2),
      vanguard(2.1), slide(2.1), jump(2.2), ...column(2.25, -1, 1.8),
      // Five passes, three hits. The Jester changes sides behind the candle smoke.
      charge(4, 0), charge(3.2, -1), slide(2, -1), charge(3, 1), jump(2.2, 1),
      charge(3, 0), charge(2.7, -1),
    ],
  },
  {
    // Pendulum rhythm. Two short beats, one long reset, then reverse.
    title: 'Clockmaker Yard', speed: 11,
    beats: [
      turn(4, -1), jump(1.9, -1), vanguard(1.9, -1), turn(2.8, 1), slide(1.9, 1), vanguard(1.9, 1),
      turn(2.8, 0), corridor(1.8, 0, 'hurdle'), corridor(1.8, 0, 'beam'),
      turn(2.8, -1), pincer(1.8, -1), flank(1.8, -1, 'beam'), turn(2.8, 1), pincer(1.8, 1), flank(1.8, 1, 'hurdle'),
      turn(2.6, 0), turn(1.7, -1), slide(1.7, -1), turn(2.6, 0), turn(1.7, 1), jump(1.7, 1),
      turn(2.6, 0), slide(1.7), jump(1.7), vanguard(2.6), duel(1.7), slide(1.7),
      ...column(2.6, -1, 1.7), slide(1.7, 1), duel(1.7),
    ],
  },
  {
    // The fastest unbroken straight in the city. Broad hurdles provide
    // breathing room between successive tight bends.
    title: 'Moonlit Causeway', speed: 12.5,
    beats: [
      jump(4), jump(2), vanguard(2), turn(2.4, 1), turn(1.7, 0), turn(1.7, -1),
      jump(2.2, -1), slide(1.9, -1), turn(2.1, 1), turn(1.8, 0), turn(1.7, -1),
      vanguard(2.1, -1), jump(1.8, -1), turn(2.3, 0), turn(1.7, 1), vanguard(1.8, 1),
      slide(2, 1), jump(1.8, 1), slide(1.8, 1), jump(1.8, 1), patrol(1.8, 1),
      turn(2.5, -1), pincer(1.8, -1, 'hurdle'), turn(2.3, 1), pincer(1.8, 1, 'beam'), jump(2, 1),
      ...column(2.1, 1, 1.65), jump(1.6, -1), slide(1.6, -1), jump(1.6, -1),
      ...column(2, -1, 1.65),
    ],
  },
  {
    // Twin tunnels. Stay in one to swap between high and low, or cross
    // between passages to pursue the guards who stole the marks.
    title: 'Courier Catacombs', speed: 11.5,
    beats: [
      fork(4, -1, 'sentry', 'beam'), fork(2.1, -1, 'beam', 'hurdle'),
      fork(2.3, 1, 'sentry', 'hurdle'), fork(2.1, 1, 'hurdle', 'beam'),
      turn(2.6, 0), slide(1.7), jump(1.7), vanguard(2.15),
      fork(2.5, 1, 'hurdle', 'beam'), fork(2, 1, 'sentry', 'hurdle'),
      fork(2.3, -1, 'sentry', 'beam'), fork(2, -1, 'hurdle', 'beam'),
      turn(2.3, 0), jump(1.7), slide(1.7), patrol(1.7),
      pincer(2.6, -1, 'hurdle'), pincer(2.3, 1, 'beam'),
      pincer(2.3, -1), flank(2.3, 1, 'hurdle'),
      turn(2.4, 0), vanguard(1.7), slide(1.7), duel(1.7),
      corridor(2.5, 1, 'beam'), vanguard(1.8, 1), corridor(2.5, -1, 'hurdle'), vanguard(2.1, -1),
      turn(2.3, 0), slide(1.7), jump(1.7), ...column(2.1, -1, 1.6), duel(1.5, 1),
    ],
  },
  {
    // Four watches, each ending with a pair of guards. The Captain breaks
    // their formation, attacking from behind a moving curtain of gates.
    title: 'Captain Gate', speed: 12,
    boss: { name: 'Moonlit Captain', hp: 4 },
    beats: [
      turn(4, -1), jump(1.9, -1), slide(1.9, -1), pincer(1.8, -1, 'beam'), vanguard(2.15, -1),
      turn(2.5, 1), slide(1.8, 1), jump(1.8, 1), pincer(1.7, 1, 'hurdle'), vanguard(2.15, 1),
      turn(2.2, 0), ...column(2.2, -1, 1.6), duel(1.6), duel(1.6),
      fork(2.5, 1, 'hurdle', 'beam'), turn(2.1, 0), jump(1.7), vanguard(2.15), vanguard(2.15),
      charge(4, 0), slide(2), charge(2.5, -1), jump(1.9, -1), charge(2.5, 1),
      turn(2.1, 0), slide(1.7), charge(2.5, 0), jump(1.9), charge(2.4, 1),
      slide(1.8, 1), charge(2.5, -1),
    ],
  },
  {
    // Five relay flames. Each passage recalls a different district.
    title: 'Dawn Relay Spire', speed: 13,
    boss: { name: 'Relay Sovereign', hp: 5 },
    beats: [
      turn(4, -1), turn(1.7, 0), jump(1.6), slide(1.6), vanguard(1.6),
      turn(2.3, 1), jump(1.7, 1), slide(1.6, 1), jump(1.6, 1), patrol(1.6, 1),
      pincer(2.4, -1, 'hurdle'), pincer(2.3, 1, 'beam'),
      turn(2, 0), slide(1.6), vanguard(1.6),
      corridor(2.3, -1, 'beam'), vanguard(1.7, -1), corridor(2.3, 1, 'hurdle'), vanguard(2.15, 1),
      turn(1.8, 0), jump(2.2), slide(1.6), jump(1.6),
      ...column(2.2, 1, 1.55), pincer(1.5, -1), duel(1.55),
      charge(3.8, 0), jump(1.9), charge(2.4, 1), slide(1.8, 1), charge(2.4, -1),
      jump(1.8, -1), slide(1.6, -1), charge(2.4, 0), charge(2.2, 1), jump(1.8, 1),
      charge(2.4, -1), slide(1.8, -1), charge(2.4, 0),
    ],
  },
]

export const CHAPTERS = courses.map(course => course.title)

export function buildCourse(chapter: number, storyMode = false) {
  const course = courses[chapter]
  if (!course) throw new RangeError('Unknown Shadow Runner chapter')
  const { speed, beats, boss } = course
  const things: Thing[] = []
  let seconds = 0
  let firstBoss = true
  for (const { after, trail, row, shield } of beats) {
    seconds += after
    const at = seconds * speed
    const vault = row[trail + 1] === 'hurdle'
    // Keep steering cues on the ground. The last mark rises into the jump arc.
    const lead = Math.min(after - 0.6, 1.25)
    for (const offset of [lead, lead * 0.72, vault ? 0.2 : lead * 0.44]) {
      things.push({
        kind: 'mark', lane: trail, at: at - speed * offset,
        y: offset === 0.2 ? 2.1 : 0.92, gone: false,
      })
    }
    row.forEach((kind, i) => {
      if (!kind) return
      // Each pass is the same guardian. Reveal it only after the previous
      // pass has resolved so the camera never sees the boss duplicated.
      const thing: Thing = { kind, lane: (i - 1) as Lane, at, gone: kind === 'boss' && !firstBoss }
      if (!storyMode && shield && kind === 'sentry') thing.shield = true
      things.push(thing)
      if (kind === 'boss') firstBoss = false
    })
  }
  return { speed, length: (seconds + 3) * speed, things, boss }
}
