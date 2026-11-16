import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getReplyDraftStorageKey,
  readReplyDraftParentId,
  writeReplyDraftParentId,
} from '../lib/draftStorage'
import {
  messageToReplyTarget,
  type MessagePreviewSource,
  type ReplyTarget,
} from '../components/chat/messageDisplay'

export type ReplyDraftNoticeStatus = 'checking' | 'unavailable' | 'error'
export type ReplyDraftNotice = { status: ReplyDraftNoticeStatus }

export const REPLY_DRAFT_NOTICE_TEXT: Record<ReplyDraftNoticeStatus, string> = {
  checking: 'Checking the message you were replying to…',
  unavailable: 'The message you were replying to is no longer available. Your draft is kept; cancel the reply to send it as a new message.',
  error: 'Couldn’t check the message you were replying to.',
}

export const REPLY_DRAFT_SEND_BLOCKED_TEXT: Record<ReplyDraftNoticeStatus, string> = {
  checking: 'Still checking the message you were replying to. Try again in a moment.',
  unavailable: 'The message you were replying to is no longer available. Cancel the reply to send this as a new message.',
  error: 'Couldn’t check the message you were replying to. Retry, or cancel the reply.',
}

// How long one caller-authorised answer about a reply parent is trusted. The
// same bound the inline quote resolver uses for a fetched parent.
export const REPLY_DRAFT_LEASE_MS = 120_000
// A lease still in use is renewed this long before it runs out, so a reply
// being written does not drop to "checking" every two minutes.
const REPLY_DRAFT_RENEW_BEFORE_MS = 30_000

// One current authorisation to quote and reply to a parent, for one account,
// conversation and parent.
type Lease<TParent> = {
  key: string
  parent: TParent
  expiresAt: number
  // The read attempt this lease answers; a later attempt is a renewal.
  attempt: number
  generation: number
}

type Failure = { key: string; state: 'unavailable' | 'error' }

interface UseReplyDraftOptions<TParent extends MessagePreviewSource> {
  // The conversation, as the composer's cacheKey names it. Null when none is open.
  scopeKey: string | null
  // The signed-in account. Without one the reply is kept in memory only.
  identityKey?: string | null
  // A row the caller can read right now, from the loaded window.
  findLoadedParent: (id: string) => TParent | undefined
  // False while the window is still loading. Rows it holds are not used then:
  // they may be a cached copy from before the current read.
  loadedReady?: boolean
  // Caller-authorised read of the parent. Resolves null when the row is not
  // readable (deleted, blocked or no access). Without it the loaded window is
  // the only authority.
  fetchParent?: (id: string) => Promise<TParent | null>
  // A readable row whose author the viewer has hidden (personal block).
  isParentHidden?: (parent: TParent) => boolean
  // Reports changes that can make an answer stale (row edit or delete,
  // realtime recovery). Called with the changed id, or nothing for "any".
  subscribeParentChanges?: (onChange: (parentId?: string) => void) => () => void
}

const isDocumentHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

// The reply target of a draft. Only the parent id is remembered (per account
// and conversation). What the composer shows and sends against always comes
// from a current lease: the row the person just tapped Reply on, or a
// caller-authorised read, each trusted for a bounded time and dropped on
// anything that can change the answer. A restored id starts with no lease, so
// a deleted, blocked or unreadable parent never shows stale content and never
// reaches a send.
export function useReplyDraft<TParent extends MessagePreviewSource>({
  scopeKey,
  identityKey,
  findLoadedParent,
  loadedReady = true,
  fetchParent,
  isParentHidden,
  subscribeParentChanges,
}: UseReplyDraftOptions<TParent>) {
  const storageKey = scopeKey ? getReplyDraftStorageKey(scopeKey, identityKey) : null
  const scopeToken = `${identityKey ?? ''}:${scopeKey ?? ''}`
  const [stored, setStored] = useState(() => ({ scope: scopeToken, parentId: readReplyDraftParentId(storageKey) }))
  const parentId = stored.scope === scopeToken ? stored.parentId : readReplyDraftParentId(storageKey)
  const [attempt, setAttempt] = useState(0)
  const generationRef = useRef(0)
  const [lease, setLease] = useState<Lease<TParent> | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  // Re-renders at the moment a lease runs out.
  const [, setExpiryTick] = useState(0)

  useEffect(() => {
    setStored({ scope: scopeToken, parentId: readReplyDraftParentId(storageKey) })
  }, [scopeToken, storageKey])

  const leaseKey = parentId ? `${scopeToken}|${parentId}` : null
  const fetchKey = leaseKey ? `${leaseKey}|${attempt}` : null
  const hasFetch = Boolean(fetchParent)
  const activeLease = lease && lease.key === leaseKey && lease.generation === generationRef.current && Date.now() < lease.expiresAt ? lease : null
  const leaseActive = Boolean(activeLease)
  const leaseExpiresAt = activeLease?.expiresAt ?? null
  const leaseAttempt = activeLease?.attempt ?? null
  const loadedParent = parentId && loadedReady ? findLoadedParent(parentId) : undefined

  const attemptRef = useRef(attempt)
  attemptRef.current = attempt
  const fetchParentRef = useRef(fetchParent)
  fetchParentRef.current = fetchParent
  // An answer is kept only for the account, conversation, parent and attempt
  // that are still current when it settles.
  const currentFetchKeyRef = useRef(fetchKey)
  currentFetchKeyRef.current = fetchKey
  const inFlightFetchKeyRef = useRef<string | null>(null)
  const failureKey = failure?.key ?? null

  const write = useCallback((nextParentId: string | null) => {
    writeReplyDraftParentId(storageKey, nextParentId)
    setStored({ scope: scopeToken, parentId: nextParentId })
  }, [scopeToken, storageKey])

  // Drops the current answer and reads again. Nothing is shown or sent against
  // until the new read settles.
  const revalidate = useCallback(() => {
    // Fence outstanding promises now, before React commits the new attempt.
    generationRef.current += 1
    setLease(null)
    setFailure(null)
    setAttempt(current => current + 1)
  }, [])

  // Reads again while the current lease stays in use until it runs out.
  const renew = useCallback(() => setAttempt(current => current + 1), [])

  useEffect(() => {
    if (!hasFetch || !fetchKey || !leaseKey || !parentId) return
    if (leaseActive && leaseAttempt === attempt) return
    if (failureKey === fetchKey || inFlightFetchKeyRef.current === fetchKey) return
    // Returning to the foreground revalidates; nothing is read while hidden.
    if (isDocumentHidden()) return
    const read = fetchParentRef.current
    if (!read) return
    const generation = generationRef.current
    inFlightFetchKeyRef.current = fetchKey
    const settle = (parent: TParent | null, failed: boolean) => {
      if (inFlightFetchKeyRef.current === fetchKey) inFlightFetchKeyRef.current = null
      if (currentFetchKeyRef.current !== fetchKey || generationRef.current !== generation) return
      if (parent) {
        setFailure(null)
        setLease({ key: leaseKey, parent, expiresAt: Date.now() + REPLY_DRAFT_LEASE_MS, attempt, generation })
        return
      }
      // A failed or empty renewal ends the earlier lease too.
      setLease(null)
      setFailure({ key: fetchKey, state: failed ? 'error' : 'unavailable' })
    }
    let request: Promise<TParent | null>
    try {
      request = read(parentId)
    } catch {
      settle(null, true)
      return
    }
    request.then(parent => settle(parent, false), () => settle(null, true))
  }, [attempt, failureKey, fetchKey, hasFetch, leaseActive, leaseAttempt, leaseKey, parentId])

  // Renewal shortly before the lease runs out, and a render when it does.
  useEffect(() => {
    if (leaseExpiresAt === null) return
    const remaining = leaseExpiresAt - Date.now()
    const renewTimer = hasFetch
      ? window.setTimeout(() => {
          if (!isDocumentHidden()) renew()
        }, Math.max(0, remaining - REPLY_DRAFT_RENEW_BEFORE_MS))
      : null
    const expiryTimer = window.setTimeout(() => setExpiryTick(current => current + 1), Math.max(0, remaining))
    return () => {
      if (renewTimer !== null) window.clearTimeout(renewTimer)
      window.clearTimeout(expiryTimer)
    }
  }, [hasFetch, leaseExpiresAt, renew])

  // A parent that was in the loaded window and is gone (deleted, or paged out)
  // is read again rather than trusted from an earlier answer.
  const loadedSeenRef = useRef<{ leaseKey: string | null; loaded: boolean }>({ leaseKey: null, loaded: false })
  useEffect(() => {
    const seen = loadedSeenRef.current
    // While the window reloads, its rows are simply not consulted.
    if (!loadedReady && seen.leaseKey === leaseKey) return
    const isLoaded = Boolean(loadedParent)
    if (seen.leaseKey === leaseKey && seen.loaded && !isLoaded) revalidate()
    loadedSeenRef.current = { leaseKey, loaded: isLoaded }
  }, [leaseKey, loadedParent, loadedReady, revalidate])

  // A block, a reconnect, a return to the foreground or a reported row change
  // can change the answer; it is read again before it is shown or sent against.
  useEffect(() => {
    if (!parentId || typeof window === 'undefined') return
    const handleVisibility = () => {
      if (!isDocumentHidden()) revalidate()
    }
    window.addEventListener('online', revalidate)
    window.addEventListener('pageshow', revalidate)
    window.addEventListener('shadowchat:personal-blocks-changed', revalidate)
    document.addEventListener('visibilitychange', handleVisibility)
    const unsubscribe = subscribeParentChanges?.(changedId => {
      if (changedId === undefined || changedId === parentId) revalidate()
    })
    return () => {
      window.removeEventListener('online', revalidate)
      window.removeEventListener('pageshow', revalidate)
      window.removeEventListener('shadowchat:personal-blocks-changed', revalidate)
      document.removeEventListener('visibilitychange', handleVisibility)
      unsubscribe?.()
    }
  }, [parentId, revalidate, subscribeParentChanges])

  // With a caller-authorised read, a row is only used under a current lease
  // (the loaded copy is preferred for its fresher content). Without one, the
  // ready loaded window is the authority.
  const resolvedParent = hasFetch
    ? (activeLease ? loadedParent ?? activeLease.parent : undefined)
    : loadedParent
  const visibleParent = resolvedParent && !isParentHidden?.(resolvedParent) ? resolvedParent : undefined

  const replyTarget = useMemo<ReplyTarget | null>(
    () => (visibleParent
      ? { ...messageToReplyTarget(visibleParent), authorizedUntil: hasFetch ? leaseExpiresAt ?? undefined : undefined }
      : null),
    [hasFetch, leaseExpiresAt, visibleParent]
  )

  const noticeStatus: ReplyDraftNoticeStatus | null = !parentId || visibleParent
    ? null
    : resolvedParent
    ? 'unavailable'
    : !hasFetch
    ? (loadedReady ? 'unavailable' : 'checking')
    : failure && failure.key === fetchKey
    ? failure.state
    : 'checking'
  const notice = useMemo<ReplyDraftNotice | undefined>(
    () => (noticeStatus ? { status: noticeStatus } : undefined),
    [noticeStatus]
  )

  // The person tapped Reply on a row they are looking at: that row is the
  // first lease. Only its id is written to storage.
  const setReply = useCallback((message: TParent) => {
    generationRef.current += 1
    write(message.id)
    setFailure(null)
    setLease({
      key: `${scopeToken}|${message.id}`,
      parent: message,
      expiresAt: Date.now() + REPLY_DRAFT_LEASE_MS,
      attempt: attemptRef.current,
      generation: generationRef.current,
    })
  }, [scopeToken, write])

  const cancel = useCallback(() => {
    generationRef.current += 1
    write(null)
    setLease(null)
    setFailure(null)
  }, [write])

  // Ends the association once its reply was sent. A send that settles after
  // the viewer moved to another conversation names that conversation's scope.
  const clearIf = useCallback((sentParentId: string | null | undefined, sentScopeKey: string | null = scopeKey) => {
    if (!sentParentId || !sentScopeKey) return
    if (sentScopeKey === scopeKey) {
      setStored(current => {
        const currentId = current.scope === scopeToken ? current.parentId : readReplyDraftParentId(storageKey)
        if (currentId !== sentParentId) return current
        writeReplyDraftParentId(storageKey, null)
        return { scope: scopeToken, parentId: null }
      })
      return
    }
    const otherKey = getReplyDraftStorageKey(sentScopeKey, identityKey)
    if (readReplyDraftParentId(otherKey) === sentParentId) writeReplyDraftParentId(otherKey, null)
  }, [identityKey, scopeKey, scopeToken, storageKey])

  return { parentId, replyTarget, notice, setReply, cancel, clearIf, retry: revalidate }
}
