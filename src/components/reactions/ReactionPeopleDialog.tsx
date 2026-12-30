import { useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { deferredFeature } from '../ui/deferredFeature'
import type { ReactionTarget } from './ReactorButton'
import './reactions.css'

const ReactionPeople = deferredFeature('Reactions', () => import('./ReactionPeople'))

export function ReactionPeopleDialog({ kind, targetId, onClose }: ReactionTarget & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const dismiss = useRef(onClose)
  dismiss.current = onClose

  useLayoutEffect(() => {
    const element = dialog.current!
    const opener = document.activeElement
    element.showModal()
    // The parent (e.g. Pin Theater) may have its own document-level trap.
    // Let the native dialog own Tab and prevent Escape from closing both.
    const keys = (event: KeyboardEvent) => {
      if (!element.open) return
      if (event.key === 'Tab') event.stopPropagation()
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.preventDefault()
        dismiss.current()
      }
    }
    window.addEventListener('keydown', keys, true)
    return () => {
      window.removeEventListener('keydown', keys, true)
      element.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  const title = kind === 'hype' ? 'Hyped by'
    : kind === 'pin' || kind === 'category' || kind === 'story' ? 'Hearted by' : 'Reactions'
  return createPortal(
    <dialog ref={dialog} className="reaction-people" aria-labelledby={titleId}
      onPointerDown={event => event.stopPropagation()}
      onTouchStart={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => {
        event.stopPropagation()
        if (event.currentTarget === event.target) onClose()
      }}>
      <div className="reaction-people__panel">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" aria-label="Close reactions" onClick={onClose}><X size={20} /></button>
        </header>
        <ReactionPeople kind={kind} targetId={targetId} onClose={onClose}
          recovery={{ exit: onClose, exitLabel: 'Close', opening: <p role="status">Loading reactions…</p> }} />
      </div>
    </dialog>, document.body)
}
