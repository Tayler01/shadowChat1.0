import { useState, type ReactNode } from 'react'
import { ReactionPeopleDialog } from './ReactionPeopleDialog'

export type ReactionKind = 'general' | 'dm' | 'pin' | 'category' | 'comment' | 'live' | 'story' | 'hype'
export type ReactionTarget = { kind: ReactionKind; targetId: string }

// This button is a sibling of the write control. Inspecting the count must
// never toggle a reaction, navigate to the object, or open its image.
export function ReactorButton({
  kind, targetId, count, className = '', label, children,
}: ReactionTarget & { count: number; className?: string; label?: string; children?: ReactNode }) {
  const [openedFor, setOpenedFor] = useState<string | null>(null)
  if (count < 1 || !targetId) return null
  const key = kind + ':' + targetId
  const title = label || (kind === 'pin' || kind === 'category' || kind === 'story'
    ? 'See who hearted this' : 'See who reacted')
  return <>
    <button
      type="button"
      className={'reactor-button ' + className}
      aria-label={title + ' (' + count + ')'}
      title={title}
      aria-haspopup="dialog"
      onPointerDown={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation()
        // WebKit may leave touch focus on the message row. Give the native
        // dialog the real trigger to restore without scrolling the thread.
        event.currentTarget.focus({ preventScroll: true })
        setOpenedFor(key)
      }}
    >
      {children ?? count}
    </button>
    {openedFor === key && <ReactionPeopleDialog kind={kind} targetId={targetId} onClose={() => setOpenedFor(null)} />}
  </>
}
