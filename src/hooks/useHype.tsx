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
import { triggerHypePushNotification } from '../lib/push'
import { getNativeForegroundLifecycle, isNativeForegroundPresentationManaged } from '../lib/nativeAppBridge'
import { PERSONAL_BLOCKS_CHANGED_EVENT } from '../lib/personalBlocking'
import { createRealtimeChannelName } from '../lib/realtimeChannelName'
import {
  HALO_EDGE_NOTICE_MS,
  HALO_STRIKE_ARMED_MS,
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

const HYPE_STACK_WINDOW_MS = 60_000
const HYPE_STARTUP_ANIMATION_DELAY_MS = 2_000
// Both queues hold a full server page, so nothing acknowledged is dropped.
const HYPE_STARTUP_QUEUE_LIMIT = 50
const HYPE_QUIET_QUEUE_LIMIT = 50
const HYPE_PENDING_PAGE_SIZE = 50
const HYPE_ACTIVE_STRIKE_LIMIT = 20
const HYPE_STACK_ACTOR_LIMIT = 3
const HYPE_ACTOR_LOOKUP_LIMIT = 400
const HYPE_RECONCILE_MIN_INTERVAL_MS = 5_000
const HYPE_RECONCILE_RETRY_DELAYS_MS = [2_000, 6_000, 15_000]
// A delayed event older than this is re-read before it is shown.
const HYPE_AUTHORIZATION_FRESH_MS = 5_000
const HYPE_REVALIDATE_CONCURRENCY = 4
const HYPE_REVALIDATE_ATTEMPT_LIMIT = 2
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
  // 'live' is the room Wave stage; 'catchup' is the quiet summary card.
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
  dismissEdgeNotice: () => void
  startCharge: () => () => void
}

type HypeStack = {
  startedAt: number
  events: HypeEvent[]
  actors: HypeActorSummary[]
}

type StartupEntry = {
  event: HypeEvent
  source: 'live' | 'catchup'
  origin: HypeEventOrigin
  authorizedAt: number
}

type QuietEntry = {
  event: HypeEvent
  // When the caller last read this event with its own authorization;
  // 0 forces a fresh read before display.
  authorizedAt: number
  attempts: number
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

const isExpired = (event: HypeEvent) => new Date(event.expires_at).getTime() <= Date.now()

const isDocumentVisible = () =>
  typeof document === 'undefined' || document.visibilityState !== 'hidden'

const getActorName = (event: HypeEvent) =>
  event.metadata?.actor_display_name || event.metadata?.actor_username || 'Someone'

const mergeEvents = (current: HypeEvent[], incoming: HypeEvent[], limit: number) => {
  const ids = new Set(current.map(event => event.id))
  return [...current, ...incoming.filter(event => !ids.has(event.id))].slice(-limit)
}

// Re-reads delayed events through the caller's own authorization, a few at a
// time. A null read means access is gone; a failed read may be retried once.
const revalidateEntries = async (entries: QuietEntry[], isCurrent: () => boolean) => {
  const verified = new Map<string, HypeEvent>()
  const failedIds = new Set<string>()
  let cursor = 0

  const worker = async () => {
    while (cursor < entries.length && isCurrent()) {
      const entry = entries[cursor]
      cursor += 1
      try {
        const fresh = await fetchHypeEvent(entry.event.id)
        if (fresh && fresh.id === entry.event.id && !isExpired(fresh)) verified.set(fresh.id, fresh)
      } catch {
        failedIds.add(entry.event.id)
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(HYPE_REVALIDATE_CONCURRENCY, entries.length) }, worker)
  )
  return { verified, failedIds }
}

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
  const startupQueueRef = useRef<StartupEntry[]>([])
  const quietQueueRef = useRef<QuietEntry[]>([])
  const quietFlushInFlightRef = useRef(false)
  const quietFlushAgainRef = useRef(false)
  const startupDelayTimerRef = useRef<number | null>(null)
  const strikesRef = useRef<ReadonlyMap<string, HypeMessageStrike>>(EMPTY_STRIKES)
  const strikeTimersRef = useRef<Map<string, number>>(new Map())
  const recentStrikeTimesRef = useRef<number[]>([])
  const edgeNoticeRef = useRef<HypeEdgeNotice | null>(null)
  const edgeNoticeTimerRef = useRef<number | null>(null)
  const pendingLoadedForUserRef = useRef<string | null>(null)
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

  // Stops every running effect and cue without touching queued quiet events.
  const stopLiveEffects = useCallback(() => {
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
    const currentUserId = userIdRef.current
    if (currentUserId) {
      rememberLocalHypeReceipts(currentUserId, freshEvents)
    }
    void markHypeEventsPlayed(ids).catch(() => undefined)
  }, [])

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

  // Quiet catch-up: one summary card, never a stage and never a cue. Callers
  // only pass events the caller has just been authorized to read.
  const showQuietCard = useCallback((events: HypeEvent[]) => {
    // On these iPhones the notification coordinator already decides whether
    // the user sees an in-app alert or a push, including on cold open.
    if (isNativeForegroundPresentationManaged()) return
    const freshEvents = events.filter(event => !isExpired(event) && !isLocallyBlocked(event))
    if (!freshEvents.length) return

    const current = celebrationRef.current
    // Uncapped: every event that reaches the card was acknowledged, so the
    // card's total has to count all of them.
    const cardEvents = current?.mode === 'catchup'
      ? mergeEvents(current.events, freshEvents, Number.POSITIVE_INFINITY)
      : freshEvents
    clearStageTimers()
    celebrationKeyRef.current += 1
    commitCelebration({
      key: celebrationKeyRef.current,
      mode: 'catchup',
      origin: 'remote',
      intensity: cardEvents.length,
      pulse: 0,
      startedAt: Date.now(),
      leaving: false,
      events: cardEvents,
      latestEvent: cardEvents[cardEvents.length - 1],
      actors: [],
    })
    stageEndTimerRef.current = window.setTimeout(() => {
      stageEndTimerRef.current = null
      commitCelebration(null)
    }, getHypeDisplayDurationMs({ mode: 'catchup', intensity: cardEvents.length }))
  }, [clearStageTimers, commitCelebration, isLocallyBlocked])

  // Returns the events that fit. An event that does not fit is left
  // unacknowledged so a later pending read can still deliver it.
  const enqueueQuiet = useCallback((entries: QuietEntry[]) => {
    const queuedIds = new Set(quietQueueRef.current.map(entry => entry.event.id))
    const accepted: HypeEvent[] = []
    const added: QuietEntry[] = []
    let room = HYPE_QUIET_QUEUE_LIMIT - quietQueueRef.current.length

    entries.forEach(entry => {
      if (isExpired(entry.event)) return
      if (queuedIds.has(entry.event.id)) {
        accepted.push(entry.event)
        return
      }
      if (room <= 0) return
      room -= 1
      queuedIds.add(entry.event.id)
      added.push(entry)
      accepted.push(entry.event)
    })

    if (added.length) quietQueueRef.current = [...quietQueueRef.current, ...added]
    return accepted
  }, [])

  const flushQuietQueueRef = useRef<() => void>(() => undefined)

  const flushQuietQueue = useCallback(() => {
    if (!presentationReadyRef.current || !isDocumentVisible()) return
    if (celebrationRef.current?.mode === 'live') return
    if (quietFlushInFlightRef.current) {
      quietFlushAgainRef.current = true
      return
    }

    const entries = quietQueueRef.current.filter(entry => !isExpired(entry.event))
    quietQueueRef.current = []
    if (!entries.length) return

    const now = Date.now()
    const isFresh = (entry: QuietEntry) =>
      entry.authorizedAt > 0 && now - entry.authorizedAt <= HYPE_AUTHORIZATION_FRESH_MS
    const stale = entries.filter(entry => !isFresh(entry))
    if (!stale.length) {
      showQuietCard(entries.map(entry => entry.event))
      return
    }

    const owner = captureOwner()
    const privacyRevision = privacyRevisionRef.current
    quietFlushInFlightRef.current = true
    void revalidateEntries(stale, owner.isCurrent).then(({ verified, failedIds }) => {
      if (!owner.isCurrent()) return
      quietFlushInFlightRef.current = false

      // A read authorized before a block cannot undo the subsequent purge.
      // Retry unaffected entries through a new caller-authorized read.
      if (privacyRevision !== privacyRevisionRef.current) {
        enqueueQuiet(entries.filter(entry => !isLocallyBlocked(entry.event)).map(entry => ({ ...entry, authorizedAt: 0 })))
        quietFlushAgainRef.current = false
        flushQuietQueueRef.current()
        return
      }

      const verifiedAt = Date.now()
      const ready: QuietEntry[] = []
      const retry: QuietEntry[] = []
      entries.forEach(entry => {
        if (isFresh(entry)) {
          ready.push(entry)
          return
        }
        const fresh = verified.get(entry.event.id)
        if (fresh) {
          ready.push({ event: fresh, authorizedAt: verifiedAt, attempts: 0 })
        } else if (failedIds.has(entry.event.id) && entry.attempts + 1 < HYPE_REVALIDATE_ATTEMPT_LIMIT) {
          retry.push({ ...entry, attempts: entry.attempts + 1 })
        }
        // Anything else is no longer readable by this caller and is dropped.
      })

      const blocked = !isDocumentVisible() || celebrationRef.current?.mode === 'live'
      quietQueueRef.current = [
        ...(blocked ? ready : []),
        ...retry,
        ...quietQueueRef.current,
      ].slice(-HYPE_QUIET_QUEUE_LIMIT)
      if (!blocked) showQuietCard(ready.map(entry => entry.event))

      if (quietFlushAgainRef.current) {
        quietFlushAgainRef.current = false
        flushQuietQueueRef.current()
      }
    })
  }, [captureOwner, enqueueQuiet, isLocallyBlocked, showQuietCard])
  flushQuietQueueRef.current = flushQuietQueue

  const endStage = useCallback(() => {
    clearStageTimers()
    commitCelebration(null)
    flushQuietQueue()
  }, [clearStageTimers, commitCelebration, flushQuietQueue])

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

  const presentWave = useCallback((event: HypeEvent, origin: HypeEventOrigin) => {
    const now = Date.now()
    const actor = resolveActor(event)
    const previousStack = stackRef.current
    const continuing = Boolean(previousStack && now - previousStack.startedAt <= HYPE_STACK_WINDOW_MS)
    const stackActors = [
      ...(continuing && previousStack ? previousStack.actors : []).filter(item => (
        item.id ? item.id !== actor.id : item.name !== actor.name
      )),
      actor,
    ].slice(-HYPE_STACK_ACTOR_LIMIT)
    const stack: HypeStack = {
      startedAt: continuing && previousStack ? previousStack.startedAt : now,
      events: continuing && previousStack ? [...previousStack.events, event] : [event],
      actors: stackActors,
    }
    stackRef.current = stack

    const intensity = stack.events.length
    const prefersReducedMotion = reducedMotionRef.current
    const stageMs = getHypeDisplayDurationMs({ mode: 'live', intensity, prefersReducedMotion })
    const current = celebrationRef.current

    if (current?.mode === 'live' && continuing) {
      // Same-window stack: the running stage keeps its timeline and release
      // moment. The newcomer joins the buildup, or pops an encore after it.
      commitCelebration({
        ...current,
        intensity,
        pulse: current.pulse + 1,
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
      if (current?.mode === 'catchup') {
        // The live Wave takes the stage; the summary returns once it lands.
        enqueueQuiet(current.events.map(cardEvent => ({ event: cardEvent, authorizedAt: now, attempts: 0 })))
      }
      celebrationKeyRef.current += 1
      stageStartedAtRef.current = now
      commitCelebration({
        key: celebrationKeyRef.current,
        mode: 'live',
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
      soundRef.current.playHypeWave({ startedAt: now })
    }
  }, [clearEdgeNotice, commitCelebration, enqueueQuiet, resolveActor, scheduleWaveEnd])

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
    // The row may start the Strike until the armed window closes; the entry
    // then outlives one full play so removal never cuts a running Strike.
    strikeTimersRef.current.set(event.id, window.setTimeout(() => {
      strikeTimersRef.current.delete(event.id)
      if (strikesRef.current.get(messageId)?.eventId !== event.id) return
      const remaining = new Map(strikesRef.current)
      remaining.delete(messageId)
      commitStrikes(remaining)
    }, HALO_STRIKE_ARMED_MS + HALO_STRIKE_STAGE_MS))

    if (origin === 'remote' && celebrationRef.current?.mode !== 'live') {
      if (edgeNoticeTimerRef.current !== null) window.clearTimeout(edgeNoticeTimerRef.current)
      celebrationKeyRef.current += 1
      const notice: HypeEdgeNotice = {
        key: celebrationKeyRef.current,
        eventId: event.id,
        messageId,
        actorName: strike.actorName,
        forAuthor,
      }
      edgeNoticeRef.current = notice
      setEdgeNotice(notice)
      edgeNoticeTimerRef.current = window.setTimeout(() => {
        edgeNoticeTimerRef.current = null
        edgeNoticeRef.current = null
        setEdgeNotice(null)
      }, HALO_EDGE_NOTICE_MS)
    }

    soundRef.current.playHypeStrike({ author: forAuthor, stampOnly })
  }, [commitStrikes])

  const presentLive = useCallback((event: HypeEvent, origin: HypeEventOrigin) => {
    if (isExpired(event) || isLocallyBlocked(event)) return
    if (origin === 'remote' && isNativeForegroundPresentationManaged()) {
      const lifecycle = getNativeForegroundLifecycle()
      const view = new URLSearchParams(window.location.search).get('view') ?? 'chat'
      // An active chat plays the actual Wave or Strike. Elsewhere, only the
      // notification coordinator may alert the recipient about this event.
      if (!lifecycle?.active || view !== 'chat' || Date.parse(event.created_at) < lifecycle.activeSince) return
    }
    if (event.event_type === 'message') {
      presentStrike(event, origin)
    } else {
      presentWave(event, origin)
    }
  }, [isLocallyBlocked, presentStrike, presentWave])

  // Returns the events that fit; see enqueueQuiet.
  const queueStartupEntries = useCallback((entries: StartupEntry[]) => {
    const queuedIds = new Set(startupQueueRef.current.map(entry => entry.event.id))
    const accepted: HypeEvent[] = []
    const added: StartupEntry[] = []
    let room = HYPE_STARTUP_QUEUE_LIMIT - startupQueueRef.current.length

    entries.forEach(entry => {
      if (isExpired(entry.event)) return
      if (queuedIds.has(entry.event.id)) {
        accepted.push(entry.event)
        return
      }
      if (room <= 0) return
      room -= 1
      queuedIds.add(entry.event.id)
      added.push(entry)
      accepted.push(entry.event)
    })

    if (added.length) startupQueueRef.current = [...startupQueueRef.current, ...added]
    return accepted
  }, [])

  const flushStartupQueue = useCallback(() => {
    const entries = startupQueueRef.current.filter(entry => !isExpired(entry.event))
    startupQueueRef.current = []
    if (!entries.length) return

    const visible = isDocumentVisible()
    const quietEntries: QuietEntry[] = []
    entries.forEach(entry => {
      if (entry.source === 'live' && visible) {
        presentLive(entry.event, entry.origin)
      } else {
        quietEntries.push({
          event: entry.event,
          authorizedAt: visible ? entry.authorizedAt : 0,
          attempts: 0,
        })
      }
    })
    enqueueQuiet(quietEntries)
    flushQuietQueue()
  }, [enqueueQuiet, flushQuietQueue, presentLive])

  // `immediate` (the sender's own returned event) skips only the foreground
  // startup delay. Visibility governs every event.
  const ingestLive = useCallback((
    event: HypeEvent,
    options: { immediate?: boolean; origin?: HypeEventOrigin } = {}
  ) => {
    if (isExpired(event) || isLocallyBlocked(event)) return

    const currentUserId = userIdRef.current
    const localReceiptIds = currentUserId ? getLocalHypeReceiptIds(currentUserId) : new Set<string>()
    if (handledEventIdsRef.current.has(event.id) || localReceiptIds.has(event.id)) {
      recordPlayed([event])
      return
    }

    const origin = options.origin
      ?? (event.actor_id && event.actor_id === currentUserId ? 'self' : 'remote')

    if (!isDocumentVisible()) {
      // Backgrounded: it may join the quiet summary on return, after a fresh
      // authorized read.
      recordPlayed(enqueueQuiet([{ event, authorizedAt: 0, attempts: 0 }]))
      return
    }

    if (!options.immediate && !presentationReadyRef.current) {
      recordPlayed(queueStartupEntries([{ event, source: 'live', origin, authorizedAt: Date.now() }]))
      return
    }

    recordPlayed([event])
    presentLive(event, origin)
  }, [enqueueQuiet, isLocallyBlocked, presentLive, queueStartupEntries, recordPlayed])

  // Returns whether the read delivered anything new that this client kept.
  const ingestPending = useCallback((events: HypeEvent[]) => {
    const currentUserId = userIdRef.current
    const localReceiptIds = currentUserId ? getLocalHypeReceiptIds(currentUserId) : new Set<string>()
    const skippedEvents: HypeEvent[] = []
    const freshEvents: HypeEvent[] = []

    events.forEach(event => {
      if (isExpired(event) || isLocallyBlocked(event)) return

      if (handledEventIdsRef.current.has(event.id) || localReceiptIds.has(event.id)) {
        skippedEvents.push(event)
        return
      }

      freshEvents.push(event)
    })

    if (skippedEvents.length) {
      recordPlayed(skippedEvents)
    }

    if (!freshEvents.length) return false

    const authorizedAt = Date.now()
    if (!presentationReadyRef.current) {
      const queued = queueStartupEntries(freshEvents.map(event => ({
        event,
        source: 'catchup',
        origin: 'remote',
        authorizedAt,
      })))
      recordPlayed(queued)
      return queued.length > 0
    }

    const accepted = enqueueQuiet(freshEvents.map(event => ({ event, authorizedAt, attempts: 0 })))
    recordPlayed(accepted)
    flushQuietQueue()
    return accepted.length > 0
  }, [enqueueQuiet, flushQuietQueue, isLocallyBlocked, queueStartupEntries, recordPlayed])

  const ingestLiveRef = useRef(ingestLive)
  const ingestPendingRef = useRef(ingestPending)
  ingestLiveRef.current = ingestLive
  ingestPendingRef.current = ingestPending

  // Bounded reconciliation of missed events. A trigger that lands while a
  // read is running or inside the cooldown becomes one trailing read. The
  // loaded flag is only set after a successful read, and a failed read never
  // touches queued events.
  const requestReconcileRef = useRef<(reason: ReconcileReason) => void>(() => undefined)

  const runReconcile = useCallback(() => {
    const owner = captureOwner()
    if (!owner.userId || pendingInFlightRef.current) return

    if (pendingTrailingTimerRef.current !== null) {
      window.clearTimeout(pendingTrailingTimerRef.current)
      pendingTrailingTimerRef.current = null
    }
    pendingInFlightRef.current = true
    pendingTrailingRef.current = false

    const attempt = (attemptIndex: number) => {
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
          const hadFresh = ingestPendingRef.current(events)

          // A full page that still held new events may have more behind it.
          const wantsMore = hadFresh && events.length >= HYPE_PENDING_PAGE_SIZE
          if (pendingTrailingRef.current || wantsMore) {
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
    if (!userIdRef.current || messagesLoadingRef.current) return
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
    startupQueueRef.current = []
    quietQueueRef.current = []
    quietFlushInFlightRef.current = false
    quietFlushAgainRef.current = false
    pendingLoadedForUserRef.current = null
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
      celebrate()

      ingestLiveRef.current(event, { immediate: true, origin: 'self' })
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
      celebrate()

      ingestLiveRef.current(event, { immediate: true, origin: 'self' })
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
      startupQueueRef.current = []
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
    if (!presentationReady) return
    flushStartupQueue()
    flushQuietQueue()
  }, [flushQuietQueue, flushStartupQueue, presentationReady])

  // Backgrounding stops stages and cues; returning is quiet and reconciles.
  useEffect(() => {
    if (!userId || typeof document === 'undefined') return

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' ||
        (isNativeForegroundPresentationManaged() && !getNativeForegroundLifecycle()?.active)) {
        stopLiveEffects()
        return
      }
      flushQuietQueue()
      requestReconcile('resume')
      void refreshStatus().catch(() => undefined)
    }
    const handleOnline = () => requestReconcile('reconnect')

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('shadowchat:native-notification-lifecycle', handleVisibility)
    window.addEventListener('online', handleOnline)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('shadowchat:native-notification-lifecycle', handleVisibility)
      window.removeEventListener('online', handleOnline)
    }
  }, [flushQuietQueue, refreshStatus, requestReconcile, stopLiveEffects, userId])

  // A new personal block removes that person from everything shown or held.
  // Blocks made by the other person are caught by the fresh reads above.
  const purgePerson = useCallback((matches: HypePersonMatcher) => {
    const matchesEvent = (event: HypeEvent) => matches(event.actor_id, event.message_author_id)

    startupQueueRef.current = startupQueueRef.current.filter(entry => !matchesEvent(entry.event))
    quietQueueRef.current = quietQueueRef.current.filter(entry => !matchesEvent(entry.event))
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
    dismissEdgeNotice: clearEdgeNotice,
    startCharge,
  }), [
    activeCelebration,
    clearEdgeNotice,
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
