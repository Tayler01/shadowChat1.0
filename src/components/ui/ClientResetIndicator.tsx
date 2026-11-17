import React from 'react'
import type { ClientResetStatus } from '../../hooks/useClientResetStatus'

interface ClientResetIndicatorProps {
  status: ClientResetStatus
}

export const ClientResetIndicator: React.FC<ClientResetIndicatorProps> = ({ 
  status
}) => {
  const getStatusConfig = () => {
    switch (status) {
      case 'resetting':
        return {
          color: 'bg-[var(--state-warning)]',
          animate: true
        }
      case 'error':
        return {
          color: 'bg-[var(--state-danger)]',
          animate: false
        }
      case 'success':
      case 'idle':
      default:
        return null
    }
  }

  const config = getStatusConfig()

  // A healthy connection is the expected state and needs no permanent dot;
  // only a reset in progress or a failure is worth the user's attention.
  if (!config) return null

  return (
    <div className="ml-2" data-connection-status={status}>
      {/* Shared Comfort CSS bounds this pulse in reduced/no-motion modes. */}
      <div className={`w-2 h-2 rounded-full ${config.color}${config.animate ? ' animate-pulse' : ''}`} />
    </div>
  )
}
