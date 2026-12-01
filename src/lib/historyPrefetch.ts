export const HISTORY_EDGE_PX = 180

export type HistoryScrollSample = { top: number; time: number }

// Give an upward swipe up to 300 ms of lead, bounded to a single viewport.
export function isApproachingHistory(
  top: number, height: number, now: number, previous: HistoryScrollSample | null
) {
  if (top <= HISTORY_EDGE_PX) return true
  if (!previous || top >= previous.top) return false
  const elapsed = now - previous.time
  if (elapsed <= 0 || elapsed > 250) return false
  const speed = (previous.top - top) / elapsed
  return top <= Math.min(height, HISTORY_EDGE_PX + speed * 300)
}
