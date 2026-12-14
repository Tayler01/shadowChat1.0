import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function WeatherDialog({ title, onDismiss, busy, children }: {
  title: string
  onDismiss: () => void
  busy?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="weather-dialog"
      aria-label={title}
      onCancel={event => {
        event.preventDefault()
        if (!busy) onDismiss()
      }}
      onClick={event => {
        if (!busy && event.target === event.currentTarget) onDismiss()
      }}
    >
      <div>
        <div className="weather-heading">
          <h2>{title}</h2>
          <button type="button" className="weather-icon" disabled={busy} onClick={onDismiss} aria-label="Close">
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
