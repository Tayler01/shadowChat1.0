import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Loader2, MailOpen } from 'lucide-react'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import { CatchUpCard, type CardProps } from './CatchUpCard'
import { NotificationSandDisintegration } from './NotificationSandDisintegration'
import { captureNotificationSandSnapshot, NOTIFICATION_SAND_DURATION_MS, type NotificationSandSnapshot } from './notificationSand'
import { bindSwipe, type SwipeActions } from './swipeToRead'

type Phase = 'idle' | 'dragging' | 'saving' | 'dismissing' | 'collapsing'

type Props = CardProps & {
  category: string
  onLock: (locked: boolean) => void
  onRead: (depart: () => Promise<void>) => Promise<boolean>
  onMoveFocus: () => void
}

const wait = (ms: number) => new Promise<null>(resolve => window.setTimeout(() => resolve(null), ms))
const easing = 'cubic-bezier(.22,.76,.25,1)'

export function NotificationRow({ onLock, onRead, onMoveFocus, ...card }: Props) {
  const { effectivePreferences: { motion } } = useComfortPreferences()
  const [phase, setPhase] = useState<Phase>('idle')
  const [snapshot, setSnapshot] = useState<NotificationSandSnapshot | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const offset = useRef(0)
  const action = useRef<SwipeActions>()
  const busy = useRef(false)
  const finishSand = useRef<() => void>()
  const saving = phase === 'saving'
  const departing = phase === 'dismissing' || phase === 'collapsing'

  function move(x: number, armed: boolean) {
    if (!surface.current || !root.current) return
    offset.current = x
    surface.current.style.transform = x ? `translate3d(${x}px,0,0)` : ''
    surface.current.dataset.swipeOffset = String(Math.round(x))
    root.current.style.setProperty('--cu-reveal-center', `${x / 2}px`)
    root.current.dataset.armed = String(armed)
  }

  function reset() {
    move(0, false)
    setPhase('idle')
  }

  async function dismiss(swipe = false) {
    const node = root.current
    const face = surface.current
    if (busy.current || card.disabled || !node || !face) return
    busy.current = true
    const hadFocus = node.contains(document.activeElement)
    const origin = offset.current
    const captured = swipe && motion === 'full'
      ? captureNotificationSandSnapshot(face).catch(() => null)
      : null
    setPhase('saving')
    const depart = async () => {
      if (!node.isConnected) return
      // Keep the real card in place until persistence succeeds. A slow capture,
      // missing canvas or cancelled animation can never hold up a confirmed read.
      const sand = captured ? await Promise.race([captured, wait(100)]) : null
      if (!node.isConnected) return
      const { width, height } = node.getBoundingClientRect()
      setPhase('dismissing')
      if (sand) {
        const complete = new Promise<void>(resolve => { finishSand.current = resolve })
        setSnapshot(sand)
        await Promise.race([complete, wait(NOTIFICATION_SAND_DURATION_MS + 120)])
      } else if (motion !== 'none' && face.animate) {
        const frames = motion === 'full'
          ? [{ transform: `translateX(${origin}px)` }, { transform: `translateX(${-width}px)` }]
          : [{ opacity: 1 }, { opacity: 0 }]
        await face.animate(frames, { duration: motion === 'full' ? 205 : 80, easing, fill: 'forwards' }).finished.catch(() => {})
      }
      if (!node.isConnected) return
      setPhase('collapsing')
      if (motion === 'full' && node.animate) {
        await node.animate([{ height: `${height}px` }, { height: '0px' }], {
          duration: 195, easing, fill: 'forwards',
        }).finished.catch(() => {})
      }
      if (hadFocus && (node.contains(document.activeElement) || document.activeElement === document.body)) onMoveFocus()
    }
    // An optional visual effect cannot undo an acknowledged server write.
    const ok = await onRead(() => depart().catch(() => undefined))
    if (!ok && node.isConnected) {
      busy.current = false
      reset()
    }
  }

  useLayoutEffect(() => {
    action.current = {
      disabled: () => busy.current || !!card.disabled,
      lock: locked => {
        if (locked) setPhase('dragging')
        onLock(locked)
      },
      move,
      release: commit => {
        if (commit) void dismiss(true)
        else reset()
      },
    }
  })

  useLayoutEffect(() => {
    const unbind = bindSwipe(surface.current!, {
      disabled: () => !!action.current?.disabled(),
      lock: value => action.current?.lock(value),
      move: (x, armed) => action.current?.move(x, armed),
      release: commit => action.current?.release(commit),
    })
    return () => {
      unbind()
      finishSand.current?.()
    }
  }, [])

  return (
    <div
      ref={root}
      className="cu-row"
      data-testid={`notification-row-${card.item.id}`}
      data-notification-swipe-id={card.item.id}
      data-dismiss-phase={phase}
      aria-busy={saving}
    >
      <div className="cu-reveal" aria-hidden="true">
        <span className="cu-seal">
          {saving ? <Loader2 className="animate-spin" size={20} /> : (
            <>
              <MailOpen className="cu-swipe-open" size={19} />
              <Check className="cu-swipe-check" size={22} />
            </>
          )}
        </span>
        <span className="cu-release">{saving ? 'Saving' : departing ? 'Read' : 'Mark read'}</span>
      </div>
      <div
        ref={surface}
        className="cu-face"
        data-testid={`notification-swipe-${card.item.id}`}
        data-swipe-offset="0"
        data-card-disintegration={snapshot ? 'active' : 'inactive'}
      >
        <CatchUpCard {...card} opening={card.opening || (saving && !offset.current)} onRead={() => void dismiss()} />
      </div>
      {snapshot && (
        <NotificationSandDisintegration
          itemId={card.item.id}
          snapshot={snapshot}
          originX={offset.current}
          onComplete={() => finishSand.current?.()}
        />
      )}
    </div>
  )
}
