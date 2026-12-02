export const getHypeTier = (count = 0) => {
  if (count >= 5) return 5
  if (count >= 4) return 4
  if (count >= 3) return 3
  if (count >= 2) return 2
  if (count > 0) return 1
  return 0
}

// Halo end state: 1 is rim and seal, 2-3 add an inner glow, 4+ add one sheen
// each time the message enters view.
export type HaloSealLevel = 0 | 1 | 2 | 3

export const getHaloSealLevel = (count = 0): HaloSealLevel => {
  if (count >= 4) return 3
  if (count >= 2) return 2
  if (count > 0) return 1
  return 0
}

// Every Hype lands in General Chat. Only its composer and its thread
// composers may spend one; DMs and boards never do.
export const isGeneralHypeSurface = (cacheKey: string | null | undefined) =>
  cacheKey === 'general' || Boolean(cacheKey?.startsWith('general-thread:'))

export type HypeCelebrationMode = 'live' | 'catchup'

export const HALO_STRIKE_STAGE_MS = 3_500
export const HALO_STRIKE_ARMED_MS = 10_000
export const HALO_STRIKE_BURST_WINDOW_MS = 2_000
export const HALO_STRIKE_BURST_LIMIT = 3
export const HALO_SEAL_STAMP_MS = 720
export const HALO_EDGE_NOTICE_MS = 4_000
export const HALO_CATCHUP_CARD_MS = 6_000
// Whole-chat Hype runs on one timeline that starts with the drum roll of the
// approved 8.85-second cue. Confetti and streamers release on its cymbal,
// 5.64 seconds in, whether or not any sound is playing.
export const HALO_WAVE_STAGE_MS = 8_850
export const HALO_WAVE_RELEASE_MS = 5_640
// Confetti and streamer nodes mount this long before the release so the
// release frame itself does no layout work.
export const HALO_WAVE_ARM_LEAD_MS = 500
export const HALO_WAVE_SETTLE_AFTER_RELEASE_MS = 1_500
export const HALO_WAVE_EXIT_MS = 600
// A Hype that joins after the release gets an encore pop and this much stage.
export const HALO_WAVE_REPULSE_MS = 2_600
export const HALO_WAVE_LIT_INTENSITY = 3
// The Strike's ribbons close around the message, then everything pops.
export const HALO_STRIKE_POP_MS = 420
export const HALO_CUE_SPACING_MS = 1_200
export const HALO_MARKER_FRESH_MS = 4_000

type HypeDisplayDurationOptions = {
  mode: HypeCelebrationMode
  intensity: number
  prefersReducedMotion?: boolean
}

// Every live stage spans the whole cue, whatever its size or the viewer's
// motion preference: the still treatment keeps the same release moment.
export const getHypeDisplayDurationMs = ({ mode }: HypeDisplayDurationOptions) =>
  mode === 'catchup' ? HALO_CATCHUP_CARD_MS : HALO_WAVE_STAGE_MS

export type HaloWavePhase = 'build' | 'release' | 'settle'

export const getWavePhase = (elapsedMs: number): HaloWavePhase => {
  if (elapsedMs < HALO_WAVE_RELEASE_MS) return 'build'
  if (elapsedMs < HALO_WAVE_RELEASE_MS + HALO_WAVE_SETTLE_AFTER_RELEASE_MS) return 'release'
  return 'settle'
}

export const getWaveEyebrow = (intensity: number) =>
  intensity > 1 ? `HYPE ×${Math.floor(intensity)}` : 'HYPE'

// More than three Strikes inside two seconds: the later ones only stamp.
export const shouldStrikeStampOnly = (recentStrikeTimes: readonly number[], now: number) =>
  recentStrikeTimes.filter(time => now - time <= HALO_STRIKE_BURST_WINDOW_MS).length >= HALO_STRIKE_BURST_LIMIT

export type HaloStrikeDot = {
  // Start point on the bubble edge, as a percentage of its box.
  x: number
  y: number
  // Outward travel in pixels.
  dx: number
  dy: number
  delayMs: number
}

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export const getStrikeDots = (count = 12): HaloStrikeDot[] =>
  Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 + Math.PI / count
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const edgeScale = 1 / Math.max(Math.abs(cos), Math.abs(sin))
    const travel = 24 + ((index * 7) % 5) * 6
    return {
      x: round(50 + 50 * cos * edgeScale),
      y: round(50 + 50 * sin * edgeScale),
      dx: round(cos * travel),
      dy: round(sin * travel),
      delayMs: (index % 3) * 18,
    }
  })

// ---------- Party materials ----------

// Four papers: gold foil, champagne, coral and orchid. Each is a face colour
// and a shade, defined in halo-hype.css.
export const HALO_PARTY_TONES: ReadonlyArray<readonly [string, string]> = [
  ['var(--halo-party-gold)', 'var(--halo-party-gold-deep)'],
  ['var(--halo-party-ivory)', 'var(--halo-party-ivory-deep)'],
  ['var(--halo-party-coral)', 'var(--halo-party-coral-deep)'],
  ['var(--halo-party-orchid)', 'var(--halo-party-orchid-deep)'],
]

// Gold leads; the other papers season it.
const TONE_ORDER = [0, 1, 0, 2, 0, 3, 1, 2] as const
const SHAPE_ORDER = [0, 0, 1, 2, 0, 1] as const

// Layouts are seeded so every viewer, recording and test sees the same party.
const seeded = (seed: number) => {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

// One piece of confetti. It leaves (x, y), decelerates to an apex, hangs,
// then flutters down through a mid point to its end. The Wave expresses
// positions and offsets as fractions of the stage; the Strike uses pixels.
export type HaloConfettiPiece = {
  x: number
  y: number
  ax: number
  ay: number
  mx: number
  my: number
  ex: number
  ey: number
  delayMs: number
  durationMs: number
  spinMs: number
  size: number
  tone: number
  // 0 chip, 1 strip, 2 disc
  shape: number
  // Which tumble axis the piece flips around.
  spin: number
}

type ConfettiFlight = {
  x: number
  y: number
  ax: number
  ay: number
  fall: number
  drift: number
  delayMs: number
  durationMs: number
}

const makePiece = (index: number, rand: () => number, flight: ConfettiFlight): HaloConfettiPiece => ({
  x: round(flight.x, 3),
  y: round(flight.y, 3),
  ax: round(flight.ax, 3),
  ay: round(flight.ay, 3),
  // A third of the fall by the mid point keeps the hang-then-flutter speed
  // continuous across the keyframes in halo-confetti-arc.
  mx: round(flight.ax + flight.drift * 0.4, 3),
  my: round(flight.ay + flight.fall / 3, 3),
  ex: round(flight.ax + flight.drift, 3),
  ey: round(flight.ay + flight.fall, 3),
  delayMs: Math.round(flight.delayMs),
  durationMs: Math.round(flight.durationMs),
  spinMs: Math.round(520 + rand() * 620),
  size: Math.round(7 + rand() * 5),
  tone: TONE_ORDER[index % TONE_ORDER.length],
  shape: SHAPE_ORDER[index % SHAPE_ORDER.length],
  spin: index % 3,
})

// Inline custom properties for one piece. `unitX`/`unitY` turn the piece's
// offsets into pixels (stage size for the Wave, 1 for the Strike).
export const getConfettiVars = (
  piece: HaloConfettiPiece,
  unitX = 1,
  unitY = 1,
  extraDelayMs = 0
): Record<string, string> => {
  const tone = HALO_PARTY_TONES[piece.tone % HALO_PARTY_TONES.length]
  return {
    '--ax': `${round(piece.ax * unitX, 1)}px`,
    '--ay': `${round(piece.ay * unitY, 1)}px`,
    '--mx': `${round(piece.mx * unitX, 1)}px`,
    '--my': `${round(piece.my * unitY, 1)}px`,
    '--ex': `${round(piece.ex * unitX, 1)}px`,
    '--ey': `${round(piece.ey * unitY, 1)}px`,
    '--d': `${piece.delayMs + extraDelayMs}ms`,
    '--dur': `${piece.durationMs}ms`,
    '--spin': `${piece.spinMs}ms`,
    '--s': `${piece.size}px`,
    '--c': tone[0],
    '--c2': tone[1],
  }
}

// The release: two cannons in the bottom corners throw confetti up and
// across the whole stage.
export const getWaveCannonConfetti = (count = 44): HaloConfettiPiece[] => {
  const rand = seeded(11)
  return Array.from({ length: count }, (_, index) => {
    const fromLeft = index % 2 === 0
    const direction = fromLeft ? 1 : -1
    return makePiece(index, rand, {
      x: fromLeft ? -0.03 : 1.03,
      y: 0.9,
      ax: direction * (0.1 + rand() * 0.84),
      ay: -(0.3 + rand() * 0.58),
      fall: 0.38 + rand() * 0.4,
      drift: (rand() - 0.5) * 0.16,
      delayMs: rand() * 220,
      durationMs: 2_900 + rand() * 900,
    })
  })
}

// A beat later, a second layer falls from above the top edge so the whole
// screen is covered while the cannon confetti is still hanging.
export const getWaveRainConfetti = (count = 36): HaloConfettiPiece[] => {
  const rand = seeded(23)
  return Array.from({ length: count }, (_, index) => {
    // Interleaved columns: neighbours in time are far apart in space.
    const column = (index * 7) % count
    const fall = 0.7 + rand() * 0.4
    return makePiece(index + 3, rand, {
      x: (column + 0.15 + rand() * 0.7) / count,
      y: -0.05,
      ax: (rand() - 0.5) * 0.06,
      ay: fall * 0.2,
      fall: fall * 0.8,
      drift: (rand() - 0.5) * 0.2,
      delayMs: 100 + rand() * 800,
      durationMs: 2_400 + rand() * 600,
    })
  })
}

// A Hype that joins after the release pops a smaller fan from the Wave origin.
export const getWaveEncoreConfetti = (count = 18): HaloConfettiPiece[] => {
  const rand = seeded(37)
  return Array.from({ length: count }, (_, index) => makePiece(index + 1, rand, {
    x: 0,
    y: 0,
    ax: ((index + rand()) / count - 0.5) * 0.92,
    ay: -(0.16 + rand() * 0.34),
    fall: 0.24 + rand() * 0.2,
    drift: (rand() - 0.5) * 0.14,
    delayMs: rand() * 120,
    durationMs: 2_000 + rand() * 500,
  }))
}

export type HaloBuildMote = {
  // Horizontal offset from the Wave origin and rise, as stage fractions.
  x: number
  rise: number
  sway: number
  delayMs: number
  durationMs: number
  size: number
  tone: number
}

// The buildup: sparks leave the Wave origin sparsely at first and ever more
// densely as the roll approaches the release.
export const getWaveBuildMotes = (count = 16): HaloBuildMote[] => {
  const rand = seeded(53)
  return Array.from({ length: count }, (_, index) => ({
    x: round((rand() - 0.5) * 0.76, 3),
    rise: round(0.22 + rand() * 0.34, 3),
    sway: round((rand() - 0.5) * 0.1, 3),
    delayMs: Math.round(250 + (HALO_WAVE_RELEASE_MS - 1_150) * Math.sqrt(index / (count - 1 || 1))),
    durationMs: Math.round(1_050 + rand() * 450),
    size: Math.round(3 + rand() * 2),
    tone: index % 3 === 2 ? 1 : 0,
  }))
}

export type HaloStreamer = {
  // 'hang' unfurls down from the top edge; 'throw' flies in from a cannon
  // and comes to rest draped across the stage.
  kind: 'hang' | 'throw'
  // Path in stage pixels.
  d: string
  tone: number
  delayMs: number
  durationMs: number
}

const serpentine = (rand: () => number, segments: number, segmentLength: number, amplitude: number) =>
  `q ${round(amplitude, 1)} ${round(segmentLength / 2, 1)} 0 ${round(segmentLength, 1)}`
  + Array.from({ length: Math.max(0, segments - 1) }, () => ` t 0 ${round(segmentLength * (0.9 + rand() * 0.2), 1)}`).join('')

const HANG_COLUMNS = [0.1, 0.31, 0.52, 0.73, 0.9]
const LIT_HANG_COLUMNS = [0.2, 0.62]
const STREAMER_TONES = [0, 2, 3, 0, 2, 3, 0]

// Streamers for a stage of the given pixel size. A lit Wave hangs two more.
export const getWaveStreamers = (width: number, height: number, lit = false): HaloStreamer[] => {
  const rand = seeded(71)
  const columns = lit ? [...HANG_COLUMNS, ...LIT_HANG_COLUMNS] : HANG_COLUMNS

  const hanging: HaloStreamer[] = columns.map((column, index) => {
    const length = height * (0.24 + rand() * 0.24)
    const segmentLength = 42 + rand() * 14
    const amplitude = (10 + rand() * 9) * (index % 2 === 0 ? 1 : -1)
    return {
      kind: 'hang',
      d: `M ${round(width * column, 1)} -14 ${serpentine(rand, Math.max(3, Math.round(length / segmentLength)), segmentLength, amplitude)}`,
      tone: STREAMER_TONES[index % STREAMER_TONES.length],
      delayMs: Math.round(180 + rand() * 520),
      durationMs: Math.round(900 + rand() * 400),
    }
  })

  const thrown: HaloStreamer[] = [0, 1, 2, 3].map(index => {
    const fromLeft = index % 2 === 0
    const direction = fromLeft ? 1 : -1
    const lane = index < 2 ? 0 : 1
    const startX = fromLeft ? -12 : width + 12
    const at = (fraction: number) => round(startX + direction * width * fraction, 1)
    return {
      kind: 'throw',
      d: `M ${startX} ${round(height * 0.9, 1)} `
        + `C ${at(0.06)} ${round(height * (0.3 - lane * 0.1), 1)} `
        + `${at(0.46 - lane * 0.2)} ${round(height * (0.03 + lane * 0.05), 1)} `
        + `${at(0.76 - lane * 0.34)} ${round(height * (0.27 - lane * 0.07), 1)} `
        + serpentine(rand, 3, 40, direction * 13),
      tone: STREAMER_TONES[(index + 1) % STREAMER_TONES.length],
      delayMs: lane * 150 + (fromLeft ? 0 : 60),
      durationMs: 1_250,
    }
  })

  return [...thrown, ...hanging]
}

export type HaloStillFleck = {
  x: number
  y: number
  rotation: number
  size: number
  tone: number
  shape: number
}

// Reduced motion: confetti already at rest, shown as one still frame.
export const getWaveStillConfetti = (count = 22): HaloStillFleck[] => {
  const rand = seeded(89)
  return Array.from({ length: count }, (_, index) => ({
    x: round(((index * 5) % count + 0.2 + rand() * 0.6) / count * 100, 1),
    y: round(5 + rand() * 62, 1),
    rotation: Math.round(rand() * 180 - 90),
    size: Math.round(7 + rand() * 5),
    tone: TONE_ORDER[index % TONE_ORDER.length],
    shape: SHAPE_ORDER[index % SHAPE_ORDER.length],
  }))
}

// Confetti that leaves a hyped message's edges and carries across the
// screen. Start points are percentages of the message box; offsets are
// pixels, with the fall scaled to the viewport height.
export const getStrikeFlightConfetti = (viewportHeight: number, count = 26): HaloConfettiPiece[] => {
  const rand = seeded(97)
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 + rand() * 0.2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const edgeScale = 1 / Math.max(Math.abs(cos), Math.abs(sin))
    const reach = 70 + rand() * 130
    return makePiece(index, rand, {
      x: 50 + 50 * cos * edgeScale,
      y: 50 + 50 * sin * edgeScale,
      ax: cos * reach,
      // Thrown outward, with a lift so nothing drops straight over the text.
      ay: sin * reach * 0.7 - (36 + rand() * 60),
      fall: viewportHeight * (0.26 + rand() * 0.3),
      drift: (rand() - 0.5) * 90 + cos * 30,
      delayMs: rand() * 90,
      durationMs: 2_300 + rand() * 600,
    })
  })
}

type HypeChargeSource = { remaining: number; limit_per_day: number } | null | undefined

export type HypeChargeSummary = {
  known: boolean
  remaining: number
  limit: number
  available: boolean
  label: string
}

// Reads only the server status; an unknown status never invents a count.
export const getHypeChargeSummary = (status: HypeChargeSource): HypeChargeSummary => {
  if (!status) {
    return { known: false, remaining: 0, limit: 0, available: false, label: '' }
  }
  const remaining = Math.max(0, Math.floor(Number(status.remaining) || 0))
  return {
    known: true,
    remaining,
    limit: Math.max(0, Math.floor(Number(status.limit_per_day) || 0)),
    available: remaining > 0,
    label: remaining > 0 ? `${remaining} left` : 'none left',
  }
}

export const formatHypeEntryLabel = (base: string, status: HypeChargeSource) => {
  const { label } = getHypeChargeSummary(status)
  return label ? `${base} · ${label}` : base
}

export const formatHypeNameList = (names: readonly string[], hiddenCount = 0) => {
  const shown = names.filter(Boolean)
  if (!shown.length) return hiddenCount > 0 ? `${hiddenCount} people` : 'Someone'
  if (hiddenCount > 0) {
    return `${shown.join(', ')} and ${hiddenCount} ${hiddenCount === 1 ? 'other' : 'others'}`
  }
  if (shown.length === 1) return shown[0]
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

type CatchupEvent = {
  event_type: 'bell' | 'message'
  actor_id: string | null
  metadata?: { actor_display_name?: string; actor_username?: string | null } | null
}

export type HypeCatchupSummary = {
  total: number
  chatCount: number
  messageCount: number
  names: string[]
  hiddenNameCount: number
  headline: string
  detail: string
}

// Only actor names are read here. Message author names and previews in event
// metadata are not message-read authorization, so they are never shown.
export const summarizeHypeCatchup = (events: readonly CatchupEvent[], maxNames = 3): HypeCatchupSummary => {
  const actors = new Map<string, string>()
  let anonymous = 0
  let chatCount = 0
  let messageCount = 0

  events.forEach(event => {
    if (event.event_type === 'message') messageCount += 1
    else chatCount += 1

    const name = event.metadata?.actor_display_name || event.metadata?.actor_username || ''
    if (!name) {
      anonymous += 1
      return
    }
    const key = event.actor_id || `name:${name}`
    if (!actors.has(key)) actors.set(key, name)
  })

  const allNames = [...actors.values()]
  const names = allNames.slice(0, maxNames)
  const hiddenNameCount = allNames.length - names.length + (allNames.length ? 0 : Math.min(anonymous, 1))
  const total = events.length
  const kinds = [
    chatCount > 0 ? `${chatCount} for General Chat` : '',
    messageCount > 0 ? `${messageCount} on General Chat ${messageCount === 1 ? 'message' : 'messages'}` : '',
  ].filter(Boolean)

  return {
    total,
    chatCount,
    messageCount,
    names,
    hiddenNameCount,
    headline: `While you were away: ${total} ${total === 1 ? 'Hype' : 'Hypes'}`,
    detail: [
      allNames.length ? `From ${formatHypeNameList(names, allNames.length - names.length)}` : '',
      kinds.join(', '),
    ].filter(Boolean).join(' · '),
  }
}
