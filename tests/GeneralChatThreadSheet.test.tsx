import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { GeneralChatThreadSheet } from '../src/features/general-chat-threads/GeneralChatThreadSheet'

let mockDesktop = false
let mockHasNewer = false
const mockSetFollowingLatest = jest.fn()
const mockLoadNewer = jest.fn().mockResolvedValue(undefined)

const mockRootMessage = {
  id: 'root-1',
  user_id: 'user-1',
  content: 'Thread root',
  message_type: 'text',
  created_at: '2026-07-13T12:00:00.000Z',
  updated_at: '2026-07-13T12:00:00.000Z',
  reactions: {},
  user: { id: 'user-1', display_name: 'Root author' },
}

const mockReplyMessage = {
  ...mockRootMessage,
  id: 'reply-1',
  user_id: 'user-2',
  content: 'Thread reply',
  reply_to: mockRootMessage.id,
  created_at: '2026-07-13T12:01:00.000Z',
  updated_at: '2026-07-13T12:01:00.000Z',
  user: { id: 'user-2', display_name: 'Reply author' },
}

type MockThreadMessage = typeof mockReplyMessage & {
  optimistic?: boolean
  delivery_status?: 'sending' | 'sent' | 'failed'
}

let mockRoot: typeof mockRootMessage = mockRootMessage
let mockReplies: MockThreadMessage[] = [mockReplyMessage]
let mockLoadedThreadId = 'root-1'
let mockPendingReplyCount = 0

const ownReply = (id: string, minute: number, extra: Partial<MockThreadMessage> = {}): MockThreadMessage => ({
  ...mockReplyMessage,
  id,
  user_id: 'reader-1',
  created_at: `2026-07-13T12:${String(minute).padStart(2, '0')}:00.000Z`,
  updated_at: `2026-07-13T12:${String(minute).padStart(2, '0')}:00.000Z`,
  user: { id: 'reader-1', display_name: 'Reader' },
  ...extra,
})

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'reader-1' } }) }))

jest.mock('../src/hooks/useIsDesktop', () => ({
  useIsDesktop: () => mockDesktop,
}))

jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ isReducedMotion: true }),
}))

jest.mock('../src/hooks/useDialogAccessibility', () => ({
  useDialogAccessibility: () => ({ current: null }),
}))

jest.mock('../src/hooks/useReadCursor', () => ({
  useReadCursor: () => ({ markRead: jest.fn().mockResolvedValue(undefined) }),
}))

jest.mock('../src/hooks/MessagesContext', () => ({
  useOptionalMessages: () => null,
}))

jest.mock('../src/features/general-chat-threads/useGeneralChatThread', () => ({
  useGeneralChatThread: () => ({
    rootMessage: mockRoot,
    replies: mockReplies,
    loading: false,
    loadedThreadId: mockLoadedThreadId,
    firstUnreadMessageId: 'reply-1',
    hasNewer: mockHasNewer,
    loadNewer: mockLoadNewer,
    error: null,
    hasOlder: false,
    loadingOlder: false,
    pendingReplyCount: mockPendingReplyCount,
    loadOlder: jest.fn(),
    refresh: jest.fn().mockResolvedValue(undefined),
    setFollowingLatest: mockSetFollowingLatest,
  }),
}))

jest.mock('../src/components/chat/MessageItem', () => ({
  MessageItem: ({ message, messageActionsPortalClassName, showSentStatus }: {
    message: { id: string }
    messageActionsPortalClassName?: string
    showSentStatus?: boolean
  }) => (
    <div
      data-testid={`thread-message-${message.id}`}
      data-actions-layer={messageActionsPortalClassName || ''}
      data-sent-status={showSentStatus ? 'true' : 'false'}
    />
  ),
}))

jest.mock('../src/components/chat/MessageInput', () => ({
  MessageInput: ({ disabled }: { disabled?: boolean }) => (
    <textarea aria-label="Thread composer" disabled={disabled} />
  ),
}))

jest.mock('../src/components/layout/MobileChatFooter', () => ({
  MobileChatFooter: ({ children }: { children: ReactNode }) => (
    <div data-testid="thread-mobile-footer">
      {children}
      <nav aria-label="Thread bottom navigation" />
    </div>
  ),
}))

const messagesApi = {
  sending: true,
  editMessage: jest.fn().mockResolvedValue(undefined),
  deleteMessage: jest.fn().mockResolvedValue(undefined),
  togglePin: jest.fn().mockResolvedValue(undefined),
  toggleReaction: jest.fn().mockResolvedValue(undefined),
  retryFailedMessage: jest.fn().mockResolvedValue(null),
  discardFailedMessage: jest.fn(),
  sendMessage: jest.fn().mockResolvedValue(mockReplyMessage),
}

const sheet = () => (
  <GeneralChatThreadSheet open threadId={mockRootMessage.id} currentView="chat" onViewChange={jest.fn()} onClose={jest.fn()} messagesApi={messagesApi as never} />
)

const captionedMessageIds = () =>
  Array.from(document.querySelectorAll('[data-sent-status="true"]'), node => node.getAttribute('data-testid'))

beforeEach(() => {
  mockRoot = mockRootMessage
  mockReplies = [mockReplyMessage]
  mockLoadedThreadId = 'root-1'
  mockPendingReplyCount = 0
})

describe('GeneralChatThreadSheet mobile shell', () => {
  beforeEach(() => {
    mockDesktop = false
    mockHasNewer = false
    mockSetFollowingLatest.mockClear()
    mockLoadNewer.mockClear()
  })

  test('publishes native takeover synchronously and holds forward pages through a bottom micro-swipe', () => {
    mockHasNewer = true
    render(<GeneralChatThreadSheet open threadId={mockRootMessage.id} currentView="chat" onViewChange={jest.fn()} onClose={jest.fn()} messagesApi={messagesApi as never} />)
    const scroll = screen.getByTestId('general-chat-thread-scroll')
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 400 })
    scroll.scrollTop = 600
    fireEvent.touchStart(scroll, { touches: [{clientX: 100, clientY: 160}] })
    expect(mockSetFollowingLatest).toHaveBeenLastCalledWith(false)
    fireEvent.touchMove(scroll, { touches: [{clientX: 100, clientY: 176}] })
    scroll.scrollTop = 595
    fireEvent.scroll(scroll)
    expect(mockLoadNewer).not.toHaveBeenCalled()
    fireEvent.touchEnd(scroll)
    scroll.scrollTop = 600
    fireEvent.scroll(scroll)
    expect(mockLoadNewer).toHaveBeenCalledTimes(1)
  })

  test('uses the shared mobile footer, keeps pending-send focus enabled, and layers actions above the sheet', () => {
    render(
      <GeneralChatThreadSheet
        open
        threadId={mockRootMessage.id}
        currentView="chat"
        onViewChange={jest.fn()}
        onClose={jest.fn()}
        messagesApi={messagesApi as never}
      />
    )

    expect(screen.getByTestId('thread-mobile-footer')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Thread bottom navigation' })).toBeInTheDocument()
    expect(screen.getByLabelText('Thread composer')).toBeEnabled()
    expect(screen.getByTestId('thread-message-root-1')).toHaveAttribute('data-actions-layer', '!z-[150]')
    expect(screen.getByTestId('thread-message-reply-1')).toHaveAttribute('data-actions-layer', '!z-[150]')
    expect(screen.getByTestId('general-chat-thread-scroll')).toHaveClass(
      'pb-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-mobile-scroll-keyboard-inset,0px)_+_0.75rem)]'
    )
  })

  test('keeps the composer inline on desktop without mounting a second mobile footer', () => {
    mockDesktop = true
    render(
      <GeneralChatThreadSheet
        open
        threadId={mockRootMessage.id}
        currentView="chat"
        onViewChange={jest.fn()}
        onClose={jest.fn()}
        messagesApi={messagesApi as never}
      />
    )

    expect(screen.queryByTestId('thread-mobile-footer')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Thread composer')).toBeEnabled()
  })
})

describe('GeneralChatThreadSheet Sent receipt', () => {
  beforeEach(() => {
    mockHasNewer = false
  })

  test('labels only the latest confirmed own reply, never the root or other members', () => {
    mockRoot = { ...mockRootMessage, user_id: 'reader-1' }
    mockReplies = [
      ownReply('mine-latest', 3),
      mockReplyMessage,
      ownReply('mine-old', 2),
      { ...mockReplyMessage, id: 'theirs-newest', created_at: '2026-07-13T12:04:00.000Z' },
    ]
    render(sheet())

    expect(captionedMessageIds()).toEqual(['thread-message-mine-latest'])
    expect(screen.getByTestId('thread-message-root-1')).toHaveAttribute('data-sent-status', 'false')
  })

  test('keeps the receipt on the last confirmed reply while a newer one is pending or failed', () => {
    mockReplies = [ownReply('mine-confirmed', 2), ownReply('local-pending', 3, { optimistic: true, delivery_status: 'sending' })]
    const { rerender } = render(sheet())
    expect(captionedMessageIds()).toEqual(['thread-message-mine-confirmed'])

    mockReplies = [ownReply('mine-confirmed', 2), ownReply('local-failed', 3, { optimistic: true, delivery_status: 'failed' })]
    rerender(sheet())
    expect(captionedMessageIds()).toEqual(['thread-message-mine-confirmed'])

    mockReplies = [ownReply('mine-confirmed', 2), ownReply('server-retried', 3, { optimistic: false, delivery_status: 'sent' })]
    rerender(sheet())
    expect(captionedMessageIds()).toEqual(['thread-message-server-retried'])
  })

  test('stays quiet while newer replies are unloaded or another thread is still loaded', () => {
    mockReplies = [ownReply('mine', 2)]
    mockHasNewer = true
    const { rerender } = render(sheet())
    expect(captionedMessageIds()).toEqual([])

    mockHasNewer = false
    mockPendingReplyCount = 1
    rerender(sheet())
    expect(captionedMessageIds()).toEqual([])

    mockPendingReplyCount = 0
    mockLoadedThreadId = 'previous-thread'
    rerender(sheet())
    expect(captionedMessageIds()).toEqual([])

    mockLoadedThreadId = 'root-1'
    rerender(sheet())
    expect(captionedMessageIds()).toEqual(['thread-message-mine'])
  })
})
