import { useRef } from 'react'
import { ShieldCheck } from 'lucide-react'
import { useDialogAccessibility } from '../../../../hooks/useDialogAccessibility'
import type { ShadoLiveTerminalReason } from './shadoLiveModel'

export function ShadoLiveTerminalDialog({
  reason,
  message,
  onReturn,
}: {
  reason: ShadoLiveTerminalReason
  message: string
  onReturn: () => void
}) {
  const primaryRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useDialogAccessibility<HTMLDivElement>({
    open: true,
    onClose: () => undefined,
    initialFocusRef: primaryRef,
  })
  const title = reason === 'ended'
    ? 'This room has ended'
    : reason === 'removed'
      ? 'Removed from the room'
      : reason === 'replaced'
        ? 'Room opened elsewhere'
        : reason === 'ineligible'
          ? 'Room access changed'
          : 'Media connection ended'

  return (
    <div className="sl-cover sl-terminal">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="shado-live-terminal-title" aria-describedby="shado-live-terminal-description" className="max-h-full w-full max-w-sm overflow-y-auto rounded-[1.75rem] border border-[#d7aa46]/30 bg-[#0d0c0a] p-6 text-center shadow-[0_28px_90px_rgba(0,0,0,0.7)]">
        <ShieldCheck className="mx-auto h-8 w-8 text-[#e8bd58]" aria-hidden="true" />
        <h2 id="shado-live-terminal-title" className="mt-4 text-2xl font-bold text-white">{title}</h2>
        <p id="shado-live-terminal-description" className="mt-2 text-sm leading-6 text-[#aaa397]">{reason === 'ended' ? 'Audio has stopped. Return to Shado Live to find another room.' : message}</p>
        <button ref={primaryRef} type="button" onClick={onReturn} className="mt-5 min-h-12 w-full rounded-xl bg-[#d7aa46] text-sm font-bold text-black focus:outline-none focus:ring-2 focus:ring-[#f4d985] focus:ring-offset-2 focus:ring-offset-black">Back to Shado Live</button>
      </div>
    </div>
  )
}
