import { captureHapticGesture } from '../lib/nativeHaptics'
/* eslint-disable react-refresh/only-export-components */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import {
  fetchHypeEvent,
  fetchHypeStatus,
  fetchPendingHypeEvents,
  getRealtimeClient,
  getWorkingClient,
  hypeMessage as hypeMessageRpc,
  markHypeEventsPlayed,
  ringHypeBell as ringHypeBellRpc,
  type HypeEvent,
  type HypeStatus,
} from '../lib/supabase'
import { NOTIFICATION_PREFERENCES_CHANGED_EVENT, triggerHypePushNotification } from '../lib/push'
import { getNativeForegroundLifecycle, isNativeForegroundPresentationManaged } from '../lib/nativeAppBridge'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../lib/personalBlocking'
import { createRealtimeChannelName } from '../lib/realtimeChannelName'
import {
  HALO_STRIKE_BURST_WINDOW_MS,
  HALO_STRIKE_STAGE_MS,
  HALO_WAVE_EXIT_MS,
  HALO_WAVE_REPULSE_MS,
  getHypeDisplayDurationMs,
  shouldStrikeStampOnly,
} from '../lib/hypePresentation'
import { useAuth } from './useAuth'
import { useMessages } from './MessagesContext'
import { useSoundEffects } from './useSoundEffects'
import { useComfortPreferences } from './useComfortPreferences'

const HYPE_STARTUP_ANIMATION_DELAY_MS = 2_000
const HYPE_PENDING_PAGE_SIZE = 50
const HYPE_ACTIVE_STRIKE_LIMIT = 3
const HYPE_STACK_ACTOR_LIMIT = 3
const HYPE_ACTOR_LOOKUP_LIMIT = 400
const HYPE_RECONCILE_MIN_INTERVAL_MS = 5_000
const HYPE_RECONCILE_RETRY_DELAYS_MS = [2_000, 6_000, 15_000]
const HYPE_LOCAL_RECEIPTS_PREFIX = 'shadowchat:hype-played-events'
const HYPE_LOCAL_RECEIPT_LIMIT = 360

export type HypeEventOrigin = 'self' | 'remote'

export type HypeActorSummary = {
  id: string | null
  name: string
  // Only set when the actor is already in the caller's loaded messages.
  avatarUrl: string | null
  color: string | null
}

export type HypeCelebrationState = {
  key: number
  // Recovered events use the same Wave as live ones, grouped into one stage.
  recovered?: boolean
  mode: 'live' | 'catchup'
  origin: HypeEventOrigin
  intensity: number
  // Bumped when a same-window chat Hype joins a running Wave.
  pulse: number
  // Wall-clock start of this stage's timeline. The Wave's buildup, release
  // and settle are all measured from it, so a stage that mounts late (lazy
  // chunk, slow frame) still releases on time.
  startedAt: number
  leaving: boolean
  events: HypeEvent[]
  latestEvent: HypeEvent
  actors: HypeActorSummary[]
}

export type HypeMessageStrike = {
  eventId: string
  viewerId?: string
  messageId: string
  actorId: string | null
  authorId: string | null
  actorName: string
  origin: HypeEventOrigin
  // The viewer wrote the hyped message.
  forAuthor: boolean
  stampOnly: boolean
  armedAt: number
}

export type HypeEdgeNotice = {
  key: number
  eventId: string
  messageId: string
  actorName: string
  forAuthor: boolean
}

type HypeContextValue = {
  status: HypeStatus | null
  loadingStatus: boolean
  ringing: boolean
  hypingMessageIds: Set<string>
  activeCelebration: HypeCelebrationState | null
  messageStrikes: ReadonlyMap<string, HypeMessageStrike>
  edgeNotice: HypeEdgeNotice | null
  ringBell: () => Promise<HypeEvent | null>
  hypeMessage: (messageId: string) => Promise<HypeEvent | null>
  refreshStatus: () => Promise<void>
  dismissCelebration: () => void
  confirmWaveDisplayed: (key: number, eventIds: string[]) => void
  dismissEdgeNotice: () => void
  startCharge: () => () => void
}

type HypeStack = {
  startedAt: number
  events: HypeEvent[]
  actors: HypeActorSummary[]
}

type HypeEntry = {
  event: HypeEvent
  source: 'live' | 'pending'
}

type ReconcileReason = 'initial' | 'resume' | 'reconnect' | 'trailing'

type HypePersonMatcher = (actorId: string | null, authorId: string | null) => boolean

const HypeContext = createContext<HypeContextValue | undefined>(undefined)

const EMPTY_STRIKES: ReadonlyMap<string, HypeMessageStrike> = new Map()

const normalizeRealtimeHypeEvent = (value: any): HypeEvent => ({
  id: String(value.id),
  actor_id: value.actor_id ?? null,
  event_type: value.event_type === 'message' ? 'message' : 'bell',
  message_id: value.message_id ?? null,
  message_author_id: value.message_author_id ?? null,
  metadata: value.metadata && typeof value.metadata === 'object' ? value.metadata : {},
  created_at: String(value.created_at),
  expires_at: String(value.expires_at),
})

const isExpired = (event: HypeEvent) => !(Date.parse(event.expires_at) > Date.now())

// WKWebView can remain document-visible while the native app is inactive.
const canPresent = () =>
  (typeof document === 'undefined' || document.visibilityState !== 'hidden') &&
  (!isNativeForegroundPresentationManaged() || getNativeForegroundLifecycle()?.active === true)

const getActorName = (event: HypeEvent) =>
  event.metadata?.actor_display_name || event.metadata?.actor_username || 'Someone'

type LocalHypeReceipt = {
  id: string
  expiresAt: string
  storedAt: number
}

const getLocalReceiptsKey = (userId: string) => `${HYPE_LOCAL_RECEIPTS_PREFIX}:${userId}`

const readLocalHypeReceipts = (userId: string): LocalHypeReceipt[] => {
  if (typeof window === 'undefined') return []

  try {
    const raw = window.localStorage.getItem(getLocalReceiptsKey(userId))
    if (!raw) return []

    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    const now = Date.now()
    const receipts = parsed
      .map((item): LocalHypeReceipt | null => {
        if (!item || typeof item !== 'object') return null

        const id = typeof item.id === 'string' ? item.id : ''
        const expiresAt = typeof item.expiresAt === 'string' ? item.expiresAt : ''
        const expiresTime = Date.parse(expiresAt)
        const storedAt = Number(item.storedAt)

        if (!id || !Number.isFinite(expiresTime) || expiresTime <= now) {
          return null
        }

        return {
          id,
          expiresAt,
          storedAt: Number.isFinite(storedAt) ? storedAt : now,
        }
      })
      .filter((item): item is LocalHypeReceipt => Boolean(item))

    if (receipts.length !== parsed.length) {
      window.localStorage.setItem(getLocalReceiptsKey(userId), JSON.stringify(receipts))
    }

    return receipts
  } catch {
    return []
  }
}

const getLocalHypeReceiptIds = (userId: string) =>
  new Set(readLocalHypeReceipts(userId).map(receipt => receipt.id))

const rememberLocalHypeReceipts = (userId: string, events: HypeEvent[]) => {
  if (typeof window === 'undefined' || events.length === 0) return

  try {
    const now = Date.now()
    const receiptMap = new Map(readLocalHypeReceipts(userId).map(receipt => [receipt.id, receipt]))

    events.forEach(event => {
      if (isExpired(event)) return
      receiptMap.set(event.id, {
        id: event.id,
        expiresAt: event.expires_at,
        storedAt: now,
      })
    })

    const receipts = [...receiptMap.values()]
      .filter(receipt => Date.parse(receipt.expiresAt) > now)
      .sort((left, right) => right.storedAt - left.storedAt)
      .slice(0, HYPE_LOCAL_RECEIPT_LIMIT)

    window.localStorage.setItem(getLocalReceiptsKey(userId), JSON.stringify(receipts))
  } catch {
    // Server receipts still provide the authoritative cross-device record.
  }
}

export function HypeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const { loading: messagesLoading, messages } = useMessages()
  const sound = useSoundEffects()
  const { isReducedMotion } = useComfortPreferences()
  const [status, setStatus] = useState<HypeStatus | null>(null)
  const [loadingStatus, setLoadingStatus] = useState(false)
  const [ringing, setRinging] = useState(false)
  const [hypingMessageIds, setHypingMessageIds] = useState<Set<string>>(() => new Set())
  const [activeCelebration, setActiveCelebration] = useState<HypeCelebrationState | null>(null)
  const [messageStrikes, setMessageStrikes] = useState<ReadonlyMap<string, HypeMessageStrike>>(EMPTY_STRIKES)
  const [edgeNotice, setEdgeNotice] = useState<HypeEdgeNotice | null>(null)
  const [presentationReady, setPresentationReady] = useState(false)

  // Bumped in the same render that sees a new account, so async work started
  // for the previous account can never pass an ownership check.
  const generationRef = useRef(0)
  const privacyRevisionRef = useRef(0)
  const blockedPeopleRef = useRef(new Set<string>())
  const userIdRef = useRef(userId)
  if (userIdRef.current !== userId) {
    generationRef.current += 1
    privacyRevisionRef.current += 1
    blockedPeopleRef.current.clear()
    userIdRef.current = userId
  }

  // Latest values for callbacks that outlive a render (realtime, timers, RPCs).
  const soundRef = useRef(sound)
  const messagesRef = useRef(messages)
  const messagesLoadingRef = useRef(messagesLoading)
  const reducedMotionRef = useRef(isReducedMotion)
  const presentationReadyRef = useRef(presentationReady)
  soundRef.current = sound
  messagesRef.current = messages
  messagesLoadingRef.current = messagesLoading
  reducedMotionRef.current = isReducedMotion
  presentationReadyRef.current = presentationReady

  const statusRequestRef = useRef(0)
  const ringingRef = useRef(false)
  const hypingIdsRef = useRef<Set<string>>(new Set())
  const handledEventIdsRef = useRef<Set<string>>(new Set())
  const celebrationRef = useRef<HypeCelebrationState | null>(null)
  const celebrationKeyRef = useRef(0)
  const stackRef = useRef<HypeStack | null>(null)
  const stageStartedAtRef = useRef(0)
  const stageEndsAtRef = useRef(0)
  const stageLeaveTimerRef = useRef<number | null>(null)
  const stageEndTimerRef = useRef<number | null>(null)
  const queuedRef = useRef(new Map<string, HypeEntry>())
  const deliveryInFlightRef = useRef(false)
  const deliveryRevisionRef = useRef(0)
  const deliveryRetriesRef = useRef(0)
  const requestReconcileRef = useRef<(reason: ReconcileReason) => void>(() => undefined)
  const startupDelayTimerRef = useRef<number | null>(null)
  const strikesRef = useRef<ReadonlyMap<string, HypeMessageStrike>>(EMPTY_STRIKES)
  const strikeTimersRef = useRef<Map<string, number>>(new Map())
  const recentStrikeTimesRef = useRef<number[]>([])
  const edgeNoticeRef = useRef<HypeEdgeNotice | null>(null)
  const edgeNoticeTimerRef = useRef<number | null>(null)
  const pendingLoadedForUserRef = useRef<string | null>(null)
  const fullPageRef = useRef<{ ids: Set<string>; receiptFollowUp: boolean } | null>(null)
  const pendingInFlightRef = useRef(false)
  const pendingTrailingRef = useRef(false)
  const pendingRetryTimerRef = useRef<number | null>(null)
  const pendingTrailingTimerRef = useRef<number | null>(null)
  const lastPendingSuccessAtRef = useRef(0)

  // Async work is owned by the account and generation that started it.
  const captureOwner = useCallback(() => {
    const ownerId = userIdRef.current
    const generation = generationRef.current
    return {
      userId: ownerId,
      isCurrent: () => generation === generationRef.current && ownerId === userIdRef.current,
    }
  }, [])

  const isLocallyBlocked = useCallback((event: HypeEvent) =>
    Boolean((event.actor_id && blockedPeopleRef.current.has(event.actor_id)) ||
      (event.message_author_id && blockedPeopleRef.current.has(event.message_author_id))), [])

  const commitCelebration = useCallback((next: HypeCelebrationState | null) => {
    celebrationRef.current = next
    setActiveCelebration(next)
  }, [])

  const commitStrikes = useCallback((next: ReadonlyMap<string, HypeMessageStrike>) => {
    strikesRef.current = next
    setMessageStrikes(next)
  }, [])

  const clearStageTimers = useCallback(() => {
    if (stageLeaveTimerRef.current !== null) {
      window.clearTimeout(stageLeaveTimerRef.current)
      stageLeaveTimerRef.current = null
    }
    if (stageEndTimerRef.current !== null) {
      window.clearTimeout(stageEndTimerRef.current)
      stageEndTimerRef.current = null
    }
  }, [])

  const clearStartupDelayTimer = useCallback(() => {
    if (startupDelayTimerRef.current !== null) {
      window.clearTimeout(startupDelayTimerRef.current)
      startupDelayTimerRef.current = null
    }
  }, [])

  const clearPendingTimers = useCallback(() => {
    if (pendingRetryTimerRef.current !== null) {
      window.clearTimeout(pendingRetryTimerRef.current)
      pendingRetryTimerRef.current = null
    }
    if (pendingTrailingTimerRef.current !== null) {
      window.clearTimeout(pendingTrailingTimerRef.current)
      pendingTrailingTimerRef.current = null
    }
  }, [])

  const clearEdgeNotice = useCallback(() => {
    if (edgeNoticeTimerRef.current !== null) {
      window.clearTimeout(edgeNoticeTimerRef.current)
      edgeNoticeTimerRef.current = null
    }
    edgeNoticeRef.current = null
    setEdgeNotice(null)
  }, [])

  const clearStrikes = useCallback(() => {
    strikeTimersRef.current.forEach(timer => window.clearTimeout(timer))
    strikeTimersRef.current.clear()
    recentStrikeTimesRef.current = []
    if (strikesRef.current.size) commitStrikes(EMPTY_STRIKES)
  }, [commitStrikes])

  // Never carry queued or half-displayed Hype across a visibility or account boundary.
  const stopLiveEffects = useCallback(() => {
    deliveryRevisionRef.current += 1
    queuedRef.current.clear()
    deliveryInFlightRef.current = false
    stackRef.current = null
    clearStageTimers()
    if (celebrationRef.current) commitCelebration(null)
    clearStrikes()
    clearEdgeNotice()
    soundRef.current.stopHypeCues()
  }, [clearEdgeNotice, clearStageTimers, clearStrikes, commitCelebration])

  const recordPlayed = useCallback((events: HypeEvent[]) => {
    const freshEvents = events.filter(event => !isExpired(event))
    const ids = freshEvents.map(event => event.id)
    if (!ids.length) return

    freshEvents.forEach(event => handledEventIdsRef.current.add(event.id))
    const owner = captureOwner()
    const revision = deliveryRevisionRef.current
    if (!owner.userId) return
    rememberLocalHypeReceipts(owner.userId, freshEvents)
    void markHypeEventsPlayed(ids).then(() => {
      // The first follow-up can race a slow policy read or receipt. A full
      // page of locally seen events can also hide newer events behind it.
      // Advance once per page on success, even if the same page was reread.
      if (!owner.isCurrent() || revision !== deliveryRevisionRef.current || !canPresent()) return
      const page = fullPageRef.current
      if (!page || page.receiptFollowUp || !ids.some(id => page.ids.has(id))) return
      page.receiptFollowUp = true
      if (messagesLoadingRef.current) pendingLoadedForUserRef.current = null
      else requestReconcileRef.current('trailing')
    }).catch(() => undefined)
  }, [captureOwner])

  // Only the mounted overlay can report a visible Wave. A WebView recreation,
  // a delayed lazy chunk or suspension before that point leaves the server's
  // pending rows untouched for the member's next foreground visit.
  const confirmWaveDisplayed = useCallback((key: number, eventIds: string[]) => {
    const current = celebrationRef.current
    if (!current || current.key !== key || !canPresent()) return
    const displayed = new Set(eventIds)
    const fresh = current.events.filter(event =>
      displayed.has(event.id) && !handledEventIdsRef.current.has(event.id) && !isLocallyBlocked(event))
    if (!fresh.length) return
    recordPlayed(fresh)
    // Room alerts have no message cursor. A message Hype remains unread
    // until the underlying message is actually seen.
    const owner = captureOwner()
    const roomIds = fresh.filter(event => event.event_type === 'bell' && !event.message_id &&
      event.actor_id !== owner.userId && !isExpired(event)).map(event => event.id)
    const userId = owner.userId
    if (userId && roomIds.length) {
      void import('../lib/hypeDelivery').then(({ markDisplayedRoomHypeRead }) =>
        markDisplayedRoomHypeRead(userId, roomIds, owner.isCurrent)).catch(() => undefined)
    }
  }, [captureOwner, isLocallyBlocked, recordPlayed])

  // Resolves a real avatar only through messages the caller already loaded.
  const resolveActor = useCallback((event: HypeEvent): HypeActorSummary => {
    const name = getActorName(event)
    const loaded = messagesRef.current
    if (event.actor_id && Array.isArray(loaded)) {
      const floor = Math.max(0, loaded.length - HYPE_ACTOR_LOOKUP_LIMIT)
      for (let index = loaded.length - 1; index >= floor; index -= 1) {
        const author = loaded[index]?.user
        if (author?.id !== event.actor_id) continue
        return {
          id: event.actor_id,
          name: author.display_name || name,
          avatarUrl: author.avatar_thumbnail_url || author.avatar_url || null,
          color: author.color ?? null,
        }
      }
    }
    return { id: event.actor_id, name, avatarUrl: null, color: null }
  }, [])

  const endStage = useCallback(() => {
    clearStageTimers()
    stackRef.current = null
    commitCelebration(null)
  }, [clearStageTimers, commitCelebration])

  const scheduleWaveEnd = useCallback((endsAt: number) => {
    clearStageTimers()
    stageEndsAtRef.current = endsAt
    const remaining = Math.max(0, endsAt - Date.now())

    if (!reducedMotionRef.current && remaining > HALO_WAVE_EXIT_MS) {
      stageLeaveTimerRef.current = window.setTimeout(() => {
        stageLeaveTimerRef.current = null
        const current = celebrationRef.current
        if (current?.mode === 'live') commitCelebration({ ...current, leaving: true })
      }, remaining - HALO_WAVE_EXIT_MS)
    }
    stageEndTimerRef.current = window.setTimeout(() => {
      stageEndTimerRef.current = null
      endStage()
    }, remaining)
  }, [clearStageTimers, commitCelebration, endStage])

  const presentWave = useCallback((events: HypeEvent[], origin: HypeEventOrigin, recovered: boolean, audible: boolean) => {
    const now = Date.now()
    const previousStack = stackRef.current
    // Resolve at most three pictures, even for a 50-event recovery page.
    const stackActors: HypeActorSummary[] = []
    const keys = new Set<string>()
    for (let index = events.length - 1; index >= 0 && stackActors.length < HYPE_STACK_ACTOR_LIMIT; index -= 1) {
      const event = events[index]
      const key = event.actor_id ?? getActorName(event)
      if (keys.has(key)) continue
      keys.add(key)
      stackActors.unshift(resolveActor(event))
    }
    for (const actor of [...(previousStack?.actors ?? [])].reverse()) {
      if (stackActors.length >= HYPE_STACK_ACTOR_LIMIT) break
      if (!keys.has(actor.id ?? actor.name)) stackActors.unshift(actor)
    }
    const event = events[events.length - 1]
    const stack: HypeStack = {
      startedAt: previousStack?.startedAt ?? now,
      events: [...(previousStack?.events ?? []), ...events],
      actors: stackActors,
    }
    stackRef.current = stack

    const intensity = stack.events.length
    const prefersReducedMotion = reducedMotionRef.current
    const stageMs = getHypeDisplayDurationMs({ mode: 'live', intensity, prefersReducedMotion })
    const current = celebrationRef.current

    if (current?.mode === 'live' && previousStack) {
      // Same-window stack: the running stage keeps its timeline and release
      // moment. The newcomer joins the buildup, or pops an encore after it.
      commitCelebration({
        ...current,
        intensity,
        pulse: current.pulse + 1,
        recovered: current.recovered && recovered,
        leaving: false,
        events: stack.events,
        latestEvent: event,
        actors: stack.actors,
      })
      scheduleWaveEnd(Math.max(
        stageEndsAtRef.current,
        now + HALO_WAVE_REPULSE_MS,
        stageStartedAtRef.current + stageMs
      ))
    } else {
      celebrationKeyRef.current += 1
      stageStartedAtRef.current = now
      commitCelebration({
        key: celebrationKeyRef.current,
        mode: 'live',
        recovered,
        origin,
        intensity,
        pulse: 0,
        startedAt: now,
        leaving: false,
        events: stack.events,
        latestEvent: event,
        actors: stack.actors,
      })
      scheduleWaveEnd(now + stageMs)
      // A Strike banner never competes with the Wave.
      clearEdgeNotice()
      if (audible) soundRef.current.playHypeWave({ startedAt: now })
    }
  }, [clearEdgeNotice, commitCelebration, resolveActor, scheduleWaveEnd])

  const presentStrike = useCallback((event: HypeEvent, origin: HypeEventOrigin) => {
    const messageId = event.message_id
    if (!messageId) return

    const now = Date.now()
    const stampOnly = shouldStrikeStampOnly(recentStrikeTimesRef.current, now)
    recentStrikeTimesRef.current = [
      ...recentStrikeTimesRef.current.filter(time => now - time <= HALO_STRIKE_BURST_WINDOW_MS),
      now,
    ]

    const forAuthor = Boolean(event.message_author_id && event.message_author_id === userIdRef.current)
    const strike: HypeMessageStrike = {
      eventId: event.id,
      viewerId: userIdRef.current ?? undefined,
      messageId,
      actorId: event.actor_id,
      authorId: event.message_author_id,
      actorName: getActorName(event),
      origin,
      forAuthor,
      stampOnly,
      armedAt: now,
    }

    const next = new Map(strikesRef.current)
    next.delete(messageId)
    next.set(messageId, strike)
    while (next.size > HYPE_ACTIVE_STRIKE_LIMIT) {
      const oldest = next.keys().next().value
      if (oldest === undefined) break
      next.delete(oldest)
    }
    commitStrikes(next)
    // The global overlay mounts this highlight only on a visible bubble.
    strikeTimersRef.current.set(event.id, window.setTimeout(() => {
      strikeTimersRef.current.delete(event.id)
      if (strikesRef.current.get(messageId)?.eventId !== event.id) return
      const remaining = new Map(strikesRef.current)
      remaining.delete(messageId)
      commitStrikes(remaining)
    }, HALO_STRIKE_STAGE_MS))
  }, [commitStrikes])

  // Receipts belong to the member and only follow a visible Wave. Between
  // arrival and paint the queue and the active stage own deduplication.
  const flushDeliveryRef = useRef<() => Promise<void>>(async () => undefined)
  const flushDelivery = useCallback(async () => {
    const owner = captureOwner()
    if (!owner.userId || !presentationReadyRef.current || !canPresent() ||
        deliveryInFlightRef.current || !queuedRef.current.size) return
    const revision = deliveryRevisionRef.current
    const privacyRevision = privacyRevisionRef.current
    const entries = Array.from(queuedRef.current.values()).slice(0, HYPE_PENDING_PAGE_SIZE)
    const current = () => owner.isCurrent() && revision === deliveryRevisionRef.current && canPresent()
    deliveryInFlightRef.current = true
    try {
      const queuedIds = entries.map(entry => entry.event.id)
      const { readHypeDelivery } = await import('../lib/hypeDelivery')
      if (!current()) return
      const policy = await readHypeDelivery(owner.userId, queuedIds)
      if (!current()) return
      if (privacyRevision !== privacyRevisionRef.current) {
        requestReconcileRef.current('trailing')
        return
      }
      deliveryRetriesRef.current = 0
      const local = getLocalHypeReceiptIds(owner.userId)
      const fresh = entries.filter(({ event }) =>
        !isExpired(event) && !isLocallyBlocked(event) && !local.has(event.id) &&
        !handledEventIdsRef.current.has(event.id) && !policy.played.has(event.id) &&
        !celebrationRef.current?.events.some(item => item.id === event.id) &&
        (event.actor_id === owner.userId || policy.enabled))
      if (!fresh.length) return

      const origin = fresh.every(({ event }) => event.actor_id === owner.userId) ? 'self' : 'remote'
      const recovered = fresh.every(entry => entry.source === 'pending')
      presentWave(fresh.map(entry => entry.event), origin, recovered, policy.audible)
      // One room-wide cue. Highlight the actual message too if its bubble
      // is rendered, without scrolling or disclosing the message elsewhere.
      for (const { event, source } of fresh) {
        if (source === 'live' && event.event_type === 'message') {
          presentStrike(event, event.actor_id === owner.userId ? 'self' : 'remote')
        }
      }
    } catch {
      // A failed preference or receipt lookup must not become a default-on
      // alert or a played receipt. Recover through a fresh authorized page.
      if (current() && deliveryRetriesRef.current < HYPE_RECONCILE_RETRY_DELAYS_MS.length) {
        deliveryRetriesRef.current += 1
        requestReconcileRef.current('trailing')
      }
    } finally {
      if (owner.isCurrent() && revision === deliveryRevisionRef.current) {
        for (const { event } of entries) queuedRef.current.delete(event.id)
        deliveryInFlightRef.current = false
        if (queuedRef.current.size) void flushDeliveryRef.current()
      }
    }
  }, [captureOwner, isLocallyBlocked, presentStrike, presentWave])
  flushDeliveryRef.current = flushDelivery

  const ingest = useCallback((events: HypeEvent[], source: HypeEntry['source']) => {
    const currentUserId = userIdRef.current
    // Do not retain hidden payloads. get_pending_hype_events reconciles
    // unseen events under the current privacy policy when the app returns.
    if (!currentUserId || !canPresent()) return false

    const local = getLocalHypeReceiptIds(currentUserId)
    const seen: HypeEvent[] = []
    const active = new Set(celebrationRef.current?.events.map(event => event.id))
    let added = false
    for (const event of events) {
      if (isExpired(event) || isLocallyBlocked(event)) continue
      if (handledEventIdsRef.current.has(event.id) || local.has(event.id)) {
        if (source === 'pending') seen.push(event)
        continue
      }
      if (active.has(event.id) || queuedRef.current.has(event.id)) continue
      if (queuedRef.current.size >= HYPE_PENDING_PAGE_SIZE * 2) break
      queuedRef.current.set(event.id, { event, source })
      added = true
    }
    if (seen.length) recordPlayed(seen)
    if (added) void flushDeliveryRef.current()
    return added
  }, [isLocallyBlocked, recordPlayed])

  const ingestLive = useCallback((event: HypeEvent, options: { immediate?: boolean } = {}) => {
    if (!options.immediate) {
      ingest([event], 'live')
      return
    }
    // The sender's successful RPC can win or lose the race with Realtime.
    // It never waits on notification settings to show its own confirmation.
    const user = userIdRef.current
    if (!user || !canPresent() || isExpired(event) || isLocallyBlocked(event) ||
      handledEventIdsRef.current.has(event.id) || getLocalHypeReceiptIds(user).has(event.id) ||
      celebrationRef.current?.events.some(item => item.id === event.id)) return
    queuedRef.current.delete(event.id)
    presentWave([event], 'self', false, true)
    if (event.event_type === 'message') presentStrike(event, 'self')
  }, [ingest, isLocallyBlocked, presentStrike, presentWave])

  const ingestPending = useCallback((events: HypeEvent[]) => ingest(events, 'pending'), [ingest])

  const ingestLiveRef = useRef(ingestLive)
  const ingestPendingRef = useRef(ingestPending)
  ingestLiveRef.current = ingestLive
  ingestPendingRef.current = ingestPending

  // Bounded reconciliation of missed events. A trigger that lands while a
  // read is running or inside the cooldown becomes one trailing read. The
  // loaded flag is only set after a successful read, and a failed read never
  // touches queued events.
  const runReconcile = useCallback(() => {
    const owner = captureOwner()
    if (!owner.userId || pendingInFlightRef.current || !canPresent()) return

    if (pendingTrailingTimerRef.current !== null) {
      window.clearTimeout(pendingTrailingTimerRef.current)
      pendingTrailingTimerRef.current = null
    }
    pendingInFlightRef.current = true
    pendingTrailingRef.current = false

    const attempt = (attemptIndex: number) => {
      if (!canPresent()) {
        pendingInFlightRef.current = false
        return
      }
      const privacyRevision = privacyRevisionRef.current
      void fetchPendingHypeEvents()
        .then(events => {
          if (!owner.isCurrent()) return
          pendingInFlightRef.current = false
          if (privacyRevision !== privacyRevisionRef.current) {
            pendingTrailingRef.current = false
            requestReconcileRef.current('trailing')
            return
          }
          pendingLoadedForUserRef.current = owner.userId
          lastPendingSuccessAtRef.current = Date.now()
          // Overlapping fetches can return the same pending records in a
          // different order. Keep their existing follow-up budget.
          const page = fullPageRef.current
          const isFull = events.length >= HYPE_PENDING_PAGE_SIZE
          const isNewPage = isFull && (!page || events.some(event => !page.ids.has(event.id)))
          if (!isFull) fullPageRef.current = null
          else if (isNewPage) {
            fullPageRef.current = { ids: new Set(events.map(event => event.id)), receiptFollowUp: false }
          }
          const hadFresh = ingestPendingRef.current(events)
          if (pendingTrailingRef.current || (hadFresh && isNewPage)) {
            pendingTrailingRef.current = false
            requestReconcileRef.current('trailing')
          }
        })
        .catch(() => {
          if (!owner.isCurrent()) return
          const retryDelay = HYPE_RECONCILE_RETRY_DELAYS_MS[attemptIndex]
          if (retryDelay === undefined) {
            pendingInFlightRef.current = false
            pendingTrailingRef.current = false
            return
          }
          pendingRetryTimerRef.current = window.setTimeout(() => {
            pendingRetryTimerRef.current = null
            if (owner.isCurrent()) attempt(attemptIndex + 1)
          }, retryDelay)
        })
    }

    attempt(0)
  }, [captureOwner])

  const requestReconcile = useCallback((reason: ReconcileReason) => {
    if (!userIdRef.current || messagesLoadingRef.current || !canPresent()) return
    if (pendingInFlightRef.current) {
      pendingTrailingRef.current = true
      return
    }

    const wait = reason === 'initial'
      ? 0
      : lastPendingSuccessAtRef.current + HYPE_RECONCILE_MIN_INTERVAL_MS - Date.now()
    if (wait > 0) {
      if (pendingTrailingTimerRef.current !== null) return
      const owner = captureOwner()
      pendingTrailingTimerRef.current = window.setTimeout(() => {
        pendingTrailingTimerRef.current = null
        if (owner.isCurrent()) runReconcile()
      }, wait)
      return
    }

    runReconcile()
  }, [captureOwner, runReconcile])
  requestReconcileRef.current = requestReconcile

  const refreshStatus = useCallback(async () => {
    const owner = captureOwner()
    if (!owner.userId) {
      setStatus(null)
      return
    }

    statusRequestRef.current += 1
    const request = statusRequestRef.current
    const isCurrent = () => owner.isCurrent() && request === statusRequestRef.current

    setLoadingStatus(true)
    try {
      const nextStatus = await fetchHypeStatus()
      if (isCurrent()) setStatus(nextStatus)
    } finally {
      if (isCurrent()) setLoadingStatus(false)
    }
  }, [captureOwner])

  // Account change: drop everything that belonged to the previous user.
  useEffect(() => {
    statusRequestRef.current += 1
    handledEventIdsRef.current = new Set()
    stackRef.current = null
    deliveryRetriesRef.current = 0
    pendingLoadedForUserRef.current = null
    fullPageRef.current = null
    pendingInFlightRef.current = false
    pendingTrailingRef.current = false
    lastPendingSuccessAtRef.current = 0
    clearPendingTimers()
    ringingRef.current = false
    hypingIdsRef.current = new Set()
    setRinging(false)
    setHypingMessageIds(current => (current.size ? new Set() : current))
    setStatus(null)
    setLoadingStatus(false)
    stopLiveEffects()

    void refreshStatus().catch(() => undefined)
  }, [clearPendingTimers, refreshStatus, stopLiveEffects, userId])

  const ringBell = useCallback(async () => {
    const owner = captureOwner()
    if (!owner.userId || ringingRef.current) return null

    const celebrate = captureHapticGesture('celebration')
    ringingRef.current = true
    setRinging(true)
    try {
      const event = await ringHypeBellRpc()
      if (!owner.isCurrent()) return null
      if (canPresent()) celebrate()

      ingestLiveRef.current(event, { immediate: true })
      void triggerHypePushNotification(event.id).catch(() => undefined)
      return event
    } finally {
      if (owner.isCurrent()) {
        ringingRef.current = false
        setRinging(false)
        // Success or failure, the shown charge follows the server.
        void refreshStatus().catch(() => undefined)
      }
    }
  }, [captureOwner, refreshStatus])

  const hypeMessage = useCallback(async (messageId: string) => {
    const owner = captureOwner()
    if (!owner.userId || hypingIdsRef.current.has(messageId)) return null

    const celebrate = captureHapticGesture('celebration')
    hypingIdsRef.current.add(messageId)
    setHypingMessageIds(prev => new Set(prev).add(messageId))
    try {
      const event = await hypeMessageRpc(messageId)
      if (!owner.isCurrent()) return null
      if (canPresent()) celebrate()

      ingestLiveRef.current(event, { immediate: true })
      void triggerHypePushNotification(event.id).catch(() => undefined)
      return event
    } finally {
      if (owner.isCurrent()) {
        hypingIdsRef.current.delete(messageId)
        setHypingMessageIds(prev => {
          const next = new Set(prev)
          next.delete(messageId)
          return next
        })
        void refreshStatus().catch(() => undefined)
      }
    }
  }, [captureOwner, refreshStatus])

  useEffect(() => {
    if (!userId || messagesLoading || pendingLoadedForUserRef.current === userId) return
    requestReconcile('initial')
  }, [messagesLoading, requestReconcile, userId])

  useEffect(() => {
    if (!userId) {
      clearStartupDelayTimer()
      queuedRef.current.clear()
      setPresentationReady(false)
      return
    }

    if (messagesLoading) {
      clearStartupDelayTimer()
      setPresentationReady(false)
      return
    }

    setPresentationReady(false)

    if (typeof window === 'undefined') {
      setPresentationReady(true)
      return
    }

    clearStartupDelayTimer()
    startupDelayTimerRef.current = window.setTimeout(() => {
      setPresentationReady(true)
      startupDelayTimerRef.current = null
    }, HYPE_STARTUP_ANIMATION_DELAY_MS)

    return clearStartupDelayTimer
  }, [clearStartupDelayTimer, messagesLoading, userId])

  useEffect(() => {
    if (presentationReady) void flushDelivery()
  }, [flushDelivery, presentationReady])

  // A fresh caller-scoped pending page on return also excludes anything
  // already played on another device while this app was suspended.
  useEffect(() => {
    if (!userId || typeof document === 'undefined') return

    const handleVisibility = () => {
      if (!canPresent()) {
        privacyRevisionRef.current += 1
        lastPendingSuccessAtRef.current = 0
        pendingLoadedForUserRef.current = null
        fullPageRef.current = null
        stopLiveEffects()
        return
      }
      deliveryRetriesRef.current = 0
      requestReconcile('resume')
      void refreshStatus().catch(() => undefined)
    }
    const handleOnline = () => {
      deliveryRetriesRef.current = 0
      requestReconcile('reconnect')
    }
    const handlePreferences = (event: Event) => {
      const owner = (event as CustomEvent<{ userId?: string }>).detail?.userId
      if (owner && owner !== userId) return
      // Invalidate any policy read which started before the save.
      privacyRevisionRef.current += 1
      stopLiveEffects()
      requestReconcile('trailing')
    }

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('shadowchat:native-notification-lifecycle', handleVisibility)
    window.addEventListener('online', handleOnline)
    window.addEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, handlePreferences)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('shadowchat:native-notification-lifecycle', handleVisibility)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, handlePreferences)
    }
  }, [refreshStatus, requestReconcile, stopLiveEffects, userId])

  // A new personal block removes that person from everything shown or held.
  // Blocks made by the other person are caught by the fresh reads above.
  const purgePerson = useCallback((matches: HypePersonMatcher) => {
    const matchesEvent = (event: HypeEvent) => matches(event.actor_id, event.message_author_id)

    queuedRef.current.forEach(({ event }, id) => {
      if (matchesEvent(event)) queuedRef.current.delete(id)
    })
    if (stackRef.current?.events.some(matchesEvent)) stackRef.current = null

    const current = celebrationRef.current
    if (current?.events.some(matchesEvent)) {
      const remaining = current.events.filter(event => !matchesEvent(event))
      if (current.mode === 'live' || !remaining.length) {
        soundRef.current.stopHypeCues()
        endStage()
      } else {
        commitCelebration({
          ...current,
          intensity: remaining.length,
          events: remaining,
          latestEvent: remaining[remaining.length - 1],
        })
      }
    }

    const removedEventIds = new Set<string>()
    const nextStrikes = new Map(strikesRef.current)
    strikesRef.current.forEach((strike, messageId) => {
      if (!matches(strike.actorId, strike.authorId)) return
      nextStrikes.delete(messageId)
      removedEventIds.add(strike.eventId)
      const timer = strikeTimersRef.current.get(strike.eventId)
      if (timer !== undefined) {
        window.clearTimeout(timer)
        strikeTimersRef.current.delete(strike.eventId)
      }
    })
    if (removedEventIds.size) {
      commitStrikes(nextStrikes.size ? nextStrikes : EMPTY_STRIKES)
      soundRef.current.stopHypeCues()
    }
    if (edgeNoticeRef.current && removedEventIds.has(edgeNoticeRef.current.eventId)) {
      clearEdgeNotice()
    }
  }, [clearEdgeNotice, commitCelebration, commitStrikes, endStage])

  useEffect(() => {
    if (!userId || typeof window === 'undefined') return

    const handleBlocksChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; blocked?: boolean } | undefined>).detail
      if (detail?.blocked === false) {
        if (detail.userId) blockedPeopleRef.current.delete(detail.userId)
        return
      }

      const blockedId = detail?.userId
      privacyRevisionRef.current += 1
      if (blockedId) blockedPeopleRef.current.add(blockedId)
      purgePerson(blockedId
        ? (actorId, authorId) => actorId === blockedId || authorId === blockedId
        : () => true)
    }

    window.addEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, handleBlocksChanged)
    return () => window.removeEventListener(PERSONAL_BLOCKS_CHANGED_EVENT, handleBlocksChanged)
  }, [purgePerson, userId])

  useEffect(() => {
    if (!userId) return

    const owner = captureOwner()
    let channel: RealtimeChannel | null = null
    let activeClient: any = null
    let disposed = false
    const isLive = () => !disposed && owner.isCurrent()

    const subscribe = async () => {
      const client = await getWorkingClient().catch(() => getRealtimeClient())
      if (!isLive() || !client?.channel || typeof client.channel !== 'function') return
      activeClient = client

      channel = client
        .channel(createRealtimeChannelName(`public:hype_events:${userId}`))
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'hype_events',
          },
          async (payload: any) => {
            if (!isLive()) return

            const eventId = payload?.new?.id
            const event = payload?.new?.metadata
              ? normalizeRealtimeHypeEvent(payload.new)
              : eventId
                ? await fetchHypeEvent(eventId).catch(() => null)
                : null

            if (isLive() && event) {
              ingestLiveRef.current(event)
            }
          }
        )
        .subscribe((subscriptionStatus: string) => {
          if (!isLive() || subscriptionStatus !== 'SUBSCRIBED') return
          // Inserts between the pending read and any join, first or later,
          // are only recoverable through another read.
          requestReconcileRef.current('reconnect')
        })
    }

    void subscribe()

    return () => {
      disposed = true
      if (channel) {
        activeClient?.removeChannel?.(channel)
      }
    }
  }, [captureOwner, userId])

  useEffect(() => () => {
    generationRef.current += 1
    clearStageTimers()
    clearStartupDelayTimer()
    clearPendingTimers()
    clearStrikes()
    if (edgeNoticeTimerRef.current !== null) window.clearTimeout(edgeNoticeTimerRef.current)
    soundRef.current.stopHypeCues()
  }, [clearPendingTimers, clearStageTimers, clearStartupDelayTimer, clearStrikes])

  const dismissCelebration = useCallback(() => {
    endStage()
  }, [endStage])

  const startCharge = useCallback(() => soundRef.current.startHypeCharge(), [])

  const value = useMemo<HypeContextValue>(() => ({
    status,
    loadingStatus,
    ringing,
    hypingMessageIds,
    activeCelebration,
    messageStrikes,
    edgeNotice,
    ringBell,
    hypeMessage,
    refreshStatus,
    dismissCelebration,
    confirmWaveDisplayed,
    dismissEdgeNotice: clearEdgeNotice,
    startCharge,
  }), [
    activeCelebration,
    clearEdgeNotice,
    confirmWaveDisplayed,
    dismissCelebration,
    edgeNotice,
    hypeMessage,
    hypingMessageIds,
    loadingStatus,
    messageStrikes,
    refreshStatus,
    ringBell,
    ringing,
    startCharge,
    status,
  ])

  return <HypeContext.Provider value={value}>{children}</HypeContext.Provider>
}

export function useHype() {
  const context = useContext(HypeContext)
  if (!context) {
    throw new Error('useHype must be used within a HypeProvider')
  }
  return context
}

export function useOptionalHype() {
  return useContext(HypeContext)
}
