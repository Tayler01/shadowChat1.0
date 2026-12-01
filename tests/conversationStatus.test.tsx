import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  ConversationEmpty,
  ConversationNotice,
  ConversationRecoveryStatus,
  ConversationSkeleton,
  ConversationStatusRail,
  type ConversationRecoveryState,
} from '../src/streamlined/components/ConversationStatus'

describe('conversation loading and recovery surfaces', () => {
  beforeEach(() => { jest.useFakeTimers() })
  afterEach(() => { jest.useRealTimers() })

  const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms) })

  it.each<ConversationRecoveryState | undefined>([undefined, 'connecting', 'live'])(
    'shows nothing while the hook reports %s',
    state => {
      render(<ConversationRecoveryStatus state={state} onRetry={jest.fn()} />)
      advance(10_000)
      expect(screen.queryByTestId('conversation-recovery-status')).toBeNull()
      expect(screen.queryByRole('status')).toBeNull()
    },
  )

  it('never shows a reconnect that settles quickly', () => {
    const { rerender } = render(<ConversationRecoveryStatus state="recovering" />)
    advance(1400)
    expect(screen.queryByTestId('conversation-recovery-status')).toBeNull()
    rerender(<ConversationRecoveryStatus state="live" />)
    advance(5000)
    expect(screen.queryByTestId('conversation-recovery-status')).toBeNull()
  })

  it('says it is reconnecting once recovery has lasted, and clears as soon as it is live', () => {
    const { rerender } = render(<ConversationRecoveryStatus state="recovering" />)
    advance(1500)
    const pill = screen.getByTestId('conversation-recovery-status')
    expect(pill).toHaveAttribute('data-recovery-status', 'recovering')
    expect(screen.getByRole('status')).toHaveTextContent('Reconnecting…')
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<ConversationRecoveryStatus state="live" />)
    expect(screen.queryByTestId('conversation-recovery-status')).toBeNull()
  })

  it('offers the hook’s own retry while offline and acknowledges the press', () => {
    const retry = jest.fn()
    render(<ConversationRecoveryStatus state="offline" onRetry={retry} />)
    expect(screen.queryByTestId('conversation-recovery-status')).toBeNull()
    advance(400)
    expect(screen.getByTestId('conversation-recovery-status')).toHaveAttribute('data-recovery-status', 'offline')
    expect(screen.getByRole('status')).toHaveTextContent('No connection')
    const button = screen.getByRole('button', { name: 'Retry connecting' })
    fireEvent.click(button)
    expect(retry).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent('Trying again…')
    expect(button).toBeDisabled()
    advance(1200)
    expect(screen.getByRole('status')).toHaveTextContent('No connection')
    expect(button).toBeEnabled()
  })

  it('has no retry control when the hook does not provide one', () => {
    render(<ConversationRecoveryStatus state="offline" />)
    advance(400)
    expect(screen.getByRole('status')).toHaveTextContent('No connection')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('reports a slow earlier-history load, but lets a connection state take its place', () => {
    const { rerender } = render(<ConversationRecoveryStatus state="live" loadingEarlier />)
    advance(349)
    expect(screen.queryByTestId('conversation-earlier-status')).toBeNull()
    advance(1)
    expect(screen.getByTestId('conversation-earlier-status')).toHaveTextContent('Loading earlier messages…')
    rerender(<ConversationRecoveryStatus state="offline" loadingEarlier />)
    advance(400)
    expect(screen.queryByTestId('conversation-earlier-status')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('No connection')
  })

  it('keeps loading, empty and unavailable apart', () => {
    render(<>
      <ConversationSkeleton shape="bubbles" label="Loading messages" />
      <ConversationEmpty title="No messages yet" body="Say something to start the conversation." />
      <ConversationEmpty
        testId="conversation-unavailable"
        role="status"
        title="Messages aren’t available right now"
        action={{ label: 'Retry', onClick: jest.fn() }}
      />
    </>)
    const skeleton = screen.getByTestId('conversation-skeleton')
    expect(skeleton).toHaveAttribute('role', 'status')
    expect(skeleton).toHaveTextContent('Loading messages')
    expect(skeleton.querySelector('[aria-hidden="true"]')?.childElementCount).toBe(6)

    const empty = screen.getByTestId('conversation-empty')
    expect(empty).not.toHaveAttribute('role')
    expect(empty.querySelector('button')).toBeNull()

    const unavailable = screen.getByTestId('conversation-unavailable')
    expect(unavailable).toHaveAttribute('role', 'status')
    expect(unavailable.querySelector('button')).toHaveTextContent('Retry')
  })

  it('renders a notice as one line with its actions inside the floating rail', () => {
    const retry = jest.fn()
    const latest = jest.fn()
    render(<ConversationStatusRail surface="dm">
      <ConversationNotice
        floating
        message="That message is no longer available."
        actions={[{ label: 'Retry', onClick: retry }, { label: 'Jump to latest', onClick: latest }]}
      />
    </ConversationStatusRail>)
    const rail = screen.getByTestId('conversation-status-rail')
    expect(rail).toHaveAttribute('data-surface', 'dm')
    const notice = screen.getByRole('status')
    expect(rail).toContainElement(notice)
    expect(notice).toHaveTextContent('That message is no longer available.')
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(latest).toHaveBeenCalledTimes(1)
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
