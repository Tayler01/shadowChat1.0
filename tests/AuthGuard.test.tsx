import fs from 'node:fs'
import path from 'node:path'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { AuthGuard } from '../src/components/auth/AuthGuard'

const mockUseAuth = jest.fn()

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}))
jest.mock('../src/components/auth/LoginForm', () => ({ LoginForm: () => <div>Sign in form</div> }))

// A fresh element each time, so a rerender really re-reads the auth state.
const guarded = () => (
  <AuthGuard>
    <div>Private app</div>
  </AuthGuard>
)

// React listens for whichever animation-end event this DOM supports; without
// AnimationEvent that is the prefixed one, as in older WebKit.
const animationEnd = (target: Element, animationName: string) => {
  const event = new Event('AnimationEvent' in window ? 'animationend' : 'webkitAnimationEnd', { bubbles: true })
  Object.defineProperty(event, 'animationName', { value: animationName })
  fireEvent(target, event)
}

test('startup loading state uses the simplified Shado copy', () => {
  mockUseAuth.mockReturnValue({
    user: null,
    loading: true,
    error: null,
  })

  render(guarded())

  expect(screen.getByText('Loading Shado...')).toBeInTheDocument()
  expect(screen.queryByText('Restoring your workspace')).toBeNull()
  expect(screen.queryByText('Loading messages, presence, and account state.')).toBeNull()
  expect(screen.queryByText('Private app')).toBeNull()
  expect(screen.queryByText('Sign in form')).toBeNull()
})

test('startup shows the shared lockup with indeterminate progress and keeps reconnect and error notes', () => {
  mockUseAuth.mockReturnValue({ user: null, loading: true, error: 'Still reconnecting to your session' })
  const { rerender } = render(guarded())

  expect(screen.getByText('ShadoChat')).toBeInTheDocument()
  const lockup = document.querySelector('.streamlined-startup-cover > .streamlined-loading--fullscreen > .streamlined-loading__content')!
  expect(lockup.querySelector('img.streamlined-loading__mark')).toHaveAttribute('src', 'test-file-asset')
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
  const bar = screen.getByRole('progressbar', { name: 'Loading Shado...' })
  // Session restoration has no measurable progress, so none is announced.
  expect(bar).not.toHaveAttribute('aria-valuenow')
  expect(screen.queryByText(/\d+%/)).toBeNull()
  expect(screen.getByText('Still reconnecting to your session')).toHaveAttribute('data-tone', 'info')

  mockUseAuth.mockReturnValue({ user: null, loading: true, error: 'Network unavailable' })
  rerender(guarded())
  expect(screen.getByText('Error: Network unavailable')).toHaveAttribute('data-tone', 'error')
  expect(screen.getByRole('progressbar')).toBe(bar)
  expect(screen.queryByText('Private app')).toBeNull()
})

test('the full app reaches its loader, styles and mark without entering a streamlined edition folder', () => {
  // The production build rejects any apps/streamlined or src/streamlined module in the full app.
  const specifiers = (file: string) => {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
    return [...source.matchAll(/(?:from\s+|import\s+|@import\s+|url\()\s*['"]([^'"]+)['"]/g)].map(match => match[1])
  }
  const guard = specifiers('src/components/auth/AuthGuard.tsx')
  expect(guard).toEqual(expect.arrayContaining(['../ui/StartupLoadingView', '../ui/startup-loading.css']))
  const view = specifiers('src/components/ui/StartupLoadingView.tsx')
  expect(view).toContain('../../assets/shado-round-mark.webp')
  expect(fs.existsSync(path.join(process.cwd(), 'src/assets/shado-round-mark.webp'))).toBe(true)
  for (const specifier of [...guard, ...view, ...specifiers('src/components/ui/startup-loading.css')]) {
    expect(specifier).not.toMatch(/streamlined/i)
  }
})

test('readiness mounts the app at once; the cover only fades over it and is then removed', () => {
  mockUseAuth.mockReturnValue({ user: null, loading: true, error: null })
  const { rerender, container } = render(guarded())
  const cover = container.querySelector('.streamlined-startup-cover')!
  expect(cover).not.toHaveAttribute('data-startup-handoff')

  mockUseAuth.mockReturnValue({ user: { id: 'member-1' }, loading: false, error: null })
  rerender(guarded())
  // Nothing waits for the fade: the app is there, and the cover is inert and hidden from assistive technology.
  expect(screen.getByText('Private app')).toBeInTheDocument()
  expect(container.querySelector('.streamlined-startup-cover')).toBe(cover)
  expect(cover).toHaveAttribute('data-startup-handoff', 'leaving')
  expect(cover).toHaveAttribute('aria-hidden', 'true')
  expect(screen.queryByRole('progressbar')).toBeNull()

  // A decoration ending inside the cover is not the handoff.
  animationEnd(cover.firstElementChild!, 'shadowchat-loading-halo')
  expect(container.querySelector('.streamlined-startup-cover')).toBe(cover)
  animationEnd(cover, 'streamlined-startup-handoff')
  expect(container.querySelector('.streamlined-startup-cover')).toBeNull()
  expect(screen.getByText('Private app')).toBeInTheDocument()
})

test('a cover whose fade never runs is still removed, and signed-out members reach sign-in', () => {
  jest.useFakeTimers()
  try {
    mockUseAuth.mockReturnValue({ user: null, loading: true, error: null })
    const { rerender, container } = render(guarded())
    mockUseAuth.mockReturnValue({ user: null, loading: false, error: null })
    rerender(guarded())
    expect(screen.getByText('Sign in form')).toBeInTheDocument()
    expect(screen.queryByText('Private app')).toBeNull()
    expect(container.querySelector('.streamlined-startup-cover')).not.toBeNull()
    act(() => { jest.advanceTimersByTime(400) })
    expect(container.querySelector('.streamlined-startup-cover')).toBeNull()

    // A later auth check covers and unmounts the app again, exactly as before.
    mockUseAuth.mockReturnValue({ user: null, loading: true, error: null })
    rerender(guarded())
    expect(screen.queryByText('Sign in form')).toBeNull()
    expect(container.querySelector('.streamlined-startup-cover')).not.toHaveAttribute('data-startup-handoff')
  } finally {
    jest.useRealTimers()
  }
})
