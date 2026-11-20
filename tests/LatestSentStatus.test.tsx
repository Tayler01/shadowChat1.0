import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { MessageItem as FullMessageItem } from '../src/components/chat/MessageItem'
import { MessageItem as StreamlinedMessageItem } from '../apps/streamlined/src-overrides/components/chat/MessageItem'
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

const author = {
  id: 'u1',
  email: '',
  username: 'alice',
  display_name: 'Alice',
  status: 'online',
  status_message: '',
  color: 'red',
  last_active: '',
  created_at: '',
  updated_at: '',
}

const ownMessage = {
  id: 'm1',
  user_id: 'u1',
  content: 'On my way',
  message_type: 'text',
  reactions: {},
  pinned: false,
  created_at: '2026-11-20T10:01:00.000Z',
  updated_at: '2026-11-20T10:01:00.000Z',
  user: author,
} as unknown as Message

const withOwnMessage = (extra: Partial<Message>) => ({ ...ownMessage, ...extra }) as Message

const handlers = {
  onEdit: async () => {},
  onDelete: async () => {},
  onTogglePin: async () => {},
  onToggleReaction: async () => {},
}

// Both editions take the same delivery props; the override's own Message type
// is cast so one table can drive both actual components.
type ItemProps = React.ComponentProps<typeof FullMessageItem>
type SentStatusItem = React.ComponentType<ItemProps>
const editions: Array<[string, SentStatusItem]> = [
  ['full web', FullMessageItem],
  ['streamlined native', StreamlinedMessageItem as unknown as SentStatusItem],
]

describe.each(editions)('%s MessageItem latest Sent caption', (_edition, MessageItem) => {
  const renderItem = (message: Message, props: Partial<ItemProps> = {}) =>
    render(<MessageItem message={message} showSentStatus {...handlers} {...props} />)

  test('shows Sent beneath the bubble of the confirmed own message, outside the sender row', () => {
    renderItem(ownMessage)

    const caption = screen.getByTestId('message-sent-status')
    const shell = screen.getByTestId('message-bubble-shell')
    expect(caption).toHaveTextContent('Sent')
    expect(shell).not.toContainElement(caption)
    expect(shell.compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('only the row the feed selects carries the caption', () => {
    renderItem(ownMessage, { showSentStatus: false })
    expect(screen.queryByTestId('message-sent-status')).toBeNull()
  })

  test.each([
    ['pending', withOwnMessage({ optimistic: true, delivery_status: 'sending' })],
    ['optimistic but marked sent', withOwnMessage({ optimistic: true, delivery_status: 'sent' })],
  ])('a %s message shows neither a receipt nor a sending label', (_state, message) => {
    renderItem(message)

    expect(screen.getByText('On my way')).toBeInTheDocument()
    expect(screen.queryByTestId('message-sent-status')).toBeNull()
    expect(screen.queryByText(/sending/i)).toBeNull()
  })

  test('a failed message keeps one failure notice with Retry and no receipt', async () => {
    const onRetryFailed = jest.fn(async () => null)
    const onDiscardFailed = jest.fn()
    renderItem(
      withOwnMessage({ optimistic: true, delivery_status: 'failed' }),
      { onRetryFailed, onDiscardFailed }
    )

    expect(screen.queryByTestId('message-sent-status')).toBeNull()
    expect(screen.getAllByText('Failed to send')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: /^retry$/i }))
    await waitFor(() => expect(onRetryFailed).toHaveBeenCalledWith('m1'))
    await waitFor(() => expect(screen.getByRole('button', { name: /^retry$/i })).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: /discard/i }))
    expect(onDiscardFailed).toHaveBeenCalledWith('m1')
  })

  test('another member\'s message never shows Sent', () => {
    renderItem({ ...ownMessage, user_id: 'u2', user: { ...author, id: 'u2', display_name: 'Avery' } } as unknown as Message)
    expect(screen.queryByTestId('message-sent-status')).toBeNull()
  })

  test('a grouped own message keeps the caption', () => {
    const previousMessage = withOwnMessage({ id: 'm0', created_at: '2026-11-20T10:00:40.000Z' })
    renderItem(ownMessage, { previousMessage })
    expect(screen.getByTestId('message-sent-status')).toHaveTextContent('Sent')
  })

  test('an own image message shows the caption beneath the media', () => {
    renderItem(withOwnMessage({ message_type: 'image', content: '', file_url: 'https://example.com/photo.png' }))

    const caption = screen.getByTestId('message-sent-status')
    expect(screen.getByTestId('message-bubble-shell')).not.toContainElement(caption)
  })
})
