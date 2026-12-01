import { formatTime, shouldGroupMessage } from './utils'

type RunMessage = Parameters<typeof shouldGroupMessage>[0]

export type ConversationRunPosition = 'single' | 'start' | 'middle' | 'end'

export interface ConversationRun {
  /** Where this bubble sits in a same-sender run; drives joined frames. */
  position: ConversationRunPosition
  /** The next bubble in the run already shows this exact clock time. */
  timeShownByNext: boolean
}

/**
 * Describes a bubble's place among its neighbours. Callers pass no neighbour
 * across a day separator or an unread boundary, so a run never spans either.
 */
export function describeConversationRun(
  message: RunMessage,
  previous?: RunMessage,
  next?: RunMessage
): ConversationRun {
  const joinsPrevious = shouldGroupMessage(message, previous)
  const joinsNext = next ? shouldGroupMessage(next, message) : false
  return {
    position: joinsPrevious ? (joinsNext ? 'middle' : 'end') : joinsNext ? 'start' : 'single',
    timeShownByNext:
      joinsNext && Boolean(next) && formatTime(next!.created_at) === formatTime(message.created_at),
  }
}
