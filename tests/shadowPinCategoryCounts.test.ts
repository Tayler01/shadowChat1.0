import { preserveVisiblePinCount, visiblePinCountFromStats, withVisiblePinCount } from '../src/features/shadow-pin/categoryCounts'
import type { ShadowPinCategory } from '../src/features/shadow-pin/types'

const category = { id: 'category', title: 'Collection', heart_count: 2 } as ShadowPinCategory

test.each([0, 1, 31, 1500])('retains the real caller-visible count %i beyond a loaded page', count => {
  expect(visiblePinCountFromStats([{ count }])).toBe(count)
})

test.each([undefined, null, [], [{ count: null }], [{ count: '0' }], [{ count: -1 }], [{ count: 0 }, { count: 2 }], [{ count: Number.MAX_SAFE_INTEGER + 1 }]])('does not turn unavailable or invalid counts into zero: %p', stats => {
  expect(visiblePinCountFromStats(stats)).toBeUndefined()
})

test('maps an empty visible collection without losing metadata or exposing the relationship payload', () => {
  const result = withVisiblePinCount({ ...category, pin_stats: [{ count: 0 }] })
  expect(result).toEqual({ ...category, visible_pin_count: 0 })
  expect(result).not.toHaveProperty('pin_stats')
})

test('keeps a count across an unrelated metadata/heart representation that omits it', () => {
  const current = { ...category, visible_pin_count: 31 }
  expect(preserveVisiblePinCount(current, { ...category, title: 'Renamed' })).toEqual({ ...category, title: 'Renamed', visible_pin_count: 31 })
  expect(preserveVisiblePinCount(current, { ...category, visible_pin_count: 0 }).visible_pin_count).toBe(0)
})
