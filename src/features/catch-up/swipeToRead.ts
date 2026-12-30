type Input = {
  kind: 'pointer' | 'touch'
  id: number
  startX: number
  startY: number
  lastX: number
  viewportWidth: number
  claimed: boolean
  width: number
  available: number
}

export type SwipeActions = {
  disabled: () => boolean
  lock: (value: boolean) => void
  move: (offset: number, armed: boolean) => void
  release: (commit: boolean) => void
}

// Only compensate for the last stretch of a phone swipe. Measuring once on
// press keeps layout reads out of the move handler. Commit uses real travel.
function travel(distance: number, { width, available }: Input) {
  const progress = Math.max(0, Math.min(1, (distance / available - 0.65) / 0.35))
  const edge = progress * progress * (3 - 2 * progress)
  return Math.min(width, distance + Math.max(0, width - available) * edge)
}

export function bindSwipe(surface: HTMLElement, actions: SwipeActions) {
  let input: Input | null = null
  let suppressUntil = 0

  function finish(cancel = true, releaseX?: number) {
    const current = input
    if (!current) return
    input = null
    document.removeEventListener('touchstart', checkTouches, true)
    document.removeEventListener('touchend', touchEnd, true)
    document.removeEventListener('touchcancel', cancelSwipe, true)
    document.removeEventListener('pointermove', pointerMove, true)
    document.removeEventListener('pointerup', pointerEnd, true)
    document.removeEventListener('pointercancel', pointerCancel, true)
    surface.removeEventListener('lostpointercapture', pointerCancel)
    document.removeEventListener('keydown', escape)
    document.removeEventListener('visibilitychange', cancelSwipe)
    window.removeEventListener('blur', cancelSwipe)
    window.removeEventListener('resize', resize)
    if (!current.claimed) return
    // The final move can be coalesced into the release, including a reversal.
    if (releaseX !== undefined && releaseX !== current.lastX) {
      current.lastX = releaseX
      if (!cancel && armed(current)) actions.move(-travel(current.startX - releaseX, current), true)
    }
    if (current.kind === 'pointer' && surface.hasPointerCapture?.(current.id)) {
      surface.releasePointerCapture(current.id)
    }
    suppressUntil = performance.now() + 450
    actions.lock(false)
    // Only commit at the same distance that reveals the check mark.
    actions.release(!cancel && armed(current))
  }

  function armed(current: Input) {
    return current.startX - current.lastX >= Math.min(128, Math.max(78, current.width * 0.26))
  }

  function move(event: Event, current: Input, x: number, y: number) {
    const distance = current.startX - x
    if (!current.claimed) {
      const vertical = Math.abs(y - current.startY)
      if (distance < -10 || (vertical > 12 && vertical > distance * 1.1)) {
        suppressUntil = performance.now() + 450
        return finish()
      }
      if (distance < 8 || distance < vertical * 1.1) return
      current.claimed = true
      if (current.kind === 'pointer') surface.setPointerCapture?.(current.id)
      actions.lock(true)
    }
    if (event.cancelable) event.preventDefault()
    current.lastX = x
    actions.move(-travel(Math.max(0, distance), current), armed(current))
  }

  function cancelSwipe() { finish() }
  function resize() {
    // The browser can resize its chrome mid-drag without rotating the phone.
    if (input && input.viewportWidth !== window.innerWidth) finish()
  }
  function escape(event: KeyboardEvent) { if (event.key === 'Escape') finish() }
  function checkTouches(event: TouchEvent) { if (event.touches.length !== 1) finish() }
  function touchMove(event: TouchEvent) {
    if (input?.kind !== 'touch') return
    const touch = event.touches[0]
    if (event.touches.length !== 1 || touch?.identifier !== input.id) return finish()
    move(event, input, touch.clientX, touch.clientY)
  }
  function touchEnd(event: TouchEvent) {
    const touch = event.changedTouches[0]
    if (input?.kind !== 'touch' || touch?.identifier !== input.id) return
    if (input.claimed && event.cancelable && !event.touches.length) event.preventDefault()
    finish(event.touches.length > 0, touch.clientX)
  }
  function pointerMove(event: PointerEvent) {
    if (input?.id === event.pointerId) move(event, input, event.clientX, event.clientY)
  }
  function pointerEnd(event: PointerEvent) { if (input?.id === event.pointerId) finish(false, event.clientX) }
  function pointerCancel(event: PointerEvent) { if (input?.id === event.pointerId) finish() }

  function start(kind: Input['kind'], id: number, startX: number, startY: number, target: EventTarget | null) {
    if (input || actions.disabled()) return
    suppressUntil = 0
    // Leave system back/forward gestures and the profile control alone.
    if (startX < 24 || startX > window.innerWidth - 24) return
    if (target instanceof Element && target.closest('button:not([data-catch-up-item-id]):not(.cu-read)')) return
    const { width, left } = surface.getBoundingClientRect()
    input = {
      kind, id, startX, startY, lastX: startX, viewportWidth: window.innerWidth,
      claimed: false, width: width || 344,
      available: Math.max(128, startX - Math.max(0, left)),
    }
    if (kind === 'touch') {
      document.addEventListener('touchstart', checkTouches, { capture: true, passive: true })
      document.addEventListener('touchend', touchEnd, { capture: true, passive: false })
      document.addEventListener('touchcancel', cancelSwipe, true)
    } else {
      document.addEventListener('pointermove', pointerMove, true)
      document.addEventListener('pointerup', pointerEnd, true)
      document.addEventListener('pointercancel', pointerCancel, true)
      // WebKit releases implicit touch pointer capture *before* touchend,
      // sometimes with the same id. Only mouse/pen drags own pointer capture.
      surface.addEventListener('lostpointercapture', pointerCancel)
    }
    document.addEventListener('keydown', escape)
    document.addEventListener('visibilitychange', cancelSwipe)
    window.addEventListener('blur', cancelSwipe)
    window.addEventListener('resize', resize)
  }

  function touchStart(event: TouchEvent) {
    const touch = event.touches[0]
    if (event.touches.length === 1 && touch) start('touch', touch.identifier, touch.clientX, touch.clientY, event.target)
  }
  function pointerStart(event: PointerEvent) {
    if (event.pointerType !== 'touch' && event.button === 0 && event.isPrimary) {
      start('pointer', event.pointerId, event.clientX, event.clientY, event.target)
    }
  }
  function preventClick(event: MouseEvent) {
    if ((event.detail && performance.now() < suppressUntil) || actions.disabled()) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  surface.addEventListener('touchstart', touchStart, { passive: true })
  // Advertise the gesture before contact. WebKit can deliver non-cancelable
  // moves even when CSS already reserves horizontal panning for the card.
  surface.addEventListener('touchmove', touchMove, { capture: true, passive: false })
  surface.addEventListener('pointerdown', pointerStart)
  surface.addEventListener('click', preventClick, true)
  return () => {
    finish()
    surface.removeEventListener('touchstart', touchStart)
    surface.removeEventListener('touchmove', touchMove, true)
    surface.removeEventListener('pointerdown', pointerStart)
    surface.removeEventListener('click', preventClick, true)
  }
}
