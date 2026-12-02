import { lazy, Suspense, useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '../../lib/utils'
import type { ChatMessageAction } from './ChatMessageActionsMenu'
import type { MessageFocusPreview } from './messageFocusModel'
import {
  closeMessageFocus,
  openMessageFocus,
  useMessageFocusCloseListener,
  useMessageFocusMode,
  useMessageFocusSource,
  useMessageFocusGestures,
} from './useMessageFocus'
import './message-focus.css'

const loadOverlay = () => import('./MessageFocusOverlay').then(module => ({ default: module.MessageFocusOverlay }))
const MessageFocusOverlay = lazy(loadOverlay)
const warmOverlay = () => { void loadOverlay().catch(() => undefined) }

type MessageFocusProps = {
  // Unique per surface and message, e.g. `general:<id>` or `dm:<id>`.
  focusKey: string
  anchorRef: RefObject<HTMLElement>
  authorName: string
  align?: 'start' | 'end'
  preview: MessageFocusPreview
  actions: ChatMessageAction[]
  reactions?: string[]
  selectedReactions?: string[]
  onReact?: (emoji: string) => void
  normalizeEmoji?: (emoji: string) => string
  replyFocus?: boolean
  pickerAriaLabel?: string
  className?: string
  buttonClassName?: string
  portalClassName?: string
}

// The message's visible action target plus, while this message owns Message
// Focus, the coordinated overlay. Rows pass their existing permission-aware
// actions; nothing is decided here.
export function MessageFocus({
  focusKey,
  className,
  buttonClassName,
  actions,
  ...overlayProps
}: MessageFocusProps) {
  const mode = useMessageFocusMode(focusKey)
  const source = useMessageFocusSource(focusKey)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const restoreTriggerFocusRef = useRef(true)
  const gestures = useMessageFocusGestures(focusKey, { trigger: true })

  useEffect(() => () => closeMessageFocus('unmount', focusKey), [focusKey])

  useMessageFocusCloseListener(event => {
    if (event.key !== focusKey || event.mode === 'reply' || event.reason === 'unmount') return
    // Keyboard and screen-reader users land back on the message they left;
    // the composer is never refocused behind their back.
    if (restoreTriggerFocusRef.current) triggerRef.current?.focus({ preventScroll: true })
  })

  if (!actions.some(action => !action.hidden)) return null

  const expanded = mode === 'actions' || mode === 'picker'

  return (
    <div className={cn('inline-flex', className)} onKeyDownCapture={() => { restoreTriggerFocusRef.current = true }}>
      <button
        {...gestures}
        ref={triggerRef}
        type="button"
        className={cn('message-focus-trigger', buttonClassName)}
        aria-label="Message actions"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        // Opening actions must not blur the composer before the tap lands.
        onPointerDown={event => {
          restoreTriggerFocusRef.current = false
          gestures.onPointerDown(event)
          warmOverlay()
          event.preventDefault()
        }}
        onPointerEnter={warmOverlay}
        onFocus={warmOverlay}
        onMouseDown={event => event.preventDefault()}
        onClick={event => {
          if (event.detail === 0) restoreTriggerFocusRef.current = true
          if (expanded) closeMessageFocus('dismiss', focusKey)
          else openMessageFocus(focusKey, 'trigger')
        }}
      >
        <span className="message-focus-trigger__dot">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </span>
      </button>
      {mode && (
        <Suspense fallback={<span role="status" className="sr-only">Opening message actions…</span>}>
        <MessageFocusOverlay
          focusKey={focusKey}
          mode={mode}
          source={source}
          actions={actions}
          {...overlayProps}
        />
        </Suspense>
      )}
    </div>
  )
}
