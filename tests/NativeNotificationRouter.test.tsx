import { act, fireEvent, render, screen } from '@testing-library/react'
import { NativeNotificationRouter } from '../src/components/native/NativeNotificationRouter'
import { markNotificationEventRead } from '../src/features/notifications/notificationApi'
import { requestAppBadgeRefresh } from '../src/lib/appBadge'

jest.mock('../src/features/notifications/notificationApi', () => ({ markNotificationEventRead: jest.fn() }))
jest.mock('../src/lib/appBadge', () => ({ requestAppBadgeRefresh: jest.fn() }))

const posted = jest.fn()
const intent = { url: '/?view=dms&conversation=a&message=b', revision: 1, userId: 'owner', eventId: 'event-1' }
const open = (fields = {}) => act(() => {
  window.dispatchEvent(new CustomEvent('shadowchat:native-open', { detail: { ...intent, ...fields } }))
})
const advance = async (ms = 350) => act(async () => { jest.advanceTimersByTime(ms) })
const rectangle = { top: 40, left: 0, right: 280, bottom: 80 } as DOMRect
const originalHitTest = document.elementFromPoint
function start() {
  const app = render(<><NativeNotificationRouter userId="owner" />
    <div data-dm-conversation-id="a"><div data-dm-message-row="true" data-message-id="b">Reply</div></div></>)
  const row = screen.getByText('Reply')
  row.getBoundingClientRect = () => rectangle
  document.elementFromPoint = () => row
  return { ...app, row }
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers()
  window.history.replaceState({}, '', '/?nativeApp=1&nativeBridge=4')
  Object.defineProperty(window, 'ReactNativeWebView', { configurable: true, value: { postMessage: posted } })
  jest.mocked(markNotificationEventRead).mockResolvedValue(true)
})

afterEach(() => {
  jest.useRealTimers()
  Reflect.deleteProperty(window, 'ReactNativeWebView')
  document.elementFromPoint = originalHitTest
})

test('receiving a route is not a read, and duplicate bridge deliveries get one visible receipt', async () => {
  const { row } = start()
  const covered = document.createElement('div')
  document.elementFromPoint = () => covered
  open()
  open()
  expect(location.search).toContain('nativeBridge=4')
  expect(posted).toHaveBeenCalledWith(expect.stringContaining('native_route_received'))
  await advance()
  expect(markNotificationEventRead).not.toHaveBeenCalled()
  document.elementFromPoint = () => row
  await advance()
  open()
  await advance()
  expect(markNotificationEventRead).toHaveBeenCalledTimes(1)
  expect(markNotificationEventRead).toHaveBeenCalledWith('event-1')
  expect(requestAppBadgeRefresh).toHaveBeenCalledTimes(1)
})

test('a recording holds a route until the member opens it, including a missed acknowledgement', async () => {
  const { row } = start()
  row.dataset.unsavedMedia = 'true'
  open()
  expect(screen.getByText(/Finish or discard/)).toBeVisible()
  expect(screen.getByText('Open notification')).toBeDisabled()
  await act(async () => { delete row.dataset.unsavedMedia })
  open()
  await advance()
  expect(location.search).not.toContain('conversation')
  expect(markNotificationEventRead).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Open notification'))
  await advance()
  expect(markNotificationEventRead).toHaveBeenCalledTimes(1)
})

test('if the member changes, the destination is absent or the route is invalid, leave the alert intact', async () => {
  const { unmount } = start()
  open({ userId: 'other' })
  open({ url: 'https://unrelated.invalid/?view=chat' })
  open({ url: 'https://[invalid/' })
  expect(location.search).not.toContain('view')
  open({ url: '/?view=dms&conversation=elsewhere&message=b' })
  await advance()
  open({ revision: 2 })
  unmount()
  await advance()
  expect(markNotificationEventRead).not.toHaveBeenCalled()
})

test('a second tap refocuses a scrolled-away target without duplicating history', async () => {
  const { row } = start()
  open()
  await advance()
  const count = window.history.length
  row.getBoundingClientRect = () => ({ ...rectangle, top: -100, bottom: -10 })
  row.scrollIntoView = jest.fn()
  open({ revision: 2 })
  await advance()
  expect(row.scrollIntoView).toHaveBeenCalledTimes(1)
  expect(window.history.length).toBe(count)
  expect(markNotificationEventRead).toHaveBeenCalledTimes(1)
})

test('a destination behind the native lock screen is not marked until it becomes active', async () => {
  const { row } = start()
  const managed = '__SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__'
  const lifecycle = '__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__'
  Object.defineProperty(window, managed, { configurable: true, value: true })
  const state = { active: false, generation: 1, activeSince: 0 }
  Object.defineProperty(window, lifecycle, { configurable: true, value: state })
  try {
    row.setAttribute('data-checkers-open-match-id', 'match-a')
    open({ url: '/?view=games&experience=shadow-checkers&item=match-a' })
    await advance()
    expect(markNotificationEventRead).not.toHaveBeenCalled()
    state.active = true
    await advance()
    expect(markNotificationEventRead).toHaveBeenCalledTimes(1)
  } finally {
    Reflect.deleteProperty(window, managed)
    Reflect.deleteProperty(window, lifecycle)
  }
})
