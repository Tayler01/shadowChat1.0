import { HISTORY_EDGE_PX, isApproachingHistory, type HistoryScrollSample } from '../../../../../src/lib/historyPrefetch'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useCallback, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowDown, MessageSquare, Undo2, WifiOff } from 'lucide-react'
import { useOptionalMessages, type MessagesContextValue } from '../../hooks/MessagesContext'
import { useTyping } from '../../hooks/useTyping'
import { groupMessagesByDate, shouldGroupMessage } from '../../../../../src/lib/utils'
import { describeConversationRun } from '../../../../../src/lib/conversationRun'
import { MessageItem } from './MessageItem'
import toast from 'react-hot-toast'
import { fetchGeneralChatReplyMappings, markGeneralNotificationEventsReadThrough, type Message } from '../../lib/supabase'
import { LoadingSpinner } from '../../../../../src/components/ui/LoadingSpinner'
import {
  ConversationEmpty,
  ConversationNotice,
  ConversationRecoveryStatus,
  ConversationSkeleton,
  ConversationStatusRail,
} from '../../../../../src/streamlined/components/ConversationStatus'
import { useAuth } from '../../hooks/useAuth'
import { UserRoleBadge } from '../../../../../src/components/ui/UserRoleBadge'
import { UserPresenceBadge } from '../../../../../src/components/ui/UserPresenceBadge'
import { getBlockedActionMessage, type ChannelBanScope } from '../../../../../src/lib/moderation'
import { showActionErrorToast } from '../../../../../src/lib/toastNotifications'
import { useReadCursor } from '../../../../../src/hooks/useReadCursor'
import { useUnreadScroll, type UnreadScrollFeedState } from '../../hooks/useUnreadScroll'
import { UnreadDivider } from '../../../../../src/components/chat/UnreadDivider'
import { compareMessageKey, isMessageAfterCursor, setUserReadCursor, type ReadSurface } from '../../../../../src/lib/readCursors'
import { selectLatestSentGroupMessageId } from '../../../../../src/lib/messageDeliveryPresentation'
import { useBlockedUsers } from '../../../../../src/hooks/useBlockedUsers'
import { clearGroupNotifications, requestAppBadgeRefresh } from '../../../../../src/lib/appBadge'
import {
  captureMessageScrollAnchor,
  getSavedMessageScrollAnchor,
  restoreMessageScrollAnchor,
  saveMessageScrollAnchor,
  scrollMessageWithinContainer,
  type MessageScrollAnchor,
} from '../../../../../src/lib/messageScrollAnchor'
import { useInlineReplyParents } from '../../../../../src/streamlined/useInlineReplyParents'
import {
  applyInlineReadMarker,
  collectInlineReplyReads,
  compareInlineReadKeys,
  readInlineReadMarker,
  resolveMainCursorAnchor,
  writeInlineReadMarker,
  type InlineReadKey,
  type InlineReadMarker,
  type InlineReplyRead,
} from '../../../../../src/streamlined/inlineReplyReadState'
import {
  createInlineReplyReadQueue,
  type InlineReplyReadQueue,
} from '../../../../../src/streamlined/inlineReplyReadQueue'

// Streamlined edition of the General Chat list. It follows the shared list's
// windowing, read-cursor and scroll contracts, and differs in presentation:
// replies render inline with a linked quote and there is no thread surface.
interface MessageListProps {
  messagesApi?: MessagesContextValue
  onReply?: (message: Message) => void
  onRetryFailed?: (messageId: string) => Promise<Message | null>
  onDiscardFailed?: (messageId: string) => void
  sending?: boolean
  uploading?: boolean
  initialMessageId?: string
  readCursorSurface?: ReadSurface
  readCursorScope?: string
  surfaceKey?: string
  typingChannel?: string
  moderationScope?: ChannelBanScope
  scrollTestId?: string
  active?: boolean
  onInitialPositionState?: (state: 'ready' | 'error') => void
  emptyState?: React.ReactNode
}

const DEFAULT_RENDER_WINDOW_SIZE = 90
const RENDER_WINDOW_INCREMENT = 60
const RENDER_WINDOW_FORWARD_OVERSCAN = 0
const HISTORY_LOAD_ROOT_MARGIN = '180px 0px 0px 0px'
const HISTORY_LOAD_COOLDOWN_MS = 1800
const TARGET_SCROLL_SETTLE_MS = 260
const TARGET_HIGHLIGHT_MS = 1600
const GENERAL_THREAD_READ_SURFACE = 'general_chat_thread'

type GeneralChatMessagesApi = MessagesContextValue & {
  loadLatestMessages?: () => Promise<void> | void
  ensureMessageWindow?: MessagesContextValue['ensureMessageWindow']
  windowMode?: MessagesContextValue['windowMode']
  targetStatus?: MessagesContextValue['targetStatus']
  anchorStatus?: MessagesContextValue['anchorStatus']
  hasOlder?: boolean
  hasNewer?: boolean
  hasMore?: boolean
}

type DeepLinkStatus = 'none' | 'resolving' | 'mounting' | 'scrolling' | 'settled' | 'targetUnavailable'
type WindowModeOverride = Extract<UnreadScrollFeedState, 'historyPrepend' | 'newerAppend' | 'layoutSettling'>

type VisibleMessageAnchor = {
  id: string
  top: number
  awaitingOlderThan?: string
  scrollHeight: number
  scrollTop: number
}

const findMessageRowById = (container: HTMLElement, id: string) => {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-message-row="true"]'))
    .find(row => row.dataset.messageId === id) ?? null
}

const resolveWindowStartForTarget = (currentStart: number, targetIndex: number) => {
  const desiredStart = Math.max(0, targetIndex - 8)
  const currentEnd = currentStart + DEFAULT_RENDER_WINDOW_SIZE + RENDER_WINDOW_FORWARD_OVERSCAN

  if (targetIndex < currentStart) {
    return Math.min(currentStart, desiredStart)
  }

  if (targetIndex >= currentEnd) {
    return Math.max(currentStart, desiredStart)
  }

  return currentStart
}

const compareMessagesByStableKey = (a: Message, b: Message) => compareMessageKey(
  { created_at: a.created_at, id: a.id },
  { created_at: b.created_at, id: b.id }
)

const isServerWindowMessage = (message: Message) => (
  !message.pinned &&
  !message.optimistic &&
  message.delivery_status !== 'sending' &&
  message.delivery_status !== 'failed'
)

const isReadCursorMessage = (message: Message) => (
  isServerWindowMessage(message) &&
  message.message_type !== 'hype'
)

// One thread's clear-through for its reply notification events. Only that call
// decides whether the read stays queued; the thread cursor and local
// notification cleanup keep the full app's per-thread counts honest and are
// best effort.
const clearInlineReplyRead = async (read: InlineReplyRead) => {
  await markGeneralNotificationEventsReadThrough(read.messageId, read.threadId)
  await setUserReadCursor(GENERAL_THREAD_READ_SURFACE, read.threadId, read.messageId, read.createdAt).catch(() => undefined)
  await clearGroupNotifications(read.messageId, undefined, read.threadId).catch(() => undefined)
}

export const MessageList: React.FC<MessageListProps> = ({
  messagesApi: providedMessagesApi,
  onReply,
  onRetryFailed,
  onDiscardFailed,
  uploading = false,
  initialMessageId: routeInitialMessageId,
  readCursorSurface = 'general_chat',
  readCursorScope = 'main',
  surfaceKey = 'general_chat:main',
  active = true,
  typingChannel = 'general',
  moderationScope = 'general_chat',
  scrollTestId = 'message-scroll',
  emptyState,
  onInitialPositionState,
}) => {
  const contextMessagesApi = useOptionalMessages()
  const messagesApi = (providedMessagesApi ?? contextMessagesApi) as GeneralChatMessagesApi | undefined
  if (!messagesApi) {
    throw new Error('MessageList requires a messages API or MessagesProvider')
  }

  const {
    messages,
    loading,
    editMessage,
    deleteMessage,
    togglePin,
    toggleReaction,
    loadOlderMessages,
    compactToLatestMessages = () => {},
    loadingMore,
    hasOlder: dataHasOlder = false,
    hasMore: legacyHasMore = false,
    loadLatestMessages,
    ensureMessageWindow,
    windowMode: dataWindowMode = 'latest',
    targetStatus: dataTargetStatus = 'not_requested',
    anchorStatus: dataAnchorStatus = 'not_requested',
    hasNewer = false,
    setFollowingLatest,
    recoveryState,
    retryRecovery,
  } = messagesApi
  const hasMore = dataHasOlder || legacyHasMore
  const { typingUsers } = useTyping(typingChannel)
  const { profile } = useAuth()
  const savedAnchor = useMemo(() => getSavedMessageScrollAnchor(profile?.id, surfaceKey), [profile?.id, surfaceKey])
  const [savedAnchorUnavailable, setSavedAnchorUnavailable] = useState(false)
  const initialMessageId = routeInitialMessageId ?? (savedAnchorUnavailable ? undefined : savedAnchor?.id)
  const targetScopeKey = `${profile?.id ?? ''}:${surfaceKey}:${initialMessageId ?? ''}`
  const targetScopeRef = useRef({ key: targetScopeKey, generation: 0 })
  if (targetScopeRef.current.key !== targetScopeKey) {
    targetScopeRef.current = { key: targetScopeKey, generation: targetScopeRef.current.generation + 1 }
  }
  const { blockedUserIds } = useBlockedUsers()
  const visibleTypingUsers = useMemo(
    () => typingUsers.filter(typingUser => !blockedUserIds.has(typingUser.id)),
    [blockedUserIds, typingUsers]
  )
  const containerRef = useRef<HTMLDivElement>(null)
  const topSentinelRef = useRef<HTMLDivElement>(null)
  const pendingAnchorRef = useRef<VisibleMessageAnchor | null>(null)
  const pendingJumpMessageIdRef = useRef<string | null>(null)
  const pendingLoadJumpRef = useRef<string | null>(null)
  const pendingReturnRef = useRef<MessageScrollAnchor | null>(null)
  const [historyLoadError, setHistoryLoadError] = useState(false)
  const olderLoadInFlightRef = useRef(false)
  const lastHistoryRequestAtRef = useRef(0)
  const lastHistoryBoundaryRef = useRef<string | null>(null)
  const scrollSampleRef = useRef<HistoryScrollSample | null>(null)
  const retryOlderRef = useRef<() => void>(() => {})
  const historyRetryTimerRef = useRef<number | null>(null)
  const scrollFrameRef = useRef<number | null>(null)
  const initialTargetJumpDoneRef = useRef<string | null>(null)
  const routeTargetHighlightedRef = useRef<string | null>(null)
  const historyIntentRef = useRef(false)
  const windowModeTimerRef = useRef<number | null>(null)
  const deepLinkSettleTimerRef = useRef<number | null>(null)
  const deepLinkInFlightRef = useRef<string | null>(null)
  const deepLinkFetchRef = useRef<string | null>(null)
  const deepLinkVerifyAttemptsRef = useRef(0)
  const cursorWindowFetchRef = useRef<string | null>(null)
  const previousLatestMessageIdRef = useRef<string | null>(null)
  const hiddenAfterCountRef = useRef(0)
  const combinedMessagesLengthRef = useRef(0)
  const renderWindowInitializedRef = useRef(false)
  const inlineReadQueueRef = useRef<InlineReplyReadQueue | null>(null)
  if (!inlineReadQueueRef.current) {
    inlineReadQueueRef.current = createInlineReplyReadQueue({ clear: clearInlineReplyRead, resolve: fetchGeneralChatReplyMappings, onCleared: requestAppBadgeRefresh })
  }
  // Where this session's inline reading started (undefined until the first
  // read) and how far it has reached.
  const inlineReadFloorRef = useRef<InlineReadKey | null | undefined>(undefined)
  const inlineReadThroughRef = useRef<InlineReadKey | null>(null)
  const [renderWindowStart, setRenderWindowStart] = useState(0)
  const renderWindowStartRef = useRef(renderWindowStart)
  renderWindowStartRef.current = renderWindowStart
  const [historyLoadArmed, setHistoryLoadArmed] = useState(false)
  const [windowModeOverride, setWindowModeOverride] = useState<WindowModeOverride | null>(null)
  const [deepLinkStatus, setDeepLinkStatus] = useState<DeepLinkStatus>(initialMessageId ? 'resolving' : 'none')
  const [cursorWindowResolving, setCursorWindowResolving] = useState(false)
  const [cursorWindowError, setCursorWindowError] = useState(false)
  const [resolvedCursorWindowKey, setResolvedCursorWindowKey] = useState<string | null>(null)
  const [messageStackPresented, setMessageStackPresented] = useState(false)
  const [returnAnchor, setReturnAnchor] = useState<MessageScrollAnchor | null>(null)
  const [inlineReadMarker, setInlineReadMarker] = useState<InlineReadMarker | null>(() => readInlineReadMarker(profile?.id))
  const { cursor: serverCursor, loading: cursorLoading, error: cursorError, markRead } = useReadCursor(readCursorSurface, readCursorScope, Boolean(profile?.id))
  const inlineRepliesEnabled = readCursorSurface === 'general_chat'
  const inlineReadScope = inlineRepliesEnabled && active && profile?.id ? profile.id : null

  useEffect(() => {
    setInlineReadMarker(readInlineReadMarker(profile?.id))
    inlineReadFloorRef.current = undefined
    inlineReadThroughRef.current = null
  }, [profile?.id])

  // The queue follows the signed-in reader while this list is the active
  // view. Leaving either pauses it and ignores calls still in flight; reads
  // not yet cleared stay stored for that reader and resume on return.
  useEffect(() => {
    const queue = inlineReadQueueRef.current
    if (!queue) return
    queue.setScope(inlineReadScope)
    if (!inlineReadScope) return

    const resume = () => {
      if (document.visibilityState !== 'hidden') queue.resume()
    }
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [inlineReadScope])

  useEffect(() => () => inlineReadQueueRef.current?.dispose(), [])

  // This edition anchors the server cursor on non-reply messages. Replies read
  // inline after that anchor are remembered on this device, so the unread
  // divider and restore position do not fall back onto replies already read.
  const cursor = useMemo(
    () => (inlineRepliesEnabled ? applyInlineReadMarker(serverCursor, inlineReadMarker) : serverCursor),
    [inlineReadMarker, inlineRepliesEnabled, serverCursor]
  )
  const cursorRef = useRef(cursor)
  cursorRef.current = cursor

  const messageMap = useMemo(() => {
    const msgMap = new Map<string, Message>()
    messages
      .filter(message => message.user_id === profile?.id || !blockedUserIds.has(message.user_id))
      .forEach(message => {
        msgMap.set(message.id, message)
      })
    return msgMap
  }, [blockedUserIds, messages, profile?.id])

  const combinedMessages = useMemo(() => {
    return messages
      .filter(message => message.user_id === profile?.id || !blockedUserIds.has(message.user_id))
      .sort(compareMessagesByStableKey)
  }, [blockedUserIds, messages, profile?.id])
  const combinedMessagesRef = useRef(combinedMessages)
  combinedMessagesRef.current = combinedMessages

  // Chosen from every loaded message, not the render window; only shows when
  // that row is rendered.
  const latestSentMessageId = useMemo(
    () => selectLatestSentGroupMessageId(combinedMessages, { currentUserId: profile?.id, hasOlder: hasMore, hasNewer }),
    [combinedMessages, hasMore, hasNewer, profile?.id]
  )

  const { quotes: replyQuotes, isReply, threadIdOf, retryFailedParents } = useInlineReplyParents({
    messages: combinedMessages,
    loadedById: messageMap,
    blockedUserIds,
    selfId: profile?.id,
    enabled: inlineRepliesEnabled && Boolean(profile?.id),
  })

  const readCursorMessages = useMemo(
    () => combinedMessages.filter(isReadCursorMessage),
    [combinedMessages]
  )

  // Queues every reply read this session, one entry per thread. The queue
  // skips what it already cleared, so this is safe to repeat.
  const enqueueInlineReplyReads = useCallback(() => {
    const through = inlineReadThroughRef.current
    const after = inlineReadFloorRef.current
    if (!inlineReadScope || !through || after === undefined) return
    inlineReadQueueRef.current?.enqueue(inlineReadScope, collectInlineReplyReads({
      messages: readCursorMessages,
      after,
      through,
      selfId: profile?.id,
      threadIdOf,
    }))
  }, [inlineReadScope, profile?.id, readCursorMessages, threadIdOf])

  // A reply's thread is only known once its projection lookup settles, which
  // can be after the reply was read, so the read range is collected again
  // whenever thread ids or the loaded messages change.
  useEffect(() => {
    enqueueInlineReplyReads()
  }, [enqueueInlineReplyReads])

  const markGeneralChatRead = useCallback(
    async (message: Message) => {
      if (!isReadCursorMessage(message)) return
      const previousCursor = cursorRef.current
      const previousKey: InlineReadKey | null = previousCursor?.last_read_at
        ? { created_at: previousCursor.last_read_at, id: previousCursor.last_read_message_id ?? '' }
        : null
      const readingReply = inlineRepliesEnabled && isReply(message)
      const anchor = readingReply ? resolveMainCursorAnchor(readCursorMessages, message, isReply) : message

      // Record observed rows before any cursor RPC. If the app closes before
      // their thread lookup settles, the reader-scoped queue resolves these
      // IDs independently of the next session's loaded window.
      if (inlineRepliesEnabled && profile?.id) {
        inlineReadQueueRef.current?.enqueueUnresolved(profile.id, readCursorMessages
          .filter(candidate => candidate.user_id !== profile.id &&
            compareInlineReadKeys(candidate, message) <= 0 &&
            (!previousKey || compareInlineReadKeys(candidate, previousKey) > 0))
          .map(({ id, created_at }) => ({ id, created_at })))
      }

      // With no thread id the server clears only non-reply events at or before
      // this message, whichever kind of message it is.
      await markGeneralNotificationEventsReadThrough(message.id)
      let nextCursor = serverCursor
      if (anchor) nextCursor = (await markRead(anchor.id, anchor.created_at)) ?? nextCursor
      if (readingReply) {
        const marker = {
          anchorId: nextCursor?.last_read_message_id ?? null,
          id: message.id,
          created_at: message.created_at,
        }
        writeInlineReadMarker(profile?.id, marker)
        setInlineReadMarker(marker)
      }
      const readMessageIds = readCursorMessages
        .filter(candidate => compareMessagesByStableKey(candidate, message) <= 0)
        .map(candidate => candidate.id)
      await clearGroupNotifications(
        readMessageIds.length === 1 ? readMessageIds[0] : undefined,
        readMessageIds.length > 1 ? readMessageIds : undefined
      )
      requestAppBadgeRefresh()
      if (inlineRepliesEnabled) {
        if (inlineReadFloorRef.current === undefined) inlineReadFloorRef.current = previousKey
        const reached = inlineReadThroughRef.current
        if (!reached || compareInlineReadKeys(message, reached) > 0) {
          inlineReadThroughRef.current = { created_at: message.created_at, id: message.id }
        }
        enqueueInlineReplyReads()
      }
    },
    [enqueueInlineReplyReads, inlineRepliesEnabled, isReply, markRead, profile?.id, readCursorMessages, serverCursor]
  )
  const getMessageId = useCallback((message: Message) => message.id, [])
  const getMessageCreatedAt = useCallback((message: Message) => message.created_at, [])
  const getMessageElementId = useCallback((id: string) => `message-${id}`, [])
  const cursorWindowFetchKey = useMemo(() => {
    if (
      !profile?.id ||
      initialMessageId ||
      !cursor?.last_read_at ||
      readCursorMessages.length === 0
    ) {
      return null
    }

    const oldestLoaded = readCursorMessages[0]
    const latestLoaded = readCursorMessages[readCursorMessages.length - 1]
    if (!oldestLoaded || !latestLoaded) return null

    const cursorMessageLoaded = Boolean(
      cursor.last_read_message_id &&
      readCursorMessages.some(message => message.id === cursor.last_read_message_id)
    )
    const latestLoadedIsUnread = isMessageAfterCursor({
      created_at: latestLoaded.created_at,
      id: latestLoaded.id,
    }, cursor)
    if (!latestLoadedIsUnread || cursorMessageLoaded) {
      return null
    }

    return [
      profile.id,
      cursor.scope_id,
      cursor.last_read_message_id ?? 'timestamp',
      cursor.last_read_at,
    ].join(':')
  }, [cursor, initialMessageId, profile?.id, readCursorMessages])
  const cursorWindowNeeded = Boolean(
    cursorWindowFetchKey &&
    cursorWindowFetchRef.current !== cursorWindowFetchKey
  )

  const {
    autoScroll,
    firstUnreadMessageId,
    setAutoScroll,
    setFirstUnreadMessageId,
    handleUnreadScroll,
    scrollToBottom,
    scrollToBottomIfFollowing,
    feedState,
    targetMessageId,
    lastObservedMessageId,
    lastFlushedMessageId,
    initialPositionReady,
  } = useUnreadScroll<Message>({
    containerRef,
    messages: readCursorMessages as Message[],
    loading: loading || cursorWindowResolving || cursorWindowNeeded,
    cursor,
    cursorLoading,
    enabled: Boolean(profile?.id) && active,
    surfaceKey,
    readerId: profile?.id,
    initialMessageId: routeInitialMessageId,
    hasNewer,
    restorationReady: !cursorWindowError && (!cursorWindowFetchKey || resolvedCursorWindowKey === cursorWindowFetchKey),
    renderSignal: renderWindowStart,
    getMessageId,
    getMessageCreatedAt,
    getElementId: getMessageElementId,
    onMarkReadToLatest: markGeneralChatRead,
    onFollowingChange: setFollowingLatest,
  })
  // A saved anchor and the unread divider remain after positioning has ended.
  // Only pending positioning owns the viewport; settled readers can page back.
  const hasActiveScrollTarget = Boolean(targetMessageId || !initialPositionReady || (
    initialMessageId && deepLinkStatus !== 'settled' && deepLinkStatus !== 'targetUnavailable'
  ))

  const captureVisibleAnchor = useCallback((): VisibleMessageAnchor | null => {
    const container = containerRef.current
    if (!container) return null

    const containerRect = container.getBoundingClientRect()
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-message-row="true"]'))
    const visibleRow = rows.find(row => {
      const rect = row.getBoundingClientRect()
      return rect.bottom > containerRect.top + 1 && rect.top < containerRect.bottom - 1
    })

    const id = visibleRow?.dataset.messageId
    if (!visibleRow || !id) return null

    return {
      id,
      top: visibleRow.getBoundingClientRect().top - containerRect.top,
      scrollHeight: container.scrollHeight,
      scrollTop: container.scrollTop,
    }
  }, [])

  const capturePendingAnchor = useCallback(() => {
    pendingAnchorRef.current = captureVisibleAnchor()
  }, [captureVisibleAnchor])

  const clearHistoryRetry = useCallback(() => {
    if (historyRetryTimerRef.current !== null) {
      window.clearTimeout(historyRetryTimerRef.current)
      historyRetryTimerRef.current = null
    }
  }, [])

  const clearWindowModeTimer = useCallback(() => {
    if (windowModeTimerRef.current !== null) {
      window.clearTimeout(windowModeTimerRef.current)
      windowModeTimerRef.current = null
    }
  }, [])

  const clearDeepLinkSettleTimer = useCallback(() => {
    if (deepLinkSettleTimerRef.current !== null) {
      window.clearTimeout(deepLinkSettleTimerRef.current)
      deepLinkSettleTimerRef.current = null
    }
  }, [])

  const setTemporaryWindowMode = useCallback((mode: WindowModeOverride, durationMs = 320) => {
    clearWindowModeTimer()
    setWindowModeOverride(mode)
    windowModeTimerRef.current = window.setTimeout(() => {
      windowModeTimerRef.current = null
      setWindowModeOverride(null)
    }, durationMs)
  }, [clearWindowModeTimer])

  useEffect(() => {
    if (!firstUnreadMessageId && !targetMessageId) return
    clearWindowModeTimer()
    setWindowModeOverride(null)
  }, [clearWindowModeTimer, firstUnreadMessageId, targetMessageId])

  const requestOlderMessages = useCallback((force = false) => {
    if (hasActiveScrollTarget || (historyLoadError && !force)) return
    if ((!historyLoadArmed && !force) || !historyIntentRef.current) return
    if (loading || loadingMore || olderLoadInFlightRef.current) return

    const canRevealLoadedHistory = renderWindowStart > 0
    if (!canRevealLoadedHistory && !hasMore) return

    const boundary = JSON.stringify([surfaceKey, combinedMessages[renderWindowStart]?.id, renderWindowStart])
    const now = Date.now()
    if (
      lastHistoryBoundaryRef.current === boundary &&
      lastHistoryRequestAtRef.current > 0 &&
      now - lastHistoryRequestAtRef.current < HISTORY_LOAD_COOLDOWN_MS
    ) {
      const retryDelay = Math.max(80, HISTORY_LOAD_COOLDOWN_MS - (now - lastHistoryRequestAtRef.current) + 24)
      if (historyRetryTimerRef.current === null) {
        historyRetryTimerRef.current = window.setTimeout(() => {
          historyRetryTimerRef.current = null
          const el = containerRef.current
          if (!el || el.scrollTop > HISTORY_EDGE_PX) return
          retryOlderRef.current()
        }, retryDelay)
      }
      return
    }
    clearHistoryRetry()
    lastHistoryBoundaryRef.current = boundary
    lastHistoryRequestAtRef.current = now

    setHistoryLoadError(false)
    capturePendingAnchor()
    setAutoScroll(false)
    setTemporaryWindowMode('historyPrepend', 600)

    if (canRevealLoadedHistory) {
      setRenderWindowStart(Math.max(0, renderWindowStart - RENDER_WINDOW_INCREMENT))
      return
    }

    olderLoadInFlightRef.current = true
    const anchor = pendingAnchorRef.current
    if (anchor) anchor.awaitingOlderThan = combinedMessages[0]?.id
    void loadOlderMessages().catch(() => {
      if (pendingAnchorRef.current === anchor) pendingAnchorRef.current = null
      setHistoryLoadError(true)
    }).finally(() => {
      olderLoadInFlightRef.current = false
    })
  }, [
    capturePendingAnchor,
    combinedMessages,
    surfaceKey,
    hasMore,
    historyLoadError,
    historyLoadArmed,
    hasActiveScrollTarget,
    loadOlderMessages,
    loading,
    loadingMore,
    renderWindowStart,
    clearHistoryRetry,
    setAutoScroll,
    setTemporaryWindowMode,
  ])

  useLayoutEffect(() => {
    retryOlderRef.current = () => requestOlderMessages(true)
  }, [requestOlderMessages])

  useLayoutEffect(() => {
    scrollSampleRef.current = null
    return clearHistoryRetry
  }, [clearHistoryRetry, surfaceKey])

  const revealNewerLoadedMessages = useCallback(() => {
    if (hiddenAfterCountRef.current <= 0) return false

    capturePendingAnchor()
    setAutoScroll(false)
    setTemporaryWindowMode('layoutSettling', 260)
    setRenderWindowStart(current => {
      const maxStart = Math.max(0, combinedMessagesLengthRef.current - DEFAULT_RENDER_WINDOW_SIZE)
      return Math.min(maxStart, current + RENDER_WINDOW_INCREMENT)
    })
    return true
  }, [capturePendingAnchor, setAutoScroll, setTemporaryWindowMode])

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current !== null) return

    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null
      const el = containerRef.current
      if (!el) return

      const atBottom = handleUnreadScroll()
      const anchor = pendingAnchorRef.current
      if (atBottom) pendingAnchorRef.current = null
      else if (anchor && olderLoadInFlightRef.current) {
        // Preserve movement the reader made while the network request was pending.
        anchor.top -= el.scrollTop - anchor.scrollTop
        anchor.scrollTop = el.scrollTop
      }
      const now = performance.now()
      const approachingHistory = isApproachingHistory(el.scrollTop, el.clientHeight, now, scrollSampleRef.current)
      scrollSampleRef.current = { top: el.scrollTop, time: now }

      if (!atBottom && !hasActiveScrollTarget && approachingHistory) {
        historyIntentRef.current = true
        requestOlderMessages(true)
        return
      }

      if (atBottom && el.scrollHeight - el.scrollTop - el.clientHeight <= HISTORY_EDGE_PX) {
        revealNewerLoadedMessages()
      }
    })
  }, [handleUnreadScroll, hasActiveScrollTarget, requestOlderMessages, revealNewerLoadedMessages])

  useEffect(() => {
    setMessageStackPresented(false)
    initialTargetJumpDoneRef.current = null
    routeTargetHighlightedRef.current = null
    deepLinkInFlightRef.current = null
    deepLinkFetchRef.current = null
    deepLinkVerifyAttemptsRef.current = 0
    cursorWindowFetchRef.current = null
    historyIntentRef.current = false
    setHistoryLoadError(false)
    setHistoryLoadArmed(false)
    setCursorWindowResolving(false)
    setCursorWindowError(false)
    setResolvedCursorWindowKey(null)
    setDeepLinkStatus(initialMessageId ? 'resolving' : 'none')
    clearDeepLinkSettleTimer()
  }, [clearDeepLinkSettleTimer, initialMessageId, profile?.id])

  useEffect(() => {
    if (
      !cursorWindowFetchKey ||
      !cursor?.last_read_at ||
      loading ||
      loadingMore ||
      cursorLoading ||
      cursorWindowFetchRef.current === cursorWindowFetchKey
    ) {
      return
    }

    cursorWindowFetchRef.current = cursorWindowFetchKey
    setCursorWindowResolving(true)
    const restoreKey = cursorWindowFetchKey
    void ensureMessageWindow(null, {
      targetLastReadMessageId: cursor.last_read_message_id,
      targetLastReadAt: cursor.last_read_at,
    })
      .then(() => { if (cursorWindowFetchRef.current === restoreKey) { setCursorWindowError(false); setResolvedCursorWindowKey(restoreKey) } })
      .catch(() => { if (cursorWindowFetchRef.current === restoreKey) setCursorWindowError(true) })
      .finally(() => { if (cursorWindowFetchRef.current === restoreKey) setCursorWindowResolving(false) })
  }, [
    cursor,
    cursorLoading,
    cursorWindowFetchKey,
    cursorWindowError,
    ensureMessageWindow,
    loading,
    loadingMore,
  ])

  useEffect(() => {
    if (loading || cursorLoading || cursorWindowResolving || combinedMessages.length === 0) {
      setHistoryLoadArmed(false)
      return
    }

    if (historyLoadArmed) return

    const timer = window.setTimeout(() => {
      setHistoryLoadArmed(true)
    }, 650)

    return () => window.clearTimeout(timer)
  }, [combinedMessages.length, cursorLoading, cursorWindowResolving, historyLoadArmed, loading])

  useEffect(() => {
    if (!autoScroll || initialMessageId || firstUnreadMessageId || targetMessageId) return
    if (combinedMessages.length <= DEFAULT_RENDER_WINDOW_SIZE) return
    compactToLatestMessages()
  }, [autoScroll, combinedMessages.length, compactToLatestMessages, firstUnreadMessageId, initialMessageId, targetMessageId])

  useEffect(() => {
    const latestId = combinedMessages[combinedMessages.length - 1]?.id ?? null
    const previousLatestId = previousLatestMessageIdRef.current
    previousLatestMessageIdRef.current = latestId

    if (
      autoScroll &&
      !firstUnreadMessageId &&
      !initialMessageId &&
      !targetMessageId &&
      previousLatestId &&
      latestId &&
      previousLatestId !== latestId
    ) {
      setTemporaryWindowMode('newerAppend')
    }
  }, [autoScroll, combinedMessages, firstUnreadMessageId, initialMessageId, setTemporaryWindowMode, targetMessageId])

  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current
    if (!anchor || (anchor.awaitingOlderThan && combinedMessages[0]?.id === anchor.awaitingOlderThan)) return

    const container = containerRef.current
    const anchorEl = container ? findMessageRowById(container, anchor.id) : null
    pendingAnchorRef.current = null

    if (!container) return

    const heightDelta = Math.max(0, container.scrollHeight - anchor.scrollHeight)
    const nextTop = anchorEl
      ? anchorEl.getBoundingClientRect().top - container.getBoundingClientRect().top
      : anchor.top
    const measuredDelta = nextTop - anchor.top
    const delta = Math.abs(measuredDelta) > 0.5
      ? measuredDelta
      : (anchor.awaitingOlderThan || container.scrollTop <= HISTORY_EDGE_PX) && Math.abs(container.scrollTop - anchor.scrollTop) <= 0.5
      ? heightDelta
      : 0
    if (Math.abs(delta) > 0.5) {
      setTemporaryWindowMode('layoutSettling')
      container.scrollTop += delta
    }
  }, [combinedMessages, renderWindowStart, setTemporaryWindowMode])

  useEffect(() => {
    const sentinel = topSentinelRef.current
    const container = containerRef.current
    if (!sentinel || !container || typeof IntersectionObserver === 'undefined') return
    if (!hasMore && renderWindowStart === 0) return

    const observer = new IntersectionObserver(
      entries => {
        if (historyLoadArmed && historyIntentRef.current && entries.some(entry => entry.isIntersecting)) {
          requestOlderMessages()
        }
      },
      {
        root: container,
        rootMargin: HISTORY_LOAD_ROOT_MARGIN,
      }
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, historyLoadArmed, renderWindowStart, requestOlderMessages])

  useEffect(() => {
    return () => {
      clearHistoryRetry()
      clearWindowModeTimer()
      clearDeepLinkSettleTimer()
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current)
      }
    }
  }, [clearDeepLinkSettleTimer, clearHistoryRetry, clearWindowModeTimer])

  useEffect(() => {
    if (autoScroll && visibleTypingUsers.length > 0) {
      scrollToBottomIfFollowing()
    }
  }, [autoScroll, scrollToBottomIfFollowing, visibleTypingUsers.length])

  useLayoutEffect(() => {
    if (combinedMessages.length === 0) {
      renderWindowInitializedRef.current = false
      setRenderWindowStart(0)
      return
    }

    const latestWindowStart = Math.max(0, combinedMessages.length - DEFAULT_RENDER_WINDOW_SIZE)

    if (initialMessageId && initialTargetJumpDoneRef.current !== initialMessageId) {
      const targetIndex = combinedMessages.findIndex(message => message.id === initialMessageId)
      if (targetIndex >= 0) {
        renderWindowInitializedRef.current = true
        setRenderWindowStart(current => resolveWindowStartForTarget(current, targetIndex))
        return
      }
    }

    if (firstUnreadMessageId && !initialPositionReady) {
      const unreadIndex = combinedMessages.findIndex(message => message.id === firstUnreadMessageId)
      if (unreadIndex >= 0) {
        renderWindowInitializedRef.current = true
        setRenderWindowStart(current => resolveWindowStartForTarget(current, unreadIndex))
        return
      }
    }

    if (!renderWindowInitializedRef.current) {
      renderWindowInitializedRef.current = true
      setRenderWindowStart(latestWindowStart)
      return
    }

    if (autoScroll) {
      setRenderWindowStart(latestWindowStart)
    }
  }, [autoScroll, combinedMessages, firstUnreadMessageId, initialMessageId, initialPositionReady])

  useLayoutEffect(() => {
    const maxStart = Math.max(0, combinedMessages.length - 1)
    setRenderWindowStart(current => Math.min(Math.max(0, current), maxStart))
  }, [combinedMessages.length])

  const pinnedMessagesBeforeWindow = useMemo(
    () => combinedMessages.slice(0, renderWindowStart).filter(message => message.pinned),
    [combinedMessages, renderWindowStart]
  )

  const renderedMessages = useMemo(() => {
    const boundedStart = Math.min(renderWindowStart, combinedMessages.length)
    const boundedEnd = Math.min(
      combinedMessages.length,
      boundedStart + DEFAULT_RENDER_WINDOW_SIZE + RENDER_WINDOW_FORWARD_OVERSCAN
    )
    const seenIds = new Set<string>()
    const nextMessages: Message[] = []

    for (const message of pinnedMessagesBeforeWindow) {
      if (!seenIds.has(message.id)) {
        seenIds.add(message.id)
        nextMessages.push(message)
      }
    }

    for (const message of combinedMessages.slice(boundedStart, boundedEnd)) {
      if (!seenIds.has(message.id)) {
        seenIds.add(message.id)
        nextMessages.push(message)
      }
    }

    return nextMessages
  }, [combinedMessages, pinnedMessagesBeforeWindow, renderWindowStart])

  const hiddenBeforeCount = Math.max(0, renderWindowStart - pinnedMessagesBeforeWindow.length)
  const renderedRegularCount = renderedMessages.length - pinnedMessagesBeforeWindow.length
  const hiddenAfterCount = Math.max(
    0,
    combinedMessages.length - Math.min(
      combinedMessages.length,
      renderWindowStart + renderedRegularCount
    )
  )
  hiddenAfterCountRef.current = hiddenAfterCount
  combinedMessagesLengthRef.current = combinedMessages.length
  const hasOlderMessages = renderWindowStart > 0 || hasMore
  const hasNewerMessages = hasNewer || hiddenAfterCount > 0 || !autoScroll
  const targetId = initialMessageId || targetMessageId || firstUnreadMessageId || ''
  const windowMode: UnreadScrollFeedState = windowModeOverride
    ?? (loading && combinedMessages.length > 0
      ? 'reconnectReconciling'
      : loading || cursorLoading || cursorWindowResolving
      ? 'resolvingInitial'
      : initialMessageId && deepLinkStatus === 'targetUnavailable'
      ? 'targetUnavailable'
      : initialMessageId && deepLinkStatus !== 'none' && deepLinkStatus !== 'settled'
      ? 'targetingDeepLink'
      : feedState)
  const hideMessageStackForInitialPosition = combinedMessages.length > 0 && !messageStackPresented && !initialPositionReady
  useEffect(() => {
    if (!active || !onInitialPositionState) return
    if (cursorError || cursorWindowError || deepLinkStatus === 'targetUnavailable') {
      onInitialPositionState('error'); return
    }
    if (!loading && !cursorLoading && !cursorWindowResolving && initialPositionReady
      && (deepLinkStatus === 'none' || deepLinkStatus === 'settled')
      // initialPositionReady is the controller's completion contract. Its display
      // state may remain layoutSettling when a read cursor needs no update.
      && windowMode !== 'targetingDeepLink') onInitialPositionState('ready')
  }, [active, onInitialPositionState, cursorError, cursorWindowError, deepLinkStatus, loading,
    cursorLoading, cursorWindowResolving, initialPositionReady, windowMode])

  useEffect(() => {
    if (combinedMessages.length === 0) {
      if (messageStackPresented) {
        setMessageStackPresented(false)
      }
      return
    }

    if (!hideMessageStackForInitialPosition && !messageStackPresented) {
      setMessageStackPresented(true)
    }
  }, [combinedMessages.length, hideMessageStackForInitialPosition, messageStackPresented])

  const eagerAvatarMessageIds = useMemo(() => (
    new Set(renderedMessages.slice(-12).map(message => message.id))
  ), [renderedMessages])

  const groupedMessages = useMemo(
    () => groupMessagesByDate(renderedMessages as any[]),
    [renderedMessages]
  )

  const highlightMessage = useCallback((el: HTMLElement) => {
    el.classList.add('ring-2', 'ring-[var(--color-accent)]', 'streamlined-reply-target')
    window.setTimeout(() => {
      el.classList.remove('ring-2', 'ring-[var(--color-accent)]', 'streamlined-reply-target')
    }, TARGET_HIGHLIGHT_MS)
  }, [])

  const scrollAndHighlightMessage = useCallback((id: string) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(`message-${id}`)
      if (!el) return

      if (containerRef.current) scrollMessageWithinContainer(containerRef.current, el, 'center')
      highlightMessage(el)
    })
  }, [highlightMessage])

  const revealLoadedMessage = useCallback((id: string) => {
    const targetIndex = combinedMessagesRef.current.findIndex(message => message.id === id)
    if (targetIndex < 0) return false
    if (targetIndex < renderWindowStartRef.current || targetIndex >= renderWindowStartRef.current + DEFAULT_RENDER_WINDOW_SIZE) {
      pendingJumpMessageIdRef.current = id
      capturePendingAnchor()
      setRenderWindowStart(Math.max(0, targetIndex - 8))
      return true
    }

    scrollAndHighlightMessage(id)
    return true
  }, [capturePendingAnchor, scrollAndHighlightMessage])

  // Tapping a quote focuses its parent in place. The first position is kept so
  // the member can return to where they were reading.
  const jumpToMessage = useCallback(
    (id: string) => {
      const container = containerRef.current
      if (container) setReturnAnchor(current => current ?? captureMessageScrollAnchor(container))
      setAutoScroll(false)
      if (revealLoadedMessage(id)) return
      if (!ensureMessageWindow) return

      // The parent is outside the loaded window: use the normal target load.
      pendingLoadJumpRef.current = id
      void ensureMessageWindow(id)
        .then(target => {
          if (pendingLoadJumpRef.current !== id) return
          if (!target) {
            pendingLoadJumpRef.current = null
            setReturnAnchor(null)
            toast('That message is no longer available.')
            return
          }
          window.setTimeout(() => {
            if (pendingLoadJumpRef.current === id) pendingLoadJumpRef.current = null
          }, 1500)
        })
        .catch(() => {
          if (pendingLoadJumpRef.current === id) pendingLoadJumpRef.current = null
        })
    },
    [ensureMessageWindow, revealLoadedMessage, setAutoScroll]
  )

  useLayoutEffect(() => {
    const pendingLoadId = pendingLoadJumpRef.current
    if (!pendingLoadId || !combinedMessages.some(message => message.id === pendingLoadId)) return
    pendingLoadJumpRef.current = null
    revealLoadedMessage(pendingLoadId)
  }, [combinedMessages, revealLoadedMessage])

  useLayoutEffect(() => {
    const pendingJumpId = pendingJumpMessageIdRef.current
    if (!pendingJumpId) return

    const el = document.getElementById(`message-${pendingJumpId}`)
    if (!el) return

    pendingJumpMessageIdRef.current = null
    scrollAndHighlightMessage(pendingJumpId)
  }, [renderedMessages, scrollAndHighlightMessage])

  useLayoutEffect(() => {
    const anchor = pendingReturnRef.current
    const container = containerRef.current
    if (!anchor || !container) return
    if (restoreMessageScrollAnchor(container, anchor)) {
      pendingReturnRef.current = null
      return
    }
    const anchorIndex = combinedMessages.findIndex(message => message.id === anchor.id)
    if (anchorIndex >= 0) setRenderWindowStart(Math.max(0, anchorIndex - 8))
  }, [combinedMessages, renderedMessages])

  useEffect(() => {
    if (autoScroll) setReturnAnchor(null)
  }, [autoScroll])

  useLayoutEffect(() => {
    if (!initialMessageId) {
      setDeepLinkStatus('none')
      return
    }

    if (initialTargetJumpDoneRef.current === initialMessageId) {
      return
    }

    if (loading) {
      setDeepLinkStatus('resolving')
      return
    }

    const targetIndex = combinedMessages.findIndex(message => message.id === initialMessageId)
    if (targetIndex < 0) {
      if (ensureMessageWindow && dataTargetStatus !== 'missing') {
        if (deepLinkFetchRef.current !== initialMessageId) {
          deepLinkFetchRef.current = initialMessageId
          setDeepLinkStatus('resolving')
          const generation = targetScopeRef.current.generation
          void ensureMessageWindow(initialMessageId)
            .then(target => {
              if (generation !== targetScopeRef.current.generation) return
              if (target && deepLinkFetchRef.current === initialMessageId) {
                deepLinkFetchRef.current = null
              }
              if (!target && !routeInitialMessageId) {
                saveMessageScrollAnchor(profile?.id, surfaceKey, null)
                setSavedAnchorUnavailable(true)
                return
              }
              if (!target) {
                setDeepLinkStatus('targetUnavailable')
              }
            })
            .catch(() => { if (generation === targetScopeRef.current.generation) setDeepLinkStatus('targetUnavailable') })
        }
        return
      }

      setDeepLinkStatus('targetUnavailable')
      return
    }

    deepLinkFetchRef.current = null
    setFirstUnreadMessageId(null)
    if (!initialPositionReady) setAutoScroll(false)

    if (targetIndex < renderWindowStart) {
      setDeepLinkStatus('mounting')
      setRenderWindowStart(current => resolveWindowStartForTarget(current, targetIndex))
      return
    }

    if (!renderedMessages.some(message => message.id === initialMessageId)) {
      setDeepLinkStatus('mounting')
      setRenderWindowStart(current => resolveWindowStartForTarget(current, targetIndex))
      return
    }

    if (deepLinkInFlightRef.current === initialMessageId) {
      return
    }

    const targetEl = document.getElementById(`message-${initialMessageId}`)
    if (!(targetEl instanceof HTMLElement)) {
      setDeepLinkStatus('mounting')
      return
    }

    const targetRect = targetEl.getBoundingClientRect()
    if (targetRect.height <= 0) {
      setDeepLinkStatus('mounting')
      return
    }

    // Target positioning and settling belong to the shared scroll controller.
    if ((feedState === 'anchoredCatchup' || feedState === 'userScrolledUp' || feedState === 'bottomPinned') && !targetMessageId) {
      initialTargetJumpDoneRef.current = initialMessageId
      setDeepLinkStatus('settled')
    } else {
      setDeepLinkStatus('scrolling')
    }
  }, [
    feedState,
    initialPositionReady,
    targetMessageId,
    profile?.id,
    routeInitialMessageId,
    surfaceKey,
    clearDeepLinkSettleTimer,
    combinedMessages,
    dataTargetStatus,
    ensureMessageWindow,
    initialMessageId,
    loading,
    renderWindowStart,
    renderedMessages,
    setAutoScroll,
    setFirstUnreadMessageId,
    setTemporaryWindowMode,
  ])

  // A routed message (search, saves, push and old thread links) is highlighted
  // where it sits in the feed once the scroll controller has settled on it.
  useEffect(() => {
    if (!routeInitialMessageId || deepLinkStatus !== 'settled') return
    if (routeTargetHighlightedRef.current === routeInitialMessageId) return
    const el = document.getElementById(`message-${routeInitialMessageId}`)
    if (!el) return
    routeTargetHighlightedRef.current = routeInitialMessageId
    highlightMessage(el)
  }, [deepLinkStatus, highlightMessage, routeInitialMessageId])

  const handleEdit = useCallback(async (messageId: string, content: string) => {
    try {
      await editMessage(messageId, content)
      toast.success('Message updated')
    } catch (error) {
      const message = await getBlockedActionMessage(moderationScope, error, 'Failed to update message')
      showActionErrorToast(message)
    }
  }, [editMessage, moderationScope])

  const handleDelete = useCallback(async (messageId: string) => {
    try {
      await deleteMessage(messageId)
      toast.success('Message deleted')
    } catch (error) {
      const message = await getBlockedActionMessage(moderationScope, error, 'Failed to delete message')
      showActionErrorToast(message)
    }
  }, [deleteMessage, moderationScope])

  const handleJumpToLatest = useCallback(async () => {
    setTemporaryWindowMode('layoutSettling', TARGET_SCROLL_SETTLE_MS + 160)
    pendingReturnRef.current = null
    setReturnAnchor(null)
    setAutoScroll(true)
    setFirstUnreadMessageId(null)

    if (loadLatestMessages) {
      await Promise.resolve(loadLatestMessages())
    } else {
      compactToLatestMessages()
    }

    requestAnimationFrame(() => {
      scrollToBottom('auto')
      requestAnimationFrame(() => scrollToBottom())
    })
  }, [
    compactToLatestMessages,
    loadLatestMessages,
    scrollToBottom,
    setAutoScroll,
    setFirstUnreadMessageId,
    setTemporaryWindowMode,
  ])

  const handleReturnToAnchor = useCallback(() => {
    const anchor = returnAnchor
    const container = containerRef.current
    setReturnAnchor(null)
    if (!anchor || !container) return
    if (restoreMessageScrollAnchor(container, anchor)) return

    pendingReturnRef.current = anchor
    const anchorIndex = combinedMessagesRef.current.findIndex(message => message.id === anchor.id)
    if (anchorIndex >= 0) {
      setRenderWindowStart(Math.max(0, anchorIndex - 8))
      return
    }
    if (!ensureMessageWindow) {
      pendingReturnRef.current = null
      return
    }
    void ensureMessageWindow(anchor.id)
      .then(target => {
        if (target || pendingReturnRef.current !== anchor) return
        pendingReturnRef.current = null
        void handleJumpToLatest()
      })
      .catch(() => {
        if (pendingReturnRef.current === anchor) pendingReturnRef.current = null
      })
  }, [ensureMessageWindow, handleJumpToLatest, returnAnchor])

  // Loaded messages stay put through a refresh or reconnect. With nothing
  // loaded, the hook's recovery state separates "still arriving" from "cannot
  // be reached" from "really empty".
  const listEmpty = combinedMessages.length === 0
  const showUnavailable = listEmpty && !loading && recoveryState === 'offline'
  const showInitialLoading = listEmpty && (loading || recoveryState === 'recovering')
  const historyState = historyLoadError ? 'error' : loadingMore ? 'loading' : 'idle'

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      data-testid={scrollTestId}
      data-loaded-count={combinedMessages.length}
      data-rendered-count={renderedMessages.length}
      data-hidden-before-count={hiddenBeforeCount}
      data-hidden-after-count={hiddenAfterCount}
      data-window-mode={windowMode}
      data-target-id={targetId}
      data-window-target={targetId}
      data-data-window-mode={dataWindowMode}
      data-data-target-status={dataTargetStatus}
      data-data-anchor-status={dataAnchorStatus}
      data-has-older={String(hasOlderMessages)}
      data-has-newer={String(hasNewerMessages)}
      data-last-observed-visible-id={lastObservedMessageId ?? ''}
      data-last-observed-readable-id={lastObservedMessageId ?? ''}
      data-last-flushed-read-id={lastFlushedMessageId ?? ''}
      data-deep-link-status={deepLinkStatus}
      data-scroll-target-state={feedState}
      data-scroll-target-id={targetMessageId ?? ''}
      data-first-unread-id={firstUnreadMessageId ?? ''}
      data-read-cursor-id={serverCursor?.last_read_message_id ?? ''}
      className="mobile-chat-message-viewport relative flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 pb-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-mobile-scroll-keyboard-inset,0px)_+_0.75rem)] pt-4 md:px-3 md:pb-[calc(env(safe-area-inset-bottom)_+_6rem)]"
    >
      <ConversationStatusRail surface="chat">
        <ConversationRecoveryStatus state={recoveryState} onRetry={retryRecovery} />
        {deepLinkStatus === 'targetUnavailable' && <ConversationNotice
          floating
          message="That message is no longer available."
          actions={[{ label: 'Jump to latest', onClick: () => void handleJumpToLatest() }]}
        />}
        {cursorWindowError && <ConversationNotice
          floating
          message="Could not restore your reading position."
          actions={[
            { label: 'Retry', onClick: () => { cursorWindowFetchRef.current = null; setCursorWindowError(false) } },
            { label: 'Jump to latest', onClick: () => { setCursorWindowError(false); void loadLatestMessages().then(() => scrollToBottom('auto')) } },
          ]}
        />}
      </ConversationStatusRail>
      <div
        data-testid="message-stack"
        data-initial-position-pending={hideMessageStackForInitialPosition ? 'true' : 'false'}
        className={`mx-auto flex min-h-full w-full max-w-6xl flex-col justify-end ${hideMessageStackForInitialPosition ? 'invisible' : ''}`}
      >
      <div ref={topSentinelRef} aria-hidden="true" className="h-px w-full shrink-0" />
      {hasOlderMessages && !showInitialLoading && (
        <div className="conversation-history-slot" data-history-state={historyState} data-testid="conversation-history-slot">
          {historyLoadError && <p role="status">Couldn’t load earlier messages.</p>}
          <button type="button"
            aria-label={historyLoadError ? 'Retry loading earlier messages' : undefined}
            disabled={loading || loadingMore || hasActiveScrollTarget}
            onClick={() => { historyIntentRef.current = true; requestOlderMessages(true) }}>
            {historyLoadError
              ? 'Retry'
              : loadingMore ? 'Loading earlier messages…' : 'Load earlier messages'}
          </button>
        </div>
      )}

      {showInitialLoading ? (
        <ConversationSkeleton shape="bubbles" label="Loading messages" />
      ) : (
        <>
      {showUnavailable ? (
        <ConversationEmpty
          testId="conversation-unavailable"
          role="status"
          icon={<WifiOff className="h-8 w-8" />}
          title="Messages aren’t available right now"
          body="They’ll appear here when the connection is back."
          action={retryRecovery && { label: 'Retry', onClick: retryRecovery }}
        />
      ) : listEmpty && (emptyState ?? (
        <ConversationEmpty
          icon={<MessageSquare className="h-8 w-8" />}
          title="No messages yet"
          body="Say something to start the conversation."
        />
      ))}


      {groupedMessages.map(group => (
        <React.Fragment key={group.date}>
          <div className="flex items-center my-2">
            <hr className="flex-grow border-t border-[var(--border-panel)]" />
            <span className="mx-2 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[rgba(255,255,255,0.03)] px-3 py-1 text-xs uppercase tracking-[0.16em] text-[var(--text-muted)]">{group.date}</span>
            <hr className="flex-grow border-t border-[var(--border-panel)]" />
          </div>
          {group.messages.map((groupMessage, idx) => {
            const message = groupMessage as Message
            const prev = group.messages[idx - 1] as Message | undefined
            const isGrouped = shouldGroupMessage(message, prev)
            // A run stops at the unread boundary as well as the day separator.
            const following = group.messages[idx + 1] as Message | undefined
            const run = describeConversationRun(
              message,
              firstUnreadMessageId === message.id ? undefined : prev,
              following && following.id !== firstUnreadMessageId ? following : undefined
            )
            return (
              <React.Fragment key={message.id}>
                {firstUnreadMessageId === message.id && (
                  <UnreadDivider />
                )}
                <div
                  data-message-row="true"
                  data-message-id={message.id}
                  data-message-grouped={isGrouped ? 'true' : 'false'}
                  data-message-reply={replyQuotes.has(message.id) ? 'true' : undefined}
                  className="comfort-message-row [overflow-anchor:none]"
                >
                  <MessageItem
                    message={message}
                    previousMessage={prev}
                    replyQuote={replyQuotes.get(message.id) ?? null}
                    onReply={onReply}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onTogglePin={togglePin}
                    onToggleReaction={toggleReaction}
                    onJumpToMessage={jumpToMessage}
                    onRetryReplyQuote={retryFailedParents}
                    onRetryFailed={onRetryFailed}
                    onDiscardFailed={onDiscardFailed}
                    containerRef={containerRef}
                    avatarLoading={eagerAvatarMessageIds.has(message.id) ? 'eager' : 'lazy'}
                    avatarFetchPriority={eagerAvatarMessageIds.has(message.id) ? 'high' : undefined}
                    moderationScope={moderationScope}
                    showSentStatus={message.id === latestSentMessageId}
                    runPosition={run.position}
                  />
                </div>
              </React.Fragment>
            )
          })}
        </React.Fragment>
      ))}

      {uploading && (
        <div className="flex items-center space-x-2 text-sm text-[var(--text-muted)]">
          <LoadingSpinner size="sm" />
          <span>Uploading...</span>
        </div>
      )}
        </>
      )}

      <AnimatePresence>
        {visibleTypingUsers.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="mt-2 flex items-center space-x-2 text-sm text-[var(--text-muted)]"
          >
            <div className="flex space-x-1">
              <div className="h-2 w-2 animate-bounce rounded-full bg-[var(--theme-accent)]" />
              <div
                className="h-2 w-2 animate-bounce rounded-full bg-[var(--theme-accent)]"
                style={{ animationDelay: '0.1s' }}
              />
              <div
                className="h-2 w-2 animate-bounce rounded-full bg-[var(--theme-accent)]"
                style={{ animationDelay: '0.2s' }}
              />
            </div>
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
              {visibleTypingUsers.map((typingUser, index) => (
                <React.Fragment key={typingUser.id}>
                  {index > 0 && <span>,</span>}
                  <span className="inline-flex items-center gap-1">
                    {typingUser.display_name}
                    <UserRoleBadge role={typingUser.admin_role} />
                    <UserPresenceBadge userId={typingUser.id} presenceVisibility={typingUser.presence_visibility} />
                  </span>
                </React.Fragment>
              ))}
              <span>{visibleTypingUsers.length === 1 ? 'is' : 'are'} typing...</span>
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {returnAnchor && (
        <button
          type="button"
          onClick={handleReturnToAnchor}
          data-testid="inline-reply-return"
          className="theme-floating-action fixed left-1/2 bottom-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-keyboard-inset,0px)_+_0.5rem)] z-50 inline-flex min-h-11 -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm md:bottom-32"
        >
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          Back to where you were
        </button>
      )}

      {!autoScroll && (
        <button
          type="button"
          onClick={() => {
            void handleJumpToLatest()
          }}
          aria-label="Jump to latest"
          className="theme-floating-action fixed right-4 bottom-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-keyboard-inset,0px)_+_0.5rem)] z-50 rounded-full p-2 transition-transform hover:-translate-y-0.5 md:bottom-32"
        >
          <ArrowDown className="w-5 h-5" />
        </button>
      )}
      </div>
    </div>
  )
}
