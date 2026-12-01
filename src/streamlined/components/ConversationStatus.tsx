import { useEffect, useState, type ReactNode } from 'react'
import './conversation-status.css'

/** The four states the group and DM hooks already publish. */
export type ConversationRecoveryState = 'connecting' | 'live' | 'recovering' | 'offline'

const RECOVERING_DELAY_MS = 1500
const OFFLINE_DELAY_MS = 400
const EARLIER_DELAY_MS = 350
const RETRY_ACK_MS = 1200

/** True once `active` has held for `delayMs`; false again as soon as it drops. */
function useHeldFor(active: boolean, delayMs: number) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!active) {
      setHeld(false)
      return
    }
    const timer = window.setTimeout(() => setHeld(true), delayMs)
    return () => window.clearTimeout(timer)
  }, [active, delayMs])
  return active && held
}

/**
 * A zero-height layer pinned to the top of a message scroller. Whatever it
 * holds floats over the conversation, so showing or hiding a status never
 * moves a bubble or the reading position.
 */
export function ConversationStatusRail({ surface, children }: { surface: 'chat' | 'dm'; children: ReactNode }) {
  return <div className="conversation-status-rail" data-surface={surface} data-testid="conversation-status-rail">
    <div className="conversation-status-rail__stack">{children}</div>
  </div>
}

/**
 * The delayed connection line. It reads only the hook's recovery state: a
 * short reconnect never shows, a longer one says so quietly, and offline adds
 * a Retry that calls the hook's own recovery.
 */
export function ConversationRecoveryStatus({
  state,
  onRetry,
  loadingEarlier = false,
}: {
  state?: ConversationRecoveryState
  onRetry?: () => void
  loadingEarlier?: boolean
}) {
  const offline = useHeldFor(state === 'offline', OFFLINE_DELAY_MS)
  const recovering = useHeldFor(state === 'recovering', RECOVERING_DELAY_MS)
  const earlier = useHeldFor(loadingEarlier, EARLIER_DELAY_MS)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    if (!retrying) return
    const timer = window.setTimeout(() => setRetrying(false), RETRY_ACK_MS)
    return () => window.clearTimeout(timer)
  }, [retrying])

  if (offline) {
    return <div className="conversation-status-pill" data-recovery-status="offline" data-testid="conversation-recovery-status">
      <span className="conversation-status-pill__mark" data-tone="offline" aria-hidden="true" />
      <span role="status">{retrying ? 'Trying again…' : 'No connection'}</span>
      {onRetry && <button
        type="button"
        className="conversation-status-pill__action"
        aria-label="Retry connecting"
        disabled={retrying}
        onClick={() => { setRetrying(true); onRetry() }}
      >
        Retry
      </button>}
    </div>
  }
  if (recovering) {
    return <div className="conversation-status-pill" data-recovery-status="recovering" data-testid="conversation-recovery-status" role="status">
      <span className="conversation-status-pill__mark" aria-hidden="true" />
      Reconnecting…
    </div>
  }
  if (earlier) {
    return <div className="conversation-status-pill" data-recovery-status="earlier" data-testid="conversation-earlier-status" role="status">
      <span className="conversation-status-pill__mark" aria-hidden="true" />
      Loading earlier messages…
    </div>
  }
  return null
}

export interface ConversationNoticeAction {
  label: string
  onClick: () => void
}

/** One readable line and its actions, in place of a boxed card. */
export function ConversationNotice({
  message,
  actions = [],
  role = 'status',
  floating = false,
  testId = 'conversation-notice',
}: {
  message: string
  actions?: ConversationNoticeAction[]
  role?: 'status' | 'alert'
  floating?: boolean
  testId?: string
}) {
  return <div role={role} className="conversation-notice" data-floating={floating ? 'true' : undefined} data-testid={testId}>
    <p>{message}</p>
    {actions.length > 0 && <div className="conversation-notice__actions">
      {actions.map(action => <button key={action.label} type="button" onClick={action.onClick}>{action.label}</button>)}
    </div>}
  </div>
}

const BUBBLES: Array<{ own?: boolean; size: 'long' | 'short' | 'mid' }> = [
  { size: 'mid' }, { size: 'long' }, { own: true, size: 'short' }, { size: 'short' }, { own: true, size: 'mid' }, { size: 'long' },
]

/**
 * The outline of what is arriving, in the place it will arrive. It is still,
 * waits a moment before appearing, and is announced once as plain text.
 */
export function ConversationSkeleton({ shape, label }: { shape: 'bubbles' | 'people'; label: string }) {
  return <div className="conversation-skeleton" data-shape={shape} data-testid="conversation-skeleton" role="status">
    <span className="sr-only">{label}</span>
    {shape === 'bubbles'
      ? <div className="conversation-skeleton__bubbles" aria-hidden="true">
        {BUBBLES.map((bubble, index) => <span key={index} data-own={bubble.own ? 'true' : undefined} data-size={bubble.size} />)}
      </div>
      : <div className="conversation-skeleton__people" aria-hidden="true">
        {[0, 1, 2, 3, 4].map(index => <div key={index}><b /><span><i /><i /></span></div>)}
      </div>}
  </div>
}

/** An unboxed resting state: nothing here yet, or nothing reachable right now. */
export function ConversationEmpty({
  icon,
  title,
  body,
  action,
  role,
  testId = 'conversation-empty',
}: {
  icon?: ReactNode
  title: ReactNode
  body?: string
  action?: ConversationNoticeAction
  role?: 'status' | 'alert'
  testId?: string
}) {
  return <div className="conversation-empty" data-testid={testId} role={role}>
    {icon && <span className="conversation-empty__icon" aria-hidden="true">{icon}</span>}
    <h3>{title}</h3>
    {body && <p>{body}</p>}
    {action && <button type="button" onClick={action.onClick}>{action.label}</button>}
  </div>
}
