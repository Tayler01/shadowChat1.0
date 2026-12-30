import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, TouchEvent as ReactTouchEvent } from 'react'
import {
  canStartMessageFocusGesture,
  reduceMessageFocus,
  type MessageFocusCloseReason,
  type MessageFocusEvent,
  type MessageFocusMode,
  type MessageFocusSource,
  type MessageFocusState,
} from './messageFocusModel'

// The single owner of Message Focus. Every messaging surface shares this store,
// so a rail, a menu, a picker and a reply focus can never be open for two
// messages (or stacked for one) at the same time.
let focusState: MessageFocusState | null = null
const stateListeners = new Set<() => void>()

export type MessageFocusCloseEvent = {
  key: string
  mode: MessageFocusMode
  reason: MessageFocusCloseReason
}
const closeListeners = new Set<(event: MessageFocusCloseEvent) => void>()

const dispatch = (event: MessageFocusEvent) => {
  const next = reduceMessageFocus(focusState, event)
  if (next === focusState) return
  focusState = next
  stateListeners.forEach(listener => listener())
}

const subscribe = (listener: () => void) => {
  stateListeners.add(listener)
  return () => {
    stateListeners.delete(listener)
  }
}

export const getMessageFocusState = () => focusState

// Back dismisses Message Focus before it navigates. While focus is open the
// store owns one history entry on top of the current route (same URL, the
// router's own state copied through). Back pops that entry and only closes the
// overlay; closing any other way pops the entry itself, so repeat opens never
// stack entries and the route underneath is untouched.
const HISTORY_MARKER = 'shadowchatMessageFocus'
const HISTORY_RELEASE_TIMEOUT_MS = 400

let historyPhase: 'none' | 'owned' | 'releasing' = 'none'
let ownedEntry: { token: string; length: number; href: string } | null = null
let historyTokenSequence = 0
let historyReleaseScheduled = false
let historyReleaseTimer: number | null = null
let globalListenersInstalled = false
const afterReleaseCallbacks: Array<() => void> = []

const canUseHistory = () => typeof window !== 'undefined' && typeof window.history?.pushState === 'function'

const readHistoryState = (): Record<string, unknown> => {
  const state = window.history.state
  return typeof state === 'object' && state !== null ? state as Record<string, unknown> : {}
}

// Routers copy history.state into the entries they push, marker included, so
// the marker alone does not prove the current entry is still the owned one.
const ownsCurrentHistoryEntry = () => Boolean(
  ownedEntry &&
  readHistoryState()[HISTORY_MARKER] === ownedEntry.token &&
  window.history.length === ownedEntry.length &&
  window.location.href === ownedEntry.href
)

const flushAfterRelease = () => {
  afterReleaseCallbacks.splice(0).forEach(callback => callback())
}

const acquireHistoryEntry = () => {
  if (!canUseHistory() || historyPhase !== 'none') return
  const token = `${Date.now().toString(36)}-${++historyTokenSequence}`
  try {
    window.history.pushState({ ...readHistoryState(), [HISTORY_MARKER]: token }, '')
  } catch {
    // History is unavailable (sandboxed frame, rate limit): Back keeps its default.
    return
  }
  ownedEntry = { token, length: window.history.length, href: window.location.href }
  historyPhase = 'owned'
}

const clearHistoryReleaseTimer = () => {
  if (historyReleaseTimer !== null) {
    window.clearTimeout(historyReleaseTimer)
    historyReleaseTimer = null
  }
}

// Deferred actions belong to the route the overlay was opened on. They are
// dropped, not run somewhere else, when that route is no longer current.
const settleAfterRelease = (routeIntact: boolean) => {
  if (routeIntact) flushAfterRelease()
  else afterReleaseCallbacks.length = 0
}

// A router may copy our marker while pushing another entry. URL and length
// are part of ownership too; never keep treating that new route as our entry.
const hasLeftOwnedEntry = () => Boolean(ownedEntry && !ownsCurrentHistoryEntry())

const finishHistoryRelease = () => {
  clearHistoryReleaseTimer()
  // The owned entry shared its route's URL, so landing anywhere else means a
  // Back or a navigation got in between.
  const routeIntact = Boolean(ownedEntry && window.location.href === ownedEntry.href &&
    readHistoryState()[HISTORY_MARKER] !== ownedEntry.token)
  historyPhase = 'none'
  ownedEntry = null
  settleAfterRelease(routeIntact)
  // Focus was opened again while the previous entry was still being removed.
  if (focusState) acquireHistoryEntry()
}

// No popstate arrived in time. Without proof that Back completed, a deferred
// navigation could be popped by the late traversal, so nothing deferred runs.
const handleHistoryReleaseTimeout = () => {
  historyReleaseTimer = null
  if (historyPhase !== 'releasing') return
  if (hasLeftOwnedEntry()) {
    finishHistoryRelease()
    return
  }
  // Still on the owned entry. It stays owned: a late popstate only finds
  // nothing to close, and the next open reuses the entry instead of stacking.
  afterReleaseCallbacks.length = 0
  historyPhase = 'owned'
}

const releaseHistoryEntry = () => {
  historyReleaseScheduled = false
  if (focusState || historyPhase === 'none') {
    // Reopened within the same turn (the entry is reused), or nothing is owned.
    flushAfterRelease()
    return
  }
  if (historyPhase !== 'owned') return
  if (!ownsCurrentHistoryEntry()) {
    // Something navigated on top of the entry or rewrote it. It is no longer
    // this overlay's to remove; popping now would undo that navigation.
    const routeIntact = Boolean(ownedEntry && window.location.href === ownedEntry.href)
    historyPhase = 'none'
    ownedEntry = null
    settleAfterRelease(routeIntact)
    return
  }
  historyPhase = 'releasing'
  historyReleaseTimer = window.setTimeout(handleHistoryReleaseTimeout, HISTORY_RELEASE_TIMEOUT_MS)
  window.history.back()
}

const scheduleHistoryRelease = () => {
  if (historyReleaseScheduled) return
  historyReleaseScheduled = true
  // After the current event turn, so an open that follows a close in the same
  // tap reuses the entry instead of racing a traversal.
  void Promise.resolve().then(releaseHistoryEntry)
}

const handleFocusPopState = () => {
  if (historyPhase === 'releasing') {
    // The app also dispatches popstate itself; only an entry change counts.
    if (hasLeftOwnedEntry()) finishHistoryRelease()
    return
  }
  if (historyPhase !== 'owned' || ownsCurrentHistoryEntry()) return
  // Back, or a route change, already left the entry: only the overlay closes.
  historyPhase = 'none'
  ownedEntry = null
  closeMessageFocus('history')
}

const handleFocusVisibilityChange = () => {
  if (document.visibilityState === 'hidden') closeMessageFocus('background')
}

const handleFocusPageHide = () => {
  // The document is going away; a traversal must not start during unload.
  if (historyPhase === 'owned') {
    historyPhase = 'none'
    ownedEntry = null
  }
  closeMessageFocus('background')
}

const installGlobalListeners = () => {
  if (globalListenersInstalled || typeof window === 'undefined') return
  globalListenersInstalled = true
  window.addEventListener('popstate', handleFocusPopState)
  window.addEventListener('pagehide', handleFocusPageHide)
  document.addEventListener('visibilitychange', handleFocusVisibilityChange)
}

export function openMessageFocus(key: string, source: MessageFocusSource = 'trigger') {
  dispatch({ type: 'open', key, source })
  if (!focusState) return
  installGlobalListeners()
  acquireHistoryEntry()
}

export function showMessageFocusPicker(key: string) {
  dispatch({ type: 'show-picker', key })
}

export function showMessageFocusActions(key: string) {
  dispatch({ type: 'show-actions', key })
}

export function showMessageFocusReply(key: string) {
  dispatch({ type: 'show-reply', key })
}

// afterRelease runs once the overlay's history entry is gone. Anything that may
// navigate goes there, so its own entry lands on the route instead of on top of
// an entry that is about to be popped.
export function closeMessageFocus(
  reason: MessageFocusCloseReason = 'dismiss',
  key?: string,
  afterRelease?: () => void
) {
  const closing = focusState
  if (!closing || (key !== undefined && key !== closing.key)) {
    afterRelease?.()
    return
  }
  if (afterRelease) afterReleaseCallbacks.push(afterRelease)
  dispatch({ type: 'close', key })
  closeListeners.forEach(listener => listener({ key: closing.key, mode: closing.mode, reason }))
  scheduleHistoryRelease()
}

export function subscribeMessageFocusClose(listener: (event: MessageFocusCloseEvent) => void) {
  closeListeners.add(listener)
  return () => {
    closeListeners.delete(listener)
  }
}

const getNullSnapshot = () => null
const getFalseSnapshot = () => false

// Returns the mode only for the message that owns the overlay, so opening
// focus re-renders that one row instead of the whole feed.
export function useMessageFocusMode(key: string): MessageFocusMode | null {
  return useSyncExternalStore(
    subscribe,
    () => (focusState?.key === key ? focusState.mode : null),
    getNullSnapshot
  )
}

export function useMessageFocusSource(key: string): MessageFocusSource | null {
  return useSyncExternalStore(
    subscribe,
    () => (focusState?.key === key ? focusState.source : null),
    getNullSnapshot
  )
}

// True while a message is lifted above the real composer for a reply.
export function useMessageReplyFocusActive(): boolean {
  return useSyncExternalStore(subscribe, () => focusState?.mode === 'reply', getFalseSnapshot)
}

export function useMessageFocusCloseListener(listener: (event: MessageFocusCloseEvent) => void) {
  const listenerRef = useRef(listener)
  listenerRef.current = listener
  useEffect(() => subscribeMessageFocusClose(event => listenerRef.current(event)), [])
}

const UNUSABLE_ANCESTOR_SELECTOR = '[inert], [aria-hidden="true"], [hidden], fieldset:disabled'

// A composer the person can actually see and type in: enabled, and with no
// hidden, inert or aria-hidden ancestor.
const isUsableComposerField = (field: HTMLTextAreaElement) => {
  if (field.disabled || field.readOnly || !field.isConnected) return false
  if (field.closest(UNUSABLE_ANCESTOR_SELECTOR)) return false
  const visibility = window.getComputedStyle(field).visibility
  if (visibility === 'hidden' || visibility === 'collapse') return false
  for (let element: HTMLElement | null = field; element; element = element.parentElement) {
    if (window.getComputedStyle(element).display === 'none') return false
  }
  return true
}

// Focuses the surface's one real composer. Call it synchronously inside the
// tap that starts a reply: iOS only raises the keyboard for focus that happens
// within the user gesture. Returns false, without touching focus, when there
// is no usable composer; a hidden field is never focused as a fallback.
export function focusMessageComposer(cacheKey: string, root: ParentNode = document): boolean {
  const field = Array.from(
    root.querySelectorAll<HTMLTextAreaElement>(`textarea[name="message-composer-${cacheKey}"]`)
  ).find(isUsableComposerField)
  if (!field) return false
  field.focus({ preventScroll: true })
  return document.activeElement === field
}

// True when the caret is in a usable real composer, i.e. reply focus can lift
// the message above it.
export function isMessageComposerFocused(): boolean {
  const active = typeof document !== 'undefined' ? document.activeElement : null
  return active instanceof HTMLTextAreaElement &&
    Boolean(active.closest('[data-message-composer-surface="true"]')) &&
    isUsableComposerField(active)
}

const CARET_SETTLE_MS = 90

// Composer side of reply focus. The composer stays the single owner of its
// draft, attachments and reply target; this only ties their lifetime to the
// lifted message and keeps the caret with the field while the keyboard moves it.
export function useComposerReplyFocus({
  replyId,
  fieldRef,
  isDraftEmpty,
  onCancelReply,
}: {
  replyId: string | undefined
  fieldRef: { current: HTMLTextAreaElement | null }
  isDraftEmpty: () => boolean
  onCancelReply?: () => void
}): boolean {
  const replyFocusActive = useMessageReplyFocusActive() && Boolean(replyId)
  const replyIdRef = useRef(replyId)
  const isDraftEmptyRef = useRef(isDraftEmpty)
  const onCancelReplyRef = useRef(onCancelReply)
  isDraftEmptyRef.current = isDraftEmpty
  onCancelReplyRef.current = onCancelReply

  // Sent, queued or cancelled: the reply target is gone, so is the focus.
  useEffect(() => {
    const previous = replyIdRef.current
    replyIdRef.current = replyId
    if (previous && !replyId && focusState?.mode === 'reply') closeMessageFocus('reply-ended')
  }, [replyId])

  useEffect(() => () => {
    if (replyIdRef.current && focusState?.mode === 'reply') closeMessageFocus('reply-ended')
  }, [])

  // Dismissing the lifted message abandons an untouched reply. Once there is
  // text or an attachment the reply target stays, shown by the composer itself.
  useMessageFocusCloseListener(event => {
    if (event.mode !== 'reply' || event.reason !== 'dismiss') return
    if (replyIdRef.current && isDraftEmptyRef.current()) onCancelReplyRef.current?.()
  })

  // The footer that holds the field moves when the keyboard opens. Re-applying
  // the unchanged selection once the viewport settles asks the browser to draw
  // the caret where the field now is. Skipped mid-composition.
  useEffect(() => {
    const viewport = typeof window !== 'undefined' ? window.visualViewport : null
    if (!viewport?.addEventListener) return
    let timer: number | null = null
    let composing = false
    const refreshCaret = () => {
      timer = null
      const field = fieldRef.current
      if (!field || composing || document.activeElement !== field) return
      try {
        field.setSelectionRange(field.selectionStart, field.selectionEnd, field.selectionDirection ?? undefined)
      } catch {
        // Selection is unavailable on a detached or disabled field.
      }
    }
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(refreshCaret, CARET_SETTLE_MS)
    }
    const startComposition = () => { composing = true }
    const endComposition = () => { composing = false }
    viewport.addEventListener('resize', schedule)
    document.addEventListener('compositionstart', startComposition, true)
    document.addEventListener('compositionend', endComposition, true)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      viewport.removeEventListener('resize', schedule)
      document.removeEventListener('compositionstart', startComposition, true)
      document.removeEventListener('compositionend', endComposition, true)
    }
  }, [fieldRef])

  return replyFocusActive
}

const HOLD_MS = 450
const HOLD_MOVE_CANCEL_PX = 10

type HoldState = {
  timerId: number
  pointerId: number | null
  touching: boolean
  x: number
  y: number
}

// Touch long-hold and desktop right-click on inert bubble content. Links,
// media controls and the radial image gesture keep their own interactions.
export function useMessageFocusGestures(key: string, options: { disabled?: boolean; trigger?: boolean } = {}) {
  const disabled = Boolean(options.disabled)
  const isTrigger = Boolean(options.trigger)
  const consumedClickRef = useRef(false)
  const touchPressRef = useRef(false)
  const holdRef = useRef<HoldState | null>(null)

  const cancelHold = useCallback(() => {
    if (holdRef.current) window.clearTimeout(holdRef.current.timerId)
    holdRef.current = null
  }, [])

  useEffect(() => cancelHold, [cancelHold, disabled, key])

  const beginHold = useCallback((pointerId: number | null, x: number, y: number) => {
    holdRef.current = {
      pointerId,
      touching: false,
      x,
      y,
      timerId: window.setTimeout(() => {
        if (holdRef.current?.pointerId !== pointerId) return
        holdRef.current = null
        consumedClickRef.current = true
        window.getSelection?.()?.removeAllRanges()
        openMessageFocus(key, 'hold')
      }, HOLD_MS),
    }
  }, [key])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    cancelHold()
    consumedClickRef.current = false
    touchPressRef.current = event.pointerType !== 'mouse'
    if (disabled || event.pointerType === 'mouse' || event.isPrimary === false) return
    if (!isTrigger && !canStartMessageFocusGesture(event.target, event.currentTarget)) return
    beginHold(event.pointerId, event.clientX, event.clientY)
  }, [beginHold, cancelHold, disabled, isTrigger])

  const onTouchStart = useCallback((event: ReactTouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) return cancelHold()
    if (disabled || (!isTrigger && !canStartMessageFocusGesture(event.target, event.currentTarget))) return
    // WebKit may cancel a touch pointer while the finger is stationary, or
    // omit pointerdown. Keep a single timer and follow the real touch until
    // it travels, ends or is cancelled. Do not block native scrolling.
    if (!holdRef.current) {
      consumedClickRef.current = false
      touchPressRef.current = true
      beginHold(null, event.touches[0].clientX, event.touches[0].clientY)
    }
    if (holdRef.current) holdRef.current.touching = true
  }, [beginHold, cancelHold, disabled, isTrigger])

  const checkMovement = useCallback((x: number, y: number) => {
    const hold = holdRef.current
    if (hold && Math.hypot(x - hold.x, y - hold.y) > HOLD_MOVE_CANCEL_PX) {
      if (isTrigger) consumedClickRef.current = true
      cancelHold()
    }
  }, [cancelHold, isTrigger])

  const finishPress = useCallback((pointerId: number | null) => {
    const tap = isTrigger && touchPressRef.current && holdRef.current?.pointerId === pointerId
    cancelHold()
    if (!tap) return
    // WebKit can suppress the compatibility click after pointerdown is
    // prevented to retain composer focus. Complete a genuine touch tap here,
    // and consume any click another browser does emit so it cannot toggle twice.
    consumedClickRef.current = true
    if (focusState?.key === key && focusState.mode !== 'reply') closeMessageFocus('dismiss', key)
    else openMessageFocus(key, 'tap')
  }, [cancelHold, isTrigger, key])

  const onContextMenu = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (disabled || (!isTrigger && !canStartMessageFocusGesture(event.target, event.currentTarget))) return
    event.preventDefault()
    if (touchPressRef.current && !holdRef.current) return
    const selection = window.getSelection?.()
    if (!isTrigger && selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) {
      selection.removeAllRanges()
    }
    cancelHold()
    if (touchPressRef.current) consumedClickRef.current = true
    openMessageFocus(key, touchPressRef.current ? 'hold' : 'contextmenu')
  }, [cancelHold, disabled, isTrigger, key])

  const cancelPointer = () => {
    if (!holdRef.current?.touching) cancelHold()
  }
  return {
    onPointerDown,
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      if (holdRef.current?.pointerId === event.pointerId) checkMovement(event.clientX, event.clientY)
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => finishPress(event.pointerId),
    onTouchStart,
    onTouchMove: (event: ReactTouchEvent<HTMLElement>) => {
      if (event.touches.length !== 1) return cancelHold()
      checkMovement(event.touches[0].clientX, event.touches[0].clientY)
    },
    // Mobile WebKit can retarget pointerup to the row while touchend
    // still reaches the bubble or dots. Consume that release once, before
    // the pending timer can misclassify a quick tap as a held press.
    onTouchEnd: () => {
      const hold = holdRef.current
      if (hold && touchPressRef.current) finishPress(hold.pointerId)
    },
    onTouchCancel: cancelHold,
    onPointerCancel: cancelPointer,
    onPointerLeave: cancelPointer,
    onContextMenu,
    onClickCapture: (event: ReactMouseEvent<HTMLElement>) => {
      if (!consumedClickRef.current) return
      consumedClickRef.current = false
      if (event.detail === 0) return // Keyboard and assistive activation remain usable.
      event.preventDefault()
      event.stopPropagation()
    },
  }
}
