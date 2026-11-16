import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { embedPublicProfile } from '../../supabase/functions/_shared/public-profile'
import { getWorkingClient, type DMMessage } from '../../apps/streamlined/src-overrides/lib/supabase'
import {
  bindInlineReplyResolverRecovery,
  createInlineReplyResolver,
  isSameInlineReplyQuote,
  resolveInlineReplyQuote,
  type InlineReplyQuoteModel,
} from './inlineReplyModel'

const DM_REPLY_PARENT_SELECT = `
  *,
  ${embedPublicProfile('sender', 'users!sender_id')}
`

// A normal caller-authorised read, pinned to the open conversation: row
// security decides what comes back, and an id from any other conversation is
// never returned or kept.
const fetchDmReplyParents = async (conversationId: string, ids: string[]) => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient
    .from('dm_messages')
    .select(DM_REPLY_PARENT_SELECT)
    .eq('conversation_id', conversationId)
    .in('id', ids)

  if (error) throw error
  return ((data ?? []) as unknown as DMMessage[]).filter(parent => parent.conversation_id === conversationId)
}

// The same read for one parent: validates a restored reply draft's target.
export const fetchInlineDmReplyParent = async (conversationId: string, id: string) => (
  (await fetchDmReplyParents(conversationId, [id]))[0] ?? null
)

const noReplyMappings = async () => []

// DM replies quote a parent outside the loaded window the same way General
// Chat does. DMs have no reply projection, so a reply whose parent was deleted
// (reply_to is ON DELETE SET NULL) is indistinguishable from a plain message
// and renders as one.
export function useInlineDmReplyParents({
  messages,
  loadedById,
  conversationId,
  selfId,
  blockedUserIds,
  enabled = true,
}: {
  messages: DMMessage[]
  loadedById: Map<string, DMMessage>
  conversationId: string | null
  selfId?: string | null
  blockedUserIds: ReadonlySet<string>
  enabled?: boolean
}) {
  // One resolver per viewer and conversation: switching either starts from an
  // empty cache, and answers for the previous scope land in a discarded one.
  const resolver = useMemo(() => createInlineReplyResolver<DMMessage>({
    fetchParents: ids => (conversationId && selfId ? fetchDmReplyParents(conversationId, ids) : Promise.resolve([])),
    fetchMappings: noReplyMappings,
  }), [conversationId, selfId])
  const [version, setVersion] = useState(0)
  const previousQuotesRef = useRef(new Map<string, InlineReplyQuoteModel>())
  const visibilityRef = useRef({ blockedUserIds, enabled })

  useEffect(() => resolver.subscribe(() => setVersion(current => current + 1)), [resolver])
  useEffect(() => bindInlineReplyResolverRecovery(resolver, 'dm'), [resolver])

  useEffect(() => {
    // A block, or the conversation becoming unavailable, must not leave a
    // previously fetched parent readable.
    if (visibilityRef.current.blockedUserIds === blockedUserIds && visibilityRef.current.enabled === enabled) return
    visibilityRef.current = { blockedUserIds, enabled }
    resolver.invalidateParents()
  }, [blockedUserIds, enabled, resolver])

  useEffect(() => {
    if (!enabled || !conversationId || !selfId) return
    resolver.request(
      messages.flatMap(message => (
        message.conversation_id === conversationId && message.reply_to && !loadedById.has(message.reply_to)
          ? [message.reply_to]
          : []
      )),
      []
    )
  }, [conversationId, enabled, loadedById, messages, resolver, selfId, version])

  const isHiddenAuthor = useCallback((authorId: string | null | undefined) => (
    Boolean(authorId) && authorId !== selfId && blockedUserIds.has(authorId as string)
  ), [blockedUserIds, selfId])

  const quotes = useMemo(() => {
    const next = new Map<string, InlineReplyQuoteModel>()
    if (enabled && selfId && conversationId) {
      for (const message of messages) {
        if (!message.reply_to || message.conversation_id !== conversationId) continue
        const quote = resolveInlineReplyQuote({
          message,
          loadedParent: loadedById.get(message.reply_to),
          fetchedParent: resolver.getParent(message.reply_to),
          isHiddenAuthor,
        })
        if (!quote) continue
        const previous = previousQuotesRef.current.get(message.id)
        next.set(message.id, isSameInlineReplyQuote(previous, quote) ? previous as InlineReplyQuoteModel : quote)
      }
    }
    previousQuotesRef.current = next
    return next
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version tracks resolver cache changes
  }, [conversationId, enabled, isHiddenAuthor, loadedById, messages, resolver, selfId, version])

  const retryFailedParents = useCallback(() => resolver.retryFailed(), [resolver])

  return { quotes, retryFailedParents }
}
