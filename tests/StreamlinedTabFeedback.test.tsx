import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import { MobileNav } from '../src/streamlined/components/StreamlinedMobileNav'
import { StreamlinedTabPending } from '../src/streamlined/components/StreamlinedTabPending'
import { tabFeedback, useTabNavigation } from '../src/streamlined/tabFeedback'
import { ComfortPreferencesProvider, useComfortPreferences } from '../src/hooks/useComfortPreferences'
import type { AppView } from '../src/types/navigation'

jest.mock('../src/hooks/useAppBadgeState', () => ({ useAppBadgeState: () => ({ group: 2, dm: 1, shadow_pin: 0 }) }))
jest.mock('../apps/streamlined/src-overrides/hooks/useDirectMessages', () => ({ useDirectMessages: () => ({ conversations: [{ unread_count: 3 }] }) }))
jest.mock('../src/hooks/ClientResetContext', () => ({ useOptionalClientReset: () => ({ status: 'idle' }) }))
jest.mock('../src/hooks/usePresence', () => ({ useActiveUsers: () => [{ id: 'member-1' }, { id: 'member-2' }] }))
jest.mock('../src/components/ui/ClientResetIndicator', () => ({ ClientResetIndicator: () => null }))

const vibrate = jest.fn()
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vibrate.mockReset()
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate })
})
afterEach(() => act(() => tabFeedback.settle()))

const tab = (name: string | RegExp) => screen.getByRole('button', { name })
const cell = (name: string | RegExp) => tab(name).closest('li') as HTMLLIElement
const nav = () => screen.getByRole('navigation', { name: 'Primary navigation' })

type Deferred = { component: ComponentType; arrive: () => Promise<void> }
const slowView = (text: string): Deferred => {
  let resolve: (module: { default: ComponentType }) => void = () => undefined
  const component = lazy(() => new Promise<{ default: ComponentType }>(done => { resolve = done }))
  return { component, arrive: () => act(async () => { resolve({ default: () => <p>{text}</p> }) }) }
}

function Shell({ pins, settings }: { pins: Deferred; settings: Deferred }) {
  const [view, setView] = useState<AppView>('chat')
  const { navigate, arriving } = useTabNavigation(view, setView)
  return <>
    <Suspense fallback={null}>
      {view === 'chat' && <p>Chat view</p>}
      {view === 'pins' && <pins.component />}
      {view === 'settings' && <settings.component />}
    </Suspense>
    {arriving && <StreamlinedTabPending view={arriving} />}
    <MobileNav currentView={view} onViewChange={navigate} />
  </>
}

function Haptics({ on }: { on: boolean }) {
  const { updatePreferences } = useComfortPreferences()
  useEffect(() => { updatePreferences({ haptics: on }) }, [on, updatePreferences])
  return null
}

test('the pressed tab answers the pointer at once and lets go when the pointer does', () => {
  render(<MobileNav currentView="chat" onViewChange={jest.fn()} />)
  fireEvent.pointerDown(tab('ShadowPin'), { button: 0 })
  expect(cell('ShadowPin')).toHaveAttribute('data-tab-pressed', 'true')
  expect(cell('Settings')).not.toHaveAttribute('data-tab-pressed')
  fireEvent.pointerUp(tab('ShadowPin'))
  expect(cell('ShadowPin')).not.toHaveAttribute('data-tab-pressed')
  fireEvent.pointerDown(tab('Settings'), { button: 0 })
  fireEvent.pointerCancel(tab('Settings'))
  expect(cell('Settings')).not.toHaveAttribute('data-tab-pressed')
})

test('touch marks the tabs as pointer driven; the keyboard takes the focus ring back', () => {
  render(<MobileNav currentView="chat" onViewChange={jest.fn()} />)
  expect(nav()).not.toHaveAttribute('data-tab-input')
  fireEvent.pointerDown(tab('Settings'), { button: 0 })
  expect(nav()).toHaveAttribute('data-tab-input', 'pointer')
  fireEvent.keyDown(tab('Settings'), { key: 'Tab' })
  expect(nav()).toHaveAttribute('data-tab-input', 'keyboard')
  // Leaving the tabs forgets the last input, so a later Tab in starts clean.
  fireEvent.blur(tab('Settings'), { relatedTarget: document.body })
  expect(nav()).not.toHaveAttribute('data-tab-input')
})

test('an iPhone tap that never focused a tab does not hide a later keyboard focus ring', () => {
  render(<MobileNav currentView="chat" onViewChange={jest.fn()} />)
  const at = (event: Event, timeStamp: number) => { Object.defineProperty(event, 'timeStamp', { value: timeStamp }); return event }
  fireEvent(tab('Settings'), at(createEvent.pointerDown(tab('Settings'), { button: 0 }), 1000))
  // Focus that belongs to the press keeps the outline away.
  fireEvent(tab('Settings'), at(createEvent.focusIn(tab('Settings')), 1100))
  expect(nav()).toHaveAttribute('data-tab-input', 'pointer')
  // A tap that completes without focusing the tab clears the mark straight away.
  fireEvent.click(tab('Settings'), { detail: 1 })
  expect(nav()).not.toHaveAttribute('data-tab-input')
  fireEvent(tab('Settings'), at(createEvent.pointerDown(tab('Settings'), { button: 0 }), 2000))
  expect(nav()).toHaveAttribute('data-tab-input', 'pointer')
  // Focus arriving long after it is the keyboard tabbing in.
  fireEvent(tab('Chat, 2 unread'), at(createEvent.focusIn(tab('Chat, 2 unread')), 9000))
  expect(nav()).not.toHaveAttribute('data-tab-input')
})

test('the selected tab is marked apart from colour and keeps its badge and name', () => {
  render(<MobileNav currentView="dms" onViewChange={jest.fn()} />)
  expect(cell('DMs, 3 unread')).toHaveAttribute('data-tab-selected', 'true')
  expect(tab('DMs, 3 unread')).toHaveAttribute('aria-current', 'page')
  expect(within(tab('DMs, 3 unread')).getByText('3')).toHaveClass('theme-unread-badge')
  expect(document.querySelectorAll('[data-tab-selected]')).toHaveLength(1)
  // Every tab, including the presence tab, shares one button and icon treatment.
  expect(document.querySelectorAll('.streamlined-tab-button')).toHaveLength(5)
  expect(document.querySelectorAll('.streamlined-tab-icon')).toHaveLength(5)
})

test('a light haptic follows a pointer tap only while Comfort haptics are on', () => {
  const { rerender } = render(<ComfortPreferencesProvider><Haptics on /><MobileNav currentView="chat" onViewChange={jest.fn()} /></ComfortPreferencesProvider>)
  fireEvent.click(tab('ShadowPin'), { detail: 1 })
  expect(vibrate).toHaveBeenCalledTimes(1)
  expect(vibrate.mock.calls[0][0]).toBeLessThanOrEqual(10)
  // A keyboard activation needs none.
  fireEvent.click(tab('ShadowPin'), { detail: 0 })
  expect(vibrate).toHaveBeenCalledTimes(1)
  rerender(<ComfortPreferencesProvider><Haptics on={false} /><MobileNav currentView="chat" onViewChange={jest.fn()} /></ComfortPreferencesProvider>)
  fireEvent.click(tab('ShadowPin'), { detail: 1 })
  expect(vibrate).toHaveBeenCalledTimes(1)
})

test('without the Comfort provider, or without device support, a tap stays silent and still navigates', () => {
  const onViewChange = jest.fn()
  const { unmount } = render(<MobileNav currentView="chat" onViewChange={onViewChange} />)
  fireEvent.click(tab('ShadowPin'), { detail: 1 })
  expect(vibrate).not.toHaveBeenCalled()
  expect(onViewChange).toHaveBeenLastCalledWith('pins')
  unmount()
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined })
  render(<ComfortPreferencesProvider><MobileNav currentView="chat" onViewChange={onViewChange} /></ComfortPreferencesProvider>)
  fireEvent.click(tab('Settings'), { detail: 1 })
  expect(onViewChange).toHaveBeenLastCalledWith('settings')
})

test('Settings re-entry still returns to the main Settings page', () => {
  const onViewChange = jest.fn()
  const reentered = jest.fn()
  window.addEventListener('shadowchat:settings-main', reentered)
  try {
    render(<MobileNav currentView="settings" onViewChange={onViewChange} />)
    fireEvent.click(tab('Settings'), { detail: 1 })
    expect(reentered).toHaveBeenCalledTimes(1)
    expect(onViewChange).toHaveBeenCalledWith('settings')
  } finally {
    window.removeEventListener('shadowchat:settings-main', reentered)
  }
})

test('a slow first visit selects the tab at once and outlines the destination until it arrives', async () => {
  const pins = slowView('Pins view')
  render(<Shell pins={pins} settings={slowView('Settings view')} />)
  fireEvent.click(tab('ShadowPin'), { detail: 1 })

  // The current view stays; the tab and the outline already point at the target.
  expect(screen.getByText('Chat view')).toBeInTheDocument()
  expect(cell('ShadowPin')).toHaveAttribute('data-tab-selected', 'true')
  expect(cell('ShadowPin')).toHaveAttribute('data-tab-pending', 'true')
  expect(cell('Chat, 2 unread')).not.toHaveAttribute('data-tab-selected')
  // The page a screen reader is on has not changed yet.
  expect(tab('Chat, 2 unread')).toHaveAttribute('aria-current', 'page')
  const outline = screen.getByRole('status')
  expect(outline).toHaveAttribute('data-streamlined-tab-pending', 'pins')
  expect(outline).toHaveTextContent('ShadowPin is opening')
  expect(outline.querySelector('.streamlined-tab-pending-grid')).not.toBeNull()

  await pins.arrive()
  expect(screen.getByText('Pins view')).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(cell('ShadowPin')).toHaveAttribute('data-tab-selected', 'true')
  expect(cell('ShadowPin')).not.toHaveAttribute('data-tab-pending')
  expect(tab('ShadowPin')).toHaveAttribute('aria-current', 'page')
  expect(tabFeedback.read()).toBeNull()
})

test('rapid taps converge on the latest target, whichever view arrives first', async () => {
  const pins = slowView('Pins view')
  const settings = slowView('Settings view')
  render(<Shell pins={pins} settings={settings} />)
  fireEvent.click(tab('ShadowPin'), { detail: 1 })
  fireEvent.click(tab('Settings'), { detail: 1 })

  expect(document.querySelectorAll('[data-tab-selected]')).toHaveLength(1)
  expect(cell('Settings')).toHaveAttribute('data-tab-selected', 'true')
  expect(screen.getByRole('status')).toHaveAttribute('data-streamlined-tab-pending', 'settings')

  // The abandoned view finishing first changes nothing.
  await pins.arrive()
  expect(screen.queryByText('Pins view')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveAttribute('data-streamlined-tab-pending', 'settings')

  await settings.arrive()
  expect(screen.getByText('Settings view')).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(tab('Settings')).toHaveAttribute('aria-current', 'page')
  expect(tabFeedback.read()).toBeNull()
})

test('tapping back to the tab already on screen cancels the pending target', async () => {
  const pins = slowView('Pins view')
  render(<Shell pins={pins} settings={slowView('Settings view')} />)
  fireEvent.click(tab('ShadowPin'), { detail: 1 })
  fireEvent.click(tab('Chat, 2 unread'), { detail: 1 })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(cell('Chat, 2 unread')).toHaveAttribute('data-tab-selected', 'true')
  await pins.arrive()
  expect(screen.getByText('Chat view')).toBeInTheDocument()
  expect(tabFeedback.read()).toBeNull()
})

test.each([
  ['chat', 'Chat', '.streamlined-tab-pending-chat'],
  ['dms', 'DMs', '.streamlined-tab-pending-people'],
  ['active-users', 'Active', '.streamlined-tab-pending-people'],
  ['pins', 'ShadowPin', '.streamlined-tab-pending-grid'],
  ['settings', 'Settings', '.streamlined-tab-pending-settings'],
] as const)('the %s outline is named and shaped like its destination', (view, title, shape) => {
  render(<StreamlinedTabPending view={view} />)
  expect(screen.getByRole('status')).toHaveTextContent(`${title} is opening`)
  expect(document.querySelector(shape)).not.toBeNull()
  expect(document.querySelector('.streamlined-tab-pending-shape')).toHaveAttribute('aria-hidden', 'true')
})
