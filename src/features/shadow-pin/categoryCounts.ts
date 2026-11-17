import type { ShadowPinCategory } from './types'

// PostgREST's left-embedded count is a snapshot under the caller's RLS.
// A missing/malformed relationship is unknown, never an invented empty Pin.
export function visiblePinCountFromStats(stats: unknown): number | undefined {
  if (!Array.isArray(stats) || stats.length !== 1) return undefined
  const count = (stats[0] as { count?: unknown } | null)?.count
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined
}

export function withVisiblePinCount(category: ShadowPinCategory & { pin_stats?: unknown }): ShadowPinCategory {
  const { pin_stats: stats, ...record } = category
  return { ...record, visible_pin_count: visiblePinCountFromStats(stats) }
}

export function preserveVisiblePinCount(current: ShadowPinCategory, updated: ShadowPinCategory): ShadowPinCategory {
  return { ...updated, visible_pin_count: updated.visible_pin_count ?? current.visible_pin_count }
}
