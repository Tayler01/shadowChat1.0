import { render, screen } from '@testing-library/react'
import { MessageItem } from '../apps/streamlined/src-overrides/components/chat/MessageItem'
import { describeConversationRun } from '../src/lib/conversationRun'
import type { Message } from '../src/lib/supabase'

jest.mock('../src/config', () => ({
  PRESENCE_INTERVAL_MS: 30000,
  MESSAGE_FETCH_LIMIT: 40,
}))
jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1' }, profile: { id: 'u1', admin_role: null } }),
}))
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => jest.requireMock('../src/hooks/useAuth'))
jest.mock('../src/hooks/useAdminAccess', () => ({
  useAdminAccess: () => ({ isOperator: false }),
}))
jest.mock('../src/hooks/useHype', () => ({
  useOptionalHype: () => null,
}))
jest.mock('../src/hooks/useToneAnalysisEnabled', () => ({
  useToneAnalysisEnabled: () => ({ enabled: false, setEnabled: jest.fn() }),
}))
jest.mock('../src/lib/messageLibrary', () => ({
  saveMessageToLibrary: jest.fn(),
}))
jest.mock('../src/lib/linkPreview', () => ({
  tokenizeMessageText: jest.requireActual('../src/lib/linkPreview').tokenizeMessageText,
  extractFirstMessageUrl: jest.requireActual('../src/lib/linkPreview').extractFirstMessageUrl,
  fetchLinkPreview: jest.fn(() => new Promise(() => {})),
}))

const author = (id: string) => ({
  id,
  email: '',
  username: id,
  display_name: id === 'u1' ? 'Alice' : 'River',
  status: 'online',
  status_message: '',
  color: 'red',
  last_active: '',
  created_at: '',
  updated_at: '',
})

const at = (id: string, userId: string, time: string, extra: Partial<Message> = {}) =>
  ({
    id,
    user_id: userId,
    content: `message ${id}`,
    message_type: 'text',
    reactions: {},
    pinned: false,
    created_at: `2026-11-20T${time}.000Z`,
    updated_at: `2026-11-20T${time}.000Z`,
    user: author(userId),
    ...extra,
  }) as unknown as Message

describe('describeConversationRun', () => {
  const first = at('a', 'u2', '10:01:05')
  const second = at('b', 'u2', '10:01:40')
  const third = at('c', 'u2', '10:03:10')
  const other = at('d', 'u1', '10:03:30')
  const late = at('e', 'u1', '10:20:00')

  test('places each bubble of a same-sender run', () => {
    expect(describeConversationRun(first, undefined, second).position).toBe('start')
    expect(describeConversationRun(second, first, third).position).toBe('middle')
    expect(describeConversationRun(third, second, other).position).toBe('end')
  })

  test('an author change or a long pause ends the run', () => {
    expect(describeConversationRun(other, third, late).position).toBe('single')
    expect(describeConversationRun(late, other).position).toBe('single')
  })

  test('a withheld neighbour (day separator, unread boundary) splits the run', () => {
    expect(describeConversationRun(second, undefined, third).position).toBe('start')
    expect(describeConversationRun(second, first, undefined).position).toBe('end')
  })

  test('a time is redundant only when the next bubble of the run shows the same minute', () => {
    expect(describeConversationRun(first, undefined, second).timeShownByNext).toBe(true)
    expect(describeConversationRun(second, first, third).timeShownByNext).toBe(false)
    expect(describeConversationRun(third, second, other).timeShownByNext).toBe(false)
    expect(describeConversationRun(third, second).timeShownByNext).toBe(false)
  })
})

describe('streamlined MessageItem in a run', () => {
  const handlers = {
    onEdit: async () => {},
    onDelete: async () => {},
    onTogglePin: async () => {},
    onToggleReaction: async () => {},
  }
  const previous = at('p', 'u2', '10:01:05')
  const continued = at('m', 'u2', '10:01:40')

  test('a continued bubble joins its run, hides the repeated header and keeps an exact assistive time', () => {
    const { container } = render(
      <MessageItem message={continued} previousMessage={previous} runPosition="end" {...handlers} />
    )

    const bubble = container.querySelector('.conversation-run-bubble')
    expect(bubble).toHaveAttribute('data-run-position', 'end')
    expect(bubble).toHaveAttribute('data-run-side', 'start')
    expect(bubble).toHaveTextContent('message m')

    const times = container.querySelectorAll('time')
    expect(times).toHaveLength(1)
    expect(times[0]).toHaveAttribute('datetime', continued.created_at)
    expect(times[0].closest('[data-message-time="assistive"]')).toHaveClass('sr-only')
    expect(screen.queryByText('River')).toBeNull()
  })

  test('every bubble of a run keeps its own Message actions control', () => {
    render(<MessageItem message={continued} previousMessage={previous} runPosition="middle" {...handlers} />)
    expect(screen.getByRole('button', { name: 'Message actions' })).toBeInTheDocument()
  })

  test('the first bubble of a run keeps the visible author and exact time', () => {
    const { container } = render(<MessageItem message={previous} runPosition="start" {...handlers} />)

    expect(screen.getByText('River')).toBeInTheDocument()
    const times = container.querySelectorAll('time')
    expect(times).toHaveLength(1)
    expect(times[0]).toHaveAttribute('datetime', previous.created_at)
    expect(times[0].closest('.sr-only')).toBeNull()
    expect(container.querySelector('.conversation-run-bubble')).toHaveAttribute('data-run-position', 'start')
  })

  test('an edited continued bubble still says so, and the latest own bubble keeps Sent', () => {
    const own = at('o', 'u1', '10:05:10', { edited_at: '2026-11-20T10:06:00.000Z' } as Partial<Message>)
    const { container } = render(
      <MessageItem
        message={own}
        previousMessage={at('n', 'u1', '10:05:00')}
        runPosition="end"
        showSentStatus
        {...handlers}
      />
    )

    expect(container.querySelector('[data-message-time="assistive"]')).toHaveTextContent(/\(edited\)/)
    expect(screen.getByTestId('message-sent-status')).toHaveTextContent('Sent')
    expect(container.querySelector('.conversation-run-bubble--own')).toHaveAttribute('data-run-position', 'end')
  })

  test('without a run position a bubble keeps its own complete frame', () => {
    const { container } = render(<MessageItem message={previous} {...handlers} />)
    expect(container.querySelector('.conversation-run-bubble')).toBeNull()
    expect(container.querySelector('[data-run-position]')).toBeNull()
  })
})
