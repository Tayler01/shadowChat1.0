import { useLayoutEffect, useRef } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'

type Action<Id extends string = string> = { id: Id; x: number; y: number }

export function radialPressOrigin(startClientX: number, startClientY: number) {
  // The keyboard may finish closing during the hold, before the portal exists.
  // Measure its host only on panned presses and preserve the on-screen point.
  const viewport = window.visualViewport
  const host = viewport?.offsetLeft || viewport?.offsetTop ? document.body.getBoundingClientRect() : null
  const left = host && viewport ? Math.max(0, host.left + window.scrollX + viewport.offsetLeft) : 0
  const top = host && viewport ? Math.max(0, host.top + window.scrollY + viewport.offsetTop) : 0
  return {
    startClientX,
    startClientY,
    menuOriginX: startClientX,
    menuOriginY: startClientY,
    fingerX: startClientX - left,
    fingerY: startClientY - top,
  }
}

export type RadialPressOrigin = ReturnType<typeof radialPressOrigin>
type RadialPress<Id extends string> = RadialPressOrigin & {
  selected?: Id | null
  actions: Action<Id>[]
}

type MenuPosition = { originX: number; originY: number; selected: string | null; actions: Action[] }

const EDGE_INSET = 46
const SELECT_RADIUS = 48
const REST_RADIUS = 14

// A landscape keyboard can leave less height than the original arc. Spread
// the actions across the wider axis, keeping the icons at their normal size.
function fitActions(actions: Action[], width: number, height: number, radius: number) {
  const ys = actions.map(a => a.y)
  if (height >= Math.max(...ys) - Math.min(...ys) + 2 * radius) return actions
  const half = (actions.length - 1) / 2
  const step = Math.min(Math.max(64, 2 * radius), (width - 2 * radius) / (2 * half))
  const side = actions[0].x < actions[actions.length - 1].x ? 1 : -1
  const rise = Math.max(0, Math.min(32, height - 2 * radius))
  return actions.map((action, i) => ({
    ...action,
    x: side * (i - half) * step,
    y: -88 + rise * ((i - half) / half) ** 2,
  }))
}

function fitAxis(offsets: number[], start: number, end: number) {
  const min = start - Math.min(...offsets)
  const max = end - Math.max(...offsets)
  // Give up the outer gap first on a short keyboard viewport.
  const inset = Math.min(EDGE_INSET, (max - min) / 2)
  return (anchor: number) => Math.min(Math.max(anchor, min + inset), max - inset)
}

function placeMenu(
  press: RadialPress<string>,
  actions: Action[],
  bounds: { left: number; top: number; right: number; bottom: number },
  radius: number
) {
  const xs = actions.map(a => a.x)
  const ys = actions.map(a => a.y)
  const fitX = fitAxis(xs, bounds.left, bounds.right)
  const fitY = fitAxis(ys, bounds.top, bounds.bottom)
  const { startClientX: fingerX, startClientY: fingerY } = press
  const x = fitX(fingerX)
  const y = fitY(fingerY)
  const gap = radius + REST_RADIUS
  const clearance = (cx: number, cy: number) => Math.min(gap,
    ...actions.map(a => Math.hypot(cx + a.x - fingerX, cy + a.y - fingerY)))
  let best = { x, y, space: clearance(x, y) }
  if (best.space >= gap) return best

  // Near an edge, keep the neutral hold and every button center distinct.
  for (const [cx, cy] of [
    [x, fitY(fingerY + gap - Math.min(...ys))],
    [x, fitY(fingerY - gap - Math.max(...ys))],
    [fitX(fingerX + gap - Math.min(...xs)), y],
    [fitX(fingerX - gap - Math.max(...xs)), y],
  ]) {
    const space = clearance(cx, cy)
    if (space > best.space || (space === best.space && Math.hypot(cx - x, cy - y) < Math.hypot(best.x - x, best.y - y))) {
      best = { x: cx, y: cy, space }
    }
  }
  return best
}

export function getRadialActionAt<Id extends string>(press: RadialPress<Id>, clientX: number, clientY: number): Id | null {
  // Clamping the arc to a screen edge can put an action under a resting thumb.
  if (Math.hypot(clientX - press.startClientX, clientY - press.startClientY) <= REST_RADIUS) return null

  const dx = clientX - press.menuOriginX
  const dy = clientY - press.menuOriginY
  let nearest: Id | null = null
  let distance = Infinity
  for (const action of press.actions) {
    const d = Math.hypot(dx - action.x, dy - action.y)
    if (d < distance) {
      nearest = action.id
      distance = d
    }
  }
  const flickUp = dy < -52 && clientY < press.startClientY - 52
  return distance <= SELECT_RADIUS || flickUp ? nearest : null
}

export function useRadialMenuPosition<State extends MenuPosition>(
  open: boolean,
  pressRef: RefObject<RadialPress<string> | null>,
  setMenu: Dispatch<SetStateAction<State>>
) {
  const layerRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const layer = layerRef.current
    const active = pressRef.current
    if (!open || !layer || !active) return
    const original = active.actions
    const viewport = window.visualViewport
    const update = () => {
      const press = pressRef.current
      if (press !== active) return
      // In a panned WebView the fixed portal can start above client (0, 0).
      // Keep hit testing in client coordinates and convert only for CSS.
      const rect = layer.getBoundingClientRect()
      const safe = window.getComputedStyle(layer)
      const left = Math.max(0, rect.left + (viewport?.offsetLeft || 0))
      const top = Math.max(0, rect.top + (viewport?.offsetTop || 0))
      const right = left + (viewport?.width || window.innerWidth)
      const bottom = top + (viewport?.height || window.innerHeight)
      // The same physical finger can have new client coordinates after a pan.
      press.startClientX = press.fingerX + left
      press.startClientY = press.fingerY + top
      const bounds = {
        left: left + (parseFloat(safe.paddingLeft) || 0),
        top: top + (parseFloat(safe.paddingTop) || 0),
        right: right - (parseFloat(safe.paddingRight) || 0),
        bottom: bottom - (parseFloat(safe.paddingBottom) || 0),
      }
      // The selected action scales to 1.12, including with larger Comfort text.
      const size = layer.querySelector<HTMLElement>('.shadow-pin-radial-action')?.offsetWidth || 0
      const radius = Math.max(28, Math.ceil(size * 1.12 / 2))
      const actions = fitActions(original, bounds.right - bounds.left, bounds.bottom - bounds.top, radius)
      const { x, y } = placeMenu(press, actions, bounds, radius)
      const moved = x !== press.menuOriginX || y !== press.menuOriginY ||
        actions.some((a, i) => a.x !== press.actions[i].x || a.y !== press.actions[i].y)
      press.actions = actions
      press.menuOriginX = x
      press.menuOriginY = y
      if (moved) press.selected = null
      const originX = x - rect.left
      const originY = y - rect.top
      setMenu(state => {
        if (!moved && state.originX === originX && state.originY === originY) return state
        return { ...state, originX, originY, actions, selected: moved ? null : state.selected }
      })
    }

    update()
    viewport?.addEventListener('scroll', update)
    viewport?.addEventListener('resize', update)
    window.addEventListener('resize', update)
    return () => {
      viewport?.removeEventListener('scroll', update)
      viewport?.removeEventListener('resize', update)
      window.removeEventListener('resize', update)
    }
  }, [open, pressRef, setMenu])

  return layerRef
}
