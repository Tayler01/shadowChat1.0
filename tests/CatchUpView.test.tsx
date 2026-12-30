import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { CatchUpView } from '../src/features/catch-up/CatchUpView'
import {
  clearCatchUpCache,
  writeCatchUpCache,
  type CatchUpItem,
  type CatchUpSnapshot,
} from '../src/features/catch-up/catchUpModel'
import {
  acknowledgeAllNotificationInboxEvents,
  acknowledgeCatchUpEvents,
  acknowledgeNotificationInboxEvent,
  clearPendingNotificationRead,
  fetchCatchUpSnapshot,
  fetchNotificationInbox,
  findUnreadNotificationEventIds,
  flushPendingNotificationReads,
  queuePendingNotificationRead,
  snapshotNotificationReads,
} from '../src/features/catch-up/catchUpApi'
import { clearNotificationEventFromSystemTray } from '../src/features/notifications/notificationApi'
import { getUserProfile } from '../src/lib/auth'
import { captureNotificationSandSnapshot } from '../src/features/catch-up/notificationSand'
import { APP_BADGE_REFRESH_EVENT, requestAppBadgeRefresh } from '../src/lib/appBadge'

let mockMotionPreference: 'full' | 'reduced' | 'none' = 'none'
let mockUser = 'user-1'

jest.mock('../src/lib/appBadge', () => ({
  APP_BADGE_REFRESH_EVENT: 'shadowchat:app-badge-refresh',
  requestAppBadgeRefresh: jest.fn(),
}))

jest.mock('../src/features/catch-up/catchUpApi', () => ({
  acknowledgeAllNotificationInboxEvents: jest.fn(),
  acknowledgeCatchUpEvents: jest.fn(),
  acknowledgeNotificationInboxEvent: jest.fn(),
  clearPendingNotificationRead: jest.fn(),
  fetchCatchUpSnapshot: jest.fn(),
  fetchNotificationInbox: jest.fn(),
  findUnreadNotificationEventIds: jest.fn(),
  flushPendingNotificationReads: jest.fn(),
  getPendingNotificationReadEventIds: () => [],
  queuePendingNotificationRead: jest.fn(),
  sessionStillOwnsInbox: async (owner: string) => owner === mockUser,
  snapshotNotificationReads: jest.fn(),
}))

jest.mock('../src/features/notifications/notificationApi', () => ({

  clearNotificationEventFromSystemTray: jest.fn(),
}))

jest.mock('../src/components/layout/MobileAppHeader', () => ({
  MobileAppHeader: () => null,
}))

jest.mock('../src/components/ui/Avatar', () => ({
  Avatar: ({ src, alt, fallback }: { src?: string; alt: string; fallback?: string }) => (
    <span data-testid="catch-up-avatar" data-src={src || ''} data-fallback={fallback || ''}>{alt}</span>
  ),
}))

jest.mock('../src/components/profile/PublicProfileDialog', () => ({
  PublicProfileDialog: ({ user, open }: { user: { display_name: string }; open: boolean }) => (
    open ? <div data-testid="public-profile-dialog">{user.display_name}</div> : null
  ),
}))

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: mockUser } }),
}))

jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({
    effectivePreferences: { motion: mockMotionPreference },
  }),
}))

jest.mock('../src/lib/auth', () => ({
  getUserProfile: jest.fn(),
}))

jest.mock('../src/features/catch-up/NotificationSandDisintegration', () => ({
  NotificationSandDisintegration: ({ itemId }: { itemId: string }) => (
    <div
      data-testid={`notification-disintegration-${itemId}`}
      data-notification-sand-effect="active"
    >
      <canvas
        data-notification-sand-canvas
        data-sand-source="captured-card-pixels"
        data-sand-particle-count="4800"
      />
    </div>
  ),
}))

jest.mock('../src/features/catch-up/notificationSand', () => ({
  NOTIFICATION_SAND_DURATION_MS: 980,
  captureNotificationSandSnapshot: jest.fn(),
}))

const fetchSnapshot = fetchCatchUpSnapshot as jest.MockedFunction<typeof fetchCatchUpSnapshot>
const acknowledgeAllNotifications = acknowledgeAllNotificationInboxEvents as jest.MockedFunction<typeof acknowledgeAllNotificationInboxEvents>
const acknowledge = acknowledgeCatchUpEvents as jest.MockedFunction<typeof acknowledgeCatchUpEvents>
const acknowledgeNotification = acknowledgeNotificationInboxEvent as jest.MockedFunction<typeof acknowledgeNotificationInboxEvent>
const clearPendingRead = clearPendingNotificationRead as jest.MockedFunction<typeof clearPendingNotificationRead>
const fetchInbox = fetchNotificationInbox as jest.MockedFunction<typeof fetchNotificationInbox>
const findUnreadNotificationIds = findUnreadNotificationEventIds as jest.MockedFunction<typeof findUnreadNotificationEventIds>
const flushPendingReads = flushPendingNotificationReads as jest.MockedFunction<typeof flushPendingNotificationReads>
const queuePendingRead = queuePendingNotificationRead as jest.MockedFunction<typeof queuePendingNotificationRead>
const clearSystemTray = clearNotificationEventFromSystemTray as jest.MockedFunction<typeof clearNotificationEventFromSystemTray>
const snapshotReads = snapshotNotificationReads as jest.MockedFunction<typeof snapshotNotificationReads>
const fetchProfile = getUserProfile as jest.MockedFunction<typeof getUserProfile>
const captureSandSnapshot = captureNotificationSandSnapshot as jest.MockedFunction<typeof captureNotificationSandSnapshot>

const section = (id: CatchUpSnapshot['sections'][keyof CatchUpSnapshot['sections']]['id'], title: string) => ({
  id,
  title,
  shownCount: 0,
  totalCount: 0,
  hasMore: false,
  olderUnreadExists: false,
  items: [],
})

const snapshot = (): CatchUpSnapshot => ({
  schemaVersion: 1,
  generatedAt: '2026-07-14T02:00:00Z',
  effectiveSince: '2026-07-07T02:00:00Z',
  lookbackHours: 168,
  sourceLinked: true,
  aiGenerated: false,
  sections: {
    needs_you: {
      ...section('needs_you', 'Needs you'),
      shownCount: 1,
      totalCount: 1,
      items: [{
        id: 'activity:event-1',
        kind: 'mention',
        occurredAt: '2026-07-14T01:30:00Z',
        actor: {
          id: 'actor-1',
          display_name: 'Mills',
          username: 'mills',
          avatar_url: 'https://example.com/mills-full.jpg',
          avatar_thumbnail_url: 'https://example.com/mills-thumb.jpg',
          color: '#d7aa46',
        },
        title: 'You were mentioned',
        preview: 'Open the exact source message.',
        unreadCount: 1,
        manuallyUnread: false,
        target: { kind: 'chat_message', message_id: 'message-1' },
        activityEventIds: ['event-1'],
      }],
    },
    direct_messages: section('direct_messages', 'Direct messages'),
    general_chat: section('general_chat', 'General Chat'),
    shadow_pin: section('shadow_pin', 'ShadowPin'),
  },
})

const notificationItem = (
  eventId: string,
  overrides: Partial<CatchUpItem> = {}
): CatchUpItem => ({
  id: `notification:${eventId}`,
  kind: 'shadow_pin_comment',
  occurredAt: '2026-07-17T12:00:00Z',
  actor: {
    id: 'actor-1',
    display_name: 'Mills',
    username: 'mills',
    avatar_url: 'https://example.com/mills-full.jpg',
    avatar_thumbnail_url: 'https://example.com/mills-thumb.jpg',
    color: '#d7aa46',
  },
  title: 'New comment on your Pin',
  preview: 'Mills left a comment.',
  unreadCount: 1,
  manuallyUnread: false,
  target: { kind: 'app_route', route: '/?view=shadowpin&item=pin-1' },
  activityEventIds: [],
  notificationEventIds: [eventId],
  ...overrides,
})

const inboxPage = (items: CatchUpItem[], totalCount = items.length) => ({
  items,
  totalCount,
})

const swipeLeft = (
  surface: HTMLElement,
  touchId = 1,
  from = { x: 240, y: 120 },
  to = { x: 140, y: 122 }
) => {
  dispatchTouch(surface, 'touchstart', [touchPoint(surface, touchId, from.x, from.y)])
  dispatchTouch(surface, 'touchmove', [touchPoint(surface, touchId, to.x, to.y)])
  dispatchTouch(surface, 'touchend', [], [touchPoint(surface, touchId, to.x, to.y)])
}

type TestTouch = {
  identifier: number
  target: EventTarget
  clientX: number
  clientY: number
  pageX: number
  pageY: number
  screenX: number
  screenY: number
}

const touchPoint = (
  target: EventTarget,
  identifier: number,
  clientX: number,
  clientY: number
): TestTouch => ({
  identifier,
  target,
  clientX,
  clientY,
  pageX: clientX,
  pageY: clientY,
  screenX: clientX,
  screenY: clientY,
})

const dispatchTouch = (
  target: HTMLElement,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  touches: TestTouch[],
  changedTouches: TestTouch[] = touches
) => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    touches: { value: touches },
    targetTouches: { value: touches },
    changedTouches: { value: changedTouches },
  })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

beforeEach(() => {
  jest.clearAllMocks()
  mockUser = 'user-1'
  clearCatchUpCache()
  acknowledge.mockResolvedValue(1)
  snapshotReads.mockResolvedValue(['old'])
  acknowledgeAllNotifications.mockImplementation(async (ids, onProgress) => { onProgress(ids, ids.length); return [] })
  acknowledgeNotification.mockResolvedValue(true)
  flushPendingReads.mockResolvedValue({ confirmed: [], failed: [] })
  findUnreadNotificationIds.mockResolvedValue([])
  fetchInbox.mockResolvedValue(inboxPage([]))
  clearSystemTray.mockResolvedValue(undefined)
  fetchProfile.mockResolvedValue(null)
  captureSandSnapshot.mockResolvedValue({
    canvas: document.createElement('canvas'),
    width: 320,
    height: 120,
    backdrop: [10, 11, 12],
  })
  mockMotionPreference = 'none'
})

test('shows canonical unread notifications and clears the exact event after opening its source', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([{
    id: 'notification:event-9',
    kind: 'shadow_checkers_turn',
    occurredAt: '2026-07-14T01:50:00Z',
    actor: null,
    title: 'Your turn in Shadow Checkers',
    preview: 'Mills moved. Open the match to make your play.',
    unreadCount: 1,
    manuallyUnread: false,
    target: { kind: 'app_route', route: '/?view=games&experience=shadow-checkers&item=match-1' },
    activityEventIds: [],
    notificationEventIds: ['event-9'],
  }], 413))
  const onOpenSource = jest.fn()

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />)

  expect(await screen.findByRole('tab', { name: /Inbox 413 unread/ })).toHaveAttribute('aria-selected', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Your turn in Shadow Checkers' }))

  await waitFor(() => expect(acknowledgeNotification).toHaveBeenCalledWith('event-9'))
  expect(onOpenSource).toHaveBeenCalledWith(expect.objectContaining({
    target: { kind: 'app_route', route: '/?view=games&experience=shadow-checkers&item=match-1' },
  }))
  await waitFor(() => {
    expect(screen.queryByRole('region', { name: 'Notification inbox' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Inbox 412 unread/ })).toBeInTheDocument()
  })
})

test('renders shared-envelope category and media while keeping the existing source action', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('event-rich', {
    notificationPresentation: {
      schemaVersion: 2,
      category: 'shadow_pin',
      privacy: 'full',
      media: {
        kind: 'image',
        thumbnailUrl: 'https://media.b-cdn.net/pin-preview.jpg',
        alt: 'Pin preview',
      },
    },
  })]))
  const onOpenSource = jest.fn()

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />)

  const inbox = await screen.findByRole('region', { name: 'Notification inbox' })
  expect(within(inbox).getByText('ShadowPin')).toBeInTheDocument()
  expect(screen.getByTestId('catch-up-notification-media-notification:event-rich')).toHaveAttribute(
    'src',
    'https://media.b-cdn.net/pin-preview.jpg'
  )
  fireEvent.click(screen.getByRole('button', { name: 'New comment on your Pin' }))
  await waitFor(() => expect(acknowledgeNotification).toHaveBeenCalledWith('event-rich'))
  expect(onOpenSource).toHaveBeenCalledWith(expect.objectContaining({
    notificationEventIds: ['event-rich'],
  }))
})

test('shows the canonical unread total and marks the complete backlog read', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue({
    ...inboxPage([notificationItem('event-visible')], 413),
    next: { id: 'event-visible', created_at: '2026-07-16T00:00:00Z' },
  })
  const ids = ['event-visible', ...Array.from({ length: 412 }, (_, i) => 'old-' + i)]
  snapshotReads.mockResolvedValue(ids)
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true)

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)

  expect(await screen.findByText('Showing 1 of 413 unread')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Mark all 413 notifications as read' }))

  await waitFor(() => expect(acknowledgeAllNotifications).toHaveBeenCalledTimes(1))
  expect(clearSystemTray).toHaveBeenCalledTimes(413)
  expect(clearSystemTray).toHaveBeenCalledWith({ eventId: 'event-visible' })
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('413 unread'))
  expect(await screen.findByText('413 notifications marked as read.')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Notification inbox' })).not.toBeInTheDocument()
  expect(screen.getByRole('tab', { name: /Inbox 0 unread/ })).toBeInTheDocument()
  confirm.mockRestore()
})

test('swipes a notification left to mark it read without opening its source', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([{
    id: 'notification:event-10',
    kind: 'shadow_pin_comment',
    occurredAt: '2026-07-17T12:00:00Z',
    actor: {
      id: 'actor-1',
      display_name: 'Mills',
      username: 'mills',
      avatar_url: 'https://example.com/mills-full.jpg',
      avatar_thumbnail_url: 'https://example.com/mills-thumb.jpg',
      color: '#d7aa46',
    },
    title: 'New comment on your Pin',
    preview: 'Mills left a comment.',
    unreadCount: 1,
    manuallyUnread: false,
    target: { kind: 'app_route', route: '/?view=shadowpin&item=pin-1' },
    activityEventIds: [],
    notificationEventIds: ['event-10'],
  }]))
  const onOpenSource = jest.fn()

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />)

  expect(await screen.findByRole('button', { name: "Open Mills's profile" })).toBeInTheDocument()
  expect(screen.getByTestId('catch-up-avatar')).toHaveAttribute(
    'data-src',
    'https://example.com/mills-thumb.jpg'
  )
  const swipeSurface = screen.getByTestId('notification-swipe-notification:event-10')
  swipeLeft(swipeSurface, 1, { x: 240, y: 120 }, { x: 150, y: 122 })

  await waitFor(() => expect(acknowledgeNotification).toHaveBeenCalledWith('event-10'))
  expect(onOpenSource).not.toHaveBeenCalled()
  await waitFor(() => {
    expect(screen.queryByRole('region', { name: 'Notification inbox' })).not.toBeInTheDocument()
  })
  expect(screen.getByText('New comment on your Pin marked as read.')).toBeInTheDocument()
})

test('keeps a swiped notification visible until the server confirms it as read', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('event-confirmation')]))
  let confirmRead: ((value: boolean) => void) | undefined
  acknowledgeNotification.mockReturnValue(new Promise<boolean>(resolve => {
    confirmRead = resolve
  }))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  const swipeSurface = await screen.findByTestId('notification-swipe-notification:event-confirmation')

  swipeLeft(swipeSurface)

  expect(queuePendingRead).toHaveBeenCalledWith('user-1', 'event-confirmation')
  expect(screen.getByTestId('notification-row-notification:event-confirmation')).toBeInTheDocument()
  expect(screen.getByText('Marking New comment on your Pin as read.')).toBeInTheDocument()

  await act(async () => {
    confirmRead?.(true)
    await Promise.resolve()
  })

  await waitFor(() => {
    expect(screen.queryByTestId('notification-row-notification:event-confirmation')).not.toBeInTheDocument()
  })
  expect(clearPendingRead).toHaveBeenCalledWith('user-1', 'event-confirmation')
})

test('restores a swiped notification when the server acknowledgement fails', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('event-failed')]))
  acknowledgeNotification.mockRejectedValue(new Error('Network unavailable'))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  const swipeSurface = await screen.findByTestId('notification-swipe-notification:event-failed')

  swipeLeft(swipeSurface)

  await waitFor(() => {
    expect(screen.getByTestId('notification-row-notification:event-failed')).toHaveAttribute(
      'data-dismiss-phase',
      'idle'
    )
  })
  expect(screen.getByRole('alert')).toHaveTextContent(/still unread.*retry/i)
  expect(queuePendingRead).toHaveBeenCalledWith('user-1', 'event-failed')
  expect(clearPendingRead).not.toHaveBeenCalled()
})

test('drops a stale retry entry when the notification is no longer unread', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([]))
  flushPendingReads.mockResolvedValue({ confirmed: [], failed: ['event-already-gone'] })
  findUnreadNotificationIds.mockResolvedValue([])

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)

  await waitFor(() => {
    expect(clearPendingRead).toHaveBeenCalledWith('user-1', 'event-already-gone')
  })
  expect(findUnreadNotificationIds).toHaveBeenCalledWith(['event-already-gone'])
  expect(screen.queryByText(/previously dismissed notification is still syncing/i)).not.toBeInTheDocument()
})

test('keeps a failed retry queued when it is unread outside the visible 30-card page', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([], 413))
  flushPendingReads.mockResolvedValue({ confirmed: [], failed: ['event-page-31'] })
  findUnreadNotificationIds.mockResolvedValue(['event-page-31'])

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)

  await waitFor(() => {
    expect(findUnreadNotificationIds).toHaveBeenCalledWith(['event-page-31'])
  })
  expect(clearPendingRead).not.toHaveBeenCalledWith('user-1', 'event-page-31')
})

test('locks vertical scrolling only after a left swipe is claimed', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('event-scroll-lock')]))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  const swipeSurface = await screen.findByTestId('notification-swipe-notification:event-scroll-lock')
  const scroller = screen.getByRole('region', { name: 'Catch-Up content' })

  const start17 = touchPoint(swipeSurface, 17, 240, 120)
  dispatchTouch(swipeSurface, 'touchstart', [start17])
  const ambiguousMove = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 17, 236, 127)]
  )

  expect(ambiguousMove.defaultPrevented).toBe(false)
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '0')
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'false')

  const claimedMove = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 17, 222, 134)]
  )
  expect(claimedMove.defaultPrevented).toBe(true)
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'true')
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '-18')

  const driftMove = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 17, 180, 173)]
  )
  expect(driftMove.defaultPrevented).toBe(true)
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'true')
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '-60')

  dispatchTouch(
    swipeSurface,
    'touchcancel',
    [],
    [touchPoint(swipeSurface, 17, 180, 173)]
  )
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'false')
  const releasedMove = new Event('touchmove', { bubbles: true, cancelable: true })
  scroller.dispatchEvent(releasedMove)
  expect(releasedMove.defaultPrevented).toBe(false)

  dispatchTouch(
    swipeSurface,
    'touchstart',
    [touchPoint(swipeSurface, 18, 240, 120)]
  )
  const verticalPending = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 18, 236, 130)]
  )
  expect(verticalPending.defaultPrevented).toBe(false)
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'false')
  const verticalRelease = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 18, 234, 144)]
  )
  expect(verticalRelease.defaultPrevented).toBe(false)
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'false')
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '0')

  const lateHorizontalMove = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 18, 160, 148)]
  )
  expect(lateHorizontalMove.defaultPrevented).toBe(false)
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'false')
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '0')
  dispatchTouch(
    swipeSurface,
    'touchend',
    [],
    [touchPoint(swipeSurface, 18, 160, 148)]
  )
})

test('uses native touch once and ignores compatibility touch pointer events', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('event-native-touch')]))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  const swipeSurface = await screen.findByTestId('notification-swipe-notification:event-native-touch')

  dispatchTouch(
    swipeSurface,
    'touchstart',
    [touchPoint(swipeSurface, 31, 240, 120)]
  )
  fireEvent.pointerDown(swipeSurface, {
    pointerId: 31,
    pointerType: 'touch',
    clientX: 240,
    clientY: 120,
  })
  fireEvent.pointerMove(swipeSurface, {
    pointerId: 31,
    pointerType: 'touch',
    clientX: 140,
    clientY: 122,
  })
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '0')

  const nativeMove = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 31, 140, 122)]
  )
  expect(nativeMove.defaultPrevented).toBe(true)
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '-100')

  fireEvent.pointerUp(swipeSurface, {
    pointerId: 31,
    pointerType: 'touch',
    clientX: 140,
    clientY: 122,
  })
  dispatchTouch(
    swipeSurface,
    'touchend',
    [],
    [touchPoint(swipeSurface, 31, 140, 122)]
  )

  await waitFor(() => expect(acknowledgeNotification).toHaveBeenCalledTimes(1))
  expect(acknowledgeNotification).toHaveBeenCalledWith('event-native-touch')
})

test('WebKit can lose implicit pointer capture before touchend without cancelling the swipe', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  const neighbor = notificationItem('neighbor', { title: 'Keep this notification' })
  fetchInbox.mockResolvedValueOnce(inboxPage([notificationItem('swiped'), neighbor]))
    .mockResolvedValue(inboxPage([neighbor]))
  const onOpenSource = jest.fn()
  const inbox = <CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />
  const mounted = render(inbox)
  const face = await screen.findByTestId('notification-swipe-notification:swiped')
  const source = within(face).getByText('New comment on your Pin')
  const touch = (x: number) => touchPoint(source, 0, x, 120)
  dispatchTouch(source, 'touchstart', [touch(280)])
  dispatchTouch(source, 'touchmove', [touch(110)])
  // WebKit reuses identifier zero for these two independent event streams.
  const lost = new Event('lostpointercapture', { bubbles: true })
  Object.assign(lost, { pointerId: 0, pointerType: 'touch' })
  fireEvent(source, lost)
  expect(face.parentElement).toHaveAttribute('data-dismiss-phase', 'dragging')
  expect(acknowledgeNotification).not.toHaveBeenCalled()
  dispatchTouch(source, 'touchend', [], [touch(105)])
  dispatchTouch(source, 'touchend', [], [touch(105)])
  fireEvent.click(source, { detail: 1 })
  await waitFor(() => expect(face).not.toBeInTheDocument())
  expect(acknowledgeNotification).toHaveBeenCalledWith('swiped')
  expect(onOpenSource).not.toHaveBeenCalled()
  expect(screen.getByText('Keep this notification')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Catch-Up' }))
  await waitFor(() => expect(fetchInbox).toHaveBeenCalledTimes(2))
  mounted.unmount()
  render(inbox)
  await screen.findByText('Keep this notification')
  expect(screen.queryByTestId('notification-swipe-notification:swiped')).toBeNull()
  expect(acknowledgeNotification).toHaveBeenCalledTimes(1)
  expect(acknowledgeAllNotifications).not.toHaveBeenCalled()
})

test('a horizontal touch survives a non-cancelable move and viewport height changes', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('horizontal')]))
  render(view())
  const face = await screen.findByTestId('notification-swipe-notification:horizontal')
  const touch = (x: number) => touchPoint(face, 1, x, 100)
  dispatchTouch(face, 'touchstart', [touch(255)])
  const move = new Event('touchmove', { bubbles: true, cancelable: false })
  Object.assign(move, { touches: [touch(195)] })
  fireEvent(face, move)
  expect(face).toHaveAttribute('data-swipe-offset', '-60')
  fireEvent(window, new Event('resize'))
  dispatchTouch(face, 'touchmove', [touch(100)])
  expect(face.parentElement).toHaveAttribute('data-armed', 'true')
  dispatchTouch(face, 'touchend', [], [touch(100)])
  await waitFor(() => expect(acknowledgeNotification).toHaveBeenCalledWith('horizontal'))
})

test('a fast short swipe below the visible threshold never dismisses or opens a card', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('short')]))
  const onOpenSource = jest.fn()
  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />)
  const face = await screen.findByTestId('notification-swipe-notification:short')
  const touch = (x: number) => touchPoint(face, 1, x, 120)
  dispatchTouch(face, 'touchstart', [touch(260)])
  dispatchTouch(face, 'touchmove', [touch(240)])
  dispatchTouch(face, 'touchmove', [touch(201)])
  expect(face.parentElement).toHaveAttribute('data-armed', 'false')
  dispatchTouch(face, 'touchend', [], [touch(201)])
  fireEvent.click(within(face).getByText('New comment on your Pin'), { detail: 1 })
  expect(face).toHaveAttribute('data-swipe-offset', '0')
  expect(onOpenSource).not.toHaveBeenCalled()
  expect(acknowledgeNotification).not.toHaveBeenCalled()
})

test('abandons a claimed swipe for multi-touch without blocking pinch zoom', async () => {
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('event-multitouch')]))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  const swipeSurface = await screen.findByTestId('notification-swipe-notification:event-multitouch')
  const scroller = screen.getByRole('region', { name: 'Catch-Up content' })

  const firstTouch = touchPoint(swipeSurface, 41, 240, 120)
  dispatchTouch(swipeSurface, 'touchstart', [firstTouch])
  const claimedMove = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 41, 200, 122)]
  )
  expect(claimedMove.defaultPrevented).toBe(true)
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'true')

  const secondTouch = touchPoint(swipeSurface, 42, 280, 160)
  const secondStart = dispatchTouch(
    swipeSurface,
    'touchstart',
    [touchPoint(swipeSurface, 41, 200, 122), secondTouch],
    [secondTouch]
  )
  expect(secondStart.defaultPrevented).toBe(false)
  expect(scroller).toHaveAttribute('data-horizontal-swipe-locked', 'false')
  expect(swipeSurface).toHaveAttribute('data-swipe-offset', '0')

  const pinchMove = dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 41, 190, 112), touchPoint(swipeSurface, 42, 292, 172)]
  )
  expect(pinchMove.defaultPrevented).toBe(false)
  expect(acknowledgeNotification).not.toHaveBeenCalled()
})

test('rasterizes the whole notification into a pixel-sourced sand effect for full motion preference', async () => {
  mockMotionPreference = 'full'
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('event-shatter')]))
  let confirmRead: ((value: boolean) => void) | undefined
  acknowledgeNotification.mockReturnValue(new Promise<boolean>(resolve => {
    confirmRead = resolve
  }))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  const swipeSurface = await screen.findByTestId('notification-swipe-notification:event-shatter')

  swipeLeft(swipeSurface)

  expect(screen.queryByTestId('notification-disintegration-notification:event-shatter')).toBeNull()
  expect(screen.getByTestId('notification-row-notification:event-shatter')).toHaveAttribute(
    'data-dismiss-phase',
    'saving'
  )
  await act(async () => {
    confirmRead?.(true)
    await Promise.resolve()
  })

  const effect = await screen.findByTestId('notification-disintegration-notification:event-shatter')
  expect(swipeSurface).toHaveAttribute('data-card-disintegration', 'active')
  expect(captureSandSnapshot).toHaveBeenCalledTimes(1)
  expect(effect).toHaveAttribute('data-notification-sand-effect', 'active')
  const canvas = effect.querySelector('[data-notification-sand-canvas]')
  expect(canvas).toHaveAttribute('data-sand-source', 'captured-card-pixels')
  expect(Number(canvas?.getAttribute('data-sand-particle-count'))).toBeGreaterThan(1_000)
})

test('tracks to the full card edge and reverses smoothly with the finger', async () => {
  mockMotionPreference = 'full'
  const emptySnapshot = snapshot()
  emptySnapshot.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValue(emptySnapshot)
  fetchInbox.mockResolvedValue(inboxPage([{
    id: 'notification:event-wide-swipe',
    kind: 'shadow_pin_post',
    occurredAt: '2026-07-17T12:00:00Z',
    actor: null,
    title: 'A new Pin',
    preview: 'Open the new Pin.',
    unreadCount: 1,
    manuallyUnread: false,
    target: { kind: 'app_route', route: '/?view=pins&pin=pin-1' },
    activityEventIds: [],
    notificationEventIds: ['event-wide-swipe'],
  }]))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  const swipeSurface = await screen.findByTestId('notification-swipe-notification:event-wide-swipe')
  dispatchTouch(
    swipeSurface,
    'touchstart',
    [touchPoint(swipeSurface, 4, 300, 120)]
  )
  dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 4, 250, 121)]
  )
  expect(Number(swipeSurface.getAttribute('data-swipe-offset'))).toBeLessThanOrEqual(-50)
  dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 4, 130, 122)]
  )
  expect(Number(swipeSurface.getAttribute('data-swipe-offset'))).toBeLessThanOrEqual(-170)
  dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 4, 4, 123)]
  )
  const nearFullOffset = Number(swipeSurface.getAttribute('data-swipe-offset'))
  expect(nearFullOffset).toBeLessThanOrEqual(-330)
  dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 4, 180, 122)]
  )
  const reversedOffset = Number(swipeSurface.getAttribute('data-swipe-offset'))
  expect(reversedOffset).toBeGreaterThan(nearFullOffset + 150)
  dispatchTouch(
    swipeSurface,
    'touchmove',
    [touchPoint(swipeSurface, 4, 4, 123)]
  )
  expect(Number(swipeSurface.getAttribute('data-swipe-offset'))).toBeLessThanOrEqual(-330)
  expect(screen.getByTestId('notification-row-notification:event-wide-swipe')).toHaveAttribute(
    'data-dismiss-phase',
    'dragging'
  )
})

test('loads source-linked sections and acknowledges only the opened Activity event', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  const onOpenSource = jest.fn()
  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />)

  expect(await screen.findByRole('heading', { name: 'Needs you' })).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByText(/last 7 days.*updated/i)).toBeVisible()
  expect(screen.getByText(/opens its original source.*without AI/i)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Catch Up')
  expect(screen.getByTestId('catch-up-compact-header')).toHaveClass('border-b')
  expect(screen.getByTestId('catch-up-compact-header')).not.toHaveClass('rounded-[1.75rem]')
  fireEvent.click(screen.getByRole('button', { name: /You were mentioned/i }))

  expect(onOpenSource).toHaveBeenCalledWith(expect.objectContaining({
    target: { kind: 'chat_message', message_id: 'message-1' },
  }))
  await waitFor(() => expect(acknowledge).toHaveBeenCalledWith(['event-1']))
  expect(await screen.findByRole('heading', { name: 'You are caught up' })).toBeInTheDocument()
})

function reactionSummary() {
  const next = snapshot()
  const section = next.sections.needs_you
  section.items = [section.items[0], {
    ...section.items[0], id: 'activity:reaction-1', kind: 'reaction', title: 'New reaction',
    activityEventIds: ['reaction-1'],
    target: { kind: 'dm_message', conversation_id: 'room-1', message_id: 'dm-1' },
  }]
  section.shownCount = section.totalCount = 2
  return next
}

test('swiping a Summary reaction acknowledges only that source, runs the same exit and never navigates', async () => {
  mockMotionPreference = 'full'
  const result = deferred<number>()
  acknowledge.mockReturnValueOnce(result.promise)
  fetchSnapshot.mockResolvedValueOnce(reactionSummary()).mockResolvedValue(snapshot())
  const open = jest.fn()
  render(view(open))
  const row = await screen.findByTestId('notification-row-activity:reaction-1')
  expect(within(row).getByText('Mills', { selector: '.cu-author' })).toBeInTheDocument()
  const source = within(row).getByRole('button', { name: 'New reaction' })
  swipeLeft(source)
  expect(acknowledge).toHaveBeenCalledWith(['reaction-1'])
  expect(acknowledgeNotification).not.toHaveBeenCalled()
  expect(row).toHaveAttribute('data-dismiss-phase', 'saving')
  expect(open).not.toHaveBeenCalled()
  await act(async () => result.resolve(1))
  expect(await screen.findByTestId('notification-disintegration-activity:reaction-1')).toBeInTheDocument()
  fireEvent(window, new Event(APP_BADGE_REFRESH_EVENT))
  await waitFor(() => expect(screen.queryByText('New reaction')).toBeNull(), { timeout: 2000 })
  expect(screen.getByText('You were mentioned')).toBeVisible()
  expect(open).not.toHaveBeenCalled()
  expect(requestAppBadgeRefresh).toHaveBeenCalled()
})

test('summary reaction swipe failure restores the row and tapping it still opens the exact DM', async () => {
  acknowledge.mockRejectedValueOnce(new Error('offline'))
  fetchSnapshot.mockResolvedValue(reactionSummary())
  const open = jest.fn()
  render(view(open))
  const row = await screen.findByTestId('notification-row-activity:reaction-1')
  const source = within(row).getByRole('button', { name: 'New reaction' })
  swipeLeft(source)
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save that read')
  await waitFor(() => expect(row).toHaveAttribute('data-dismiss-phase', 'idle'))
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(source)
  expect(open).toHaveBeenCalledWith(expect.objectContaining({
    target: { kind: 'dm_message', conversation_id: 'room-1', message_id: 'dm-1' },
  }))
  await waitFor(() => expect(screen.queryByText('New reaction')).toBeNull())
  expect(acknowledge).toHaveBeenCalledTimes(2)
})

test('two simultaneous Summary swipes cannot resurrect the first item on out-of-order completion', async () => {
  const first = deferred<number>()
  const second = deferred<number>()
  acknowledge.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const after = snapshot()
  after.sections.needs_you = section('needs_you', 'Needs you')
  fetchSnapshot.mockResolvedValueOnce(reactionSummary()).mockResolvedValue(after)
  render(view())
  swipeLeft(await screen.findByText('You were mentioned'))
  swipeLeft(screen.getByText('New reaction'))
  await act(async () => second.resolve(1))
  expect(screen.queryByText('New reaction')).toBeNull()
  await act(async () => first.resolve(1))
  expect(screen.queryByText('You were mentioned')).toBeNull()
  expect(await screen.findByText('You are caught up')).toBeVisible()
})

test('renders the actor PFP and opens the canonical profile without opening the source', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchProfile.mockResolvedValue({
    id: 'actor-1',
    display_name: 'Mills',
    username: 'mills',
  } as never)
  const onOpenSource = jest.fn()

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />)

  const profileButton = await screen.findByRole('button', { name: "Open Mills's profile" })
  expect(screen.getByTestId('catch-up-avatar')).toHaveAttribute('data-src', 'https://example.com/mills-thumb.jpg')

  fireEvent.click(profileButton)

  expect(fetchProfile).toHaveBeenCalledWith('actor-1')
  expect(await screen.findByTestId('public-profile-dialog')).toHaveTextContent('Mills')
  expect(onOpenSource).not.toHaveBeenCalled()
  expect(acknowledge).not.toHaveBeenCalled()
})

test('does not claim the member is caught up when unread sources predate the window', async () => {
  const olderSnapshot = snapshot()
  olderSnapshot.sections.needs_you = {
    ...section('needs_you', 'Needs you'),
    olderUnreadExists: true,
  }
  fetchSnapshot.mockResolvedValue(olderSnapshot)

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)

  expect(await screen.findByRole('heading', { name: 'Older unread sources are waiting' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'You are caught up' })).not.toBeInTheDocument()
})

test('retains a valid cached snapshot when a refresh fails', async () => {
  writeCatchUpCache('user-1', snapshot(), { fetchedAt: Date.now() })
  fetchSnapshot.mockRejectedValue(new Error('Network unavailable'))

  render(<CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={jest.fn()} />)
  expect(await screen.findByRole('heading', { name: 'Needs you' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Refresh Catch-Up' }))
  expect(await screen.findByText('Refresh failed. Showing your last summary.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /You were mentioned/i })).toBeInTheDocument()
})

const view = (onOpenSource = jest.fn()) => <CatchUpView currentView="catchup" onViewChange={jest.fn()} onOpenSource={onOpenSource} />

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

test('invalidates a warm account snapshot when a block occurs on a different route', async () => {
  const old = snapshot()
  old.sections.direct_messages = {
    ...section('direct_messages', 'Direct messages'),
    items: [notificationItem('dm-old', { title: 'Blocked sender', preview: 'Former DM preview' })],
    totalCount: 1, shownCount: 1,
  }
  fetchSnapshot.mockResolvedValueOnce(old).mockResolvedValue(snapshot())
  const first = render(view())
  expect(await screen.findByText('Former DM preview')).toBeVisible()
  first.unmount()
  window.dispatchEvent(new Event('shadowchat:personal-blocks-changed'))
  render(view())
  expect(screen.queryByText('Former DM preview')).toBeNull()
  await screen.findByRole('heading', { name: 'Needs you' })
  expect(fetchSnapshot).toHaveBeenCalledTimes(2)
  expect(screen.queryByText('Former DM preview')).toBeNull()
})

test('reconnect during a swipe replays the pending read after cancellation and refreshes the badge', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValueOnce(inboxPage([notificationItem('retry')]))
  acknowledgeNotification.mockRejectedValueOnce(new Error('offline'))
  flushPendingReads.mockResolvedValueOnce({ confirmed: [], failed: [] }).mockResolvedValueOnce({ confirmed: ['retry'], failed: [] })
  render(view())
  const face = await screen.findByTestId('notification-swipe-notification:retry')
  fireEvent.click(screen.getByRole('button', { name: /Mark New comment/ }))
  await screen.findByText(/Still unread/)
  dispatchTouch(face, 'touchstart', [touchPoint(face, 1, 234, 110)])
  dispatchTouch(face, 'touchmove', [touchPoint(face, 1, 196, 110)])
  fireEvent(window, new Event('online'))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)) })
  expect(flushPendingReads).toHaveBeenCalledTimes(1)
  dispatchTouch(face, 'touchcancel', [])
  await waitFor(() => expect(flushPendingReads).toHaveBeenCalledTimes(2))
  expect(requestAppBadgeRefresh).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(/Still unread/)).toBeNull()
  expect(screen.getByRole('tab', { name: 'Inbox 0 unread' })).toBeInTheDocument()
})

test('a late bulk read cannot clear another account’s tray, badge or inbox', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValueOnce(inboxPage([notificationItem('old')], 300))
    .mockResolvedValueOnce(inboxPage([notificationItem('new', { title: 'Other account' })]))
  const all = deferred<string[]>()
  acknowledgeAllNotifications.mockReturnValueOnce(all.promise)
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true)
  const { rerender } = render(view())
  fireEvent.click(await screen.findByRole('button', { name: /Mark all 300/ }))
  await waitFor(() => expect(acknowledgeAllNotifications).toHaveBeenCalledTimes(1))
  mockUser = 'user-2'
  rerender(view())
  await screen.findByText('Other account')
  await act(async () => { all.resolve([]) })
  expect(clearSystemTray).not.toHaveBeenCalled()
  expect(requestAppBadgeRefresh).not.toHaveBeenCalled()
  expect(screen.getByText('Other account')).toBeVisible()
  confirm.mockRestore()
})

test('opens immediately and an old account’s in-flight read cannot navigate again or change a new account', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValueOnce(inboxPage([notificationItem('old')]))
    .mockResolvedValueOnce(inboxPage([notificationItem('new', { title: 'Newer' })]))
  const pending = deferred<boolean>()
  acknowledgeNotification.mockReturnValueOnce(pending.promise)
  const navigate = jest.fn()
  const { rerender } = render(view(navigate))
  fireEvent.click(await screen.findByText('New comment on your Pin'))
  expect(navigate).toHaveBeenCalledTimes(1)
  mockUser = 'user-2'
  rerender(view(navigate))
  await screen.findByText('Newer')
  await act(async () => { pending.resolve(true) })
  expect(navigate).toHaveBeenCalledTimes(1)
  expect(requestAppBadgeRefresh).not.toHaveBeenCalled()
  expect(screen.getByText('Newer')).toBeVisible()
})

test('a remount stays usable but waits for an unfinished write before replaying the ledger', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValueOnce(inboxPage([notificationItem('leaving')]))
  const ack = deferred<boolean>()
  acknowledgeNotification.mockReturnValueOnce(ack.promise)
  const first = render(view())
  fireEvent.click(await screen.findByRole('button', { name: /Mark New comment/ }))
  first.unmount()
  render(view())
  expect(flushPendingReads).toHaveBeenCalledTimes(1)
  await act(async () => { ack.resolve(true) })
  await screen.findByRole('tab', { name: 'Inbox 0 unread' })
  expect(acknowledgeNotification).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(flushPendingReads).toHaveBeenCalledTimes(2))
  expect(clearPendingRead).toHaveBeenCalledWith('user-1', 'leaving')
})

test('keeps the inbox usable when the summary fails, including filtering, keyboard read and focus transfer', async () => {
  fetchSnapshot.mockRejectedValue(new Error('summary unavailable'))
  const first = notificationItem('first')
  const second = notificationItem('second', { title: 'Another comment' })
  fetchInbox.mockResolvedValue(inboxPage([first, notificationItem('third', { kind: 'dm_message', title: 'DM' }), second], 1010))
  const navigate = jest.fn()
  render(view(navigate))
  fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'shadow_pin' } })
  expect(screen.queryByText('DM')).toBeNull()
  expect(screen.queryByRole('button', { name: /Mark all/ })).toBeNull()
  expect(screen.getByText(/2 matches shown/)).toBeInTheDocument()
  const source = screen.getByRole('button', { name: first.title })
  source.focus()
  fireEvent.keyDown(source, { key: 'Delete' })
  await waitFor(() => expect(screen.getByRole('button', { name: second.title })).toHaveFocus())
  expect(acknowledgeNotification).toHaveBeenCalledWith('first')
  expect(navigate).not.toHaveBeenCalled()
  expect(screen.getByRole('tab', { name: 'Inbox 1,009 unread' })).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('tab', { name: /Inbox/ }), { key: 'ArrowRight' })
  expect(screen.getByRole('tab', { name: 'Summary' })).toHaveFocus()
  expect(await screen.findByRole('alert')).toHaveTextContent(/summary/)
})

test('rejects stale inbox results from before a read and coalesces realtime hints', async () => {
  const original = inboxPage([notificationItem('old')])
  const stale = deferred<typeof original>()
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValueOnce(original).mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(inboxPage([notificationItem('new', { title: 'Fresh event' })]))
  render(view())
  await screen.findByText('New comment on your Pin')
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Catch-Up' }))
  await waitFor(() => expect(fetchInbox).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole('button', { name: /Mark New comment/ }))
  await screen.findByRole('tab', { name: 'Inbox 0 unread' })
  await act(async () => { stale.resolve(original) })
  expect(screen.queryByText('New comment on your Pin')).toBeNull()
  fireEvent(window, new Event(APP_BADGE_REFRESH_EVENT))
  fireEvent(window, new Event(APP_BADGE_REFRESH_EVENT))
  await screen.findByText('Fresh event')
  expect(fetchInbox).toHaveBeenCalledTimes(3)
})

test('protects both screen edges, short drags and Escape and never captures pixels on reduced motion', async () => {
  mockMotionPreference = 'reduced'
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('safe')]))
  render(view())
  const face = await screen.findByTestId('notification-swipe-notification:safe')
  swipeLeft(face, 2, { x: 15, y: 110 }, { x: -92, y: 110 })
  swipeLeft(face, 3, { x: window.innerWidth - 4, y: 110 }, { x: 120, y: 119 })
  swipeLeft(face, 4, { x: 190, y: 100 }, { x: 145, y: 100 })
  dispatchTouch(face, 'touchstart', [touchPoint(face, 1, 235, 100)])
  dispatchTouch(face, 'touchmove', [touchPoint(face, 1, 110, 110)])
  fireEvent.keyDown(document, { key: 'Escape' })
  dispatchTouch(face, 'touchend', [], [touchPoint(face, 1, 110, 110)])
  expect(acknowledgeNotification).not.toHaveBeenCalled()
  expect(face).toHaveAttribute('data-swipe-offset', '0')
  swipeLeft(face)
  await waitFor(() => expect(acknowledgeNotification).toHaveBeenCalledWith('safe'))
  expect(captureSandSnapshot).not.toHaveBeenCalled()
})

test('uses the release coordinate when the final move was coalesced', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('coalesced')]))
  render(view())
  const face = await screen.findByTestId('notification-swipe-notification:coalesced')
  const touch = (x: number) => touchPoint(face, 1, x, 120)
  dispatchTouch(face, 'touchstart', [touch(275)])
  dispatchTouch(face, 'touchmove', [touch(221)])
  dispatchTouch(face, 'touchmove', [touch(125)])
  dispatchTouch(face, 'touchend', [], [touch(268)])
  expect(face).toHaveAttribute('data-swipe-offset', '0')
  expect(acknowledgeNotification).not.toHaveBeenCalled()
})

test.each(['dm_message', 'chat_message'] as const)('revalidates on Back from a %s without marking Activity read', async kind => {
  const old = snapshot()
  const item = old.sections.needs_you.items[0]
  item.target = kind === 'dm_message' ? { kind, conversation_id: 'dm', message_id: 'msg' } : { kind, message_id: 'msg' }
  item.activityEventIds = []
  fetchSnapshot.mockResolvedValueOnce(old).mockResolvedValueOnce(snapshot())
  const first = render(view())
  fireEvent.click(await screen.findByText(item.title))
  first.unmount()
  render(view())
  await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledTimes(2))
  expect(acknowledge).not.toHaveBeenCalled()
})

test('does not open or acknowledge an unparseable legacy route', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('bad', { target: { kind: 'app_route', route: '//[' } })]))
  const navigate = jest.fn()
  render(view(navigate))
  const source = await screen.findByRole('button', { name: 'New comment on your Pin' })
  expect(source).toBeDisabled()
  fireEvent.click(source)
  expect(navigate).not.toHaveBeenCalled()
  expect(acknowledgeNotification).not.toHaveBeenCalled()
})

test('filters every supported event kind without merging events or treating the loaded page as the total', async () => {
  const groups = {
    dm: ['dm_message'],
    general_chat: ['group_message'],
    mentions_replies: ['mention', 'reply'],
    reactions_hype: ['reaction', 'hype_event'],
    shadow_pin: ['shadow_pin_post', 'shadow_pin_comment', 'shadow_pin_reply'],
    connections: ['connection_request', 'connection_accepted'],
    presence: ['presence_active'],
    shado_live: ['shado_live_room_started', 'shado_live_room_ended', 'shado_live_speaker_promoted', 'shado_live_speaker_demoted', 'shado_live_participant_muted', 'shado_live_participant_removed'],
    shadow_checkers: ['shadow_checkers_turn', 'shadow_checkers_invite'],
    shadow_war: ['shadow_war_turn'],
    weather: ['weather_alert'],
    security: ['security_alert'],
    system: ['future_type'],
  }
  fetchSnapshot.mockResolvedValue(snapshot())
  const items = Object.values(groups).flat().map(kind => notificationItem(kind, { kind, title: kind }))
  fetchInbox.mockResolvedValue(inboxPage(items, 413))
  render(view())
  const filter = await screen.findByRole('combobox')
  for (const [category, kinds] of Object.entries(groups)) {
    fireEvent.change(filter, { target: { value: category } })
    expect(screen.getAllByRole('article')).toHaveLength(kinds.length)
    for (const kind of kinds) expect(screen.getByRole('button', { name: kind })).toBeVisible()
    expect(screen.getByRole('tab', { name: 'Inbox 413 unread' })).toBeInTheDocument()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }))
  expect(screen.getAllByRole('article')).toHaveLength(items.length)
  expect(acknowledgeNotification).not.toHaveBeenCalled()
})

test('offers a direct destination for older Chat items without acknowledging them', async () => {
  const older = snapshot()
  older.sections.general_chat.olderUnreadExists = true
  fetchSnapshot.mockResolvedValue(older)
  const go = jest.fn()
  render(<CatchUpView currentView="catchup" onViewChange={go} onOpenSource={jest.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Open General Chat' }))
  expect(go).toHaveBeenCalledWith('chat')
  expect(acknowledge).not.toHaveBeenCalled()
})

test.each(['no canvas', 'full swipe'])('a %s keeps a visible themed exit even without captured pixels', async scenario => {
  mockMotionPreference = 'full'
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValue(inboxPage([notificationItem(scenario)]))
  captureSandSnapshot.mockResolvedValue(null)
  render(view())
  const face = await screen.findByTestId('notification-swipe-notification:' + scenario)
  Object.defineProperty(face, 'offsetWidth', { value: 344 })
  swipeLeft(face, 1, { x: 300, y: 120 }, { x: scenario === 'full swipe' ? 3 : 150, y: 125 })
  const row = screen.getByTestId('notification-row-notification:' + scenario)
  await waitFor(() => expect(row).toHaveAttribute('data-dismiss-phase', 'dismissing'))
  expect(row.querySelector('[data-notification-sand-trail]')).toBeInTheDocument()
  expect(captureSandSnapshot).toHaveBeenCalledTimes(scenario === 'full swipe' ? 0 : 1)
  expect(acknowledgeNotification).toHaveBeenCalledTimes(1)
})

test('the snapshot excludes events arriving during confirmation or before the reply and only retries failures', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  const old = notificationItem('old')
  const retry = notificationItem('failed', { title: 'Still unread' })
  const a = notificationItem('during', { title: 'During confirmation' })
  const b = notificationItem('later', { title: 'Before response' })
  fetchInbox.mockResolvedValueOnce(inboxPage([old, retry])).mockResolvedValue(inboxPage([a, b, retry]))
  snapshotReads.mockResolvedValue(['old', 'failed'])
  const confirm = jest.spyOn(window, 'confirm').mockImplementation(() => {
    fireEvent(window, new Event(APP_BADGE_REFRESH_EVENT))
    return true
  })
  acknowledgeAllNotifications.mockImplementationOnce(async (ids, onProgress) => {
    onProgress([ids[0]], 1)
    fireEvent(window, new Event(APP_BADGE_REFRESH_EVENT))
    return ['failed']
  })
  render(view())
  fireEvent.click(await screen.findByRole('button', { name: /Mark all 2/ }))
  await screen.findByText('Before response')
  expect(screen.getByText('During confirmation')).toBeVisible()
  expect(await screen.findByRole('alert')).toHaveTextContent('remaining 1')
  expect(clearSystemTray.mock.calls).toEqual([[{ eventId: 'old' }]])
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(acknowledgeAllNotifications).toHaveBeenCalledTimes(2))
  expect(acknowledgeAllNotifications.mock.calls.map(([ids]) => ids)).toEqual([['old', 'failed'], ['failed']])
  expect(clearSystemTray.mock.calls).toEqual([[{ eventId: 'old' }], [{ eventId: 'failed' }]])
  expect(snapshotReads).toHaveBeenCalledTimes(1)
  expect(confirm).toHaveBeenCalledTimes(1)
  confirm.mockRestore()
})

test('opens a slow source once, leaves other alerts usable and retains the unread row when the write fails', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('slow'), notificationItem('other', { title: 'Other' })]))
  const write = deferred<boolean>()
  acknowledgeNotification.mockReturnValueOnce(write.promise)
  const navigate = jest.fn()
  render(view(navigate))
  const button = await screen.findByText('New comment on your Pin')
  fireEvent.click(button)
  fireEvent.click(button)
  expect(navigate).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Other' })).toBeEnabled()
  expect(queuePendingRead).toHaveBeenCalledWith('user-1', 'slow')
  expect(clearSystemTray).not.toHaveBeenCalled()
  await act(async () => write.resolve(false))
  expect(await screen.findByRole('alert')).toHaveTextContent('Still unread')
  expect(button).toBeVisible()
  expect(navigate).toHaveBeenCalledTimes(1)
  expect(clearSystemTray).not.toHaveBeenCalled()
})

test('a paged inbox can find an older DM without reading or loading neighboring events first', async () => {
  fetchSnapshot.mockResolvedValue(snapshot())
  const first = {
    ...inboxPage([notificationItem('recent')], 413),
    next: { id: 'recent', created_at: '2026-07-16T00:00:00Z' },
  }
  const dm = notificationItem('dm', { title: 'Oldest DM', kind: 'dm_message' })
  fetchInbox.mockResolvedValueOnce(first).mockResolvedValueOnce({ ...inboxPage([dm], 413), filter: 'dm' })
    .mockResolvedValueOnce(first).mockResolvedValueOnce({ ...inboxPage([...first.items, dm], 413), pages: 2 })
  render(view())
  const combo = await screen.findByRole('combobox')
  fireEvent.change(combo, { target: { value: 'dm' } })
  await screen.findByText('Oldest DM')
  expect(fetchInbox).toHaveBeenCalledWith('user-1', 'dm', 1, undefined)
  expect(screen.queryByText('New comment on your Pin')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Load earlier' }))
  await screen.findByText('Oldest DM')
  expect(fetchInbox).toHaveBeenCalledWith('user-1', '', 1, first)
  expect(screen.getAllByRole('article')).toHaveLength(2)
  expect(acknowledgeNotification).not.toHaveBeenCalled()
})

test('summary revalidates on selection after TTL and refreshes once on a realtime burst', async () => {
  const old = snapshot()
  const newer = snapshot()
  newer.sections.needs_you.items[0].title = 'New activity'
  const current = snapshot()
  current.sections.needs_you.items[0].title = 'Another member replied'
  writeCatchUpCache('user-1', old, { fetchedAt: Date.now() })
  fetchSnapshot.mockResolvedValueOnce(newer).mockResolvedValueOnce(current)
  fetchInbox.mockResolvedValue(inboxPage([notificationItem('unread')]))
  render(view())
  await screen.findByText('New comment on your Pin')
  expect(fetchSnapshot).not.toHaveBeenCalled()
  writeCatchUpCache('user-1', old, { fetchedAt: Date.now() - 31_000 })
  fireEvent.click(screen.getByRole('tab', { name: 'Summary' }))
  await screen.findByText('New activity')
  fireEvent(window, new Event(APP_BADGE_REFRESH_EVENT))
  fireEvent(window, new Event(APP_BADGE_REFRESH_EVENT))
  await screen.findByText('Another member replied')
  expect(fetchSnapshot).toHaveBeenCalledTimes(2)
})
