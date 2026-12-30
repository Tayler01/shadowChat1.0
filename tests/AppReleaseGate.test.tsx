import { act, fireEvent, render, screen } from '@testing-library/react'
import { AppReleaseGate } from '../src/components/releases/AppReleaseGate'
import { CURRENT_APP_BUILD_ID, canAutoRestartRelease, rememberReleaseRestart, restartAppForRelease } from '../src/lib/appReleases'
import { fetchVisibleAppReleases, recordAppReleaseReceipt } from '../src/lib/supabase'

jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'alice' } }) }))
jest.mock('../src/hooks/useRealtimeRecovery', () => ({ useRealtimeRecovery: jest.fn() }))
jest.mock('../src/lib/realtimeRecovery', () => ({ runRealtimeRecovery: jest.fn() }))
jest.mock('../src/lib/supabase', () => ({
  fetchVisibleAppReleases: jest.fn(), recordAppReleaseReceipt: jest.fn(), getRealtimeClient: () => null,
}))
jest.mock('../src/lib/appReleases', () => ({
  ...jest.requireActual('../src/lib/appReleases'), restartAppForRelease: jest.fn(),
}))

const next = {
  id: 'critical', title: 'Critical update', build_id: 'new-build', restart_policy: 'critical_force_restart',
  summary: 'Fix', sections: [], severity: 'critical', published_at: '2026-10-02T17:00:00Z',
}
const poll = fetchVisibleAppReleases as jest.Mock
const receipt = recordAppReleaseReceipt as jest.Mock
const online = Object.getOwnPropertyDescriptor(navigator, 'onLine')
const connected = (value: boolean) => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value })
  window.dispatchEvent(new Event(value ? 'online' : 'offline'))
}
const flush = async (ms = 0) => act(async () => {
  await jest.advanceTimersByTimeAsync(ms)
})
const refresh = async () => {
  act(() => { window.dispatchEvent(new Event('focus')) })
  await flush(150)
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  sessionStorage.clear()
  poll.mockImplementation(async () => [{ ...next }])
  receipt.mockResolvedValue(undefined)
})

afterEach(() => {
  if (online) Object.defineProperty(navigator, 'onLine', online)
  else Reflect.deleteProperty(navigator, 'onLine')
  jest.useRealTimers()
})

it('keeps the original deadline on equivalent and failed polls and records no restart on the stale build', async () => {
  render(<AppReleaseGate />)
  await flush()
  expect(canAutoRestartRelease(next.id)).toBe(true)
  await flush(4850)
  await refresh()
  poll.mockRejectedValueOnce(new Error('transient'))
  await refresh()
  await flush(9849)
  expect(restartAppForRelease).not.toHaveBeenCalled()
  await flush(1)
  expect(restartAppForRelease).toHaveBeenCalledTimes(1)
  expect(canAutoRestartRelease(next.id)).toBe(false)
  expect(receipt.mock.calls.some(([, event]) => event === 'restarted')).toBe(false)
  await refresh()
  await flush(18000)
  expect(restartAppForRelease).toHaveBeenCalledTimes(1)
})

it('supersedes a previous deadline and waits for a connection', async () => {
  render(<AppReleaseGate />)
  await flush(4500)
  poll.mockResolvedValue([{ ...next, id: 'superseding', build_id: 'newer' }])
  await refresh()
  await flush(11000)
  expect(restartAppForRelease).not.toHaveBeenCalled()
  act(() => connected(false))
  await flush(5000)
  expect(restartAppForRelease).not.toHaveBeenCalled()
  act(() => connected(true))
  await flush(15000)
  expect(restartAppForRelease).toHaveBeenCalledTimes(1)
  expect(canAutoRestartRelease(next.id)).toBe(true)
  expect(canAutoRestartRelease('superseding')).toBe(false)
})

it('does not restart over unsaved media and picks the update up after the composer clears', async () => {
  const marker = document.createElement('div')
  marker.dataset.unsavedMedia = 'true'
  document.body.appendChild(marker)
  render(<AppReleaseGate />)
  await flush(16000)
  expect(restartAppForRelease).not.toHaveBeenCalled()
  marker.remove()
  await refresh()
  await flush(15000)
  expect(restartAppForRelease).toHaveBeenCalledTimes(1)
})

it('only confirms on a matching boot and retries a stalled receipt without another restart', async () => {
  const current = { ...next, build_id: CURRENT_APP_BUILD_ID }
  rememberReleaseRestart(current, 'alice')
  poll.mockResolvedValue([current])
  receipt.mockImplementationOnce(() => new Promise(() => {}))
  render(<AppReleaseGate />)
  await flush(3001)
  await refresh()
  expect(receipt.mock.calls.map(([id, event, build]) => [id, event, build])).toEqual([
    ['critical', 'restarted', CURRENT_APP_BUILD_ID], ['critical', 'restarted', CURRENT_APP_BUILD_ID],
  ])
  expect(restartAppForRelease).not.toHaveBeenCalled()
})

it('leaves a manual retry after a failed browser restart without entering a reload loop', async () => {
  const restart = restartAppForRelease as jest.Mock
  restart.mockRejectedValueOnce(new Error('navigation blocked'))
  render(<AppReleaseGate />)
  await flush()
  await flush(15000)
  expect(screen.getByRole('alert')).toHaveTextContent('could not restart')
  await refresh()
  await flush(16000)
  expect(restart).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Restart Now' }))
  await flush()
  expect(restart).toHaveBeenCalledTimes(2)
  expect(receipt.mock.calls.every(([, event]) => event !== 'restarted')).toBe(true)
})

it('checks ownership and unsaved media again after a worker update', async () => {
  const restart = restartAppForRelease as jest.Mock
  restart.mockImplementationOnce(() => new Promise(() => {}))
  const gate = render(<AppReleaseGate />)
  await flush()
  await flush(15000)
  const canReload = restart.mock.calls[0][0] as () => boolean
  expect(canReload()).toBe(true)
  const marker = document.createElement('div')
  marker.dataset.unsavedMedia = 'true'
  document.body.appendChild(marker)
  expect(canReload()).toBe(false)
  marker.remove()
  expect(canReload()).toBe(true)
  gate.unmount()
  expect(canReload()).toBe(false)
})
