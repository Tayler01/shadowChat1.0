import { Button } from '../ui/Button'
import { useOptionalHype } from '../../hooks/useHype'
import { getBlockedActionMessage } from '../../lib/moderation'
import { showActionErrorToast } from '../../lib/toastNotifications'
import { formatHypeEntryLabel, getHypeChargeSummary } from '../../lib/hypePresentation'
import { cn } from '../../lib/utils'
import { HaloGlyph } from '../chat/MessageHypeBadge'

type HypeBellButtonProps = {
  compact?: boolean
  className?: string
}

export function HypeBellButton({ compact = false, className }: HypeBellButtonProps) {
  const hype = useOptionalHype()
  if (!hype) return null

  const { status, loadingStatus, ringing, ringBell } = hype
  const charge = getHypeChargeSummary(status)
  const disabled = loadingStatus || ringing || !charge.available
  const label = formatHypeEntryLabel('Hype the chat', status)

  const handleClick = async () => {
    try {
      await ringBell()
    } catch (error) {
      const message = await getBlockedActionMessage('general_chat', error, 'Failed to ring Hype')
      showActionErrorToast(message)
    }
  }

  return (
    <Button
      type="button"
      variant={charge.available ? 'secondary' : 'ghost'}
      size="sm"
      disabled={disabled}
      loading={ringing}
      onClick={handleClick}
      className={cn(
        'shrink-0 border-[rgba(var(--theme-accent-strong-rgb),0.28)] bg-[rgba(var(--theme-accent-rgb),0.08)] text-[var(--theme-accent-readable)] hover:border-[rgba(var(--theme-accent-strong-rgb),0.48)]',
        compact ? 'h-10 w-10 px-0 py-0' : 'h-10 gap-2 px-3',
        className
      )}
      aria-label={label}
      title={label}
    >
      <HaloGlyph className="h-4 w-4" />
      {!compact && <span className="ml-2 whitespace-nowrap">{label}</span>}
    </Button>
  )
}
