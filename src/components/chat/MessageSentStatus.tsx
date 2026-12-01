import { cn } from '../../lib/utils'

// Caption for the latest server-confirmed own message. It only ever says
// Sent: the app has no delivered or read signal to claim.
export function MessageSentStatus({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        'mt-1 text-[0.6875rem] leading-4 text-neutral-400 [html[data-theme-mode=light]_&]:text-neutral-500',
        className
      )}
      data-testid="message-sent-status"
    >
      Sent
    </p>
  )
}
