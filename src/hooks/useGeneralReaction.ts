import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { triggerReactionPushNotification } from '../lib/push'
import { getWorkingClient, type Message } from '../lib/supabase'

type ChangeMembership = (rows: Message[], id: string, emoji: string, reader: string, present: boolean) => Message[]

// The server operation toggles, so two quick taps must run in order. Keep
// other members' realtime changes intact on both success and rollback.
export function useGeneralReaction(
  reader: MutableRefObject<string | undefined>,
  latest: MutableRefObject<Message[]>,
  update: Dispatch<SetStateAction<Message[]>>,
  change: ChangeMembership
) {
  const pending = useRef(new Map<string, Promise<boolean>>())
  return useCallback(async (messageId: string, emoji: string) => {
    const userId = reader.current
    if (!userId) return
    const key = JSON.stringify([userId, messageId, emoji])
    const prior = pending.current.get(key)
    const run = async () => {
      const previous = await prior?.catch(() => undefined)
      if (reader.current !== userId) return false
      const row = latest.current.find(item => item.id === messageId)
      if (!row || row.optimistic) return false
      const wasPresent = previous ?? Boolean(row.reactions?.[emoji]?.users.includes(userId))
      const apply = (present: boolean) => {
        if (reader.current === userId) update(rows => change(rows, messageId, emoji, userId, present))
      }
      apply(!wasPresent)
      try {
        const client = await getWorkingClient()
        if (reader.current !== userId) return false
        const { error } = await client.rpc('toggle_message_reaction', {
          message_id: messageId, emoji, is_dm: false,
        })
        if (error) throw error
        if (reader.current !== userId) return false
        // The toggle RPC returns void. An outdated local row can make an
        // apparent addition a removal. Verify membership before asking for push.
        if (!wasPresent) {
          try {
            const result = await client.from('messages').select('reactions').eq('id', messageId).maybeSingle()
            if (reader.current === userId && !result.error && result.data) {
              const reactions = result.data.reactions as Message['reactions']
              const confirmed = Boolean(reactions?.[emoji]?.users.includes(userId))
              apply(confirmed)
              if (confirmed) void Promise.resolve(triggerReactionPushNotification(messageId, emoji, false))
                .catch(() => undefined)
              return confirmed
            }
          } catch {
            // Receipt delivery is optional. Realtime remains authoritative.
          }
        }
        return !wasPresent
      } catch (error) {
        apply(wasPresent)
        throw error
      }
    }
    const request = run()
    pending.current.set(key, request)
    try {
      await request
    } finally {
      if (pending.current.get(key) === request) pending.current.delete(key)
    }
  }, [change, latest, reader, update])
}
