import { act, fireEvent, render, screen } from '@testing-library/react'
import { MessageList as FullList } from '../src/components/chat/MessageList'
import { MessageList as StreamlinedList } from '../apps/streamlined/src-overrides/components/chat/MessageList'

const mockBlockedUsers = new Set<string>()
let mockSaved: { id: string; offset: number } | null = null
const mockScroll = { ready: true, target: null as string | null, unread: null as string | null, state: 'anchoredCatchup' }
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ profile: { id: 'reader' } }) }))
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => jest.requireMock('../src/hooks/useAuth'))
jest.mock('../src/hooks/useTyping', () => ({ useTyping: () => ({ typingUsers: [] }) }))
jest.mock('../apps/streamlined/src-overrides/hooks/useTyping', () => jest.requireMock('../src/hooks/useTyping'))
jest.mock('../src/hooks/MessagesContext', () => ({ useOptionalMessages: () => null }))
jest.mock('../apps/streamlined/src-overrides/hooks/MessagesContext', () => ({ useOptionalMessages: () => null }))
jest.mock('../src/hooks/useBlockedUsers', () => ({ useBlockedUsers: () => ({ blockedUserIds: mockBlockedUsers }) }))
jest.mock('../src/hooks/useReadCursor', () => ({ useReadCursor: () => ({ cursor: null, loading: false, markRead: jest.fn() }) }))
jest.mock('../src/hooks/useUnreadScroll', () => ({ useUnreadScroll: () => ({
  autoScroll: false, initialPositionReady: mockScroll.ready, targetMessageId: mockScroll.target,
  firstUnreadMessageId: mockScroll.unread, feedState: mockScroll.state,
  setAutoScroll: jest.fn(), setFirstUnreadMessageId: jest.fn(), handleUnreadScroll: () => false,
  scrollToBottom: jest.fn(), scrollToBottomIfFollowing: jest.fn(),
}) }))
jest.mock('../apps/streamlined/src-overrides/hooks/useUnreadScroll', () => jest.requireMock('../src/hooks/useUnreadScroll'))
jest.mock('../src/lib/messageScrollAnchor', () => ({
  ...jest.requireActual('../src/lib/messageScrollAnchor'), getSavedMessageScrollAnchor: () => mockSaved,
}))
jest.mock('../src/streamlined/useInlineReplyParents', () => ({ useInlineReplyParents: () => ({
  quotes: new Map(), isReply: () => false, threadIdOf: () => null, retryFailedParents: jest.fn(),
}) }))
jest.mock('../src/components/chat/MessageItem', () => ({ MessageItem: ({ message }: any) => <span id={'message-' + message.id}>{message.content}</span> }))
jest.mock('../apps/streamlined/src-overrides/components/chat/MessageItem', () => jest.requireMock('../src/components/chat/MessageItem'))
jest.mock('../src/components/chat/FailedMessageItem', () => ({ FailedMessageItem: () => null }))

const rows = (start: number, end: number) => Array.from({ length: end - start }, (_, n) => ({
  id: 'm' + (start + n), user_id: 'reader', content: 'History ' + (start + n), pinned: false,
  created_at: new Date(Date.UTC(2026, 10, 1, 0, start + n)).toISOString(), message_type: 'text',
}))
const tick = async (ms = 2000) => { await act(async () => { jest.advanceTimersByTime(ms); await Promise.resolve() }) }
const oldRaf = window.requestAnimationFrame, oldCancel = window.cancelAnimationFrame
beforeEach(() => {
  jest.useFakeTimers(); mockSaved = null; Object.assign(mockScroll, { ready: true, target: null, unread: null, state: 'anchoredCatchup' })
  window.requestAnimationFrame = callback => window.setTimeout(() => callback(0), 16)
  window.cancelAnimationFrame = id => window.clearTimeout(id)
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 40, left: 0, right: 390, width: 390, height: 40, x: 0, y: 0, toJSON: () => {} })
})
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); window.requestAnimationFrame = oldRaf; window.cancelAnimationFrame = oldCancel })

describe.each([['full', FullList], ['streamlined', StreamlinedList]] as const)('%s older history after entry', (_edition, List) => {
  const setup = (props = {}, messages = rows(0, 300)) => {
    const api: any = { messages, loading: false, loadingMore: false, hasMore: true,
      loadOlderMessages: jest.fn().mockResolvedValue(undefined), editMessage: jest.fn(), deleteMessage: jest.fn(), toggleReaction: jest.fn(), togglePin: jest.fn() }
    const view = render(<List messagesApi={api} {...props} />)
    const container = screen.getByTestId('message-scroll')
    Object.defineProperties(container, { scrollTop: { value: 0, writable: true, configurable: true }, scrollHeight: { value: 1000, configurable: true }, clientHeight: { value: 400, configurable: true } })
    return { api, container, rerender: () => view.rerender(<List messagesApi={api} {...props} />) }
  }
  it.each(['saved', 'route', 'unread'] as const)('pages past a settled %s marker and does not recenter it', async kind => {
    if (kind === 'saved') mockSaved = { id: 'm240', offset: 0 }
    if (kind === 'unread') mockScroll.unread = 'm240'
    const { api, container, rerender } = setup(kind === 'route' ? { initialMessageId: 'm240' } : {})
    await tick(700)
    for (let i = 0; i < 6; i++) { fireEvent.scroll(container); await tick() }
    expect(api.loadOlderMessages).toHaveBeenCalled()
    expect(screen.getByText('History 0')).toBeInTheDocument()
    api.messages = rows(-50, 300); rerender(); await tick()
    expect(screen.getByText('History 0')).toBeInTheDocument()
  })
  it('requests on an upward swipe and admits the next page immediately when its boundary changes', async () => {
    const { api, container, rerender } = setup({}, rows(10, 16))
    await tick(700)
    container.scrollTop = 500
    fireEvent.scroll(container)
    await tick(16)
    expect(api.loadOlderMessages).toHaveBeenCalledTimes(0)
    container.scrollTop = 380
    fireEvent.scroll(container)
    await tick(16)
    expect(api.loadOlderMessages).toHaveBeenCalledTimes(1)
    fireEvent.scroll(container)
    await tick(16)
    expect(api.loadOlderMessages).toHaveBeenCalledTimes(1)
    api.messages = rows(4, 16)
    rerender()
    container.scrollTop = 170
    fireEvent.scroll(container)
    await tick(16)
    expect(api.loadOlderMessages).toHaveBeenCalledTimes(2)
  })

  it('keeps positioning protected until the target settles', async () => {
    Object.assign(mockScroll, { ready: false, target: 'm10', state: 'targetingDeepLink' })
    const { api, container } = setup({ initialMessageId: 'm10' })
    await tick(); fireEvent.scroll(container); await tick()
    expect(api.loadOlderMessages).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Load earlier messages' })).toBeDisabled()
  })
  it('preserves the visible row when an older page replaces rows at the 300-message cap', async () => {
    mockSaved = { id: 'm0', offset: 10 }
    let afterPrepend = false
    jest.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function(this: HTMLElement) {
      const top = this.dataset.testid === 'message-scroll' ? 0
        : this.dataset.messageId === 'm0' || this.id === 'message-m0' ? (afterPrepend ? 210 : 10) : 1000
      const height = this.dataset.testid === 'message-scroll' ? 400 : 40
      return { top, bottom: top + height, left: 0, right: 390, width: 390, height, x: 0, y: top, toJSON: () => {} }
    })
    const { api, container, rerender } = setup()
    await tick(700)
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' })); await tick()
    expect(api.loadOlderMessages).toHaveBeenCalledTimes(1)
    afterPrepend = true; api.messages = rows(-50, 250); rerender()
    expect(container.scrollTop).toBe(200)
  })
  it('keeps swipe progress across a concurrent append and a delayed older page', async () => {
    const { api, container, rerender } = setup({}, rows(10, 16))
    let prependedHeight = 0
    jest.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function(this: HTMLElement) {
      const viewport = this === container
      const top = viewport ? 0 : this.dataset.messageId === 'm10' ? 175 + prependedHeight - container.scrollTop : 1000
      const height = viewport ? 400 : 40
      return { top, bottom: top + height, left: 0, right: 390, width: 390, height, x: 0, y: top, toJSON: () => {} }
    })
    let resolveOlder!: () => void
    api.loadOlderMessages.mockImplementation(() => new Promise<void>(resolve => { resolveOlder = resolve }))
    await tick(700)
    container.scrollTop = 165
    fireEvent.scroll(container)
    await tick(16)
    container.scrollTop = 105
    fireEvent.scroll(container)
    await tick(16)
    api.messages = rows(10, 17)
    rerender()
    expect(container.scrollTop).toBe(105)
    prependedHeight = 200
    api.messages = rows(4, 17)
    rerender()
    expect(container.scrollTop).toBe(305)
    resolveOlder()
    await tick(16)
  })

  it('offers an explicit retry after a failed older-page request', async () => {
    const { api } = setup({}, rows(0, 2))
    api.loadOlderMessages.mockRejectedValueOnce(new Error('offline'))
    await tick(700)
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' })); await tick()
    expect(screen.getByRole('status')).toHaveTextContent('Couldn’t load earlier messages')
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading earlier messages' })); await tick()
    expect(api.loadOlderMessages).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Couldn’t load earlier messages.')).not.toBeInTheDocument()
  })
})
