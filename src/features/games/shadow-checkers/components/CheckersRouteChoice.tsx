import { useId, useRef, type MouseEvent } from 'react'
import { useComfortPreferences } from '../../../../hooks/useComfortPreferences'
import { useDialogAccessibility } from '../../../../hooks/useDialogAccessibility'
import type { CheckersMove } from '../engine/types'
import { describeRoute, routeChoiceSummary, routeLabel } from '../routeChoices'

const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff5d6]'

/** Asks which capture route to play when one piece reaches a square more than one way. */
export function CheckersRouteChoice({ routes, rejected = false, onChoose, onCancel }: {
  routes: CheckersMove[]
  rejected?: boolean
  onChoose: (route: CheckersMove) => void
  onCancel: () => void
}) {
  const { effectivePreferences } = useComfortPreferences()
  const highContrast = effectivePreferences.contrast === 'high'
  const id = useId()
  // The safe choice takes focus, as in the game menus' questions.
  const cancelRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useDialogAccessibility<HTMLElement>({ open: true, onClose: onCancel, initialFocusRef: cancelRef, lockScroll: false })

  // The tap that opened the chooser was dispatched before it mounted, so every
  // control here answers its first activation; the board submits a route once.
  const dismissFromBackdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onCancel()
  }

  return (
    <div
      data-checkers-route-choice="true"
      onClick={dismissFromBackdrop}
      className="absolute inset-0 z-[70] flex items-center justify-center bg-black/70 pb-[max(.5rem,env(safe-area-inset-bottom))] pl-[max(.75rem,env(safe-area-inset-left))] pr-[max(.75rem,env(safe-area-inset-right))] pt-[max(.5rem,env(safe-area-inset-top))]"
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-summary`}
        className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-xl border bg-[#100c09] shadow-[0_18px_60px_rgba(0,0,0,0.8)]"
        style={{ borderColor: highContrast ? '#f0d381' : 'rgba(185,147,76,0.6)', color: highContrast ? '#fff5d6' : '#f6e0a2', background: highContrast ? '#000' : undefined }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 pb-1 pl-3 pr-2 pt-2">
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="font-serif text-base leading-tight tracking-[.04em] text-[#f0d381]">Choose a capture route</h2>
            <p id={`${id}-summary`} className="text-xs leading-snug text-[#d9c79f]">{routeChoiceSummary(routes)}</p>
          </div>
          <button ref={cancelRef} type="button" onClick={onCancel} className={`min-h-11 min-w-[4.5rem] shrink-0 rounded-lg border border-[#b9934c]/60 bg-black/40 px-3 text-sm font-semibold text-[#f0d381] ${FOCUS_RING}`}>Cancel</button>
        </div>
        {rejected && <p role="alert" className="shrink-0 px-3 pb-1 text-xs leading-snug text-red-100">That route was not played. Try again or cancel.</p>}
        <ul className="grid min-h-0 list-none grid-cols-1 gap-2 overflow-y-auto overscroll-contain p-2 pt-1 sm:grid-cols-2">
          {routes.map((route, index) => {
            const { path, captures } = describeRoute(route)
            return (
              <li key={path.join('-')} className="min-w-0">
                <button
                  type="button"
                  data-checkers-route={path.join('-')}
                  aria-label={routeLabel(route, index, routes.length)}
                  onClick={() => onChoose(route)}
                  className={`flex min-h-[3.5rem] w-full touch-manipulation flex-col items-start justify-center rounded-lg border border-[#f0d381]/60 bg-[#2a2114] px-3 py-1.5 text-left ${FOCUS_RING}`}
                >
                  <span aria-hidden="true" className="text-[10px] font-semibold uppercase leading-[14px] tracking-[.16em] text-[#b9a16f]">Route {index + 1}</span>
                  <span aria-hidden="true" className="text-[15px] font-bold leading-tight text-[#f6e0a2]">{path.join(' → ')}</span>
                  {captures.length > 0 && <span aria-hidden="true" className="text-xs leading-tight text-[#d9c79f]">Takes {captures.join(', ')}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
