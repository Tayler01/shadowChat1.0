import type { Action } from './contract'

const keys: Record<string, Action> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump', ArrowDown: 'slide',
  q: 'rush', a: 'left', d: 'right', w: 'jump', s: 'slide', ' ': 'strike', Enter: 'strike',
}

/** Commit as soon as the threshold is crossed. Waiting for pointerup adds a
 * visible delay on long swipes. A second finger can still strike mid-jump. */
export function bindControls(canvas: HTMLCanvasElement, active: () => boolean, act: (a: Action) => void, escape: () => void) {
  const touches = new Map<number, {
    x: number, y: number, start: number, axis?: 'x' | 'y', committed?: number
  }>()
  const events = new AbortController()
  const opt = { signal: events.signal }
  function move(e: PointerEvent) {
    const point = touches.get(e.pointerId)
    if (!active() || !point) return
    const dx = e.clientX - point.x
    const dy = e.clientY - point.y
    const x = Math.abs(dx), y = Math.abs(dy)
    const axis = x>y ? 'x' : 'y'
    const elapsed = e.timeStamp-point.start
    const threshold = Math.max(14,Math.min(22,canvas.clientWidth*.041))
    if (!point.axis) {
      // Let a fast, clean flick register at release, even on a small screen.
      const flick = e.type==='pointerup' && elapsed>0 && elapsed<120 && Math.max(x,y) > 2*Math.min(x,y)
      if (Math.max(x,y) < (flick ? 11 : threshold)) return
      point.axis=axis
      point.committed=e.timeStamp
      point.x=e.clientX
      point.y=e.clientY
    } else {
      // Track the leading edge of a swipe. Only a deliberate right-angle
      // turn can launch a second action before the thumb lifts.
      if (point.axis===axis) {
        // Rebase both axes together. Counting cross-axis drift for an
        // entire diagonal swipe otherwise turns it into a false corner.
        if (Math.max(x,y)>=3) {
          point.x=e.clientX
          point.y=e.clientY
        }
        return
      }
      if (e.timeStamp-(point.committed ?? 0)>460 || Math.max(x,y)<threshold*1.85 ||
        Math.max(x,y)<2*Math.min(x,y)) return
      touches.delete(e.pointerId)
    }
    act(axis==='x' ? (dx<0?'left':'right') : (dy<0?'jump':'slide'))
  }
  canvas.addEventListener('pointerdown', e => {
    if (!active() || e.button !== 0) return
    e.preventDefault()
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, start:e.timeStamp })
    canvas.setPointerCapture(e.pointerId)
  }, opt)
  canvas.addEventListener('pointermove', move, opt)
  canvas.addEventListener('pointerup', e => {
    move(e)
    const point=touches.get(e.pointerId)
    touches.delete(e.pointerId)
    if (active() && point && !point.axis && e.timeStamp-point.start<480) act('strike')
  }, opt)
  canvas.addEventListener('pointercancel', e => touches.delete(e.pointerId), opt)
  canvas.addEventListener('lostpointercapture', e => touches.delete(e.pointerId), opt)
  canvas.addEventListener('contextmenu', e => e.preventDefault(), opt)
  window.addEventListener('keydown', e => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'Escape') { if (!e.repeat) escape(); return }
    if (!active() || (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' '))) return
    const action = keys[e.key.length===1 ? e.key.toLowerCase() : e.key]
    if (!action) return
    e.preventDefault()
    if (!e.repeat) act(action)
  }, opt)
  return { reset: () => touches.clear(), dispose: () => events.abort() }
}
