import { render, screen } from '@testing-library/react'
import { StreamlinedLoadingView } from '../src/streamlined/components/StreamlinedLoadingView'
import { StartupLoadingView } from '../src/components/ui/StartupLoadingView'

test('the streamlined loader is the edition-neutral one, with the same lockup, measured progress and notes', () => {
  expect(StreamlinedLoadingView).toBe(StartupLoadingView)
  const { rerender, container } = render(<StreamlinedLoadingView fullscreen progress={0.5} message="Opening your community…" note="Still reconnecting" />)
  const lockup = container.querySelector('.streamlined-loading--fullscreen .streamlined-loading__content')!
  expect(lockup.querySelector('img.streamlined-loading__mark')).toHaveAttribute('src', 'test-file-asset')
  expect(lockup.querySelector('.streamlined-loading__name')).toHaveTextContent('ShadoChat')
  const bar = screen.getByRole('progressbar', { name: 'Opening your community…' })
  expect(bar).toHaveAttribute('aria-valuenow', '50')
  expect(bar.querySelector('.streamlined-loading__fill.streamlined-work-fill')).toBeTruthy()
  expect(screen.getByText('Still reconnecting')).toHaveAttribute('data-tone', 'info')
  rerender(<StreamlinedLoadingView fullscreen progress={1} message="Ready" note="Could not refresh" noteTone="error" />)
  expect(screen.getByRole('progressbar', { name: 'Ready' })).toHaveAttribute('aria-valuenow', '100')
  expect(screen.getByText('Could not refresh')).toHaveAttribute('data-tone', 'error')
})

test('account loading has a stable progress element without invented percentages', () => {
  const { rerender, container } = render(<StreamlinedLoadingView fullscreen message="Checking your account" />)
  const bar = screen.getByRole('progressbar', { name: 'Checking your account' })
  expect(bar).not.toHaveAttribute('aria-valuenow')
  expect(bar).toHaveAttribute('aria-valuetext', 'Loading')
  expect(container.querySelector('.streamlined-loading--fullscreen')).toBeTruthy()
  rerender(<StreamlinedLoadingView fullscreen message="Checking your membership" />)
  expect(screen.getByRole('progressbar', { name: 'Checking your membership' })).toBe(bar)
  expect(screen.queryByText(/\d+%/)).toBeNull()
})

test('lazy-view fallback is compact; failures remain actionable text rather than indefinite progress', () => {
  const { rerender, container } = render(<StreamlinedLoadingView />)
  expect(container.querySelector('.streamlined-loading--compact')).toBeTruthy()
  expect(container.querySelector('.streamlined-loading--fullscreen')).toBeNull()
  rerender(<StreamlinedLoadingView fullscreen error="Connection interrupted. Try again." />)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'false')
  expect(screen.getByText('Connection interrupted. Try again.')).toBeVisible()
})
