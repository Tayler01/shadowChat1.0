import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import type { useComposerKeyboardDismiss } from './useComposerKeyboardDismiss'

const HYPE_SEND_LONG_PRESS_MS = 650
type Press = {
  pointerId: number
  type: string
  timer?: number
  stopCharge?: () => void
}

type SendGestureOptions = {
  keyboard: ReturnType<typeof useComposerKeyboardDismiss>
  scope: string
  replyId?: string
  disabled: boolean
  send: () => Promise<void>
  hype?: () => Promise<void>
  startCharge?: () => () => void
}

// Tap, swipe and hold share this one owner. A cancellation consumes the
// release and any compatibility click, including after a composer rerender.
export function useComposerSendGesture({ keyboard, scope, replyId, disabled, send, hype, startCharge }: SendGestureOptions) {
  const { beginGesture, moveGesture, endGesture, cancelGesture } = keyboard
  const [pressing, setPressing] = useState(false)
  const active = useRef<Press | null>(null)
  const suppressClick = useRef(false)

  const finish = useCallback((cancelClick: boolean) => {
    const press = active.current
    if (!press) return
    active.current = null
    suppressClick.current = cancelClick
    window.clearTimeout(press.timer)
    press.stopCharge?.()
    setPressing(false)
  }, [])

  const cancel = useCallback(() => {
    finish(true)
    cancelGesture()
  }, [finish, cancelGesture])

  useLayoutEffect(() => cancel, [scope, replyId, disabled, cancel])
  const canHype = !!hype
  useLayoutEffect(() => {
    if (!canHype && active.current?.timer !== undefined) cancel()
  }, [canHype, cancel])

  useEffect(() => {
    const interrupt = (event: globalThis.PointerEvent) => {
      if (active.current && event.pointerId !== active.current.pointerId) cancel()
    }
    const hide = () => { if (document.visibilityState === 'hidden') cancel() }
    window.addEventListener('pointerdown', interrupt, true)
    window.addEventListener('pagehide', cancel)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('pointerdown', interrupt, true)
      window.removeEventListener('pagehide', cancel)
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [cancel])

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (disabled || event.isPrimary === false || active.current || (event.pointerType === 'mouse' && event.button !== 0)) {
      cancel()
      suppressClick.current = true
      return
    }
    suppressClick.current = false
    const press: Press = { pointerId: event.pointerId, type: event.pointerType }
    active.current = press
    // A drag can continue to dismiss the keyboard after it aborts Send.
    beginGesture(event, () => { if (active.current === press) finish(true) })
    if (!hype || active.current !== press) return
    setPressing(true)
    press.stopCharge = startCharge?.()
    press.timer = window.setTimeout(() => {
      if (active.current !== press) return
      finish(true)
      if (document.visibilityState !== 'hidden') void hype()
    }, HYPE_SEND_LONG_PRESS_MS)
  }

  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const press = active.current
    const direct = event.pointerType === 'touch' || event.pointerType === 'pen'
    if (direct) event.preventDefault()
    if (!press || press.pointerId !== event.pointerId || press.type !== event.pointerType || event.isPrimary === false) {
      cancel()
      suppressClick.current = true
      return
    }
    if (direct && endGesture(event)) {
      finish(true)
      return
    }
    finish(direct)
    if (direct && !disabled) void send()
  }

  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    // VoiceOver and keyboard activation have no pointer sequence.
    if (suppressClick.current && !(event.isTrusted && event.detail === 0)) {
      suppressClick.current = false
      return
    }
    if (!active.current && !disabled) void send()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') suppressClick.current = false
  }

  return {
    pressing, cancel,
    handlers: {
      onPointerDown, onPointerMove: moveGesture, onPointerUp,
      onPointerLeave: cancel, onPointerCancel: cancel, onLostPointerCapture: cancel,
      onClick, onKeyDown,
    },
  }
}
