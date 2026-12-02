import { watchTimelineInserts } from '../src/lib/timelineInsertWatch'
import { getWorkingClient } from '../src/lib/supabase'

jest.mock('../src/lib/supabase', () => ({ getWorkingClient: jest.fn() }))
const key = (id: number) => ({ id: String(id), created_at: new Date(1700000000000 + id * 100).toISOString() })

describe('foreground insert verification', () => {
  let hidden = false
  beforeEach(() => {
    jest.useFakeTimers()
    hidden = false
    Object.defineProperty(document, 'hidden', {configurable: true, get: () => hidden})
    window.history.replaceState({}, '', '/?view=chat')
  })
  afterEach(() => { jest.useRealTimers(); jest.clearAllMocks() })

  it('repairs an omitted middle and a late commit with bounded key reads and one batch per gap', async () => {
    let committed = [key(1), key(3), key(4)]
    const known = new Set(['1', '4'])
    const reads: string[] = []
    const from = jest.fn(() => ({
      select: (columns: string) => {
        reads.push(columns)
        let ids: string[] | undefined
        const query = {
          gte: () => query, or: () => query,
          order: () => query,
          in: (_: string, values: string[]) => { ids = values; return query },
          limit: () => Promise.resolve({data: committed}),
          then: (resolve: (value: unknown) => void) => resolve({ data: committed.filter(row => ids?.includes(row.id)) }),
        }
        return query
      },
    }))
    ;(getWorkingClient as jest.Mock).mockResolvedValue({from})
    const stop = watchTimelineInserts({baseline: () => key(1), select:'content', known: id => known.has(id), apply: row => { known.add(row.id) }})
    await jest.advanceTimersByTimeAsync(5000)
    expect(known.has('3')).toBe(true)
    committed = [key(1), key(2), key(3), key(4)]
    await jest.advanceTimersByTimeAsync(5000)
    expect(known.has('2')).toBe(true)
    await jest.advanceTimersByTimeAsync(5000)
    expect(reads).toEqual(['id,created_at','content','id,created_at','content','id,created_at'])
    stop()
  })

  it('makes no requests until the first protected snapshot or while hidden, outside a room, or after teardown', async () => {
    let ready = false
    const stop = watchTimelineInserts({ baseline: () => ready ? null : undefined, select:'content', known: () => false, apply: jest.fn() })
    await jest.advanceTimersByTimeAsync(5000)
    ready = true
    hidden = true
    await jest.advanceTimersByTimeAsync(5000)
    hidden = false
    window.history.replaceState({}, '', '/?view=pins')
    await jest.advanceTimersByTimeAsync(5000)
    stop()
    window.history.replaceState({}, '', '/?view=chat')
    await jest.advanceTimersByTimeAsync(20000)
    expect(getWorkingClient).not.toHaveBeenCalled()
  })
})
