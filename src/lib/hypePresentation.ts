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
export const HALO_WAVE_STAGE_MS = 2_800
export const HALO_WAVE_LIT_STAGE_MS = 3_400
export const HALO_WAVE_REDUCED_STAGE_MS = 2_000
export const HALO_WAVE_EXIT_MS = 600
export const HALO_WAVE_REPULSE_MS = 1_500
export const HALO_WAVE_LIT_INTENSITY = 3
export const HALO_CUE_SPACING_MS = 1_200
export const HALO_MARKER_FRESH_MS = 4_000

type HypeDisplayDurationOptions = {
  mode: HypeCelebrationMode
  intensity: number
  prefersReducedMotion?: boolean
}

export const getHypeDisplayDurationMs = ({
  mode,
  intensity,
  prefersReducedMotion = false,
}: HypeDisplayDurationOptions) => {
  if (mode === 'catchup') return HALO_CATCHUP_CARD_MS
  if (prefersReducedMotion) return HALO_WAVE_REDUCED_STAGE_MS
  return intensity >= HALO_WAVE_LIT_INTENSITY ? HALO_WAVE_LIT_STAGE_MS : HALO_WAVE_STAGE_MS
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

export type HaloLatticeDot = {
  x: number
  y: number
  delayMs: number
}

type WaveLatticeOptions = {
  columns?: number
  rows?: number
  // Wave origin as a percentage of the stage box.
  originX?: number
  originY?: number
}

// A fixed lattice whose dots brighten as the wavefront reaches them. 48 dots
// keep a fully stacked Wave (three avatars, echo, re-pulse) under 80 elements.
export const getWaveLattice = ({
  columns = 6,
  rows = 8,
  originX = 50,
  originY = 100,
}: WaveLatticeOptions = {}): HaloLatticeDot[] => {
  const dots: HaloLatticeDot[] = []
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const stagger = row % 2 === 0 ? 0.3 : 0.7
      const x = ((column + stagger) / columns) * 100
      const y = ((row + 0.5) / rows) * 100
      // Phone stages are tall, so vertical distance dominates the front.
      const distance = Math.min(1, Math.hypot((x - originX) * 0.45, y - originY) / 100)
      dots.push({ x: round(x), y: round(y), delayMs: Math.round(250 + distance * 1_150) })
    }
  }
  return dots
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
