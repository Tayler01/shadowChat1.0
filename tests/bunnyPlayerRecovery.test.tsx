import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { loadBunnyPlayerJs } from '../src/lib/bunnyPlayerJs'
import { ShadoTvStreamFrame } from '../src/features/entertainment/shado-tv/ShadoTvStreamFrame'

jest.mock('../src/hooks/usePrivateMediaUrl', () => ({ usePrivateMediaUrl: (url: string) => url }))
jest.mock('../src/components/ui/PrivateMediaPlayer', () => ({ PrivateMediaVideo: () => null }))

const scripts = () => Array.from(document.querySelectorAll<HTMLScriptElement>('script[src*="/playerjs/"]'))
const playerWindow = window as Window & { playerjs?: { Player: unknown } }

afterEach(() => {
  delete playerWindow.playerjs
  for (const script of scripts()) script.remove()
  jest.useRealTimers()
})

test('shares attempts and recovers from offline, incomplete and stalled downloads', async () => {
  const first = loadBunnyPlayerJs()
  expect(loadBunnyPlayerJs()).toBe(first)
  expect(scripts()).toHaveLength(1)
  fireEvent.error(scripts()[0])
  await expect(first).rejects.toThrow('playback controls')
  expect(scripts()).toHaveLength(0)
  const second = loadBunnyPlayerJs()
  fireEvent.load(scripts()[0])
  await expect(second).rejects.toThrow()
  jest.useFakeTimers()
  const third = loadBunnyPlayerJs()
  jest.advanceTimersByTime(10000)
  await expect(third).rejects.toThrow()
  expect(scripts()).toHaveLength(0)
  const final = loadBunnyPlayerJs()
  playerWindow.playerjs = { Player: class Player {} }
  fireEvent.load(scripts()[0])
  await expect(final).resolves.toBeUndefined()
})

test('does not remove another owner’s failed script or hang the next attempt on it', async () => {
  const previous = document.createElement('script')
  previous.src = 'https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js'
  document.head.appendChild(previous)
  const first = loadBunnyPlayerJs()
  fireEvent.error(previous)
  await expect(first).rejects.toThrow()
  const second = loadBunnyPlayerJs()
  expect(scripts()).toHaveLength(2)
  playerWindow.playerjs = { Player: class Player {} }
  fireEvent.load(scripts()[1])
  await expect(second).resolves.toBeUndefined()
})

test('Bunny iframe load alone never reports readiness and a retry uses a fresh player', async () => {
  const ready = jest.fn()
  const failed = jest.fn()
  const frame = <ShadoTvStreamFrame src="https://iframe.mediadelivery.net/embed/1/2" title="Episode"
    onEmbedReady={ready} onEmbedFailure={failed} />
  const first = render(frame)
  fireEvent.load(screen.getByTitle('Episode'))
  expect(ready).not.toHaveBeenCalled()
  fireEvent.error(scripts()[0])
  await waitFor(() => expect(failed).toHaveBeenCalledTimes(1))
  first.unmount()
  const events: Record<string, () => void> = {}
  render(frame)
  playerWindow.playerjs = { Player: class Player {
    on(key: string, handler: () => void) { events[key] = handler }
  } }
  fireEvent.load(scripts()[0])
  await waitFor(() => expect(events.ready).toBeDefined())
  expect(ready).not.toHaveBeenCalled()
  act(() => events.ready())
  expect(ready).toHaveBeenCalledTimes(1)
})
