import { act, fireEvent, render, screen } from '@testing-library/react'
import { MobileNav } from '../src/components/layout/MobileNav'
import { Sidebar } from '../src/components/layout/Sidebar'
import { MobileAppHeader } from '../src/components/layout/MobileAppHeader'

jest.mock('../src/hooks/useDirectMessages', () => ({
  useDirectMessages: () => ({ conversations: [] }),
}))

jest.mock('../src/config/featureFlags', () => ({
  ACTIVITY_FEATURE_ENABLED: false,
  CATCH_UP_FEATURE_ENABLED: true,
}))

const mockBadgeState = {
  total: 15,
  dm: 2,
  group: 3,
  interactions: 4,
  connections: 1,
  shadow_pin: 3,
  games: 2,
}

jest.mock('../src/hooks/useAppBadgeState', () => ({
  useAppBadgeState: () => mockBadgeState,
}))

jest.mock('../src/components/search/GlobalSearchButton', () => ({
  GlobalSearchButton: ({ variant }: { variant?: string }) => <button type="button" aria-label="Open search and saved messages">{variant === 'nav' ? 'Discover' : null}</button>,
}))

jest.mock('../src/components/chat/WeatherWidget', () => ({
  WeatherWidget: ({ onOpen, active }: { onOpen: () => void; active?: boolean }) => (
    <button type="button" onClick={onOpen} aria-label="Open weather" aria-current={active ? 'page' : undefined}>Weather</button>
  ),
}))

jest.mock('../src/components/chat/ActiveUsersButton', () => ({
  ActiveUsersButton: ({ onOpen, active }: { onOpen: () => void; active?: boolean }) => (
    <button type="button" onClick={onOpen} aria-label="Open active users" aria-current={active ? 'page' : undefined}>Active</button>
  ),
}))

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({
    user: {
      display_name: 'Smoke User',
      username: 'smoke',
      status: 'online',
      color: '#d7aa46',
    },
  }),
}))

test('mobile navigation keeps Active on the primary page and Play behind More', async () => {
  const onViewChange = jest.fn()
  render(<MobileNav currentView="chat" onViewChange={onViewChange} />)

  expect(screen.queryByText('Boards')).not.toBeInTheDocument()
  expect(screen.queryByText('Activity')).not.toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Open active users' })).toBeInTheDocument()
  expect(screen.getByText('More')).toBeInTheDocument()
  expect(screen.queryByText('Tools')).not.toBeInTheDocument()
  expect(screen.queryByText('Profile')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Show more navigation, 2 unread' }))
  expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('-translate-x-1/2')
  const play = await screen.findByRole('button', { name: 'Open Play, 2 unread' })
  fireEvent.click(play)
  expect(onViewChange).toHaveBeenCalledWith('games')
})

test('mobile navigation exposes only the active destination as the current page', () => {
  render(<MobileNav currentView="dms" onViewChange={jest.fn()} />)

  expect(screen.getByRole('button', { name: 'DMs, 2 unread' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Chat, 3 unread' })).not.toHaveAttribute('aria-current')
  expect(screen.getAllByRole('button').filter(button => button.hasAttribute('aria-current'))).toHaveLength(1)
})

test('mobile navigation makes every badge category findable at its source', async () => {
  render(<MobileNav currentView="chat" onViewChange={jest.fn()} />)

  expect(screen.getByRole('button', { name: 'Chat, 3 unread' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'DMs, 2 unread' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Catch-Up, 5 unread interaction and connection alerts' }))
    .toHaveAttribute('title', 'Badge counts interactions and connections. Inbox includes all alerts.')
  expect(screen.getByRole('button', { name: 'Pins, 3 unread' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Show more navigation, 2 unread' }))
  expect(await screen.findByRole('button', { name: 'Open Play, 2 unread' })).toBeInTheDocument()
})

test('mobile navigation slides to utility controls and back', async () => {
  const onViewChange = jest.fn()
  render(<MobileNav currentView="chat" onViewChange={onViewChange} />)

  expect(screen.getByRole('button', { name: 'Open active users' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Show more navigation, 2 unread' }))
  expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('-translate-x-1/2')
  expect(await screen.findByText('Weather')).toBeInTheDocument()
  expect(await screen.findByText('Play')).toBeInTheDocument()
  expect(await screen.findByText('Discover')).toBeInTheDocument()
  expect(screen.getByText('Settings')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Open Play, 2 unread' }))
  expect(onViewChange).toHaveBeenCalledWith('games')
  expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('-translate-x-1/2')

  fireEvent.click(screen.getByRole('button', { name: 'Return to main navigation' }))
  expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('translate-x-0')
})

test('touch page swaps do not leave a random destination focused or highlighted', async () => {
  render(<MobileNav currentView="chat" onViewChange={jest.fn()} />)

  fireEvent.click(screen.getByRole('button', { name: 'Show more navigation, 2 unread' }), { detail: 1 })
  const weather = await screen.findByRole('button', { name: 'Open weather' })
  const play = screen.getByRole('button', { name: 'Open Play, 2 unread' })
  const search = screen.getByRole('button', { name: 'Open search and saved messages' })

  expect(weather).not.toHaveFocus()
  expect(play).not.toHaveFocus()
  expect(search).not.toHaveFocus()
  expect(screen.getAllByRole('button').filter(button => button.hasAttribute('aria-current'))).toHaveLength(0)

  fireEvent.click(screen.getByRole('button', { name: 'Return to main navigation' }), { detail: 1 })
  const chat = screen.getByRole('button', { name: 'Chat, 3 unread' })
  expect(chat).not.toHaveFocus()
  expect(chat).toHaveAttribute('aria-current', 'page')
})

test('active users route keeps its existing utility icon visible and current', async () => {
  render(<MobileNav currentView="active-users" onViewChange={jest.fn()} />)

  expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('translate-x-0')
  expect(await screen.findByRole('button', { name: 'Open active users' })).toHaveAttribute('aria-current', 'page')
})

test('weather route keeps its existing utility icon visible and current', async () => {
  const onViewChange = jest.fn()
  render(<MobileNav currentView="weather" onViewChange={onViewChange} />)

  expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('-translate-x-1/2')
  const weather = await screen.findByRole('button', { name: 'Open weather' })
  expect(weather).toHaveAttribute('aria-current', 'page')
  fireEvent.click(weather)
  expect(onViewChange).toHaveBeenCalledWith('weather')
})

test('the keyboard does not move the active tool off screen while searching', async () => {
  render(<MobileNav currentView="settings" onViewChange={jest.fn()} />)
  try {
    await act(async () => { document.documentElement.dataset.shadowchatKeyboard = 'open' })
    expect(screen.getByRole('button', { name: 'Open app preferences' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('-translate-x-1/2')
  } finally {
    delete document.documentElement.dataset.shadowchatKeyboard
  }
})

test('settings stays selected on the tools page and resets a detail section on re-entry', () => {
  const onViewChange = jest.fn()
  const { rerender } = render(<MobileNav currentView="settings" onViewChange={onViewChange} />)
  const button = screen.getByRole('button', { name: 'Open app preferences' })
  expect(button).toHaveAttribute('aria-current', 'page')
  window.sessionStorage.setItem('shadowchat:settings-section', 'account')
  fireEvent.click(button)
  expect(window.sessionStorage.getItem('shadowchat:settings-section')).toBeNull()
  expect(onViewChange).toHaveBeenCalledWith('settings')
  expect(screen.getByTestId('mobile-nav-pages')).toHaveClass('-translate-x-1/2')

  rerender(<MobileNav currentView="catchup" onViewChange={onViewChange} />)
  expect(screen.getByRole('button', { name: /Catch-Up/ })).toHaveAttribute('aria-current', 'page')
})

test('sidebar navigation omits paused boards by default', () => {
  const onViewChange = jest.fn()
  render(
    <Sidebar
      currentView="chat"
      onViewChange={onViewChange}
      isDarkMode
      onToggleDarkMode={jest.fn()}
      isOpen
      onClose={jest.fn()}
    />
  )

  expect(screen.queryByText('Boards')).not.toBeInTheDocument()
  expect(screen.getByText('Play')).toBeInTheDocument()
  expect(screen.queryByText('Activity')).not.toBeInTheDocument()
  expect(screen.queryByText('Profile')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Weather' }))
  expect(onViewChange).toHaveBeenCalledWith('weather')
  expect(screen.getByRole('button', { name: 'Toggle dark mode' })).toHaveAttribute('aria-pressed', 'true')
  window.sessionStorage.setItem('shadowchat:settings-section', 'account')
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  expect(window.sessionStorage.getItem('shadowchat:settings-section')).toBeNull()
  expect(onViewChange).toHaveBeenCalledWith('settings')

  fireEvent.click(screen.getByText('Play'))
  expect(onViewChange).toHaveBeenCalledWith('games')
})

test('sidebar exposes only the active destination as the current page', () => {
  render(
    <Sidebar
      currentView="settings"
      onViewChange={jest.fn()}
      isDarkMode
      onToggleDarkMode={jest.fn()}
      isOpen
      onClose={jest.fn()}
    />
  )

  expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Chat, 3 unread' })).not.toHaveAttribute('aria-current')
  expect(screen.getAllByRole('button').filter(button => button.hasAttribute('aria-current'))).toHaveLength(1)
})

test('sidebar can restore boards with an explicit feature flag', () => {
  const onViewChange = jest.fn()
  render(
    <Sidebar
      currentView="chat"
      onViewChange={onViewChange}
      isDarkMode
      onToggleDarkMode={jest.fn()}
      isOpen
      onClose={jest.fn()}
      boardsEnabled
      boardsBadgeCount={4}
    />
  )

  fireEvent.click(screen.getByText('Boards'))
  expect(onViewChange).toHaveBeenCalledWith('boards')
  expect(screen.getByText('4')).toBeInTheDocument()
})

test('mobile headers expose only contextual actions and an accessible settings target', () => {
  const onViewChange = jest.fn()
  render(
    <MobileAppHeader
      currentView="dms"
      onViewChange={onViewChange}
      title="Direct messages"
      actions={<button type="button">DM action</button>}
      showSearch={false}
    />
  )

  expect(screen.getByRole('button', { name: 'DM action' })).toBeInTheDocument()
  expect(screen.queryByLabelText(/active users/i)).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/weather/i)).not.toBeInTheDocument()

  const settings = screen.getByRole('button', { name: 'Open app preferences' })
  expect(settings).toHaveClass('h-11', 'w-11')
  fireEvent.click(settings)
  expect(onViewChange).toHaveBeenCalledWith('settings')
})

test('settings header identifies the current destination and can hide duplicate settings actions', () => {
  const { rerender } = render(
    <MobileAppHeader
      currentView="settings"
      onViewChange={jest.fn()}
      title="Settings"
      showSearch={false}
    />
  )

  expect(screen.getByRole('button', { name: 'Open app preferences' })).toHaveAttribute('aria-current', 'page')

  rerender(
    <MobileAppHeader
      currentView="settings"
      onViewChange={jest.fn()}
      title="Settings"
      showSettings={false}
      showSearch={false}
    />
  )
  expect(screen.queryByRole('button', { name: 'Open app preferences' })).not.toBeInTheDocument()
})

test('switching the visible row names the current destination and Escape returns to it', async () => {
  const onViewChange = jest.fn()
  const { rerender } = render(<MobileNav currentView="dms" onViewChange={onViewChange} />)
  fireEvent.click(screen.getByRole('button', { name: /Show more navigation/ }))
  const main = screen.getByRole('button', { name: 'Return to main navigation' })
  expect(main).toHaveTextContent('DMs')
  expect(main).toHaveAttribute('aria-description', 'Current tab: DMs')
  fireEvent.keyDown(main, { key: 'Escape' })
  expect(screen.getByRole('button', { name: /DMs, 2 unread/ })).toHaveAttribute('aria-current', 'page')

  rerender(<MobileNav currentView="settings" onViewChange={onViewChange} />)
  fireEvent.click(screen.getByRole('button', { name: 'Return to main navigation' }))
  const more = screen.getByRole('button', { name: /Show more navigation/ })
  expect(more).toHaveTextContent('Settings')
  fireEvent.keyDown(more, { key: 'Escape' })
  expect(screen.getByRole('button', { name: 'Open app preferences' })).toHaveAttribute('aria-current', 'page')
  expect(onViewChange).not.toHaveBeenCalled()
})
