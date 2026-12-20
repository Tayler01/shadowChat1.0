import { Component, type ReactNode, useEffect, useRef } from 'react'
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

import { MessageFocusOverlay } from './MessageFocusOverlay'
import { showActionErrorToast } from '../../lib/toastNotifications'
import { captureFrontendException } from '../../lib/telemetry'

// The quick actions ship with chat. Only the full emoji picker needs a download.
// A failed action must never tear down the conversation or its scroll position.
class ActionBoundary extends Component<{ focusKey: string; children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) {
    closeMessageFocus('dismiss', this.props.focusKey)
    captureFrontendException(error, 'message_actions')
    showActionErrorToast('Could not open message actions. Tap the message to retry.')
  }
  render() { return this.state.failed ? null : this.props.children }
}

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
          event.preventDefault()
        }}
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
        <ActionBoundary focusKey={focusKey}>
        <MessageFocusOverlay
          focusKey={focusKey}
          mode={mode}
          source={source}
          actions={actions}
          {...overlayProps}
        />
        </ActionBoundary>
      )}
    </div>
  )
}
