import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { MessageList } from '../src/components/chat/MessageList'
import type { Message } from '../src/lib/supabase'
import { saveMessageScrollAnchor } from '../src/lib/messageScrollAnchor'

const mockUseMessages = jest.fn()
const mockUseTyping = jest.fn()
const mockUseAuth = jest.fn()
const mockUseReadCursor = jest.fn()
const mockUseUnreadScroll = jest.fn()
const mockScrollToBottom = jest.fn()
const mockHandleUnreadScroll = jest.fn()
const mockMarkLatestRead = jest.fn()
const mockUnreadState = {
  initialPositionReady: null as boolean | null,
  autoScroll: true,
  firstUnreadMessageId: null as string | null,
  feedState: null as string | null,
}

jest.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
      <div {...props}>{children}</div>
    ),
  },
}))

jest.mock('../src/hooks/useMessages', () => ({
  useMessages: () => mockUseMessages(),
}))

jest.mock('../src/hooks/useTyping', () => ({
  useTyping: () => mockUseTyping(),
}))

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}))

jest.mock('../src/hooks/useReadCursor', () => ({
  useReadCursor: () => mockUseReadCursor(),
}))

jest.mock('../src/hooks/useUnreadScroll', () => ({
  useUnreadScroll: (options: unknown) => mockUseUnreadScroll(options),
}))

mockUseUnreadScroll.mockImplementation(() => ({
  autoScroll: mockUnreadState.autoScroll,
  initialPositionReady: mockUnreadState.initialPositionReady ?? (!mockUseMessages()?.loading && mockUnreadState.feedState !== 'targetingFirstUnread' && mockUnreadState.feedState !== 'targetingDeepLink'),
  firstUnreadMessageId: mockUnreadState.firstUnreadMessageId,
  feedState: mockUnreadState.feedState ?? (mockUnreadState.autoScroll ? 'bottomPinned' : 'userScrolledUp'),
  targetMessageId: mockUnreadState.firstUnreadMessageId,
  lastObservedMessageId: mockUnreadState.firstUnreadMessageId,
  lastFlushedMessageId: null,
  setAutoScroll: jest.fn(),
  setFirstUnreadMessageId: jest.fn(),
  handleUnreadScroll: mockHandleUnreadScroll,
  scrollToBottom: mockScrollToBottom,
  scrollToBottomIfFollowing: mockScrollToBottom,
  markLatestRead: mockMarkLatestRead,
}))

jest.mock('../src/components/chat/MessageItem', () => ({
  MessageItem: ({ message }: { message: Message }) => (
    <div id={`message-${message.id}`} data-testid={`message-${message.id}`}>
      {message.content}
    </div>
  ),
}))

jest.mock('../src/components/chat/FailedMessageItem', () => ({
  FailedMessageItem: () => <div data-testid="failed-message" />,
}))

jest.mock('../src/components/ui/LoadingSpinner', () => ({
  LoadingSpinner: () => <span data-testid="loading-spinner" />,
}))

jest.mock('../src/components/ui/UserRoleBadge', () => ({
  UserRoleBadge: () => null,
}))

jest.mock('../src/components/ui/UserPresenceBadge', () => ({
  UserPresenceBadge: () => null,
}))

const message = {
  id: 'm1',
  user_id: 'u1',
  content: 'A tiny group chat thread',
  message_type: 'text',
  reactions: {},
  pinned: false,
  created_at: '2026-05-03T12:00:00.000Z',
  updated_at: '2026-05-03T12:00:00.000Z',
  user: {
    id: 'u1',
    email: 'alice@example.com',
    username: 'alice',
    display_name: 'Alice',
    status: 'online',
    status_message: '',
    color: '#d7aa46',
    last_active: '2026-05-03T12:00:00.000Z',
    created_at: '2026-05-03T12:00:00.000Z',
    updated_at: '2026-05-03T12:00:00.000Z',
  },
} as unknown as Message

const makeMessage = (index: number) => ({
  ...message,
  id: `m${index}`,
  content: `Message ${index}`,
  created_at: new Date(Date.UTC(2026, 4, 3, 12, 0, index)).toISOString(),
  updated_at: new Date(Date.UTC(2026, 4, 3, 12, 0, index)).toISOString(),
}) as unknown as Message

const messageListElement = (props: React.ComponentProps<typeof MessageList> = {}) => (
  <MessageList messagesApi={mockUseMessages()} {...props} />
)

const renderMessageList = (props: React.ComponentProps<typeof MessageList> = {}) => render(messageListElement(props))

describe('MessageList mobile keyboard layout', () => {
  const originalRequestAnimationFrame = window.requestAnimationFrame
  const originalCancelAnimationFrame = window.cancelAnimationFrame
  const originalVisualViewport = window.visualViewport
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView

  beforeEach(() => {
    mockUnreadState.initialPositionReady = null
    mockUnreadState.autoScroll = true
    mockUnreadState.firstUnreadMessageId = null
    mockUnreadState.feedState = null
    mockUseUnreadScroll.mockClear()
    mockScrollToBottom.mockClear()
    mockHandleUnreadScroll.mockClear()
    mockMarkLatestRead.mockClear()
    mockUseMessages.mockReturnValue({
      messages: [message],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: false,
    })
    mockUseTyping.mockReturnValue({ typingUsers: [] })
    mockUseAuth.mockReturnValue({ profile: { id: 'u1' } })
    mockUseReadCursor.mockReturnValue({
      cursor: null,
      loading: false,
      markRead: jest.fn(),
    })
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      callback(0)
      return 1
    }) as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = jest.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: jest.fn(),
    })
  })

  afterEach(() => {
    window.requestAnimationFrame = originalRequestAnimationFrame
    window.cancelAnimationFrame = originalCancelAnimationFrame
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: originalVisualViewport,
    })
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: originalScrollIntoView,
      })
    } else {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
    }
    jest.clearAllMocks()
  })

  it('anchors sparse group chat content above the measured mobile footer', () => {
    renderMessageList()

    expect(screen.getByTestId('message-scroll')).toHaveClass(
      'pb-[calc(env(safe-area-inset-bottom)_+_var(--shadowchat-mobile-chat-footer-height,9.5rem)_+_var(--shadowchat-mobile-scroll-keyboard-inset,0px)_+_0.75rem)]'
    )
    expect(screen.getByTestId('message-stack')).toHaveClass(
      'flex',
      'min-h-full',
      'flex-col',
      'justify-end'
    )
    expect(screen.getByText('A tiny group chat thread')).toBeInTheDocument()
  })

  it('keeps cached rows mounted but hides their provisional position until restoration is ready', () => {
    mockUseMessages.mockReturnValue({
      messages: [message],
      loading: true,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: false,
    })

    renderMessageList()

    expect(screen.getByTestId('message-scroll')).toBeInTheDocument()
    expect(screen.getByTestId('message-stack')).toHaveAttribute('data-initial-position-pending', 'true')
    expect(screen.getByTestId('message-stack')).toHaveClass('invisible')
    expect(screen.getByText('A tiny group chat thread')).toBeInTheDocument()
    expect(screen.queryByText('Loading the conversation...')).not.toBeInTheDocument()
  })

  it('does not blank an already presented feed if unread targeting reappears after a new message', async () => {
    let currentMessages = [makeMessage(0), makeMessage(1)]
    const setMessagesMock = () => {
      mockUseMessages.mockReturnValue({
        messages: currentMessages,
        loading: false,
        editMessage: jest.fn(),
        deleteMessage: jest.fn(),
        togglePin: jest.fn(),
        toggleReaction: jest.fn(),
        loadOlderMessages: jest.fn(),
        loadingMore: false,
        hasMore: false,
      })
    }

    setMessagesMock()
    const { rerender } = renderMessageList()

    await waitFor(() => {
      expect(screen.getByTestId('message-stack')).toHaveAttribute('data-initial-position-pending', 'false')
    })
    expect(screen.getByTestId('message-stack')).not.toHaveClass('invisible')

    mockUnreadState.autoScroll = false
    mockUnreadState.firstUnreadMessageId = 'm2'
    mockUnreadState.feedState = 'targetingFirstUnread'
    currentMessages = [...currentMessages, makeMessage(2)]
    setMessagesMock()
    rerender(messageListElement())

    expect(screen.getByText('Message 2')).toBeInTheDocument()
    expect(screen.getByTestId('message-stack')).toHaveAttribute('data-initial-position-pending', 'false')
    expect(screen.getByTestId('message-stack')).not.toHaveClass('invisible')
  })

  it('can still defer the first paint while resolving an initial unread target', () => {
    mockUnreadState.autoScroll = false
    mockUnreadState.firstUnreadMessageId = 'm0'
    mockUnreadState.feedState = 'targetingFirstUnread'
    mockUseMessages.mockReturnValue({
      messages: [makeMessage(0), makeMessage(1)],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: false,
    })

    renderMessageList()

    expect(screen.getByTestId('message-stack')).toHaveAttribute('data-initial-position-pending', 'true')
    expect(screen.getByTestId('message-stack')).toHaveClass('invisible')
  })

  it('can still defer the first paint while resolving a deep-link target', () => {
    mockUseMessages.mockReturnValue({
      messages: [makeMessage(0), makeMessage(1)],
      loading: true,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: false,
    })

    renderMessageList({ initialMessageId: 'm0' })

    expect(screen.getByTestId('message-stack')).toHaveAttribute('data-initial-position-pending', 'true')
    expect(screen.getByTestId('message-stack')).toHaveClass('invisible')
  })

  it('delegates scroll state to the unread-scroll hook without loading history from raw scroll math', () => {
    renderMessageList()

    fireEvent.scroll(screen.getByTestId('message-scroll'))

    expect(mockHandleUnreadScroll).toHaveBeenCalled()
    expect(mockUseMessages().loadOlderMessages).not.toHaveBeenCalled()
  })

  it('loads older history from the top scroll position even when the observer misses it', async () => {
    const loadOlderMessages = jest.fn().mockResolvedValue(undefined)
    const originalIntersectionObserver = window.IntersectionObserver
    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      value: class MockIntersectionObserver {
        observe = jest.fn()
        disconnect = jest.fn()
      },
    })
    mockUseMessages.mockReturnValue({
      messages: [message],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages,
      loadingMore: false,
      hasMore: true,
    })

    try {
      renderMessageList()
      const scrollContainer = screen.getByTestId('message-scroll')
      Object.defineProperties(scrollContainer, {
        scrollTop: { configurable: true, value: 0, writable: true },
        scrollHeight: { configurable: true, value: 1200 },
        clientHeight: { configurable: true, value: 600 },
      })

      fireEvent.scroll(scrollContainer)

      await waitFor(() => expect(loadOlderMessages).toHaveBeenCalledTimes(1))
    } finally {
      Object.defineProperty(window, 'IntersectionObserver', {
        configurable: true,
        value: originalIntersectionObserver,
      })
    }
  })

  it('does not load older history while a first-unread target is active near the top', async () => {
    const loadOlderMessages = jest.fn().mockResolvedValue(undefined)
    mockUnreadState.autoScroll = false
    mockUnreadState.firstUnreadMessageId = 'm0'
    const originalIntersectionObserver = window.IntersectionObserver
    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      value: class MockIntersectionObserver {
        observe = jest.fn()
        disconnect = jest.fn()
      },
    })
    mockUseMessages.mockReturnValue({
      messages: [makeMessage(0), makeMessage(1)],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages,
      loadingMore: false,
      hasMore: true,
    })

    try {
      renderMessageList()
      const scrollContainer = screen.getByTestId('message-scroll')
      Object.defineProperties(scrollContainer, {
        scrollTop: { configurable: true, value: 0, writable: true },
        scrollHeight: { configurable: true, value: 1200 },
        clientHeight: { configurable: true, value: 600 },
      })

      fireEvent.scroll(scrollContainer)
      await act(async () => {
        await Promise.resolve()
      })

      expect(loadOlderMessages).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, 'IntersectionObserver', {
        configurable: true,
        value: originalIntersectionObserver,
      })
    }
  })

  it('reopens the live feed after a temporary reaction left its provider on a detached page', async () => {
    const loadLatestMessages = jest.fn().mockResolvedValue(undefined)
    const loadNewerMessages = jest.fn().mockResolvedValue(undefined)
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), loadLatestMessages, loadNewerMessages, hasNewer: true, windowMode: 'target' })
    const { rerender } = renderMessageList()
    expect(loadLatestMessages).toHaveBeenCalledTimes(1)
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), hasNewer: false, windowMode: 'latest', messages: [makeMessage(80)] })
    await act(async () => { rerender(messageListElement()) })
    expect(screen.getByText('Message 80')).toBeInTheDocument()
    expect(loadNewerMessages).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull()
  })

  it('does not shift the chat or offer a jump for a stationary touch at the live bottom', () => {
    mockUnreadState.autoScroll = false
    mockUnreadState.feedState = 'bottomPinned'
    renderMessageList()
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull()
    expect(screen.queryByText('Load newer messages')).toBeNull()
  })

  it('keeps the history shortcut beside the composer instead of covering the message being read', () => {
    mockUnreadState.autoScroll = false
    const latestSlot = document.createElement('div')
    renderMessageList({ latestSlot })
    // Match separate browser frames so the first scroll callback releases its frame id.
    const frames: FrameRequestCallback[] = []
    window.requestAnimationFrame = callback => frames.push(callback)
    const flushFrame = () => act(() => { frames.splice(0).forEach(callback => callback(0)) })
    const el = screen.getByTestId('message-scroll')
    Object.defineProperties(el, {
      scrollTop: { configurable: true, value: 900, writable: true },
      scrollHeight: { configurable: true, value: 1600 },
      clientHeight: { configurable: true, value: 600 },
    })
    fireEvent.scroll(el)
    flushFrame()
    expect(latestSlot.querySelector('button')?.getAttribute('aria-label')).toBe('Jump to latest')
    expect(el.querySelector('[aria-label="Jump to latest"]')).toBeNull()
    el.scrollTop = 1000
    fireEvent.scroll(el)
    flushFrame()
    expect(latestSlot).toBeEmptyDOMElement()
  })

  it('prefetches the next page on approach, with a single retry only after a real error', async () => {
    mockUnreadState.autoScroll = false
    const loadNewerMessages = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), loadNewerMessages, hasNewer: true, windowMode: 'older' })
    renderMessageList()
    const el = screen.getByTestId('message-scroll')
    Object.defineProperties(el, {
      scrollTop: { configurable: true, value: 895, writable: true },
      scrollHeight: { configurable: true, value: 1600 },
      clientHeight: { configurable: true, value: 600 },
    })
    fireEvent.scroll(el)
    expect(loadNewerMessages).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Load newer messages')).toBeNull()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(screen.getByTestId('conversation-newer-failed')).toContainElement(retry)
    fireEvent.scroll(el)
    expect(loadNewerMessages).toHaveBeenCalledTimes(1)
    fireEvent.click(retry)
    expect(loadNewerMessages).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('conversation-newer-failed')).toBeNull()
  })

  it('waits for a routed message to settle before extending its window', () => {
    mockUnreadState.autoScroll = false
    mockUnreadState.feedState = 'targetingDeepLink'
    const loadNewerMessages = jest.fn().mockResolvedValue(undefined)
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), loadNewerMessages, hasNewer: true, windowMode: 'target' })
    renderMessageList({ initialMessageId: message.id })
    const el = screen.getByTestId('message-scroll')
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 600 })
    fireEvent.scroll(el)
    expect(loadNewerMessages).not.toHaveBeenCalled()
    expect(screen.queryByText('Load newer messages')).toBeNull()
  })

  it('rejoins the live feed after reaching the end of a short target page', () => {
    const compactToLatestMessages = jest.fn()
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), compactToLatestMessages, windowMode: 'newer', hasNewer: false })
    renderMessageList()
    expect(compactToLatestMessages).toHaveBeenCalledTimes(1)
  })

  it('reveals a newly queued local send from history once without treating remote inserts as send intent', async () => {
    mockUnreadState.autoScroll = false
    const loadLatestMessages = jest.fn().mockResolvedValue(undefined)
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), loadLatestMessages, windowMode: 'older' })
    const { rerender } = renderMessageList()
    const other = { ...makeMessage(2), user_id: 'another-reader' }
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), messages: [message, other], hasNewer: true })
    rerender(messageListElement())
    expect(loadLatestMessages).not.toHaveBeenCalled()
    const sending = { ...makeMessage(3), optimistic: true, delivery_status: 'sending' }
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), messages: [message, other, sending], sendRevision: 1 })
    await act(async () => { rerender(messageListElement()) })
    expect(loadLatestMessages).toHaveBeenCalledTimes(1)
    expect(mockScrollToBottom).toHaveBeenCalledWith('auto')
    rerender(messageListElement())
    expect(loadLatestMessages).toHaveBeenCalledTimes(1)
  })

  it('keeps Jump available at the bottom of a short historical window and retries a failed jump', async () => {
    const loadLatestMessages = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    mockUnreadState.autoScroll = false
    const { rerender } = renderMessageList()
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), loadLatestMessages, hasNewer: true, windowMode: 'target' })
    rerender(messageListElement())
    const jump = screen.getByRole('button', { name: 'Jump to latest' })
    fireEvent.click(jump)
    fireEvent.click(jump)
    expect(loadLatestMessages).toHaveBeenCalledTimes(1)
    expect(mockScrollToBottom).not.toHaveBeenCalled()
    await waitFor(() => expect(loadLatestMessages).toHaveBeenCalledTimes(2))
    expect(mockScrollToBottom).toHaveBeenCalled()
  })

  it('keeps only the latest group chat window mounted while preserving loaded count metadata', async () => {
    const manyMessages = Array.from({ length: 110 }, (_, index) => makeMessage(index))
    mockUseMessages.mockReturnValue({
      messages: manyMessages,
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: false,
    })

    renderMessageList()

    await waitFor(() => {
      expect(screen.queryByText('Message 0')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Message 109')).toBeInTheDocument()
    expect(screen.getByTestId('message-scroll')).toHaveAttribute('data-loaded-count', '110')
    expect(screen.getByTestId('message-scroll')).toHaveAttribute('data-rendered-count', '90')
  })

  it('initializes the mounted window to latest messages while unread targeting is still unresolved', async () => {
    mockUnreadState.autoScroll = false
    mockUnreadState.firstUnreadMessageId = null
    const manyMessages = Array.from({ length: 110 }, (_, index) => makeMessage(index))
    mockUseMessages.mockReturnValue({
      messages: manyMessages,
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: false,
    })

    renderMessageList()

    await waitFor(() => {
      expect(screen.queryByText('Message 0')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Message 109')).toBeInTheDocument()
    expect(screen.getByTestId('message-scroll')).toHaveAttribute('data-rendered-count', '90')
  })

  it('does not mark the latest loaded message read when opening an old deep link', async () => {
    const manyMessages = Array.from({ length: 120 }, (_, index) => makeMessage(index))
    mockUseMessages.mockReturnValue({
      messages: manyMessages,
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: true,
    })

    renderMessageList({ initialMessageId: 'm10' })

    await act(async () => {
      await Promise.resolve()
    })

    expect(mockMarkLatestRead).not.toHaveBeenCalled()
  })

  it('opens General on the live tail without refetching an old cursor window', async () => {
    const ensureMessageWindow = jest.fn().mockResolvedValue(null)
    mockUseMessages.mockReturnValue({
      messages: [makeMessage(10), makeMessage(11)],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      ensureMessageWindow,
      loadingMore: false,
      hasMore: true,
      windowMode: 'latest',
      anchorStatus: 'latest',
    })
    mockUseReadCursor.mockReturnValue({
      cursor: {
        user_id: 'u1',
        surface: 'general_chat',
        scope_id: 'main',
        last_read_message_id: 'm1',
        last_read_at: makeMessage(1).created_at,
        updated_at: makeMessage(1).created_at,
      },
      loading: false,
      markRead: jest.fn(),
    })

    renderMessageList()

    await act(async () => {
      await Promise.resolve()
    })
    expect(ensureMessageWindow).not.toHaveBeenCalled()
    expect(mockUseUnreadScroll).toHaveBeenLastCalledWith(expect.objectContaining({
      loading: false,
      cursor: expect.objectContaining({
        last_read_message_id: 'm1',
      }),
    }))
  })

  it('waits for the actual cursor but skips first-unread targeting even within the current General page', () => {
    const cursor = { last_read_message_id: 'm1', last_read_at: message.created_at, scope_id: 'main' }
    const messages = [message, makeMessage(2)]
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), messages })
    const onInitialPositionState = jest.fn()
    mockUnreadState.initialPositionReady = false
    mockUseReadCursor.mockReturnValue({ cursor: null, loading: true, error: new Error('retrying'), markRead: jest.fn() })
    const props = { onInitialPositionState }
    const { rerender } = renderMessageList(props)
    expect(onInitialPositionState).toHaveBeenCalledWith('error')
    expect(mockUseUnreadScroll).toHaveBeenLastCalledWith(expect.objectContaining({ cursorLoading: true }))
    mockUseReadCursor.mockReturnValue({ cursor, loading: false, markRead: jest.fn() })
    rerender(messageListElement(props))
    const options = mockUseUnreadScroll.mock.calls[mockUseUnreadScroll.mock.calls.length - 1][0]
    expect(options.cursor).toBe(cursor)
    expect(options.onMarkReadToLatest).toBeNull()
    expect(options.cursorLoading).toBe(false)
    expect(options.getUnreadMessages?.(messages)).toEqual([])
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull()
  })

  it('returns from an old reaction to the live page with an older cursor, including without remounting', async () => {
    const loadLatestMessages = jest.fn().mockResolvedValue(undefined)
    const ensureMessageWindow = jest.fn().mockResolvedValue(null)
    const cursor = { last_read_message_id: 'm100', last_read_at: makeMessage(100).created_at, scope_id: 'main' }
    mockUseReadCursor.mockReturnValue({ cursor, loading: false, markRead: jest.fn() })
    mockUseMessages.mockReturnValue({
      ...mockUseMessages(), messages: [makeMessage(43)], loadLatestMessages, ensureMessageWindow,
      hasNewer: true, windowMode: 'target',
    })
    const { rerender } = renderMessageList({ initialMessageId: 'm43' })
    expect(mockUseUnreadScroll).toHaveBeenLastCalledWith(expect.objectContaining({ initialMessageId: 'm43' }))
    expect(loadLatestMessages).not.toHaveBeenCalled()
    await act(async () => { rerender(messageListElement()) })
    expect(loadLatestMessages).toHaveBeenCalledTimes(1)
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), messages: [makeMessage(421)], hasNewer: false, windowMode: 'latest' })
    await act(async () => { rerender(messageListElement()) })
    expect(ensureMessageWindow).not.toHaveBeenCalled()
    expect(screen.getByText('Message 421')).toBeInTheDocument()
    expect(screen.queryByText('Load newer messages')).toBeNull()
  })

  it('preserves an intentional reading place even on a retained window with newer messages', () => {
    const loadLatestMessages = jest.fn().mockResolvedValue(undefined)
    const ensureMessageWindow = jest.fn().mockResolvedValue(null)
    saveMessageScrollAnchor('u1', 'general_chat:main', { id: 'm43', offset: -18 })
    try {
      mockUseMessages.mockReturnValue({
        ...mockUseMessages(), messages: [makeMessage(43)], loadLatestMessages, ensureMessageWindow,
        hasNewer: true, windowMode: 'older',
      })
      renderMessageList()
      expect(screen.getByTestId('message-scroll')).toHaveAttribute('data-target-id', 'm43')
      expect(loadLatestMessages).not.toHaveBeenCalled()
      expect(ensureMessageWindow).not.toHaveBeenCalled()
    } finally {
      saveMessageScrollAnchor('u1', 'general_chat:main', null)
    }
  })

  it('gates initial positioning on a secondary surface until its unread window resolves', async () => {
    const ensureMessageWindow = jest.fn(() => new Promise(() => undefined))
    mockUseMessages.mockReturnValue({
      messages: [makeMessage(10), makeMessage(11)],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      ensureMessageWindow,
      loadingMore: false,
      hasMore: true,
      windowMode: 'latest',
      anchorStatus: 'latest',
    })
    mockUseReadCursor.mockReturnValue({
      cursor: {
        user_id: 'u1',
        surface: 'board_chat',
        scope_id: 'other',
        last_read_message_id: 'm1',
        last_read_at: makeMessage(1).created_at,
        updated_at: makeMessage(1).created_at,
      },
      loading: false,
      markRead: jest.fn(),
    })

    renderMessageList({ readCursorSurface: 'board_chat', readCursorScope: 'other', surfaceKey: 'board_chat:other' })

    expect(mockUseUnreadScroll).toHaveBeenLastCalledWith(expect.objectContaining({
      loading: true,
      cursor: expect.objectContaining({
        last_read_message_id: 'm1',
      }),
    }))

    await act(async () => {
      await Promise.resolve()
    })
    expect(ensureMessageWindow).toHaveBeenCalledWith(null, expect.objectContaining({ targetLastReadMessageId: 'm1' }))
  })

  it('orders same-timestamp messages by id before rendering and unread targeting', () => {
    const timestamp = '2026-05-03T12:00:00.000Z'
    const laterIdMessage = {
      ...makeMessage(2),
      id: '00000000-0000-0000-0000-0000000000b2',
      content: 'Same timestamp B',
      created_at: timestamp,
      updated_at: timestamp,
    } as unknown as Message
    const earlierIdMessage = {
      ...makeMessage(1),
      id: '00000000-0000-0000-0000-0000000000a1',
      content: 'Same timestamp A',
      created_at: timestamp,
      updated_at: timestamp,
    } as unknown as Message
    mockUseMessages.mockReturnValue({
      messages: [laterIdMessage, earlierIdMessage],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages: jest.fn(),
      loadingMore: false,
      hasMore: false,
    })

    renderMessageList()

    expect(screen.getByTestId('message-stack').textContent?.indexOf('Same timestamp A'))
      .toBeLessThan(screen.getByTestId('message-stack').textContent?.indexOf('Same timestamp B') ?? -1)
    expect(mockUseUnreadScroll).toHaveBeenLastCalledWith(expect.objectContaining({
      messages: [earlierIdMessage, laterIdMessage],
    }))
  })

  it('throttles top-of-history requests when the loader remains visible', async () => {
    jest.useFakeTimers()
    const loadOlderMessages = jest.fn().mockResolvedValue(undefined)
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000)
    const originalIntersectionObserver = window.IntersectionObserver
    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      value: undefined,
    })
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      return window.setTimeout(() => callback(0), 0)
    }) as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = ((id: number) => {
      window.clearTimeout(id)
    }) as typeof window.cancelAnimationFrame
    mockUseMessages.mockReturnValue({
      messages: [message],
      loading: false,
      editMessage: jest.fn(),
      deleteMessage: jest.fn(),
      togglePin: jest.fn(),
      toggleReaction: jest.fn(),
      loadOlderMessages,
      loadingMore: false,
      hasMore: true,
    })

    try {
      renderMessageList()
      const scrollContainer = screen.getByTestId('message-scroll')
      Object.defineProperties(scrollContainer, {
        scrollTop: { configurable: true, value: 0, writable: true },
        scrollHeight: { configurable: true, value: 1200 },
        clientHeight: { configurable: true, value: 600 },
      })

      fireEvent.scroll(scrollContainer)
      await waitFor(() => expect(loadOlderMessages).toHaveBeenCalledTimes(1))
      await Promise.resolve()
      await Promise.resolve()

      nowSpy.mockReturnValue(1_200)
      fireEvent.scroll(scrollContainer)
      await act(async () => {
        jest.advanceTimersByTime(1)
        await Promise.resolve()
      })
      expect(loadOlderMessages).toHaveBeenCalledTimes(1)

      nowSpy.mockReturnValue(3_000)
      await act(async () => {
        jest.advanceTimersByTime(1_800)
        await Promise.resolve()
      })
      await waitFor(() => expect(loadOlderMessages).toHaveBeenCalledTimes(2))
    } finally {
      nowSpy.mockRestore()
      jest.useRealTimers()
      Object.defineProperty(window, 'IntersectionObserver', {
        configurable: true,
        value: originalIntersectionObserver,
      })
    }
  })

  it.each([false, true])('keeps the visible message anchored when history loads with a preceding pin = %s', async withPin => {
    const loadOlderMessages = jest.fn().mockResolvedValue(undefined)
    const pins = withPin ? [{ ...makeMessage(1), pinned: true }] : []
    let currentMessages = [...pins, makeMessage(10), makeMessage(11)]
    let phase: 'before' | 'after' = 'before'
    const rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getRect(this: HTMLElement) {
      const element = this as HTMLElement
      if (element.dataset.testid === 'message-scroll') {
        return { top: 0, bottom: 600, left: 0, right: 390, width: 390, height: 600, x: 0, y: 0, toJSON: () => {} }
      }

      if (element.dataset.messageId === 'm1') {
        return new DOMRect(0, 0, 390, 20)
      }

      if (element.dataset.messageId === 'm10') {
        const top = phase === 'before' ? 24 : 224
        return { top, bottom: top + 64, left: 0, right: 390, width: 390, height: 64, x: 0, y: top, toJSON: () => {} }
      }

      return { top: 700, bottom: 760, left: 0, right: 390, width: 390, height: 60, x: 0, y: 700, toJSON: () => {} }
    })
    const originalIntersectionObserver = window.IntersectionObserver
    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      value: undefined,
    })
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      callback(0)
      return 1
    }) as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = jest.fn()

    const setMessagesMock = () => {
      mockUseMessages.mockReturnValue({
        messages: currentMessages,
        loading: false,
        editMessage: jest.fn(),
        deleteMessage: jest.fn(),
        togglePin: jest.fn(),
        toggleReaction: jest.fn(),
        loadOlderMessages,
        loadingMore: false,
        hasMore: true,
      })
    }

    try {
      setMessagesMock()
      const { rerender } = renderMessageList()
      const scrollContainer = screen.getByTestId('message-scroll')
      Object.defineProperties(scrollContainer, {
        scrollTop: { configurable: true, value: 0, writable: true },
        scrollHeight: { configurable: true, value: 900 },
        clientHeight: { configurable: true, value: 600 },
      })

      fireEvent.scroll(scrollContainer)
      expect(loadOlderMessages).toHaveBeenCalledTimes(1)

      phase = 'after'
      currentMessages = [...pins, makeMessage(8), makeMessage(9), ...currentMessages.slice(pins.length)]
      setMessagesMock()
      rerender(messageListElement())

      expect(scrollContainer.scrollTop).toBe(200)
    } finally {
      rectSpy.mockRestore()
      Object.defineProperty(window, 'IntersectionObserver', {
        configurable: true,
        value: originalIntersectionObserver,
      })
    }
  })

  it('falls back to scroll-height anchoring when the measured row position is unchanged', async () => {
    const loadOlderMessages = jest.fn().mockResolvedValue(undefined)
    let currentMessages = [makeMessage(10), makeMessage(11)]
    let currentScrollHeight = 900
    const rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getRect(this: HTMLElement) {
      const element = this as HTMLElement
      if (element.dataset.testid === 'message-scroll') {
        return { top: 0, bottom: 600, left: 0, right: 390, width: 390, height: 600, x: 0, y: 0, toJSON: () => {} }
      }

      if (element.dataset.messageId === 'm10') {
        return { top: 24, bottom: 88, left: 0, right: 390, width: 390, height: 64, x: 0, y: 24, toJSON: () => {} }
      }

      return { top: 700, bottom: 760, left: 0, right: 390, width: 390, height: 60, x: 0, y: 700, toJSON: () => {} }
    })
    const originalIntersectionObserver = window.IntersectionObserver
    Object.defineProperty(window, 'IntersectionObserver', {
      configurable: true,
      value: undefined,
    })
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      callback(0)
      return 1
    }) as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = jest.fn()

    const setMessagesMock = () => {
      mockUseMessages.mockReturnValue({
        messages: currentMessages,
        loading: false,
        editMessage: jest.fn(),
        deleteMessage: jest.fn(),
        togglePin: jest.fn(),
        toggleReaction: jest.fn(),
        loadOlderMessages,
        loadingMore: false,
        hasMore: true,
      })
    }

    try {
      setMessagesMock()
      const { rerender } = renderMessageList()
      const scrollContainer = screen.getByTestId('message-scroll')
      Object.defineProperties(scrollContainer, {
        scrollTop: { configurable: true, value: 0, writable: true },
        scrollHeight: { configurable: true, get: () => currentScrollHeight },
        clientHeight: { configurable: true, value: 600 },
      })

      fireEvent.scroll(scrollContainer)
      expect(loadOlderMessages).toHaveBeenCalledTimes(1)

      currentScrollHeight = 1_450
      currentMessages = [makeMessage(8), makeMessage(9), ...currentMessages]
      setMessagesMock()
      rerender(messageListElement())

      expect(scrollContainer.scrollTop).toBe(550)
    } finally {
      rectSpy.mockRestore()
      Object.defineProperty(window, 'IntersectionObserver', {
        configurable: true,
        value: originalIntersectionObserver,
      })
    }
  })
  it('reports startup readiness only after messages and initial scroll positioning settle', () => {
    const onInitialPositionState = jest.fn()
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), loading: true })
    const props = { onInitialPositionState }
    const { rerender } = renderMessageList(props)
    expect(onInitialPositionState).not.toHaveBeenCalled()
    mockUseMessages.mockReturnValue({ ...mockUseMessages(), loading: false })
    mockUnreadState.feedState = 'targetingFirstUnread'
    rerender(messageListElement(props))
    expect(onInitialPositionState).not.toHaveBeenCalled()
    mockUnreadState.feedState = 'layoutSettling'
    mockUnreadState.initialPositionReady = false
    rerender(messageListElement(props))
    expect(onInitialPositionState).not.toHaveBeenCalled()
    // A settled, all-read feed can retain this label indefinitely.
    mockUnreadState.initialPositionReady = true
    rerender(messageListElement(props))
    expect(onInitialPositionState).toHaveBeenCalledWith('ready')
  })})
