import {
  formatHypeEntryLabel,
  formatHypeNameList,
  getHaloSealLevel,
  getHypeChargeSummary,
  getHypeDisplayDurationMs,
  getHypeTier,
  getStrikeDots,
  getWaveCannonConfetti,
  getWaveEyebrow,
  getWavePhase,
  getWaveRainConfetti,
  getWaveStreamers,
  isGeneralHypeSurface,
  shouldStrikeStampOnly,
  summarizeHypeCatchup,
} from '../src/lib/hypePresentation'

test('maps exact Hype counts to stable tiers and seal levels', () => {
  expect([0, 1, 2, 3, 4, 5, 9].map(getHypeTier)).toEqual([0, 1, 2, 3, 4, 5, 5])
  expect([0, 1, 2, 3, 4, 9].map(getHaloSealLevel)).toEqual([0, 1, 2, 2, 3, 3])
})

test('bounds every Wave to the approved 8.85 second timeline', () => {
  expect(getHypeDisplayDurationMs({ mode: 'live', intensity: 1 })).toBe(8850)
  expect(getHypeDisplayDurationMs({ mode: 'live', intensity: 2 })).toBe(8850)
  expect(getHypeDisplayDurationMs({ mode: 'live', intensity: 3 })).toBe(8850)
  expect(getHypeDisplayDurationMs({ mode: 'live', intensity: 8, prefersReducedMotion: true })).toBe(8850)
  expect(getHypeDisplayDurationMs({ mode: 'catchup', intensity: 8 })).toBe(6000)
  expect(getHypeDisplayDurationMs({ mode: 'catchup', intensity: 8, prefersReducedMotion: true })).toBe(6000)
})

test('labels a stacked Wave by its exact size', () => {
  expect(getWaveEyebrow(1)).toBe('HYPE')
  expect(getWaveEyebrow(2)).toBe('HYPE ×2')
  expect(getWaveEyebrow(5)).toBe('HYPE ×5')
})

test('downgrades only Strikes beyond three inside two seconds', () => {
  expect(shouldStrikeStampOnly([], 10_000)).toBe(false)
  expect(shouldStrikeStampOnly([9_000, 9_500], 10_000)).toBe(false)
  expect(shouldStrikeStampOnly([8_500, 9_000, 9_500], 10_000)).toBe(true)
  expect(shouldStrikeStampOnly([1_000, 2_000, 9_500], 10_000)).toBe(false)
})

test('Strike dots start on the bubble edge and travel outward 24–48px', () => {
  const dots = getStrikeDots()
  expect(dots).toHaveLength(12)

  dots.forEach(dot => {
    const onEdge = [dot.x, dot.y].some(value => value === 0 || value === 100)
    expect(onEdge).toBe(true)

    const travel = Math.hypot(dot.dx, dot.dy)
    expect(travel).toBeGreaterThanOrEqual(23.9)
    expect(travel).toBeLessThanOrEqual(48.1)
    // Outward: the travel points away from the bubble centre.
    expect((dot.x - 50) * dot.dx + (dot.y - 50) * dot.dy).toBeGreaterThan(0)
  })
})

test('bounds the release particles and keeps the phase anchored to the cymbal', () => {
  expect(getWaveCannonConfetti()).toHaveLength(44)
  expect(getWaveRainConfetti()).toHaveLength(36)
  expect(getWaveStreamers(390, 844)).toHaveLength(9)
  expect(getWaveStreamers(390, 844, true)).toHaveLength(11)
  expect(getWavePhase(5639)).toBe('build')
  expect(getWavePhase(5640)).toBe('release')
  expect(getWavePhase(7140)).toBe('settle')
})

test('charge labels come only from the server status', () => {
  expect(getHypeChargeSummary(null)).toMatchObject({ known: false, available: false, label: '' })
  expect(getHypeChargeSummary({ remaining: 2, limit_per_day: 3 })).toMatchObject({
    known: true,
    remaining: 2,
    limit: 3,
    available: true,
    label: '2 left',
  })
  expect(getHypeChargeSummary({ remaining: 0, limit_per_day: 3 })).toMatchObject({
    available: false,
    label: 'none left',
  })
  expect(getHypeChargeSummary({ remaining: -4, limit_per_day: 3 }).remaining).toBe(0)

  expect(formatHypeEntryLabel('Hype', null)).toBe('Hype')
  expect(formatHypeEntryLabel('Hype', { remaining: 1, limit_per_day: 3 })).toBe('Hype · 1 left')
  expect(formatHypeEntryLabel('Hype the chat', { remaining: 0, limit_per_day: 3 })).toBe('Hype the chat · none left')
})

test('formats actor name lists without inventing people', () => {
  expect(formatHypeNameList([])).toBe('Someone')
  expect(formatHypeNameList(['Alice'])).toBe('Alice')
  expect(formatHypeNameList(['Alice', 'Maya'])).toBe('Alice and Maya')
  expect(formatHypeNameList(['Alice', 'Maya', 'Bob'])).toBe('Alice, Maya and Bob')
  expect(formatHypeNameList(['Alice', 'Maya'], 2)).toBe('Alice, Maya and 2 others')
})

test('summarises catch-up from actor names and event kinds only', () => {
  const summary = summarizeHypeCatchup([
    { event_type: 'bell', actor_id: 'a', metadata: { actor_display_name: 'Alice' } },
    { event_type: 'bell', actor_id: 'a', metadata: { actor_display_name: 'Alice' } },
    {
      event_type: 'message',
      actor_id: 'b',
      metadata: {
        actor_username: 'maya',
        message_author_display_name: 'Hidden Author',
        message_preview: 'a private preview',
      } as any,
    },
  ])

  expect(summary).toMatchObject({
    total: 3,
    chatCount: 2,
    messageCount: 1,
    names: ['Alice', 'maya'],
    headline: 'While you were away: 3 Hypes',
    detail: 'From Alice and maya · 2 for General Chat, 1 on General Chat message',
  })
  expect(JSON.stringify(summary)).not.toContain('Hidden Author')
  expect(JSON.stringify(summary)).not.toContain('private preview')

  expect(summarizeHypeCatchup([
    { event_type: 'message', actor_id: null, metadata: {} },
  ])).toMatchObject({
    headline: 'While you were away: 1 Hype',
    detail: '1 on General Chat message',
  })

  const crowded = summarizeHypeCatchup(
    ['A', 'B', 'C', 'D', 'E'].map(name => ({
      event_type: 'bell' as const,
      actor_id: name,
      metadata: { actor_display_name: name },
    }))
  )
  expect(crowded.names).toEqual(['A', 'B', 'C'])
  expect(crowded.detail).toBe('From A, B, C and 2 others · 5 for General Chat')
})

test('only General Chat and its threads are Hype surfaces', () => {
  expect(isGeneralHypeSurface('general')).toBe(true)
  expect(isGeneralHypeSurface('general-thread:thread-1')).toBe(true)

  expect(isGeneralHypeSurface('dm-conversation-1')).toBe(false)
  expect(isGeneralHypeSurface('dm-general')).toBe(false)
  expect(isGeneralHypeSurface('board-general')).toBe(false)
  expect(isGeneralHypeSurface('generalish')).toBe(false)
  expect(isGeneralHypeSurface('')).toBe(false)
  expect(isGeneralHypeSurface(undefined)).toBe(false)
})
