import React from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ChatView } from '../apps/streamlined/src-overrides/components/chat/ChatView'
import { MobileNav } from '../src/streamlined/components/StreamlinedMobileNav'
import { normalizeContentPolicyError } from '../src/lib/contentPolicy'
import { getBlockedActionMessage } from '../src/lib/moderation'
import { showActionErrorToast } from '../src/lib/toastNotifications'

const mockTogglePin = jest.fn()
const mockToggleReaction = jest.fn()
const mockPinned = { id: 'pin-1', pinned: true, content: 'Saved message' }
let mockDesktop = false
const mockSendMessage = jest.fn()
let mockComposerSend: ((content: string) => Promise<unknown>) | undefined
let mockComposerProps: { replyingTo?: { id: string; content: string; authorName?: string | null }; onCancelReply?: () => void }[] = []
let mockListProps: Record<string, unknown> = {}

jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'member-1' }, profile: { id: 'member-1' } }) }))
jest.mock('../apps/streamlined/src-overrides/hooks/useMessages', () => ({ useMessages: () => ({ messages: [mockPinned], sendMessage: mockSendMessage, sending: false }) }))
jest.mock('../apps/streamlined/src-overrides/hooks/MessagesContext', () => ({ useOptionalMessages: () => ({ messages: [mockPinned], togglePin: mockTogglePin, toggleReaction: mockToggleReaction }) }))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => ({ resolveGeneralChatThreadId: jest.fn() }))
jest.mock('../src/hooks/useIsDesktop', () => ({ useIsDesktop: () => mockDesktop }))
jest.mock('../src/hooks/useBlockedUsers', () => ({ useBlockedUsers: () => ({ blockedUserIds: new Set() }) }))
jest.mock('../src/lib/moderation', () => ({ getBlockedActionMessage: jest.fn() }))
jest.mock('../src/lib/toastNotifications', () => ({ showActionErrorToast: jest.fn() }))
jest.mock('../apps/streamlined/src-overrides/components/chat/MessageInput', () => ({ MessageInput: (props: { onSendMessage: (content: string) => Promise<unknown>; replyingTo?: { id: string; content: string; authorName?: string | null }; onCancelReply?: () => void }) => {
  mockComposerSend = props.onSendMessage
  mockComposerProps.push(props)
  return <textarea name="message-composer-general" aria-label="Message" data-replying-to={props.replyingTo?.id ?? ''} />
} }))
jest.mock('../apps/streamlined/src-overrides/components/layout/MobileChatFooter', () => ({ MobileChatFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
// The streamlined chat now renders its own edition list (inline replies), not the shared root-only list.
jest.mock('../apps/streamlined/src-overrides/components/chat/MessageList', () => ({ MessageList: (props: Record<string, unknown>) => {
  mockListProps = props
  return <div data-testid="message-scroll">Chat messages<div data-testid="nested-message-scroll" style={{ overflowY: 'auto' }}>Scrollable attachment</div></div>
} }))
jest.mock('../src/components/chat/PinnedMessagesButton', () => ({
  PinnedMessagesButton: ({ messages, onUnpin, onToggleReaction }: { messages: { id: string }[]; onUnpin: (id: string) => void; onToggleReaction: (id: string, emoji: string) => void }) => <div><button onClick={() => onUnpin(messages[0].id)}>Unpin saved message</button><button onClick={() => onToggleReaction(messages[0].id, 'heart')}>React to saved message</button></div>,
}))
jest.mock('../src/hooks/useAppBadgeState', () => ({ useAppBadgeState: () => ({ group: 2, dm: 1, shadow_pin: 0 }) }))
jest.mock('../apps/streamlined/src-overrides/hooks/useDirectMessages', () => ({ useDirectMessages: () => ({ conversations: [{ unread_count: 3 }] }) }))
let mockResetStatus = 'idle'
jest.mock('../src/hooks/ClientResetContext', () => ({ useOptionalClientReset: () => ({ status: mockResetStatus }) }))
jest.mock('../src/hooks/usePresence', () => ({ useActiveUsers: () => [{ id: 'member-1' }, { id: 'member-2' }] }))
jest.mock('../src/components/ui/ClientResetIndicator', () => ({ ClientResetIndicator: () => <span data-testid="connection-indicator" /> }))

beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); mockDesktop = false; mockResetStatus = 'idle'; mockSendMessage.mockReset(); mockComposerSend = undefined; mockComposerProps = []; mockListProps = {} })

test('Reply sets an inline composer target and focuses the composer without opening a thread surface', async () => {
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} initialMessageId="reply-1" />)
  expect(mockListProps.initialMessageId).toBe('reply-1')
  expect(mockListProps.onOpenThread).toBeUndefined()
  expect(mockListProps.active).toBeUndefined()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  act(() => {
    (mockListProps.onReply as (message: unknown) => void)({ id: 'root-1', content: 'Harbor plans', message_type: 'text', user: { display_name: 'Avery' } })
  })
  const composers = screen.getAllByRole('textbox', { name: 'Message' })
  expect(composers).toHaveLength(1)
  composers.forEach(composer => expect(composer).toHaveAttribute('data-replying-to', 'root-1'))
  expect(mockComposerProps[mockComposerProps.length - 1].replyingTo).toMatchObject({ id: 'root-1', content: 'Harbor plans', authorName: 'Avery' })
  await waitFor(() => expect(composers).toContain(document.activeElement))
  expect(screen.getByTestId('message-scroll')).toBeInTheDocument()

  act(() => { mockComposerProps[mockComposerProps.length - 1].onCancelReply?.() })
  screen.getAllByRole('textbox', { name: 'Message' }).forEach(composer => expect(composer).toHaveAttribute('data-replying-to', ''))
})

test('a reply send keeps the reply target on the canonical send path', async () => {
  mockSendMessage.mockResolvedValue({ id: 'sent-1' })
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} />)
  const send = mockComposerSend as unknown as (content: string, type?: string, fileUrl?: string, replyTo?: string) => Promise<unknown>
  await expect(send('On my way', 'text', undefined, 'root-1')).resolves.toEqual({ id: 'sent-1' })
  expect(mockSendMessage).toHaveBeenCalledWith('On my way', 'text', undefined, 'root-1', undefined, { clientMessageId: undefined, onQueued: undefined })
})

test('preserves policy errors for the existing composer draft recovery without generic ban handling', async () => {
  const rejection = normalizeContentPolicyError({ code: 'PT422', message: 'CONTENT_POLICY_REJECTED' })
  mockSendMessage.mockRejectedValue(rejection)
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} />)
  await expect(mockComposerSend?.('Rejected draft')).rejects.toBe(rejection)
  expect(getBlockedActionMessage).not.toHaveBeenCalled()
  expect(showActionErrorToast).not.toHaveBeenCalled()
})

const touch = (clientY: number, clientX = 0, identifier = 1) => ({ clientY, clientX, identifier })
const drag = (target: HTMLElement, startY: number, endY: number) => {
  fireEvent.touchStart(target, { touches: [touch(startY)] })
  fireEvent.touchMove(target, { touches: [touch(endY)] })
  fireEvent.touchEnd(target, { touches: [] })
}

const openSearch = () => fireEvent.click(screen.getByRole('button', { name: 'Search group chat' }))

test('phone chat starts without a header; its floating entry opens the existing search, full search and pins', async () => {
  const onSearch = jest.fn()
  const { container } = render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={onSearch} />)
  expect(container.querySelector('header')).toBeNull()
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
  openSearch()
  expect(screen.getByRole('search', { name: 'Group chat search' })).toBeVisible()
  await waitFor(() => expect(screen.getByRole('searchbox')).toHaveFocus())
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'harbor' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search messages' }))
  expect(onSearch).toHaveBeenLastCalledWith('harbor', 'messages')
  fireEvent.click(screen.getByRole('button', { name: 'Full search & saved' }))
  expect(onSearch).toHaveBeenLastCalledWith('harbor', 'all')
  fireEvent.click(screen.getByRole('button', { name: 'Unpin saved message' }))
  fireEvent.click(screen.getByRole('button', { name: 'React to saved message' }))
  expect(mockTogglePin).toHaveBeenCalledWith('pin-1')
  expect(mockToggleReaction).toHaveBeenCalledWith('pin-1', 'heart')
  // Using the card never dismisses it.
  expect(screen.getByRole('search')).toBeVisible()
})

test('scrolling, dragging, wheeling and overscroll in the room never open search', () => {
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} />)
  const scroll = screen.getByTestId('message-scroll')
  const nested = screen.getByTestId('nested-message-scroll')
  drag(scroll, 100, 150)
  drag(scroll, 150, 80)
  drag(nested, 100, 150)
  fireEvent.touchStart(scroll, { touches: [touch(100)] })
  fireEvent.touchMove(scroll, { touches: [touch(150), touch(160, 0, 2)] })
  fireEvent.touchCancel(scroll)
  fireEvent.wheel(scroll, { deltaY: -60 })
  fireEvent.wheel(scroll, { deltaY: 60 })
  fireEvent.wheel(nested, { deltaY: -50 })
  // Includes bottom rebound, top overscroll, and a restored older-message anchor.
  for (const scrollTop of [220, 250, 230, 220, 0, -30, 0, 400, 180, 160]) {
    fireEvent.scroll(scroll, { target: { scrollTop } })
  }
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Search group chat' })).toHaveAttribute('data-search-entry', 'visible')
})

test('Close puts search away and returns focus to the entry that opened it', async () => {
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} />)
  openSearch()
  fireEvent.click(screen.getByRole('button', { name: 'Close search' }))
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
  const entry = screen.getByRole('button', { name: 'Search group chat' })
  expect(entry).toHaveAttribute('data-search-entry', 'visible')
  await waitFor(() => expect(entry).toHaveFocus())
})

const nextFrame = () => act(async () => { await new Promise(resolve => window.requestAnimationFrame(resolve)) })

test('search moves focus as it opens and closes, and never takes it back on a later frame', async () => {
  const onSearch = jest.fn()
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={onSearch} />)
  openSearch()
  // Focus is already in the field, so typing can start at once.
  expect(screen.getByRole('searchbox')).toHaveFocus()

  // A keyboard member who moves straight to Close keeps that focus, so Enter there closes rather than searches.
  const close = screen.getByRole('button', { name: 'Close search' })
  close.focus()
  await nextFrame()
  expect(close).toHaveFocus()
  fireEvent.click(close)
  expect(onSearch).not.toHaveBeenCalled()
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Search group chat' })).toHaveFocus()

  // The same holds after closing: focus moved on to the composer is not pulled back to the entry.
  const composer = screen.getByRole('textbox', { name: 'Message' })
  composer.focus()
  await nextFrame()
  expect(composer).toHaveFocus()

  // Reopening still lands in the field every time.
  openSearch()
  expect(screen.getByRole('searchbox')).toHaveFocus()
})

test('Escape closes search only from inside it and returns focus to the entry', async () => {
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} />)
  openSearch()
  await waitFor(() => expect(screen.getByRole('searchbox')).toHaveFocus())

  // Escape pressed elsewhere, such as in the composer, belongs to that control.
  const composer = screen.getByRole('textbox', { name: 'Message' })
  composer.focus()
  fireEvent.keyDown(composer, { key: 'Escape' })
  expect(screen.getByRole('search')).toBeVisible()

  const searchbox = screen.getByRole('searchbox')
  searchbox.focus()
  fireEvent.keyDown(searchbox, { key: 'Enter' })
  expect(screen.getByRole('search')).toBeVisible()
  fireEvent.keyDown(searchbox, { key: 'Escape' })
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Search group chat' })).toHaveFocus())
})

test('touching the room puts search away without taking the touch or moving focus; its own dialogs do not', () => {
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} />)
  openSearch()

  // Pinned messages open from the card into their own dialog.
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  document.body.appendChild(dialog)
  try {
    fireEvent.pointerDown(dialog)
    fireEvent.pointerDown(screen.getByRole('searchbox'))
    expect(screen.getByRole('search')).toBeVisible()
  } finally {
    dialog.remove()
  }

  const scroll = screen.getByTestId('message-scroll')
  // The room still receives the touch that dismissed search.
  expect(fireEvent.pointerDown(scroll)).toBe(true)
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
  const entry = screen.getByRole('button', { name: 'Search group chat' })
  expect(entry).toHaveAttribute('data-search-entry', 'visible')
  expect(entry).not.toHaveFocus()

  // The same holds for the composer, which keeps the tap that reaches it.
  openSearch()
  fireEvent.pointerDown(screen.getByRole('textbox', { name: 'Message' }))
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
})

test('desktop keeps its search row open with no close control, whatever happens in the room', () => {
  mockDesktop = true
  render(<ChatView currentView="chat" onViewChange={jest.fn()} onSearch={jest.fn()} />)
  expect(screen.getByRole('search', { name: 'Group chat search' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Close search' })).not.toBeInTheDocument()
  const scroll = screen.getByTestId('message-scroll')
  fireEvent.pointerDown(scroll)
  drag(scroll, 130, 80)
  fireEvent.wheel(scroll, { deltaY: 60 })
  const searchbox = screen.getByRole('searchbox')
  searchbox.focus()
  fireEvent.keyDown(searchbox, { key: 'Escape' })
  expect(screen.getByRole('search')).toBeVisible()
})

test('phone chat offers a visible search entry that opens the existing search and steps aside', () => {
  const props = { currentView: 'chat' as const, onViewChange: jest.fn(), onSearch: jest.fn() }
  const { container, unmount } = render(<ChatView {...props} />)
  const entry = screen.getByRole('button', { name: 'Search group chat' })
  expect(entry).toHaveAttribute('data-search-entry', 'visible')
  expect(entry).not.toHaveClass('sr-only')
  // Still headerless: the entry is one button, not a search landmark or bar.
  expect(container.querySelector('header')).toBeNull()
  expect(screen.queryByRole('search')).not.toBeInTheDocument()

  fireEvent.click(entry)
  expect(screen.getByRole('search', { name: 'Group chat search' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Search group chat' })).not.toHaveAttribute('data-search-entry')
  // The pinned-message control inside the revealed tools stays reachable.
  expect(screen.getByRole('button', { name: 'Unpin saved message' })).toBeInTheDocument()

  // Closing search brings the entry back.
  fireEvent.click(screen.getByRole('button', { name: 'Close search' }))
  expect(screen.queryByRole('search')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Search group chat' })).toHaveAttribute('data-search-entry', 'visible')

  unmount()
  mockDesktop = true
  render(<ChatView {...props} />)
  expect(screen.getByRole('search')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Search group chat' })).not.toHaveAttribute('data-search-entry')
})

// Build 37 expected a permanent connection indicator here. Group 3 hides the
// always-healthy dot on purpose, so healthy now means no indicator at all and
// the indicator is asserted only for a reset or failure.
test('phone navigation has five equally sized destinations, a neutral presence count and no healthy connection dot', () => {
  const onViewChange = jest.fn()
  render(<MobileNav currentView="active-users" onViewChange={onViewChange} />)
  const nav = screen.getByRole('navigation', { name: 'Primary navigation' })
  expect(within(nav).getAllByRole('button')).toHaveLength(5)
  expect(within(nav).getByRole('list')).toHaveClass('grid-cols-5')
  const active = within(nav).getByRole('button', { name: '2 active users' })
  expect(active).toHaveAttribute('aria-current', 'page')
  expect(within(active).queryByTestId('connection-indicator')).not.toBeInTheDocument()
  const presenceCount = within(active).getByText('2')
  expect(presenceCount).toHaveAttribute('data-presence-count', 'true')
  expect(presenceCount).not.toHaveClass('theme-unread-badge')
  // Settings has nothing unread, so it carries no badge and no "unread" name.
  expect(within(nav).getByRole('button', { name: 'Settings' })).toBeInTheDocument()
  expect(within(nav).getByRole('button', { name: 'DMs, 3 unread' })).toBeInTheDocument()
  fireEvent.click(active)
  expect(onViewChange).toHaveBeenCalledWith('active-users')
  fireEvent.click(within(nav).getByRole('button', { name: 'Chat, 2 unread' }))
  expect(onViewChange).toHaveBeenLastCalledWith('chat')
})

test.each([
  ['resetting', '2 active users, reconnecting'],
  ['error', '2 active users, connection issue'],
])('phone navigation still reports a %s connection visibly and by name', (status, name) => {
  mockResetStatus = status
  render(<MobileNav currentView="chat" onViewChange={jest.fn()} />)
  const active = screen.getByRole('button', { name })
  expect(within(active).getAllByTestId('connection-indicator')).toHaveLength(1)
  expect(within(active).getByText('2')).toHaveAttribute('data-presence-count', 'true')
})
