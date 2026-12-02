import { getWorkingClient } from '../src/lib/supabase'
import { fetchShadowPinCategories, fetchShadowPinCategory } from '../src/features/shadow-pin/api/shadowPinApi'

jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(), ensureSession: jest.fn(), getSessionWithTimeout: jest.fn(),
  uploadShadowPinImage: jest.fn(), SHADOW_PIN_BUCKET: 'shadow-pin',
}))
jest.mock('../src/lib/push', () => ({ triggerShadowPinCommentPushNotification: jest.fn(), triggerShadowPinPostPushNotification: jest.fn() }))

type Result = { data: unknown; error: unknown }
type Query = { table: string; steps: unknown[][] }
const category = { id: 'category-1', title: 'Collection', heart_count: 2 }

function clientFor(results: Result[], signedIn = true) {
  const queries: Query[] = []
  const from = jest.fn((table: string) => {
    const query: Query = { table, steps: [] }; queries.push(query)
    const result = table === 'shadow_pin_categories' ? results.shift() : { data: [{ category_id: category.id }], error: null }
    if (!result) throw new Error('Unexpected extra category query')
    const builder: Record<string, unknown> = {}
    for (const method of ['select', 'is', 'eq', 'in', 'order', 'maybeSingle']) {
      builder[method] = (...args: unknown[]) => { query.steps.push([method, ...args]); return builder }
    }
    builder.then = (resolve: (value: Result) => unknown, reject: (error: unknown) => unknown) => Promise.resolve(result).then(resolve, reject)
    return builder
  })
  ;(getWorkingClient as jest.Mock).mockResolvedValue({ from, auth: { getUser: jest.fn().mockResolvedValue({ data: { user: signedIn ? { id: 'viewer' } : null } }) } })
  return queries
}

describe.each(['list', 'single'] as const)('category counts %s read', mode => {
  const run = () => mode === 'list' ? fetchShadowPinCategories() : fetchShadowPinCategory(category.id)
  const wire = (row: unknown) => mode === 'list' ? [row] : row
  const first = (value: unknown) => (Array.isArray(value) ? value[0] : value) as { visible_pin_count?: number; viewer_has_hearted?: boolean }

  test('uses the embedded total without retrying or fetching child IDs', async () => {
    const queries = clientFor([{ data: wire({ ...category, pin_stats: [{ count: 31 }] }), error: null }])
    expect(first(await run())).toMatchObject({ visible_pin_count: 31, viewer_has_hearted: true })
    expect(queries.map(query => query.table)).toEqual(['shadow_pin_categories', 'shadow_pin_category_hearts'])
    const projection = String(queries[0].steps.find(step => step[0] === 'select')?.[1])
    expect(projection).toContain('pin_stats:shadow_pin_images(count)')
    expect(projection).not.toContain('!inner')
  })

  test('retries once with the original visibility filters when optional counts fail', async () => {
    const queries = clientFor([{ data: null, error: new Error('Optional relationship unavailable') }, { data: wire(category), error: null }])
    const result = first(await run())
    expect(result.visible_pin_count).toBeUndefined()
    expect(result.viewer_has_hearted).toBe(true)
    const parents = queries.filter(query => query.table === 'shadow_pin_categories')
    expect(parents).toHaveLength(2)
    expect(parents[1].steps.find(step => step[0] === 'select')?.[1]).not.toContain('pin_stats')
    expect(parents[1].steps.filter(step => step[0] !== 'select')).toEqual(parents[0].steps.filter(step => step[0] !== 'select'))
    expect(parents[1].steps).toContainEqual(['is', 'deleted_at', null])
    if (mode === 'single') expect(parents[1].steps).toContainEqual(['eq', 'id', category.id])
    else expect(parents[1].steps.filter(step => step[0] === 'order')).toHaveLength(2)
  })

  test('propagates the base read error without a retry loop or heart query', async () => {
    const error = new Error('Base read unavailable')
    const queries = clientFor([{ data: null, error: new Error('Optional count failed') }, { data: null, error }])
    await expect(run()).rejects.toBe(error)
    expect(queries.map(query => query.table)).toEqual(['shadow_pin_categories', 'shadow_pin_categories'])
  })

  test('does not query collection metadata without a signed-in caller', async () => {
    const queries = clientFor([], false)
    await expect(run()).rejects.toThrow('Sign in to view ShadowPin.')
    expect(queries).toHaveLength(0)
  })
})
