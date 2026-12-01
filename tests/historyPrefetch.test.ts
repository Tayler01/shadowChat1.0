import { isApproachingHistory } from '../src/lib/historyPrefetch'

describe('history prefetch distance', () => {
  it('starts a fast upward swipe before the fixed edge and caps it at one viewport', () => {
    const previous = { top: 740, time: 100 }
    expect(isApproachingHistory(620, 680, 140, previous)).toBe(true)
    expect(isApproachingHistory(700, 680, 110, previous)).toBe(false)
  })

  it('keeps the near-edge fallback without treating downward motion or stale samples as fast swipes', () => {
    expect(isApproachingHistory(180, 680, 500, null)).toBe(true)
    expect(isApproachingHistory(400, 680, 500, { top: 350, time: 480 })).toBe(false)
    expect(isApproachingHistory(400, 680, 500, { top: 900, time: 100 })).toBe(false)
  })
})
