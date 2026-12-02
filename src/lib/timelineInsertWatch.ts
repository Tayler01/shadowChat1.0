import { getWorkingClient } from './supabase'

export interface TimelineKey { id: string; created_at: string }

interface InsertWatch<T extends TimelineKey> {
  conversationId?: string
  baseline: () => TimelineKey | null | undefined
  known: (id: string) => boolean
  select: string
  apply: (row: T) => void
}

export function watchTimelineInserts<T extends TimelineKey>(watch: InsertWatch<T>) {
  let stopped = false
  let cursor: TimelineKey | null | undefined
  let advanced = false
  let recent = new Set<string>()
  let delay = 5000
  const active = () => {
    const params = new URLSearchParams(window.location.search)
    return !stopped && !document.hidden && navigator.onLine !== false &&
      (params.get('view') || 'chat') === (watch.conversationId ? 'dms' : 'chat') &&
      (!watch.conversationId || !params.get('conversation') || params.get('conversation') === watch.conversationId)
  }
  const scan = async () => {
    try {
      if (!active()) return
      if (cursor === undefined) cursor = watch.baseline()
      if (cursor === undefined) return
      const client = await getWorkingClient()
      if (!active()) return
      const table = watch.conversationId ? 'dm_messages' : 'messages'
      let keys = client.from(table).select('id,created_at')
      if (watch.conversationId) keys = keys.eq('conversation_id', watch.conversationId)
      if (cursor && !advanced) {
        keys = keys.gte('created_at', new Date(Date.parse(cursor.created_at) - 5000).toISOString())
      } else if (cursor) keys = keys.gte('created_at', cursor.created_at).or(`created_at.gt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.gt.${cursor.id})`)
      const {data, error} = await keys.order('created_at', {ascending: true}).order('id', {ascending: true}).limit(32)
      if (error) throw error
      if (!active()) return
      const page = (data ?? []) as unknown as TimelineKey[]
      // Replay the last eight verified keys to catch slightly out-of-order commits.
      const missing = page.filter(row => !recent.has(row.id) && !watch.known(row.id))
      if (missing.length) {
        let rows = client.from(table).select(watch.select).in('id', missing.map(row => row.id))
        if (watch.conversationId) rows = rows.eq('conversation_id', watch.conversationId)
        const result = await rows.order('created_at').order('id')
        if (result.error) throw result.error
        if (!active()) return
        for (const row of (result.data ?? []) as unknown as T[]) {
          if (!watch.known(row.id)) watch.apply(row)
        }
      }
      if (page.length) {
        if (page.length > 8) {
          cursor = page[page.length - 9]
          advanced = true
        }
        recent = new Set(page.map(row => row.id))
      }
      delay = page.length === 32 ? 300 : 5000
    } catch {
      delay = Math.min(delay * 2, 30000)
    } finally {
      if (!stopped) timer = window.setTimeout(scan, delay)
    }
  }
  let timer = window.setTimeout(scan, delay)
  return () => { stopped = true; window.clearTimeout(timer) }
}
