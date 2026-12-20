import { createGeneralReadCleanup } from '../src/lib/generalReadCleanup'
import { markGeneralNotificationEventsReadThrough } from '../src/lib/supabase'
import { clearGroupNotifications } from '../src/lib/appBadge'

jest.mock('../src/lib/supabase', () => ({ markGeneralNotificationEventsReadThrough: jest.fn() }))
jest.mock('../src/lib/appBadge', () => ({ clearGroupNotifications: jest.fn(), requestAppBadgeRefresh: jest.fn() }))

const clear = jest.mocked(markGeneralNotificationEventsReadThrough)
beforeEach(() => {
  jest.useFakeTimers()
  jest.resetAllMocks()
  clear.mockResolvedValue(1)
})
afterEach(() => { jest.useRealTimers() })

test('keeps one clear in flight and combines trailing reads without losing device IDs', async () => {
  let finish!: () => void
  clear.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(1) }))
  const work = createGeneralReadCleanup()
  const stop = work.start()
  work.enqueue('a', ['a'])
  work.enqueue('b', ['b'])
  work.enqueue('c', ['c'])
  expect(clear).toHaveBeenCalledTimes(1)
  finish()
  await jest.advanceTimersByTimeAsync(1)
  expect(clear.mock.calls).toEqual([['a'], ['c']])
  expect(clearGroupNotifications).toHaveBeenLastCalledWith(undefined, ['b', 'c'])
  stop()
})

test('retries independently and stops when the reader leaves', async () => {
  clear.mockRejectedValue(new Error('temporary outage'))
  const work = createGeneralReadCleanup()
  const stop = work.start()
  work.enqueue('a', ['a'])
  await jest.advanceTimersByTimeAsync(1100)
  expect(clear).toHaveBeenCalledTimes(2)
  stop()
  await jest.advanceTimersByTimeAsync(8000)
  expect(clear).toHaveBeenCalledTimes(2)
  expect(clearGroupNotifications).not.toHaveBeenCalled()
})
