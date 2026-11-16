import React, { useEffect, useRef, useState } from 'react'
import type { Message } from '../../lib/supabase'
import { cn } from '../../lib/utils'
import { splitReactionOverflow } from './messageFocusModel'
import './message-focus.css'

export type MessageReactionSummary = {
  count: number
  users?: string[]
  reactedByCurrentUser?: boolean
}

const normalizeEmojiValue = (emoji: string) => emoji.trim()

const DEFAULT_MAX_VISIBLE = 6

// Shared reaction chips for group chat and DMs. The caller owns the reaction
// write (optimistic state, rollback and error notice); a chip only reports the
// tap and stays busy until that write settles so a double tap cannot toggle twice.
export const MessageReactions = React.memo(function MessageReactions({
  message,
  reactions: providedReactions,
  currentUserId,
  onReact,
  className = '',
  align = 'start',
  maxVisible = DEFAULT_MAX_VISIBLE,
  disabled = false,
}: {
  message?: Pick<Message, 'reactions'>
  reactions?: Record<string, MessageReactionSummary>
  currentUserId?: string
  onReact: (emoji: string) => void | Promise<void>
  className?: string
  align?: 'start' | 'end'
  maxVisible?: number
  disabled?: boolean
}) {
  const reactions: Record<string, MessageReactionSummary> = providedReactions ?? message?.reactions ?? {}
  const [expanded, setExpanded] = useState(false)
  const [pendingEmoji, setPendingEmoji] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const entries = Object.entries(reactions).filter(([, data]) => Number(data?.count ?? 0) > 0)
  if (entries.length === 0) return null

  const { visible, hiddenCount } = splitReactionOverflow(entries, maxVisible, expanded)

  const handleReact = (emoji: string) => {
    if (disabled || pendingEmoji) return
    const result = onReact(emoji)
    if (!result || typeof result.then !== 'function') return
    setPendingEmoji(emoji)
    const settle = () => {
      if (mountedRef.current) setPendingEmoji(null)
    }
    result.then(settle, settle)
  }

  return (
    <div
      className={cn('message-reactions', align === 'end' && 'message-reactions--end', className)}
      role="group"
      aria-label="Reactions"
      data-testid="message-reactions"
    >
      {visible.map(([emoji, data]) => {
        const isReacted = data.reactedByCurrentUser
          ?? data.users?.includes(currentUserId ?? '')
          ?? false
        const value = normalizeEmojiValue(emoji)
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => handleReact(emoji)}
            className="message-reaction-chip"
            aria-label={`Reaction ${value} count ${data.count}`}
            aria-pressed={isReacted}
            aria-busy={pendingEmoji === emoji ? true : undefined}
            aria-disabled={disabled || undefined}
          >
            <span className="message-reaction-chip__face">
              <span className="message-reaction-chip__emoji" aria-hidden="true">{value}</span>
              <span className="message-reaction-chip__count" aria-hidden="true">{data.count}</span>
            </span>
          </button>
        )
      })}
      {(hiddenCount > 0 || (expanded && entries.length > maxVisible)) && (
        <button
          type="button"
          onClick={() => setExpanded(current => !current)}
          className="message-reaction-chip"
          aria-expanded={expanded}
          aria-label={expanded ? 'Show fewer reactions' : `Show ${hiddenCount} more ${hiddenCount === 1 ? 'reaction' : 'reactions'}`}
        >
          <span className="message-reaction-chip__face">
            <span className="message-reaction-chip__count" aria-hidden="true">
              {expanded ? 'Less' : `+${hiddenCount}`}
            </span>
          </span>
        </button>
      )}
    </div>
  )
})
