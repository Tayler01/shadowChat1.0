import { useInlineReplyParents } from './useInlineReplyParents'
import { useInlineReplyReads } from './useInlineReplyReads'
import { HISTORY_EDGE_PX, isApproachingHistory, type HistoryScrollSample } from '../../lib/historyPrefetch'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowDown, MessageSquare, Undo2, WifiOff } from 'lucide-react'
import { useOptionalMessages, type MessagesContextValue } from '../../hooks/MessagesContext'
import { useTyping } from '../../hooks/useTyping'
import { groupMessagesByDate, shouldGroupMessage } from '../../lib/utils'
import { describeConversationRun } from '../../lib/conversationRun'
import { selectLatestSentGroupMessageId } from '../../lib/messageDeliveryPresentation'
import { MessageItem } from './MessageItem'
import type { FailedMessage } from '../../hooks/useFailedMessages'
import { FailedMessageItem } from './FailedMessageItem'
import toast from 'react-hot-toast'
import type { Message } from '../../lib/supabase'
import { LoadingSpinner } from '../ui/LoadingSpinner'
import { useAuth } from '../../hooks/useAuth'
import { UserRoleBadge } from '../ui/UserRoleBadge'
import { UserPresenceBadge } from '../ui/UserPresenceBadge'
import { getBlockedActionMessage, type ChannelBanScope } from '../../lib/moderation'
import { showActionErrorToast } from '../../lib/toastNotifications'
import { useReadCursor } from '../../hooks/useReadCursor'
import { useUnreadScroll, type UnreadScrollFeedState } from '../../hooks/useUnreadScroll'
import { UnreadDivider } from './UnreadDivider'
import {
  ConversationEmpty,
  ConversationNotice,
  ConversationRecoveryStatus,
  ConversationSkeleton,
  ConversationStatusRail,
} from './ConversationStatus'
import { compareMessageKey, isMessageAfterCursor, type ReadSurface } from '../../lib/readCursors'
import { useBlockedUsers } from '../../hooks/useBlockedUsers'
import { requestAppBadgeRefresh } from '../../lib/appBadge'
import { useViewedChatReceipts } from '../../hooks/useViewedChatReceipts'
import {
  captureMessageScrollAnchor,
  getSavedMessageScrollAnchor,
  restoreMessageScrollAnchor,
  saveMessageScrollAnchor,
  scrollMessageWithinContainer,
  type MessageScrollAnchor,
} from '../../lib/messageScrollAnchor'

type ReplyReturnAnchor = MessageScrollAnchor & { followingId?: string }

interface MessageListProps {
  messagesApi?: MessagesContextValue
  onReply?: (message: Message) => void
  latestSlot?: HTMLDivElement | null
  failedMessages?: FailedMessage[]
  onResend?: (msg: FailedMessage) => void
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

// Suppress only the initial first-unread destination. The real cursor is
// still loaded, and the scroll controller can show the divider while browsing.
const noOpeningUnreadTarget = (): Message[] => []

const DEFAULT_RENDER_WINDOW_SIZE = 90
const RENDER_WINDOW_INCREMENT = 60
const RENDER_WINDOW_FORWARD_OVERSCAN = 0
const HISTORY_LOAD_ROOT_MARGIN = '180px 0px 0px 0px'
const HISTORY_LOAD_COOLDOWN_MS = 1800
const TARGET_SCROLL_SETTLE_MS = 260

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
  awaitingNewerThan?: string
  scrollHeight: number
  scrollTop: number
}

const findMessageRowById = (container: HTMLElement, id: string) => {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-message-row="true"]'))
    .find(row => row.dataset.messageId === id) ?? null
}

// A newly loaded predecessor can remove the sender heading above the first
// bubble. Keep the text still, not the space occupied by the old heading.
const messageContentTop = (row: HTMLElement) =>
  (row.querySelector<HTMLElement>('.everyday-bubble-shell') ?? row).getBoundingClientRect().top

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

export const MessageList: React.FC<MessageListProps> = ({
  messagesApi: providedMessagesApi,
  latestSlot,
  onReply,
  failedMessages = [],
  onResend,
  onRetryFailed,
  onDiscardFailed,
  sending = false,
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
    sendRevision = 0,
    loading,
    editMessage,
    deleteMessage,
    togglePin,
    toggleReaction,
    loadOlderMessages,
    loadNewerMessages,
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
  const savedAnchor = useMemo(() => routeInitialMessageId ? null : getSavedMessageScrollAnchor(profile?.id, surfaceKey), [profile?.id, routeInitialMessageId, surfaceKey])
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
  const olderLoadInFlightRef = useRef<symbol | null>(null)
  const newerLoadInFlightRef = useRef<symbol | null>(null)
  const lastSendRevision = useRef(sendRevision)
  // The messages provider outlives ChatView. A previous visit to a reaction
  // may have left it on a historical page with no ordinary position to restore.
  const isGeneral = surfaceKey === 'general_chat:main'
  const openAtLatest = isGeneral && !initialMessageId
  const openingReader = openAtLatest ? profile?.id ?? null : null
  const [preparedReader, setPreparedReader] = useState<string | null>(null)
  const rejoiningLatest = Boolean(openingReader && openingReader !== preparedReader &&
    typeof loadLatestMessages === 'function' && (hasNewer || dataTargetStatus === 'pending'))
  const entryRefresh = useRef<{ reader: string; request: Promise<void> } | null>(null)
  const [awayFromLatest, setAwayFromLatest] = useState(false)
  const lastHistoryRequestAtRef = useRef(0)
  const lastHistoryBoundaryRef = useRef<string | null>(null)
  const scrollSampleRef = useRef<HistoryScrollSample | null>(null)
  const retryOlderRef = useRef<() => void>(() => {})
  const historyRetryTimerRef = useRef<number | null>(null)
  const [historyLoadError, setHistoryLoadError] = useState(false)
  const [newerLoadError, setNewerLoadError] = useState(false)
  const [targetLoadError, setTargetLoadError] = useState(false)
  const [returnAnchor, setReturnAnchor] = useState<ReplyReturnAnchor | null>(null)
  const pendingReturnRef = useRef<ReplyReturnAnchor | null>(null)
  const highlightedRouteRef = useRef<string | null>(null)
  const scrollFrameRef = useRef<number | null>(null)
  const initialTargetJumpDoneRef = useRef<string | null>(null)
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
  const { cursor, loading: cursorLoading, error: cursorError, markRead, acceptConfirmed } =
    useReadCursor(readCursorSurface, readCursorScope, Boolean(profile?.id))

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
  const inlineReplies = useInlineReplyParents({
    messages: combinedMessages, loadedById: messageMap, blockedUserIds, selfId: profile?.id,
    enabled: active && surfaceKey === 'general_chat:main',
  })
  const latestSentMessageId = useMemo(
    () => selectLatestSentGroupMessageId(combinedMessages, { currentUserId: profile?.id, hasOlder: hasMore, hasNewer }),
    [combinedMessages, hasMore, hasNewer, profile?.id]
  )
  const combinedMessagesRef = useRef(combinedMessages)
  combinedMessagesRef.current = combinedMessages

  const readCursorMessages = useMemo(
    () => combinedMessages.filter(isReadCursorMessage),
    [combinedMessages]
  )

  useInlineReplyReads(active && isGeneral ? profile?.id ?? null : null)
  const markOtherSurfaceRead = useCallback(
    async (message: Message) => {
      if (!isReadCursorMessage(message)) return
      await markRead(message.id, message.created_at)
      requestAppBadgeRefresh()
    },
    [markRead]
  )
  const getMessageId = useCallback((message: Message) => message.id, [])
  const getMessageCreatedAt = useCallback((message: Message) => message.created_at, [])
  const getMessageElementId = useCallback((id: string) => `message-${id}`, [])
  const [jumpedToLatest, setJumpedToLatest] = useState(false)
  const jumpOwner = useRef<symbol | null>(null)
  useLayoutEffect(() => {
    setJumpedToLatest(false)
    return () => { jumpOwner.current = null }
  }, [initialMessageId, profile?.id, surfaceKey])
  const cursorWindowFetchKey = useMemo(() => {
    // Cursor restoration belongs to the opening, not to subsequent pagination.
    if (openAtLatest || jumpedToLatest || messageStackPresented) return null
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
  }, [cursor, initialMessageId, jumpedToLatest, messageStackPresented, openAtLatest, profile?.id, readCursorMessages])
  const cursorWindowNeeded = Boolean(
    cursorWindowFetchKey &&
    cursorWindowFetchRef.current !== cursorWindowFetchKey
  )

  const hiddenAfterCount = Math.max(0, combinedMessages.length - renderWindowStart - DEFAULT_RENDER_WINDOW_SIZE - RENDER_WINDOW_FORWARD_OVERSCAN)
  hiddenAfterCountRef.current = hiddenAfterCount
  combinedMessagesLengthRef.current = combinedMessages.length

  const {
    autoScroll,
    firstUnreadMessageId,
    setAutoScroll,
    setFirstUnreadMessageId,
    handleUnreadScroll,
    isFollowingTouchPaused,
    captureScrollAnchor,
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
    loading: loading || rejoiningLatest || cursorWindowResolving || cursorWindowNeeded,
    cursor,
    cursorLoading,
    enabled: Boolean(profile?.id) && active,
    surfaceKey,
    readerId: profile?.id,
    initialMessageId: routeInitialMessageId,
    getUnreadMessages: openAtLatest && !messageStackPresented ? noOpeningUnreadTarget : undefined,
    hasNewer: hasNewer || hiddenAfterCount > 0,
    restorationReady: !cursorWindowError && (!cursorWindowFetchKey || resolvedCursorWindowKey === cursorWindowFetchKey),
    renderSignal: renderWindowStart,
    getMessageId,
    getMessageCreatedAt,
    getElementId: getMessageElementId,
    onMarkReadToLatest: isGeneral ? null : markOtherSurfaceRead,
    onFollowingChange: setFollowingLatest,
  })
  const hasActiveScrollTarget = Boolean(targetMessageId || !initialPositionReady || (
    !jumpedToLatest && initialMessageId && deepLinkStatus !== 'settled' && deepLinkStatus !== 'targetUnavailable'
  ))
  useViewedChatReceipts({
    containerRef, messages: combinedMessages, reader: profile?.id,
    enabled: active && isGeneral && !hasActiveScrollTarget && !loading && !rejoiningLatest,
    onGeneralProgress: acceptConfirmed,
  })

  const captureVisibleAnchor = useCallback((): VisibleMessageAnchor | null => {
    const container = containerRef.current
    if (!container) return null

    const containerRect = container.getBoundingClientRect()
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-message-row="true"]'))
    // Old pins can stay at the start while an entire page is inserted below
    // them. Anchor a conversation row, even when a pin fills the viewport.
    const visibleRow = rows.find(row =>
      row.dataset.historyPinned !== 'true' && row.getBoundingClientRect().bottom > containerRect.top + 1
    )

    const id = visibleRow?.dataset.messageId
    if (!visibleRow || !id) return null

    return {
      id,
      top: messageContentTop(visibleRow) - containerRect.top,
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
    // A failed earlier page waits for the member's Retry instead of looping.
    if (hasActiveScrollTarget || (historyLoadError && !force)) return
    if ((!historyLoadArmed && !force) || !historyIntentRef.current) return
    if (loading || loadingMore || olderLoadInFlightRef.current || newerLoadInFlightRef.current || jumpOwner.current) return

    const canRevealLoadedHistory = renderWindowStart > 0
    if (!canRevealLoadedHistory && !hasMore) return

    const oldestId = combinedMessages.find(isServerWindowMessage)?.id
    const boundary = JSON.stringify([surfaceKey, oldestId, renderWindowStart])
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

    const request = Symbol()
    olderLoadInFlightRef.current = request
    const anchor = pendingAnchorRef.current
    if (anchor) anchor.awaitingOlderThan = oldestId
    void loadOlderMessages().catch(() => {
      if (olderLoadInFlightRef.current !== request) return
      if (pendingAnchorRef.current === anchor) pendingAnchorRef.current = null
      setHistoryLoadError(true)
    }).finally(() => {
      if (olderLoadInFlightRef.current === request) olderLoadInFlightRef.current = null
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
    pendingAnchorRef.current = null
    pendingReturnRef.current = null
    pendingJumpMessageIdRef.current = null
    highlightedRouteRef.current = null
    olderLoadInFlightRef.current = null
    newerLoadInFlightRef.current = null
    setAwayFromLatest(false)
    setReturnAnchor(null)
    setNewerLoadError(false)
    setHistoryLoadError(false)
    setTargetLoadError(false)
    historyIntentRef.current = false
    return clearHistoryRetry
  }, [clearHistoryRetry, surfaceKey, profile?.id, initialMessageId])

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

  const requestNewerMessages = useCallback((retry = false) => {
    if (!active || loading || loadingMore || rejoiningLatest || hasActiveScrollTarget || jumpOwner.current ||
      olderLoadInFlightRef.current || newerLoadInFlightRef.current || (newerLoadError && !retry) || isFollowingTouchPaused?.()) return
    if (revealNewerLoadedMessages() || !loadNewerMessages || !hasNewer) return

    const request = Symbol()
    newerLoadInFlightRef.current = request
    setNewerLoadError(false)
    const anchor = captureVisibleAnchor()
    // While following a live tail, a tap can temporarily pause realtime.
    // Once released, let those arrivals follow as normal. A historical page
    // instead extends below the reader without moving the bubble in view.
    if (dataWindowMode !== 'latest' || !autoScroll) {
      setAutoScroll(false)
      if (anchor) {
        const serverRows = combinedMessagesRef.current.filter(isServerWindowMessage)
        anchor.awaitingNewerThan = serverRows[serverRows.length - 1]?.id
        pendingAnchorRef.current = anchor
      }
    }
    void loadNewerMessages().catch(() => {
      if (newerLoadInFlightRef.current !== request) return
      if (pendingAnchorRef.current === anchor) pendingAnchorRef.current = null
      setNewerLoadError(true)
    }).finally(() => {
      if (newerLoadInFlightRef.current === request) newerLoadInFlightRef.current = null
    })
  }, [active, autoScroll, captureVisibleAnchor, dataWindowMode, hasActiveScrollTarget, hasNewer, loadNewerMessages,
    isFollowingTouchPaused, loading, loadingMore, newerLoadError, rejoiningLatest, revealNewerLoadedMessages, setAutoScroll])

  const measureTail = useCallback((el: HTMLElement) => {
    const gap = el.scrollHeight - el.clientHeight - el.scrollTop
    // A fingertip, a keyboard resize or a one-pixel bounce at the bottom
    // should never insert a whole new row of controls into the conversation.
    setAwayFromLatest(previous => gap > (previous ? 28 : 36))
    return gap
  }, [])

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current !== null) return

    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null
      const el = containerRef.current
      if (!el) return

      const atBottom = handleUnreadScroll()
      const anchor = pendingAnchorRef.current
      if (atBottom && !anchor?.awaitingNewerThan) pendingAnchorRef.current = null
      else if (anchor && (olderLoadInFlightRef.current || newerLoadInFlightRef.current)) {
        // Preserve movement the reader made while the network request was pending.
        anchor.top -= el.scrollTop - anchor.scrollTop
        anchor.scrollTop = el.scrollTop
      }
      const now = performance.now()
      const previous = scrollSampleRef.current
      const approachingHistory = isApproachingHistory(el.scrollTop, el.clientHeight, now, previous)
      const approachingLatest = isApproachingHistory(measureTail(el), el.clientHeight, now, previous && {
        time: previous.time, top: el.scrollHeight - el.clientHeight - previous.top,
      })
      scrollSampleRef.current = { top: el.scrollTop, time: now }

      if (approachingLatest && (hasNewer || hiddenAfterCountRef.current > 0)) {
        requestNewerMessages()
        return
      }

      if (!atBottom && !hasActiveScrollTarget && !historyLoadError && approachingHistory) {
        historyIntentRef.current = true
        requestOlderMessages(true)
        return
      }
    })
  }, [handleUnreadScroll, hasActiveScrollTarget, hasNewer, historyLoadError, measureTail, requestNewerMessages, requestOlderMessages])

  useLayoutEffect(() => {
    setMessageStackPresented(false)
    initialTargetJumpDoneRef.current = null
    deepLinkInFlightRef.current = null
    deepLinkFetchRef.current = null
    deepLinkVerifyAttemptsRef.current = 0
    cursorWindowFetchRef.current = null
    historyIntentRef.current = false
    setHistoryLoadArmed(false)
    setCursorWindowResolving(false)
    setCursorWindowError(false)
    setResolvedCursorWindowKey(null)
    setDeepLinkStatus(initialMessageId ? 'resolving' : 'none')
    clearDeepLinkSettleTimer()
  }, [clearDeepLinkSettleTimer, initialMessageId, profile?.id, surfaceKey])

  // Decide once per ordinary entry, including when a route target is removed
  // in place. Later hand-scrolling into history must not trigger this refresh.
  useLayoutEffect(() => {
    if (rejoiningLatest) return
    entryRefresh.current = null
    setPreparedReader(openingReader)
  }, [openingReader, rejoiningLatest])

  useEffect(() => {
    if (!rejoiningLatest || !openingReader || !loadLatestMessages) return
    let active = true
    if (entryRefresh.current?.reader !== openingReader) {
      entryRefresh.current = { reader: openingReader, request: Promise.resolve(loadLatestMessages()) }
    }
    void entryRefresh.current.request.catch(() => {
      if (active) setNewerLoadError(true)
    }).finally(() => {
      if (active) setPreparedReader(openingReader)
    })
    return () => { active = false }
  }, [openingReader, loadLatestMessages, rejoiningLatest])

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
    if (!autoScroll || hasActiveScrollTarget || hasNewer || hiddenAfterCount || loading || loadingMore || rejoiningLatest) return
    // A target/older window can include the true live tail even when it is
    // shorter than the display cap. Resume realtime retention at that point.
    if (dataWindowMode !== 'latest' || combinedMessages.length > DEFAULT_RENDER_WINDOW_SIZE) compactToLatestMessages()
  }, [autoScroll, combinedMessages.length, compactToLatestMessages, dataWindowMode, hasActiveScrollTarget, hasNewer, hiddenAfterCount, loading, loadingMore, rejoiningLatest])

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
    if (!anchor) return
    if (anchor.awaitingOlderThan && combinedMessages.find(isServerWindowMessage)?.id === anchor.awaitingOlderThan) {
      if (!hasMore) pendingAnchorRef.current = null
      return
    }

    if (anchor.awaitingNewerThan) {
      const serverRows = combinedMessages.filter(isServerWindowMessage)
      if (serverRows[serverRows.length - 1]?.id === anchor.awaitingNewerThan) {
        if (!hasNewer) pendingAnchorRef.current = null
        return
      }
      // A full data window evicts earlier rows on append. Keep the same
      // visible message mounted before measuring its new pixel position.
      const index = combinedMessages.findIndex(row => row.id === anchor.id)
      if (index >= 0 && (index < renderWindowStart || index >= renderWindowStart + DEFAULT_RENDER_WINDOW_SIZE)) {
        setRenderWindowStart(Math.max(0, index - 8))
        return
      }
    }

    const container = containerRef.current
    const anchorEl = container ? findMessageRowById(container, anchor.id) : null
    pendingAnchorRef.current = null

    if (!container) return

    const heightDelta = Math.max(0, container.scrollHeight - anchor.scrollHeight)
    const nextTop = anchorEl
      ? messageContentTop(anchorEl) - container.getBoundingClientRect().top
      : anchor.top
    const measuredDelta = nextTop - anchor.top
    const delta = Math.abs(measuredDelta) > 0.5
      ? measuredDelta
      : !anchor.awaitingNewerThan && (anchor.awaitingOlderThan || container.scrollTop <= HISTORY_EDGE_PX) && Math.abs(container.scrollTop - anchor.scrollTop) <= 0.5
      ? heightDelta
      : 0
    if (Math.abs(delta) > 0.5) {
      setTemporaryWindowMode('layoutSettling')
      container.scrollTop += delta
    }
    // Later image and font resize callbacks must start from the corrected row.
    captureScrollAnchor?.()
  }, [captureScrollAnchor, combinedMessages, hasMore, hasNewer, renderWindowStart, setTemporaryWindowMode])

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el || !el.clientHeight || pendingAnchorRef.current || hasActiveScrollTarget || rejoiningLatest) return
    const gap = measureTail(el)
    // A short page can have no scroll range at all. Recheck after data or
    // targeting settles, even when the browser doesn't emit a scroll event.
    if ((hasNewer || (!autoScroll && hiddenAfterCount)) && gap <= HISTORY_EDGE_PX) requestNewerMessages()
  }, [autoScroll, combinedMessages, hasActiveScrollTarget, hasNewer, hiddenAfterCount, measureTail, rejoiningLatest, requestNewerMessages])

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

    if (!jumpedToLatest && initialMessageId && initialTargetJumpDoneRef.current !== initialMessageId) {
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
  }, [autoScroll, combinedMessages, firstUnreadMessageId, initialMessageId, initialPositionReady, jumpedToLatest])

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
  const hasOlderMessages = renderWindowStart > 0 || hasMore
  const hasNewerMessages = hasNewer || hiddenAfterCount > 0 || (!autoScroll && awayFromLatest)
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

  const highlightMessage = useCallback((row: HTMLElement) => {
    row.classList.add('inline-reply-target')
    window.setTimeout(() => row.classList.remove('inline-reply-target'), 2000)
  }, [])

  const scrollAndHighlightMessage = useCallback((
    id: string,
  ) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(`message-${id}`)
      if (!el) return

      if (containerRef.current) {
        scrollMessageWithinContainer(containerRef.current, el, 'center')
        // ResizeObserver may run before the native scroll event when the
        // return controls appear. Preserve the new position immediately.
        captureScrollAnchor?.()
      }
      highlightMessage(el)
    })
  }, [captureScrollAnchor, highlightMessage])

  const jumpToMessage = useCallback(
    (id: string) => {
      const container = containerRef.current
      if (container) {
        const origin = captureMessageScrollAnchor(container)
        if (origin) {
          const followingId = autoScroll && !hasNewer && !hiddenAfterCount
            ? combinedMessagesRef.current[combinedMessagesRef.current.length - 1]?.id
            : undefined
          setReturnAnchor(current => current ?? { ...origin, followingId })
        }
      }
      setAutoScroll(false)
      pendingReturnRef.current = null
      pendingJumpMessageIdRef.current = null
      const targetIndex = combinedMessagesRef.current.findIndex(message => message.id === id)
      if (targetIndex < 0 && ensureMessageWindow) {
        pendingJumpMessageIdRef.current = id
        void ensureMessageWindow(id).then(target => {
          if (!target && pendingJumpMessageIdRef.current === id) {
            pendingJumpMessageIdRef.current = null
            setReturnAnchor(null)
            toast('That message is no longer available.')
          }
        }).catch(() => {
          if (pendingJumpMessageIdRef.current === id) {
            pendingJumpMessageIdRef.current = null
            setReturnAnchor(null)
            showActionErrorToast('Could not load the original message. Tap the quote to retry.')
          }
        })
        return
      }
      if (targetIndex >= 0 && (targetIndex < renderWindowStartRef.current || targetIndex >= renderWindowStartRef.current + DEFAULT_RENDER_WINDOW_SIZE)) {
        pendingJumpMessageIdRef.current = id
        capturePendingAnchor()
        setRenderWindowStart(Math.max(0, targetIndex - 8))
        return
      }

      scrollAndHighlightMessage(id)
    },
    [autoScroll, capturePendingAnchor, ensureMessageWindow, hasNewer, hiddenAfterCount, scrollAndHighlightMessage, setAutoScroll]
  )

  useLayoutEffect(() => {
    const pendingJumpId = pendingJumpMessageIdRef.current
    if (!pendingJumpId) return

    const el = document.getElementById(`message-${pendingJumpId}`)
    if (!el) {
      const index = combinedMessagesRef.current.findIndex(row => row.id === pendingJumpId)
      if (index >= 0) setRenderWindowStart(current => resolveWindowStartForTarget(current, index))
      return
    }

    pendingJumpMessageIdRef.current = null
    scrollAndHighlightMessage(pendingJumpId)
  }, [renderedMessages, scrollAndHighlightMessage])

  useLayoutEffect(() => {
    const anchor = pendingReturnRef.current
    const container = containerRef.current
    if (!anchor || !container) return
    if (restoreMessageScrollAnchor(container, anchor)) {
      pendingReturnRef.current = null
      captureScrollAnchor?.()
      return
    }
    const index = combinedMessages.findIndex(row => row.id === anchor.id)
    if (index >= 0) setRenderWindowStart(current => resolveWindowStartForTarget(current, index))
  }, [captureScrollAnchor, combinedMessages, renderedMessages])

  useLayoutEffect(() => {
    if (!initialMessageId || jumpedToLatest) {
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
      if (ensureMessageWindow) {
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
            .catch(() => {
              if (generation !== targetScopeRef.current.generation) return
              setTargetLoadError(true)
              setDeepLinkStatus('targetUnavailable')
            })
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
    if (initialPositionReady && !targetMessageId) {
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
    jumpedToLatest,
    deepLinkStatus,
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

  useEffect(() => {
    if (!routeInitialMessageId || deepLinkStatus !== 'settled' ||
      highlightedRouteRef.current === routeInitialMessageId) return
    const row = document.getElementById('message-' + routeInitialMessageId)
    if (!row || !containerRef.current?.contains(row)) return
    highlightedRouteRef.current = routeInitialMessageId
    highlightMessage(row)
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
    if (jumpOwner.current) return
    olderLoadInFlightRef.current = null
    newerLoadInFlightRef.current = null
    pendingJumpMessageIdRef.current = null
    pendingReturnRef.current = null
    pendingAnchorRef.current = null
    historyIntentRef.current = false
    const owner = Symbol()
    jumpOwner.current = owner
    const current = () => owner === jumpOwner.current
    try {
      if (loadLatestMessages) {
        try {
          await loadLatestMessages()
        } catch {
          await new Promise(resolve => window.setTimeout(resolve, 500))
          if (!current()) return
          await loadLatestMessages()
        }
      } else {
        compactToLatestMessages()
      }
      if (!current()) return
      setJumpedToLatest(true)
      setReturnAnchor(null)
      setCursorWindowError(false)
      setHistoryLoadError(false)
      setNewerLoadError(false)
      setTargetLoadError(false)
      setDeepLinkStatus('none')
      setTemporaryWindowMode('layoutSettling', TARGET_SCROLL_SETTLE_MS + 160)
      setFirstUnreadMessageId(null)
      setAutoScroll(true)
      requestAnimationFrame(() => {
        if (!current()) return
        scrollToBottom('auto')
        requestAnimationFrame(() => {
          if (!current()) return
          scrollToBottom('auto')
          jumpOwner.current = null
        })
      })
    } catch {
      if (current()) {
        jumpOwner.current = null
        setAutoScroll(false)
        showActionErrorToast('Could not load the latest messages. Tap the down arrow to retry.')
      }
    }
  }, [compactToLatestMessages, loadLatestMessages, scrollToBottom, setAutoScroll, setFirstUnreadMessageId, setTemporaryWindowMode])

  useLayoutEffect(() => {
    if (lastSendRevision.current === sendRevision) return
    lastSendRevision.current = sendRevision
    if (!active || !sendRevision) return
    // A local send is explicit intent to leave history, unlike an incoming
    // message (including one sent from another device on the same account).
    if (hasNewer || dataTargetStatus === 'pending' || loadingMore) {
      void handleJumpToLatest()
    } else if (!autoScroll || hasActiveScrollTarget || hiddenAfterCount) {
      setJumpedToLatest(true)
      setReturnAnchor(null)
      pendingAnchorRef.current = null
      scrollToBottom('auto')
    }
  }, [active, autoScroll, dataTargetStatus, handleJumpToLatest, hasActiveScrollTarget, hasNewer, hiddenAfterCount, loadingMore, scrollToBottom, sendRevision])

  const handleReturnToAnchor = useCallback(() => {
    const anchor = returnAnchor
    const container = containerRef.current
    if (!anchor || !container) return
    pendingJumpMessageIdRef.current = null
    setReturnAnchor(null)
    // A stationary control row changes the scrollport height. When the same
    // tail is still present, restore following it instead of clipping the reply.
    if (anchor.followingId && !hasNewer && !hiddenAfterCount &&
      combinedMessagesRef.current[combinedMessagesRef.current.length - 1]?.id === anchor.followingId) {
      scrollToBottom('auto')
      return
    }
    pendingReturnRef.current = anchor
    const index = combinedMessagesRef.current.findIndex(row => row.id === anchor.id)
    if (index >= 0) {
      if (restoreMessageScrollAnchor(container, anchor)) {
        pendingReturnRef.current = null
        captureScrollAnchor?.()
      } else {
        setRenderWindowStart(current => resolveWindowStartForTarget(current, index))
      }
      return
    }
    void ensureMessageWindow(anchor.id).then(target => {
      if (target || pendingReturnRef.current !== anchor) return
      pendingReturnRef.current = null
      toast('Your previous message is no longer available.')
    }).catch(() => {
      if (pendingReturnRef.current !== anchor) return
      pendingReturnRef.current = null
      setReturnAnchor(anchor)
      showActionErrorToast('Could not restore the previous position. Try again.')
    })
  }, [captureScrollAnchor, ensureMessageWindow, hasNewer, hiddenAfterCount, returnAnchor, scrollToBottom])

  // Loaded messages stay put through a refresh or reconnect. With nothing
  // loaded, the hook's recovery state separates "still arriving" from "cannot
  // be reached" from "really empty".
  const listEmpty = combinedMessages.length === 0
  const showUnavailable = listEmpty && !loading && recoveryState === 'offline'
  const showInitialLoading = listEmpty && (loading || recoveryState === 'recovering')
  const refreshingCachedMessages = loading && !listEmpty
  const fetchingNewer = loadingMore && Boolean(newerLoadInFlightRef.current)
  const historyState = historyLoadError ? 'error' : loadingMore && !fetchingNewer ? 'loading' : 'idle'

  const source = routeInitialMessageId && typeof window !== 'undefined' && window.history.state?.shadowchatLayer
  const sourceLabel = source === 'catch-up-result' ? 'Catch Up' : source === 'discover-chat-result' ? 'Discover' : null
  const showLatest = !hasActiveScrollTarget && !rejoiningLatest && !cursorWindowError && deepLinkStatus !== 'targetUnavailable' &&
    ((!autoScroll && awayFromLatest) || newerLoadError || (hasNewer && dataWindowMode !== 'latest'))
  const latestButton = showLatest && (
    <button type="button" className="everyday-jump-latest" onClick={() => void handleJumpToLatest()} aria-label="Jump to latest">
      <span className="everyday-jump-latest__disc"><ArrowDown className="h-5 w-5" aria-hidden="true" /></span>
    </button>
  )
  const unmountedFailure = combinedMessages.find(row => row.delivery_status === 'failed' &&
    !renderedMessages.some(visible => visible.id === row.id))

  return (
    <>
    <div className="general-conversation-controls">
      {sourceLabel && !returnAnchor && (
        <button type="button" onClick={() => window.history.back()} aria-label={'Back to ' + sourceLabel}>
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          {sourceLabel}
        </button>
      )}
      {returnAnchor && (
        <button type="button" onClick={handleReturnToAnchor} data-testid="inline-reply-return" aria-label="Back to where you were">
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          Back to reply
        </button>
      )}
      {unmountedFailure && (
        <button type="button" onClick={() => jumpToMessage(unmountedFailure.id)}>Unsent message</button>
      )}
    </div>
    <ConversationStatusRail surface="chat">
      <ConversationRecoveryStatus state={recoveryState} onRetry={retryRecovery} />
      {newerLoadError && !hasActiveScrollTarget && !hiddenAfterCount && <ConversationNotice
        testId="conversation-newer-failed"
        message="Couldn’t load newer messages."
        actions={[{ label: 'Retry', onClick: () => hasNewer ? requestNewerMessages(true) : void handleJumpToLatest() }]}
      />}
      {deepLinkStatus === 'targetUnavailable' && <ConversationNotice
        message={targetLoadError ? 'Could not load that message.' : 'That message is no longer available.'}
        actions={[
          ...(targetLoadError ? [{ label: 'Retry', onClick: () => {
            deepLinkFetchRef.current = null
            setTargetLoadError(false)
            setDeepLinkStatus('resolving')
          } }] : []),
          { label: 'Jump to latest', onClick: () => void handleJumpToLatest() },
        ]}
      />}
      {cursorWindowError && <ConversationNotice
        message="Could not restore your reading position."
        actions={[
          { label: 'Retry', onClick: () => { cursorWindowFetchRef.current = null; setCursorWindowError(false) } },
          { label: 'Jump to latest', onClick: () => void handleJumpToLatest() },
        ]}
      />}
    </ConversationStatusRail>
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
      data-last-flushed-read-id={(isGeneral ? cursor?.last_read_message_id : lastFlushedMessageId) ?? ''}
      data-deep-link-status={deepLinkStatus}
      data-scroll-target-state={feedState}
      data-scroll-target-id={targetMessageId ?? ''}
      data-first-unread-id={firstUnreadMessageId ?? ''}
      data-read-cursor-id={cursor?.last_read_message_id ?? ''}
      className="mobile-chat-message-viewport relative flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 pb-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-mobile-scroll-keyboard-inset,0px)_+_0.75rem)] pt-4 md:px-3 md:pb-[calc(env(safe-area-inset-bottom)_+_6rem)]"
    >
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
              : historyState === 'loading' ? 'Loading earlier messages…' : 'Load earlier messages'}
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

      {/* Cached messages stay in place while they refresh; only the state is announced. */}
      {refreshingCachedMessages && <span className="sr-only" role="status" data-testid="message-refreshing">Refreshing messages</span>}


      {(messageStackPresented || (!cursorLoading && !cursorWindowNeeded && !cursorWindowResolving)) && groupedMessages.map(group => (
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
                  data-history-pinned={message.pinned || undefined}
                  data-message-id={message.id}
                  data-message-reply={inlineReplies.quotes.has(message.id) || undefined}
                  data-message-grouped={isGrouped ? 'true' : 'false'}
                  className="comfort-message-row [overflow-anchor:none]"
                >
                  <MessageItem
                    message={message}
                    previousMessage={prev}
                    parentMessage={messageMap.get(message.reply_to ?? '')}
                    inlineQuote={inlineReplies.quotes.get(message.id)}
                    onRetryQuote={inlineReplies.retryFailedParents}
                    replyFocus
                    onReply={onReply}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onTogglePin={togglePin}
                    onToggleReaction={toggleReaction}
                    onJumpToMessage={jumpToMessage}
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

      {failedMessages.map(msg => (
        <FailedMessageItem key={msg.id} message={msg} onResend={onResend ?? (() => {})} />
      ))}

      {(uploading || sending) && (
        <div className="flex items-center space-x-2 text-sm text-[var(--text-muted)]">
          <LoadingSpinner size="sm" />
          <span>{uploading ? 'Uploading...' : 'Sending...'}</span>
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

      {fetchingNewer && <span className="sr-only" role="status">Loading newer messages</span>}
      </div>
    </div>
    {latestSlot ? createPortal(latestButton, latestSlot) : latestButton}
    </>
  )
}
