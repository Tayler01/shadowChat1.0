import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, HTMLAttributes, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode, TouchEvent as ReactTouchEvent } from 'react'
import { createPortal } from 'react-dom'
import type { LucideIcon } from 'lucide-react'
import { Heart, Maximize2, Share2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { ReactorButton, type ReactionTarget } from '../reactions/ReactorButton'
import './chat-image-radial-heart.css'

type ChatImageQuickAction = 'share' | 'heart' | 'open'
type ChatImageActionSide = 'left' | 'right'
type ChatImageActionConfig = {
  id: ChatImageQuickAction
  label: string
  x: number
  y: number
  icon: LucideIcon
}

type ChatImageRadialHeartProps = {
  children: ReactNode
  hearted?: boolean
  heartCount?: number
  reactionTarget?: ReactionTarget
  disabled?: boolean
  tiltSide?: 'left' | 'right'
  onHeart: () => void | Promise<void>
  onOpen?: () => void | Promise<void>
  onShare?: () => void | Promise<void>
} & Omit<
  HTMLAttributes<HTMLSpanElement>,
  'children' | 'onClickCapture' | 'onContextMenu' | 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'
>

const LONG_PRESS_MS = 440
const PRESS_CONSUMED_GRACE_MS = 420
// A press that began on touch events alone, without a pointerdown.
const TOUCH_ONLY_POINTER_ID = -1
const MOVE_CANCEL_PX = 14
const SELECT_RADIUS_PX = 48
const SAFE_MARGIN_PX = 18
const ICON_RADIUS_PX = 28
const ACTION_ARC_RADIUS_PX = 104
// Match ShadowPin's staggered orbit reveal without importing its feature runtime.
const ACTION_REVEAL_STAGGER_MS = 82
const ACTION_REVEAL_SETTLE_MS = 190

const getActionRevealMotion = (actions: ChatImageActionConfig[], action: ChatImageActionConfig, index: number, side: ChatImageActionSide) => {
  const origin = actions.find(candidate => candidate.id === 'share') ?? actions[0] ?? action
  const originAngle = Math.atan2(origin.y, origin.x) * 180 / Math.PI
  const direction = side === 'right' ? 1 : -1
  let finalAngle = Math.atan2(action.y, action.x) * 180 / Math.PI
  if (direction === 1) {
    while (finalAngle < originAngle) finalAngle += 360
  } else {
    while (finalAngle > originAngle) finalAngle -= 360
  }
  const revealOrder = action.id === 'share'
    ? Math.max(0, actions.length - 1)
    : Math.max(0, actions.length - 1 - index)
  const delayMs = revealOrder * ACTION_REVEAL_STAGGER_MS
  const totalMs = Math.max(0, actions.length - 1) * ACTION_REVEAL_STAGGER_MS + ACTION_REVEAL_SETTLE_MS
  const durationMs = Math.max(ACTION_REVEAL_SETTLE_MS, totalMs - delayMs)
  return {
    revealOrder,
    totalMs,
    style: {
      '--shadow-pin-radial-from-angle': `${originAngle.toFixed(2)}deg`,
      '--shadow-pin-radial-to-angle': `${finalAngle.toFixed(2)}deg`,
      '--shadow-pin-radial-counter-from-angle': `${(-originAngle).toFixed(2)}deg`,
      '--shadow-pin-radial-counter-to-angle': `${(-finalAngle).toFixed(2)}deg`,
      '--shadow-pin-radial-radius': `${Math.hypot(action.x, action.y).toFixed(2)}px`,
      '--shadow-pin-radial-delay': `${delayMs}ms`,
      '--shadow-pin-radial-duration': `${durationMs}ms`,
      '--shadow-pin-radial-wash-duration': `${Math.min(230, durationMs)}ms`,
    } as CSSProperties,
  }
}

const mirrorAction = (action: ChatImageActionConfig): ChatImageActionConfig => ({
  ...action,
  x: -action.x,
})

const makeActions = (actions: ChatImageActionConfig[], side: ChatImageActionSide) =>
  side === 'right' ? actions : actions.map(mirrorAction)

const arcAction = (
  id: ChatImageQuickAction,
  label: string,
  angleDeg: number,
  icon: LucideIcon
): ChatImageActionConfig => {
  const angle = angleDeg * Math.PI / 180
  return {
    id,
    label,
    x: Math.round(Math.cos(angle) * ACTION_ARC_RADIUS_PX),
    y: Math.round(Math.sin(angle) * ACTION_ARC_RADIUS_PX),
    icon,
  }
}

const BASE_ACTIONS_RIGHT: ChatImageActionConfig[] = [
  arcAction('share', 'Share image', -96, Share2),
  arcAction('heart', 'Heart image', -60, Heart),
  arcAction('open', 'Open full screen', -24, Maximize2),
]
const CHAT_IMAGE_ACTIONS: Record<ChatImageActionSide, ChatImageActionConfig[]> = {
  left: makeActions(BASE_ACTIONS_RIGHT, 'left'),
  right: makeActions(BASE_ACTIONS_RIGHT, 'right'),
}

type PressState = {
  timerId: number | null
  pointerId: number
  startClientX: number
  startClientY: number
  menuOriginX: number
  menuOriginY: number
  active: boolean
  // The browser cancelled the pointer stream while the finger stayed down;
  // touch events finish the gesture instead.
  pointerLost: boolean
  // That cancel is how the browser announces it is starting its own pan with
  // this finger, which a touch-only press (pointerLost from the start) is not.
  pointerCancelled: boolean
  actions: ChatImageActionConfig[]
}

const finitePointerCoordinate = (value: number) => Number.isFinite(value) ? value : 0

const clamp = (value: number, min: number, max: number) => {
  if (min > max) return value
  return Math.min(Math.max(value, min), max)
}

const getMenuOrigin = (clientX: number, clientY: number, actions: ChatImageActionConfig[]) => {
  if (typeof window === 'undefined' || actions.length === 0) return { x: clientX, y: clientY }

  const minOffsetX = Math.min(...actions.map(action => action.x))
  const maxOffsetX = Math.max(...actions.map(action => action.x))
  const minOffsetY = Math.min(...actions.map(action => action.y))
  const maxOffsetY = Math.max(...actions.map(action => action.y))
  const inset = ICON_RADIUS_PX + SAFE_MARGIN_PX
  return {
    x: clamp(clientX, inset - minOffsetX, window.innerWidth - inset - maxOffsetX),
    y: clamp(clientY, inset - minOffsetY, window.innerHeight - inset - maxOffsetY),
  }
}

const getNearestAction = (
  deltaX: number,
  deltaY: number,
  actions: ChatImageActionConfig[]
): ChatImageQuickAction | null => {
  let nearestId: ChatImageQuickAction | null = null
  let nearestDistance = Infinity

  for (const action of actions) {
    const distance = Math.hypot(deltaX - action.x, deltaY - action.y)
    if (distance < nearestDistance) {
      nearestId = action.id
      nearestDistance = distance
    }
  }

  return nearestId && (nearestDistance <= SELECT_RADIUS_PX || deltaY < -52)
    ? nearestId
    : null
}

function ChatImageRadialMenu({
  open,
  originX,
  originY,
  selected,
  hearted,
  actions,
  controlSide,
}: {
  open: boolean
  originX: number
  originY: number
  selected: ChatImageQuickAction | null
  hearted?: boolean
  actions: ChatImageActionConfig[]
  controlSide: ChatImageActionSide
}) {
  if (!open || typeof document === 'undefined') return null

  const origin = actions.find(action => action.id === 'share') ?? actions[0]
  const actionMotions = actions.map((action, index) => ({ action, motion: getActionRevealMotion(actions, action, index, controlSide) }))

  return createPortal(
    <div className="shadow-pin-radial-layer chat-image-radial-layer" data-testid="chat-image-radial-layer" aria-hidden="true">
      <div
        className="shadow-pin-radial-menu shadow-pin-radial-menu--spin-reveal"
        style={{ left: originX, top: originY, '--shadow-pin-radial-total-duration': `${actionMotions[0]?.motion.totalMs ?? 0}ms` } as CSSProperties}
        data-testid="chat-image-radial-menu"
        data-selected-action={selected ?? ''}
        data-reveal-origin={origin?.id}
        data-control-side={controlSide}
      >
        <span className="shadow-pin-radial-thumb-dot" />
        {origin && <span className="shadow-pin-radial-origin-aperture" style={{ left: origin.x, top: origin.y }} />}
        {origin && actionMotions.map(({ action, motion }) => (
          <span
            key={`wash-${action.id}`}
            className="shadow-pin-radial-origin-wash"
            style={{ ...motion.style, left: origin.x, top: origin.y }}
          />
        ))}
        {actionMotions.map(({ action, motion }) => {
          const Icon = action.icon
          const isSelected = selected === action.id
          const label = action.id === 'heart' && hearted ? 'Unlike image' : action.label

          return (
            <span
              key={action.id}
              className="shadow-pin-radial-orbit"
              style={motion.style}
              data-radial-orbit={action.id}
              data-reveal-order={motion.revealOrder}
            >
              <span className="shadow-pin-radial-counter-spin">
                <span
                  className={cn('shadow-pin-radial-action', isSelected && 'shadow-pin-radial-action--selected')}
                  data-testid={`chat-image-radial-action-${action.id}`}
                  data-action={action.id}
                >
                  <Icon className={cn('h-5 w-5', action.id === 'heart' && hearted && 'fill-current')} />
                  <span className="sr-only">{label}</span>
                </span>
              </span>
            </span>
          )
        })}
      </div>
    </div>,
    document.body
  )
}

function ChatImageActionFeedback({
  feedback,
}: {
  feedback: { key: number; action: ChatImageQuickAction } | null
}) {
  if (!feedback) return null

  const Icon = feedback.action === 'share'
    ? Share2
    : feedback.action === 'open'
    ? Maximize2
    : Heart

  return (
    <span
      key={`${feedback.action}-${feedback.key}`}
      className={cn('chat-image-action-feedback shadow-pin-action-feedback', `shadow-pin-action-feedback--${feedback.action}`)}
      data-testid={`chat-image-${feedback.action}-feedback`}
      data-action={feedback.action}
      aria-hidden="true"
    >
      <span className="chat-image-action-wash" data-testid={`chat-image-${feedback.action}-wash`} />
      <span className="shadow-pin-action-wash" />
      {feedback.action === 'heart' && (
        <span className="shadow-pin-action-heart-burst">
          <span className="shadow-pin-action-heart-core">{'\u2764\uFE0F'}</span>
        </span>
      )}
      <span className="shadow-pin-action-confirm">
        <Icon className={cn('h-5 w-5', feedback.action === 'heart' && 'fill-current')} />
      </span>
    </span>
  )
}

const getActionSideForTilt = (tiltSide: 'left' | 'right'): ChatImageActionSide =>
  tiltSide === 'left' ? 'right' : 'left'

export function ChatImageRadialHeart({
  children,
  hearted,
  heartCount = 0,
  reactionTarget,
  disabled = false,
  tiltSide = 'right',
  className,
  onHeart,
  onOpen,
  onShare,
  ...spanProps
}: ChatImageRadialHeartProps) {
  const shellRef = useRef<HTMLSpanElement | null>(null)
  const pressRef = useRef<PressState | null>(null)
  const unlockGestureScrollRef = useRef<(() => void) | null>(null)
  const pressConsumedRef = useRef(false)
  const pressConsumedTimerRef = useRef<number | null>(null)
  const feedbackTimerRef = useRef<number | null>(null)
  const feedbackKeyRef = useRef(0)
  const removePressListenersRef = useRef<(() => void) | null>(null)
  const selectedRef = useRef<ChatImageQuickAction | null>(null)
  const touchDownRef = useRef(false)
  const [radialState, setRadialState] = useState({
    open: false,
    originX: 0,
    originY: 0,
    selected: null as ChatImageQuickAction | null,
    controlSide: getActionSideForTilt(tiltSide),
    actions: [] as ChatImageActionConfig[],
  })
  const [feedback, setFeedback] = useState<{ key: number; action: ChatImageQuickAction } | null>(null)

  useEffect(() => () => {
    if (pressRef.current?.timerId) window.clearTimeout(pressRef.current.timerId)
    if (pressConsumedTimerRef.current) window.clearTimeout(pressConsumedTimerRef.current)
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current)
    removePressListenersRef.current?.()
    removePressListenersRef.current = null
    unlockGestureScrollRef.current?.()
    unlockGestureScrollRef.current = null
  }, [])

  const selectAt = (clientX: number, clientY: number) => {
    const press = pressRef.current
    if (!press?.active) return
    const selected = getNearestAction(clientX - press.menuOriginX, clientY - press.menuOriginY, press.actions)
    selectedRef.current = selected
    setRadialState(state => state.open ? { ...state, selected } : state)
  }

  const unlockGestureScroll = () => {
    unlockGestureScrollRef.current?.()
    unlockGestureScrollRef.current = null
  }

  const lockGestureScroll = () => {
    if (typeof document === 'undefined' || unlockGestureScrollRef.current) return

    const root = document.documentElement
    const body = document.body
    const previousRootOverflow = root.style.overflow
    const previousRootTouchAction = root.style.touchAction
    const previousRootOverscrollBehavior = root.style.overscrollBehavior
    const previousRootUserSelect = root.style.userSelect
    const previousRootWebkitUserSelect = root.style.getPropertyValue('-webkit-user-select')
    const previousRootWebkitTouchCallout = root.style.getPropertyValue('-webkit-touch-callout')
    const previousBodyOverflow = body.style.overflow
    const previousBodyTouchAction = body.style.touchAction
    const previousBodyOverscrollBehavior = body.style.overscrollBehavior
    const previousBodyUserSelect = body.style.userSelect
    const previousBodyWebkitUserSelect = body.style.getPropertyValue('-webkit-user-select')
    const previousBodyWebkitTouchCallout = body.style.getPropertyValue('-webkit-touch-callout')

    root.style.overflow = 'hidden'
    root.style.touchAction = 'none'
    root.style.overscrollBehavior = 'none'
    root.style.userSelect = 'none'
    root.style.setProperty('-webkit-user-select', 'none')
    root.style.setProperty('-webkit-touch-callout', 'none')
    body.style.overflow = 'hidden'
    body.style.touchAction = 'none'
    body.style.overscrollBehavior = 'none'
    body.style.userSelect = 'none'
    body.style.setProperty('-webkit-user-select', 'none')
    body.style.setProperty('-webkit-touch-callout', 'none')
    window.getSelection?.()?.removeAllRanges()

    const handleTouchMove = (event: TouchEvent) => {
      event.preventDefault()
      const touch = event.touches[0]
      if (touch) selectAt(finitePointerCoordinate(touch.clientX), finitePointerCoordinate(touch.clientY))
    }

    const handleSelectStart = (event: Event) => {
      event.preventDefault()
      window.getSelection?.()?.removeAllRanges()
    }

    const handlePointerMove = (event: PointerEvent) => {
      const press = pressRef.current
      if (!press?.active) return

      event.preventDefault()
      event.stopPropagation()
      selectAt(finitePointerCoordinate(event.clientX), finitePointerCoordinate(event.clientY))
    }

    const listenerOptions: AddEventListenerOptions = { passive: false, capture: true }
    const removeOptions: EventListenerOptions = { capture: true }
    document.addEventListener('touchmove', handleTouchMove, listenerOptions)
    document.addEventListener('pointermove', handlePointerMove, listenerOptions)
    document.addEventListener('selectstart', handleSelectStart, listenerOptions)

    unlockGestureScrollRef.current = () => {
      document.removeEventListener('touchmove', handleTouchMove, removeOptions)
      document.removeEventListener('pointermove', handlePointerMove, removeOptions)
      document.removeEventListener('selectstart', handleSelectStart, removeOptions)
      root.style.overflow = previousRootOverflow
      root.style.touchAction = previousRootTouchAction
      root.style.overscrollBehavior = previousRootOverscrollBehavior
      root.style.userSelect = previousRootUserSelect
      root.style.setProperty('-webkit-user-select', previousRootWebkitUserSelect)
      root.style.setProperty('-webkit-touch-callout', previousRootWebkitTouchCallout)
      body.style.overflow = previousBodyOverflow
      body.style.touchAction = previousBodyTouchAction
      body.style.overscrollBehavior = previousBodyOverscrollBehavior
      body.style.userSelect = previousBodyUserSelect
      body.style.setProperty('-webkit-user-select', previousBodyWebkitUserSelect)
      body.style.setProperty('-webkit-touch-callout', previousBodyWebkitTouchCallout)
    }
  }

  const clearPressTimer = () => {
    if (pressRef.current?.timerId) {
      window.clearTimeout(pressRef.current.timerId)
      pressRef.current.timerId = null
    }
  }

  const clearPress = () => {
    clearPressTimer()
    pressRef.current = null
    removePressListenersRef.current?.()
    removePressListenersRef.current = null
  }

  // An opened hold owns the click that follows it for as long as the finger
  // stays down, however long that is. The short grace period only starts at
  // release, to cover the click the browser sends after the lift.
  const markPressConsumed = () => {
    pressConsumedRef.current = true
    if (pressConsumedTimerRef.current) {
      window.clearTimeout(pressConsumedTimerRef.current)
      pressConsumedTimerRef.current = null
    }
  }

  const releasePressConsumed = () => {
    if (!pressConsumedRef.current) return
    if (pressConsumedTimerRef.current) window.clearTimeout(pressConsumedTimerRef.current)
    pressConsumedTimerRef.current = window.setTimeout(() => {
      pressConsumedRef.current = false
      pressConsumedTimerRef.current = null
    }, PRESS_CONSUMED_GRACE_MS)
  }

  const resetPressConsumed = () => {
    pressConsumedRef.current = false
    if (pressConsumedTimerRef.current) {
      window.clearTimeout(pressConsumedTimerRef.current)
      pressConsumedTimerRef.current = null
    }
  }

  const showFeedback = (action: ChatImageQuickAction) => {
    feedbackKeyRef.current += 1
    setFeedback({ key: feedbackKeyRef.current, action })
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current)
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null)
      feedbackTimerRef.current = null
    }, 1180)
  }

  const heartPending = useRef(false)
  const toggleHeart = async () => {
    if (heartPending.current) return
    heartPending.current = true
    try {
      await onHeart()
    } finally {
      heartPending.current = false
    }
  }

  const runAction = (action: ChatImageQuickAction) => {
    showFeedback(action)
    if (action === 'heart') {
      void toggleHeart()
      return
    }
    if (action === 'open') {
      void onOpen?.()
      return
    }
    if (action === 'share') {
      void onShare?.()
    }
  }

  const closeRadial = () => {
    clearPress()
    releasePressConsumed()
    selectedRef.current = null
    setRadialState(state => ({ ...state, open: false, selected: null }))
    unlockGestureScroll()
  }

  // Ends an open radial from whichever event stream is still alive.
  const finishActivePress = (point: { x: number; y: number } | null, cancelled = false) => {
    const press = pressRef.current
    if (!press?.active) return
    const selected = cancelled
      ? null
      : (point
        ? getNearestAction(point.x - press.menuOriginX, point.y - press.menuOriginY, press.actions)
        : null) || selectedRef.current
    closeRadial()
    if (selected) runAction(selected)
  }

  // Document-level watchers for one press, as ShadowPin's hold uses: the hold
  // is ended by what the finger actually does (lift, travel, app background),
  // not only by pointer events that the browser may stop delivering.
  const watchPress = () => {
    if (typeof document === 'undefined') return
    removePressListenersRef.current?.()

    const handleTouchMove = (event: TouchEvent) => {
      const press = pressRef.current
      if (!press || press.active) return
      const touch = event.touches[0]
      if (!touch) return
      const travel = Math.hypot(
        finitePointerCoordinate(touch.clientX) - press.startClientX,
        finitePointerCoordinate(touch.clientY) - press.startClientY
      )
      if (travel > MOVE_CANCEL_PX) clearPress()
    }

    const handleTouchEnd = (event: TouchEvent) => {
      touchDownRef.current = false
      const press = pressRef.current
      if (!press) return
      if (!press.active) {
        clearPress()
        return
      }
      // pointerup runs first and clears the press. Still being here means the
      // pointer stream never ended the gesture, so the touch does.
      const touch = event.changedTouches[0]
      if (event.cancelable) event.preventDefault()
      finishActivePress(
        touch ? { x: finitePointerCoordinate(touch.clientX), y: finitePointerCoordinate(touch.clientY) } : null,
        event.type === 'touchcancel'
      )
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') closeRadial()
    }

    // The finger is known to be down from the document, not only from the
    // shell's own touchstart.
    const handleTouchStart = () => {
      touchDownRef.current = true
    }

    // A scroll under a hold that has not opened yet ends it when it is the
    // finger's own pan, or when it carried the image out from under the
    // finger. Scroll events alone do not: a list that is still settling (the
    // tail of a flick this touch just stopped, a follow-to-latest, a late
    // image load) keeps sending them under a finger that is resting on the image.
    const handleScroll = () => {
      const press = pressRef.current
      if (!press || press.active) return
      const rect = shellRef.current?.getBoundingClientRect()
      const fingerOnImage = rect !== undefined &&
        press.startClientX >= rect.left && press.startClientX <= rect.right &&
        press.startClientY >= rect.top && press.startClientY <= rect.bottom
      if (press.pointerCancelled || !fingerOnImage) clearPress()
    }

    // Runs after the shell's own handlers. A press still here was not ended by
    // them (the pointer lifted or was cancelled away from the shell).
    const handlePointerEnd = (event: PointerEvent) => {
      const press = pressRef.current
      if (!press || press.pointerId !== event.pointerId) return
      if (event.type === 'pointercancel' && event.pointerType === 'touch' && touchDownRef.current) {
        press.pointerLost = true
        press.pointerCancelled = true
        return
      }
      if (!press.active) {
        clearPress()
        return
      }
      finishActivePress(
        { x: finitePointerCoordinate(event.clientX), y: finitePointerCoordinate(event.clientY) },
        event.type === 'pointercancel'
      )
    }

    const passiveCapture: AddEventListenerOptions = { passive: true, capture: true }
    const activeCapture: AddEventListenerOptions = { passive: false, capture: true }
    document.addEventListener('touchstart', handleTouchStart, passiveCapture)
    document.addEventListener('touchmove', handleTouchMove, passiveCapture)
    document.addEventListener('touchend', handleTouchEnd, activeCapture)
    document.addEventListener('touchcancel', handleTouchEnd, activeCapture)
    document.addEventListener('scroll', handleScroll, passiveCapture)
    document.addEventListener('pointerup', handlePointerEnd)
    document.addEventListener('pointercancel', handlePointerEnd)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', closeRadial)
    window.addEventListener('blur', closeRadial)

    removePressListenersRef.current = () => {
      document.removeEventListener('touchstart', handleTouchStart, true)
      document.removeEventListener('touchmove', handleTouchMove, true)
      document.removeEventListener('touchend', handleTouchEnd, true)
      document.removeEventListener('touchcancel', handleTouchEnd, true)
      document.removeEventListener('scroll', handleScroll, true)
      document.removeEventListener('pointerup', handlePointerEnd)
      document.removeEventListener('pointercancel', handlePointerEnd)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', closeRadial)
      window.removeEventListener('blur', closeRadial)
    }
  }

  const releasePointerCapture = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const target = event.currentTarget
    const pointerId = event.pointerId
    if (typeof target.hasPointerCapture === 'function' && target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId)
    }
  }

  // Every hold starts from the same clean state, so one that ended oddly
  // (a lost stream, a backgrounded app) cannot change how the next behaves.
  const beginPress = (
    pointerId: number,
    startClientX: number,
    startClientY: number,
    captureTarget: HTMLSpanElement | null
  ) => {
    const controlSide = getActionSideForTilt(tiltSide)
    const actions = CHAT_IMAGE_ACTIONS[controlSide]
    const menuOrigin = getMenuOrigin(startClientX, startClientY, actions)

    if (unlockGestureScrollRef.current) closeRadial()
    clearPress()
    resetPressConsumed()
    selectedRef.current = null
    pressRef.current = {
      timerId: window.setTimeout(() => {
        if (!pressRef.current || pressRef.current.pointerId !== pointerId) return

        pressRef.current.timerId = null
        pressRef.current.active = true
        markPressConsumed()
        lockGestureScroll()

        if (captureTarget && !pressRef.current.pointerLost && typeof captureTarget.setPointerCapture === 'function') {
          try {
            captureTarget.setPointerCapture(pointerId)
          } catch {
            // Some mobile/browser test paths reject capture after the pointer has ended.
          }
        }

        setRadialState({
          open: true,
          originX: menuOrigin.x,
          originY: menuOrigin.y,
          selected: null,
          controlSide,
          actions,
        })
      }, LONG_PRESS_MS),
      pointerId,
      startClientX,
      startClientY,
      menuOriginX: menuOrigin.x,
      menuOriginY: menuOrigin.y,
      active: false,
      pointerLost: captureTarget === null,
      pointerCancelled: false,
      actions,
    }
    watchPress()
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (disabled || (event.target instanceof Element && event.target.closest('button'))) return
    if (event.isPrimary === false) return
    if (typeof event.button === 'number' && event.button !== 0) return

    // pointerdown precedes touchstart, which marks the finger as down.
    touchDownRef.current = false
    beginPress(
      event.pointerId,
      finitePointerCoordinate(event.clientX),
      finitePointerCoordinate(event.clientY),
      event.currentTarget
    )
  }

  // A single finger resting on the image with no hold under way (no
  // pointerdown arrived for it, or the pointer was cancelled before the touch
  // began) still starts one; touch events then carry it to the end.
  const handleTouchStart = (event: ReactTouchEvent<HTMLSpanElement>) => {
    if (event.target instanceof Element && event.target.closest('button')) return
    touchDownRef.current = event.touches.length > 0
    spanProps.onTouchStart?.(event)
    if (disabled || pressRef.current || event.touches.length !== 1) return
    const touch = event.touches[0]
    beginPress(
      TOUCH_ONLY_POINTER_ID,
      finitePointerCoordinate(touch.clientX),
      finitePointerCoordinate(touch.clientY),
      null
    )
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return

    const clientX = finitePointerCoordinate(event.clientX)
    const clientY = finitePointerCoordinate(event.clientY)
    const deltaX = clientX - press.startClientX
    const deltaY = clientY - press.startClientY

    if (!press.active) {
      if (Math.hypot(deltaX, deltaY) > MOVE_CANCEL_PX) clearPress()
      return
    }

    event.preventDefault()
    event.stopPropagation()
    selectAt(clientX, clientY)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return

    releasePointerCapture(event)

    if (!press.active) {
      clearPress()
      return
    }

    event.preventDefault()
    event.stopPropagation()
    finishActivePress({
      x: finitePointerCoordinate(event.clientX),
      y: finitePointerCoordinate(event.clientY),
    })
  }

  const handlePointerCancel = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const press = pressRef.current
    releasePointerCapture(event)
    // A touch pointer can be cancelled while the finger is still resting on
    // the image. The hold then continues on touch events, which also end it on
    // lift or travel; without a live touch the cancel ends the gesture as before.
    if (press && press.pointerId === event.pointerId && event.pointerType === 'touch' && touchDownRef.current) {
      press.pointerLost = true
      press.pointerCancelled = true
      return
    }
    closeRadial()
  }

  const handleClickCapture = (event: ReactMouseEvent<HTMLSpanElement>) => {
    if (!pressConsumedRef.current) return
    // While the hold is still open the flag stays; after release it is spent
    // on this one click.
    if (!pressRef.current?.active) resetPressConsumed()
    event.preventDefault()
    event.stopPropagation()
  }

  // The image inside the shell takes no pointer events (see the stylesheet),
  // so an ordinary tap lands on the shell itself and opens the image here. A
  // click that came from a child (a control, or a scripted click on the
  // image) is left to that child.
  const handleClick = (event: ReactMouseEvent<HTMLSpanElement>) => {
    spanProps.onClick?.(event)
    if (event.defaultPrevented || event.target !== event.currentTarget) return
    void onOpen?.()
  }

  return (
    <span
      {...spanProps}
      ref={shellRef}
      className={cn(
        'chat-image-radial-heart-shell shadow-pin-action-card relative inline-block max-w-full rounded-[var(--radius-md)] align-top',
        radialState.open && 'shadow-pin-action-card--active',
        radialState.open && tiltSide === 'left' && 'shadow-pin-action-card--active-left',
        radialState.open && tiltSide === 'right' && 'shadow-pin-action-card--active-right',
        className
      )}
      onClickCapture={handleClickCapture}
      onClick={handleClick}
      onContextMenu={event => event.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onTouchStart={handleTouchStart}
    >
      {children}
      {heartCount > 0 && (
        <span className="chat-heart-stats absolute bottom-1.5 right-1.5 z-20 inline-flex items-center rounded-full border border-white/20 bg-black/75 text-xs font-semibold text-white shadow-lg">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={hearted}
            aria-label={`${hearted ? 'Remove heart from' : 'Heart'} image, ${heartCount} ${heartCount === 1 ? 'heart' : 'hearts'}`}
            onClick={event => {
              event.stopPropagation()
              void toggleHeart()
            }}>
            <Heart className={cn('h-4 w-4 text-[#ff91af]', hearted && 'fill-current')} />
            {!reactionTarget && heartCount}
          </button>
          {reactionTarget && <ReactorButton {...reactionTarget} count={heartCount} label="See who hearted this image" />}
        </span>
      )}
      <ChatImageActionFeedback feedback={feedback} />
      <ChatImageRadialMenu
        open={radialState.open}
        originX={radialState.originX}
        originY={radialState.originY}
        selected={radialState.selected}
        hearted={hearted}
        actions={radialState.actions}
        controlSide={radialState.controlSide}
      />
    </span>
  )
}
