import { fireEvent, render, screen, within } from '@testing-library/react'
import { GamesHome } from '../src/features/games/GamesHome'

jest.mock('../src/config/featureFlags', () => ({
  SHADOW_CIRCUIT_ENABLED: true,
  SHADO_LIVE_REAL_ENABLED: true,
  SHADO_LIVE_PROTOTYPE_ENABLED: true,
}))
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'member' } }) }))
jest.mock('../src/hooks/useAppBadgeState', () => ({ useAppBadgeState: () => ({ gameDestinations: [] }) }))
jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ effectivePreferences: { motion: 'none', gameMusic: false } }),
}))
jest.mock('../src/components/layout/MobileAppHeader', () => ({ MobileAppHeader: () => null }))
jest.mock('../src/features/entertainment/will-kirk/WillKirkNewEpisodeBadge', () => ({
  WillKirkNewEpisodeBadge: () => <span>New episode</span>,
}))
jest.mock('../src/features/entertainment/will-kirk/WillKirkScreen', () => ({
  WillKirkScreen: ({ onExit }: { onExit: () => void }) => <button onClick={onExit}>Back to Play</button>,
}))

const props = { currentView: 'games' as const, onViewChange: jest.fn() }
const button = (name: string) => screen.getByRole('button', { name })
const launchers = () => within(screen.getByRole('list')).getAllByRole('button').map(node => node.getAttribute('aria-label'))

test('starts with every enabled launcher and narrows the collection without changing routes', () => {
  const onPlayRoute = jest.fn()
  render(<GamesHome {...props} onPlayRoute={onPlayRoute} />)
  expect(button('All')).toHaveAttribute('aria-pressed', 'true')
  const all = launchers()
  expect(all).toHaveLength(9)
  fireEvent.click(button('Games'))
  expect(launchers()).toEqual([
    'Open Shadow Circuit', 'Open Shadow Runner', 'Open Shadow War', 'Open Shadow Chess', 'Open Shadow Checkers',
  ])
  fireEvent.click(button('Entertainment'))
  expect(launchers()).toEqual(['Open Shado Live', 'Open Will & Kirk', 'Open Shado TV', 'Open Shadow Mystery'])
  expect(screen.getByText('New episode')).toBeVisible()
  fireEvent.click(button('All'))
  expect(launchers()).toEqual(all)
  expect(onPlayRoute).not.toHaveBeenCalled()
})

test('restores the filter, scroll position and trigger after on-screen exit and browser Back', async () => {
  const onPlayRoute = jest.fn()
  const view = render(<GamesHome {...props} onPlayRoute={onPlayRoute} />)
  fireEvent.click(button('Entertainment'))
  const list = () => screen.getByRole('list').parentElement!
  for (const back of ['button', 'history']) {
    list().scrollTop = 118
    fireEvent.click(button('Open Will & Kirk'))
    expect(onPlayRoute).toHaveBeenLastCalledWith('push-experience', 'will-kirk')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    view.rerender(<GamesHome {...props} initialExperience="will-kirk" onPlayRoute={onPlayRoute} />)
    if (back === 'button') {
      fireEvent.click(await screen.findByRole('button', { name: 'Back to Play' }))
      expect(onPlayRoute).toHaveBeenLastCalledWith('close-experience', 'will-kirk')
    }
    view.rerender(<GamesHome {...props} onPlayRoute={onPlayRoute} />)
    expect(button('Entertainment')).toHaveAttribute('aria-pressed', 'true')
    expect(list().scrollTop).toBe(118)
    expect(button('Open Will & Kirk')).toHaveFocus()
  }
  expect(onPlayRoute).toHaveBeenCalledTimes(3)
  fireEvent.click(button('Games'))
  expect(list().scrollTop).toBe(0)

  // Forward can reopen the previous experience without tapping a launcher.
  list().scrollTop = 204
  view.rerender(<GamesHome {...props} initialExperience="will-kirk" onPlayRoute={onPlayRoute} />)
  view.rerender(<GamesHome {...props} onPlayRoute={onPlayRoute} />)
  expect(button('Games')).toHaveAttribute('aria-pressed', 'true')
  expect(list().scrollTop).toBe(204)
  expect(onPlayRoute).toHaveBeenCalledTimes(3)
})

test('a broken banner keeps a visible name and the original action', () => {
  const onPlayRoute = jest.fn()
  render(<GamesHome {...props} onPlayRoute={onPlayRoute} />)
  fireEvent.error(screen.getByAltText('Will & Kirk'))
  expect(screen.getByText('Will & Kirk')).toBeVisible()
  fireEvent.click(button('Open Will & Kirk'))
  expect(onPlayRoute).toHaveBeenCalledWith('push-experience', 'will-kirk')
})
