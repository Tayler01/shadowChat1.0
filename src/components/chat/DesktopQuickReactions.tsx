import { useEffect, useRef, useState, type RefObject } from 'react'
import { QuickReactionRail } from './QuickReactionRail'
import { openMessageFocus, showMessageFocusPicker, useMessageFocusMode } from './useMessageFocus'

export function DesktopQuickReactions({ anchorRef, focusKey, reactions, onReact, normalizeEmoji }: {
  anchorRef: RefObject<HTMLElement>
  focusKey: string
  reactions: readonly string[]
  onReact: (emoji: string) => void
  normalizeEmoji: (emoji: string) => string
}) {
  const [open, setOpen] = useState(false)
  const shellRef = useRef<HTMLElement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const mode = useMessageFocusMode(focusKey)
  const enter = () => {
    clearTimeout(timer.current)
    setOpen(true)
  }
  const leave = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(false), 180)
  }
  useEffect(() => {
    const anchor = anchorRef.current
    const shell = anchor?.closest('[data-testid="message-bubble-shell"]') ?? anchor
    if (!(shell instanceof HTMLElement)) return
    shellRef.current = shell
    const onEnter = () => {
      if (typeof window.matchMedia !== 'function' || !window.matchMedia('(hover: none)').matches) enter()
    }
    shell.addEventListener('mouseenter', onEnter)
    shell.addEventListener('mouseleave', leave)
    return () => {
      clearTimeout(timer.current)
      shell.removeEventListener('mouseenter', onEnter)
      shell.removeEventListener('mouseleave', leave)
    }
  }, [anchorRef])
  if (!open || mode) return null
  return <QuickReactionRail open anchorRef={shellRef} reactions={[...reactions]} onReact={onReact}
    onAddReaction={() => { setOpen(false); openMessageFocus(focusKey); showMessageFocusPicker(focusKey) }}
    onClose={() => setOpen(false)} onPointerEnter={enter} onPointerLeave={leave} normalizeEmoji={normalizeEmoji} />
}
