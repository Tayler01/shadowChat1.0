import { render, screen, within } from '@testing-library/react'
import { DMHubInboxControls } from '../src/components/dms/hub/DMHubInboxControls'
import { DMHubConversationRow, DMHubDayBoundary } from '../src/components/dms/hub/DMHubConversationRow'

jest.mock('../src/components/ui/Avatar', () => ({
  Avatar: ({ alt }: { alt: string }) => <span data-testid="avatar">{alt}</span>,
}))

// Every instant is built from local calendar fields, so these hold in any
// runner time zone: the feature follows the reader's day, not the UTC date.
const local = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).toISOString()

beforeEach(() => {
  jest.useFakeTimers()
  jest.setSystemTime(new Date(2026, 10, 17, 12, 0))
})

afterEach(() => { jest.useRealTimers() })

describe('direct message day boundaries', () => {
  test('the first message of a conversation is introduced by its day', () => {
    render(<DMHubDayBoundary current={local(17, 9)} />)
    expect(screen.getByRole('separator', { name: 'Today' })).toBeInTheDocument()
  })

  test('messages at either end of one local day share it', () => {
    render(<DMHubDayBoundary previous={local(17, 0, 5)} current={local(17, 23, 55)} />)
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })

  test('ten minutes across local midnight starts a new day', () => {
    render(<DMHubDayBoundary previous={local(16, 23, 55)} current={local(17, 0, 5)} />)
    expect(screen.getByRole('separator', { name: 'Today' })).toBeInTheDocument()
  })

  test('yesterday and older days are named for the reader', () => {
    const { rerender } = render(<DMHubDayBoundary previous={local(15, 22)} current={local(16, 8)} />)
    expect(screen.getByRole('separator', { name: 'Yesterday' })).toBeInTheDocument()

    rerender(<DMHubDayBoundary previous={local(2, 22)} current={local(3, 8)} />)
    const older = screen.getByRole('separator')
    expect(older).not.toHaveAccessibleName('Today')
    expect(older).not.toHaveAccessibleName('Yesterday')
    expect(older.textContent?.trim()).toBeTruthy()
  })

  test('an unreadable timestamp adds no separator', () => {
    render(<DMHubDayBoundary previous={local(16, 8)} current="not-a-date" />)
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
  })
})

describe('direct message inbox time labels', () => {
  const renderRow = (timestamp: string, timestampLabel?: string) => render(
    <DMHubConversationRow
      conversation={{ id: 'conversation-1', displayName: 'Avery', preview: 'See you there', timestamp, timestampLabel }}
      onOpen={jest.fn()}
    />
  )
  const rowTime = () => screen.getByTestId('dm-hub-row-conversation-1').querySelector('time')

  test('a message from today shows its time', () => {
    const timestamp = local(17, 9, 30)
    renderRow(timestamp)
    const expected = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    expect(rowTime()).toHaveTextContent(expected)
    expect(rowTime()).toHaveAttribute('datetime', timestamp)
  })

  test('yesterday reads as Yesterday in the row and its accessible name, even late at night', () => {
    renderRow(local(16, 23, 50))
    expect(rowTime()).toHaveTextContent('Yesterday')
    expect(screen.getByRole('button', { name: /Avery\. Avery: See you there\. read, Yesterday/ })).toBeInTheDocument()
  })

  test('earlier this week reads as a weekday, and older as a date rather than a bare time', () => {
    const recent = local(14, 18)
    const { unmount } = renderRow(recent)
    expect(rowTime()).toHaveTextContent(new Date(recent).toLocaleDateString([], { weekday: 'short' }))
    unmount()

    const old = local(2, 18)
    renderRow(old)
    const oldTime = new Date(old).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    expect(rowTime()?.textContent).toBeTruthy()
    expect(rowTime()).not.toHaveTextContent(oldTime)
  })

  test('a caller-supplied label still wins and a missing timestamp shows nothing', () => {
    const { unmount } = renderRow(local(16, 9), 'Pinned label')
    expect(rowTime()).toHaveTextContent('Pinned label')
    unmount()

    render(<DMHubConversationRow conversation={{ id: 'conversation-1', displayName: 'Avery', preview: 'Hi' }} onOpen={jest.fn()} />)
    expect(rowTime()).toBeNull()
  })
})

describe('direct message inbox counts', () => {
  const renderControls = (counts: { inbox: number; unread: number; archived: number }) => render(
    <DMHubInboxControls
      query=""
      onQueryChange={jest.fn()}
      mode="inbox"
      onModeChange={jest.fn()}
      counts={counts}
      onStartConversation={jest.fn()}
      onOpenConnections={jest.fn()}
    />
  )

  test('zero counts are not drawn but stay in the accessible names', () => {
    renderControls({ inbox: 5, unread: 0, archived: 0 })
    const unread = screen.getByRole('button', { name: 'Unread, 0' })
    const archived = screen.getByRole('button', { name: 'Archived, 0' })
    expect(within(unread).queryByText('0')).not.toBeInTheDocument()
    expect(within(archived).queryByText('0')).not.toBeInTheDocument()
  })

  test('totals are neutral and only real unread messages get the unread treatment', () => {
    renderControls({ inbox: 5, unread: 2, archived: 1 })
    const inboxCount = within(screen.getByRole('button', { name: 'Inbox, 5' })).getByText('5')
    const unreadCount = within(screen.getByRole('button', { name: 'Unread, 2' })).getByText('2')
    const archivedCount = within(screen.getByRole('button', { name: 'Archived, 1' })).getByText('1')
    expect(inboxCount).toHaveAttribute('data-count-tone', 'neutral')
    expect(archivedCount).toHaveAttribute('data-count-tone', 'neutral')
    expect(unreadCount).toHaveAttribute('data-count-tone', 'unread')
    expect(inboxCount).not.toHaveClass('theme-unread-badge')
    expect(unreadCount).toHaveClass('theme-unread-badge')
  })

  test('both add controls remain available with their own names', () => {
    renderControls({ inbox: 5, unread: 0, archived: 0 })
    expect(screen.getByRole('button', { name: 'Open Connections' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start new conversation' })).toBeInTheDocument()
  })
})
