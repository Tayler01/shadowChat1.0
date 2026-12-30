import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getSessionWithTimeout, getWorkingClient } from '../../../lib/supabase'
import type { ShadoTvVideo } from '../shado-tv/data'

export interface StoryFeedback {
  story_id: string
  rating_average: number | null
  rating_count: number
  my_rating: number | null
  heart_count: number
  hearted: boolean
}

type Field = 'rating' | 'heart'
export type StorySelection = { field: 'rating'; value: number | null } | { field: 'heart'; value: 0 | 1 }
type Entry = StoryFeedback & { pending?: Field; failed?: Field }

function validSummary(row: StoryFeedback) {
  const score = (n: number | null) => n !== null && Number.isFinite(n) && n >= 0 && n <= 5
  return typeof row?.story_id === 'string' && typeof row.hearted === 'boolean' &&
    Number.isSafeInteger(row.heart_count) && row.heart_count >= 0 &&
    Number.isSafeInteger(row.rating_count) && row.rating_count >= 0 &&
    (row.rating_count === 0 ? row.rating_average === null : score(row.rating_average)) &&
    (row.my_rating === null || (score(row.my_rating) && Number.isInteger(row.my_rating)))
}

async function request(
  listenerId: string, signal: AbortSignal,
  args: { story_ids: string[] } | ({ story_id: string } & StorySelection)
): Promise<StoryFeedback[]> {
  const client = await getWorkingClient()
  const { data: { session }, error: sessionError } = await getSessionWithTimeout(client)
  if (signal.aborted || sessionError || session?.user.id !== listenerId) throw new Error('Listener changed')
  // Supabase resolves the actual bearer at dispatch. A cross-tab account
  // change between our check and the request must also fail on the server.
  const { data, error } = await client.rpc('story_ids' in args ? 'get_story_feedback' : 'set_story_feedback', {
    ...args, expected_listener: listenerId,
  }).abortSignal(signal)
  if (error || !Array.isArray(data) || signal.aborted || !data.every(validSummary)) throw new Error('Chapter feedback unavailable')
  return data
}

// One state per chapter, shared by the cover, player and chapter list. The
// catalogue already refreshes on focus, visibility, reconnect and release.
export function useStoryFeedback(listenerId: string | undefined, stories?: ShadoTvVideo[]) {
  const published = useMemo(() => stories?.filter(row => row.status === 'released').map(row => row.id) ?? [], [stories])
  const [entries, setEntries] = useState<Map<string, Entry> | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(n => n + 1), [])
  const reading = useRef<AbortController | null>(null)
  const writing = useRef(new Map<string, AbortController>())
  const revisions = useRef(new Map<string, number>())

  useEffect(() => {
    const writes = writing.current
    const cancelWrites = () => {
      for (const request of writes.values()) request.abort()
      writes.clear()
    }
    const reset = () => {
      reading.current?.abort()
      cancelWrites()
      setEntries(null)
      retry()
    }
    window.addEventListener('shadowchat:personal-blocks-changed', reset)
    return () => {
      cancelWrites()
      window.removeEventListener('shadowchat:personal-blocks-changed', reset)
    }
  }, [retry, listenerId])

  useEffect(() => {
    if (!listenerId || !published.length) {
      setEntries(null)
      setFailed(false)
      return
    }
    const controller = new AbortController()
    reading.current = controller
    const before = new Map(revisions.current)
    const timer = window.setTimeout(() => {
      controller.abort()
      setFailed(true)
    }, 12_000)
    const refresh = async () => {
      const rows = new Map<string, Entry>()
      for (let offset = 0; offset < published.length; offset += 100) {
        const ids = published.slice(offset, offset + 100)
        const batch = await request(listenerId, controller.signal, { story_ids: ids })
        for (const row of batch) if (ids.includes(row.story_id)) rows.set(row.story_id, row)
      }
      if (controller.signal.aborted) return
      // A read started before a local save must never undo that save.
      const preserve = published.filter(id =>
        writing.current.has(id) || revisions.current.get(id) !== before.get(id))
      setEntries(current => {
        const next = new Map(rows)
        for (const id of preserve) {
          const entry = current?.get(id)
          if (entry) next.set(id, entry)
        }
        return next
      })
      setFailed(false)
    }
    void refresh().catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    }).finally(() => window.clearTimeout(timer))
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [listenerId, published, attempt])

  const save = async (id: string, selection: StorySelection) => {
    if (!listenerId || !entries?.has(id) || writing.current.has(id) || !published.includes(id)) return false
    const controller = new AbortController()
    writing.current.set(id, controller)
    const update = (patch: Partial<Entry>) => setEntries(current => {
      const row = current?.get(id)
      return row ? new Map(current).set(id, { ...row, ...patch }) : current
    })
    update({ pending: selection.field, failed: undefined })
    let timer: number | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        controller.abort()
        reject(new Error('Feedback timed out'))
      }, 12_000)
    })
    try {
      const [row] = await Promise.race([request(listenerId, controller.signal, { story_id: id, ...selection }), timeout])
      if (row?.story_id !== id || writing.current.get(id) !== controller ||
        (selection.field === 'rating' ? row.my_rating !== selection.value : row.hearted !== Boolean(selection.value))) {
        throw new Error('Missing feedback')
      }
      update({ ...row, pending: undefined })
      return true
    } catch {
      if (writing.current.get(id) === controller) update({ pending: undefined, failed: selection.field })
      return false
    } finally {
      window.clearTimeout(timer)
      if (writing.current.get(id) === controller) {
        writing.current.delete(id)
        revisions.current.set(id, (revisions.current.get(id) ?? 0) + 1)
      }
    }
  }
  return { entries, failed: failed && published.length > 0, retry, save }
}

export type StoryFeedbackState = ReturnType<typeof useStoryFeedback>
