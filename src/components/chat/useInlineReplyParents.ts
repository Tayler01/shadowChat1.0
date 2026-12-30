import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { embedPublicProfile } from '../../../supabase/functions/_shared/public-profile'
import {
  fetchGeneralChatReplyMappings,
  getWorkingClient,
  type Message,
} from '../../lib/supabase'
import {
  bindInlineReplyResolverRecovery,
  createInlineReplyResolver,
  isSameInlineReplyQuote,
  resolveInlineReplyQuote,
  type InlineReplyQuoteModel,
  type InlineReplyResolver,
} from './inlineReplyModel'

export function isReplyMappingUnavailable(error: unknown) {
  const failure = error as { code?: string; message?: string } | null
  return ['42P01', 'PGRST205'].includes(failure?.code ?? '') &&
    /general_chat_thread_replies/i.test(failure?.message ?? '')
}

const REPLY_PARENT_SELECT = `
  *,
  ${embedPublicProfile('user', 'users!user_id')}
`

// A normal caller-authorised read: row security decides what comes back, and a
// parent that is not returned is shown as unavailable.
const fetchReplyParents = async (ids: string[]) => {
  const workingClient = await getWorkingClient()
  const { data, error } = await workingClient
    .from('messages')
    .select(REPLY_PARENT_SELECT)
    .in('id', ids)

  if (error) throw error
  return (data ?? []) as unknown as Message[]
}

// The same read for one parent: validates a restored reply draft's target.
export const fetchInlineReplyParent = async (id: string) => (await fetchReplyParents([id]))[0] ?? null

const isPersistedMessage = (message: Message) => (
  !message.optimistic &&
  message.delivery_status !== 'sending' &&
  message.delivery_status !== 'failed'
)

export function useInlineReplyParents({
  messages,
  loadedById,
  blockedUserIds,
  selfId,
  enabled = true,
}: {
  messages: Message[]
  loadedById: Map<string, Message>
  blockedUserIds: ReadonlySet<string>
  selfId?: string | null
  enabled?: boolean
}) {
  // A viewer switch discards both parent and RLS-filtered mapping answers
  // synchronously; late reads settle only in the previous resolver.
  const resolver = useMemo<InlineReplyResolver<Message>>(() => createInlineReplyResolver<Message>({
      fetchParents: fetchReplyParents,
      fetchMappings: fetchGeneralChatReplyMappings,
      isMappingUnavailable: isReplyMappingUnavailable,
    // selfId deliberately identifies the cache's authorization scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [selfId])
  const [version, setVersion] = useState(0)
  const previousQuotesRef = useRef(new Map<string, InlineReplyQuoteModel>())
  const visibilityScopeRef = useRef({ blockedUserIds, selfId })

  useEffect(() => resolver.subscribe(() => setVersion(current => current + 1)), [resolver])

  // Edits, deletes and realtime recovery reported by the message hook, plus
  // block-list changes and reconnects, drop or re-read fetched parents.
  useEffect(() => bindInlineReplyResolverRecovery(resolver, 'general'), [resolver])

  useEffect(() => {
    // A block or account change must not leave a previously fetched parent readable.
    if (visibilityScopeRef.current.blockedUserIds === blockedUserIds && visibilityScopeRef.current.selfId === selfId) return
    visibilityScopeRef.current = { blockedUserIds, selfId }
    resolver.invalidateParents()
  }, [blockedUserIds, resolver, selfId])

  useEffect(() => {
    if (!enabled || !selfId) return
    const persisted = messages.filter(isPersistedMessage)
    resolver.request(
      messages.flatMap(message => (message.reply_to && !loadedById.has(message.reply_to) ? [message.reply_to] : [])),
      persisted.map(message => message.id)
    )
  }, [enabled, loadedById, messages, resolver, selfId, version])

  const isHiddenAuthor = useCallback((authorId: string | null | undefined) => (
    Boolean(authorId) && authorId !== selfId && blockedUserIds.has(authorId as string)
  ), [blockedUserIds, selfId])

  const quotes = useMemo(() => {
    const next = new Map<string, InlineReplyQuoteModel>()
    if (!enabled || !selfId) {
      previousQuotesRef.current = next
      return next
    }
    for (const message of messages) {
      const quote = resolveInlineReplyQuote({
        message,
        loadedParent: message.reply_to ? loadedById.get(message.reply_to) : null,
        fetchedParent: message.reply_to ? resolver.getParent(message.reply_to) : undefined,
        mapping: isPersistedMessage(message) ? resolver.getMapping(message.id) : null,
        isHiddenAuthor,
      })
      if (!quote) continue
      const previous = previousQuotesRef.current.get(message.id)
      next.set(message.id, isSameInlineReplyQuote(previous, quote) ? previous as InlineReplyQuoteModel : quote)
    }
    previousQuotesRef.current = next
    return next
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version tracks resolver cache changes
  }, [enabled, isHiddenAuthor, loadedById, messages, resolver, selfId, version])

  const isReply = useCallback((message: Message) => (
    Boolean(message.reply_to) || Boolean(isPersistedMessage(message) && resolver.getMapping(message.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version tracks resolver cache changes
  ), [resolver, version])

  const threadIdOf = useCallback((message: Message) => {
    if (!isPersistedMessage(message)) return null
    const mapping = resolver.getMapping(message.id)
    if (mapping) return mapping.threadId
    if (!message.reply_to) return null
    // Until the projection lookup settles, only a parent proven to be a root
    // identifies the thread.
    const parent = loadedById.get(message.reply_to)
    return parent && !parent.reply_to && resolver.getMapping(parent.id) === null ? parent.id : null
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version tracks resolver cache changes
  }, [loadedById, resolver, version])

  const retryFailedParents = useCallback(() => resolver.retryFailed(), [resolver])

  return { quotes, isReply, threadIdOf, getMapping: resolver.getMapping, retryFailedParents }
}
