import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NotificationCoordinatorProvider } from '../src/features/notifications/NotificationCoordinator'
import { NotificationCoordinatorProvider as StreamlinedNotificationCoordinatorProvider } from '../apps/streamlined/src-overrides/features/notifications/NotificationCoordinator'
import {
  claimNotificationEvent,
  confirmForegroundNotificationDisplay,
  clearNotificationEventFromSystemTray,
  fetchForegroundNotificationEvents,
  fetchNotificationCoordinatorPreferences,
  markNotificationEventRead,
} from '../src/features/notifications/notificationApi'
import { useAuth } from '../src/hooks/useAuth'
import { useIsDesktop } from '../src/hooks/useIsDesktop'
import { getRealtimeClient, getWorkingClient } from '../src/lib/supabase'
import {
  refreshAppBadgeState,
  requestAppBadgeRefresh,
} from '../src/lib/appBadge'

const mockPlayCue = jest.fn()

jest.mock('../src/hooks/useAuth', () => ({ useAuth: jest.fn() }))
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => jest.requireMock('../src/hooks/useAuth'))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => jest.requireMock('../src/lib/supabase'))
jest.mock('../apps/streamlined/src-overrides/lib/notificationInstallation', () => jest.requireMock('../src/lib/notificationInstallation'))
jest.mock('../src/hooks/useIsDesktop', () => ({ useIsDesktop: jest.fn() }))
jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => ({ playNotificationCue: mockPlayCue }),
}))
jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({
    effectivePreferences: { motion: 'full' },
  }),
}))
jest.mock('../src/lib/notificationInstallation', () => ({
  resetWebNotificationInstallationForUser: jest.fn(),
  updateWebNotificationInstallationForeground: jest.fn().mockResolvedValue(true),
}))
jest.mock('../src/lib/supabase', () => ({
  getRealtimeClient: jest.fn(),
  getWorkingClient: jest.fn(),
}))
jest.mock('../src/lib/appBadge', () => ({
  APP_BADGE_REFRESH_EVENT: 'shadowchat:app-badge-refresh',
  resetAppBadgeStateForUser: jest.fn(),
  refreshAppBadgeState: jest.fn().mockResolvedValue({
    total: 0,
    dm: 0,
    group: 0,
    interactions: 0,
    connections: 0,
    shadow_pin: 0,
    games: 0,
  }),
  requestAppBadgeRefresh: jest.fn(),
}))
jest.mock('../src/features/notifications/notificationApi', () => ({
  claimNotificationEvent: jest.fn(),
  confirmForegroundNotificationDisplay: jest.fn().mockResolvedValue(undefined),
  clearNotificationEventFromSystemTray: jest.fn(),
  fetchForegroundNotificationEvents: jest.fn(),
  fetchNotificationCoordinatorPreferences: jest.fn(),
  markNotificationEventRead: jest.fn(),
}))

describe('NotificationCoordinatorProvider', () => {
  let insertHandler: ((payload: { new: unknown }) => void) | undefined
  let updateHandler: ((payload: { new: unknown }) => void) | undefined
  let channel: { on: jest.Mock; subscribe: jest.Mock }
  let client: { channel: jest.Mock; removeChannel: jest.Mock }

  beforeEach(() => {
    jest.clearAllMocks()
    insertHandler = undefined
    updateHandler = undefined
    channel = {
      on: jest.fn((_kind, filter, handler) => {
        if (filter?.event === 'INSERT') insertHandler = handler
        if (filter?.event === 'UPDATE') updateHandler = handler
        return channel
      }),
      subscribe: jest.fn((statusHandler?: (status: string) => void) => {
        statusHandler?.('SUBSCRIBED')
        return channel
      }),
    }
    client = {
      channel: jest.fn(() => channel),
      removeChannel: jest.fn().mockResolvedValue(undefined),
    }
    ;(useAuth as jest.Mock).mockReturnValue({ user: { id: 'user-1' } })
    ;(useIsDesktop as jest.Mock).mockReturnValue(false)
    ;(getWorkingClient as jest.Mock).mockResolvedValue(client)
    ;(getRealtimeClient as jest.Mock).mockReturnValue(client)
    ;(fetchNotificationCoordinatorPreferences as jest.Mock).mockResolvedValue({
      notifications_enabled: true,
      dm_enabled: true,
      notification_preview_mode: 'full',
    })
    ;(fetchForegroundNotificationEvents as jest.Mock).mockResolvedValue([])
    ;(claimNotificationEvent as jest.Mock).mockResolvedValue(true)
    ;(markNotificationEventRead as jest.Mock).mockResolvedValue(true)
    ;(clearNotificationEventFromSystemTray as jest.Mock).mockResolvedValue(undefined)
    ;(refreshAppBadgeState as jest.Mock).mockClear()
    ;(requestAppBadgeRefresh as jest.Mock).mockClear()
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    })
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    delete window.ReactNativeWebView
    jest.restoreAllMocks()
  })

  it('streamlined confirmed-read refresh reaches native without sending or inventing a badge count', async () => {
    const postMessage = jest.fn()
    window.ReactNativeWebView = { postMessage }
    const view = render(<StreamlinedNotificationCoordinatorProvider><main>App</main></StreamlinedNotificationCoordinatorProvider>)
    await waitFor(() => expect(insertHandler).toBeDefined())
    act(() => window.dispatchEvent(new Event('shadowchat:app-badge-refresh')))
    expect(postMessage).toHaveBeenCalledWith(JSON.stringify({ version: 1, type: 'notifications_badge_refresh' }))
    const calls = postMessage.mock.calls.length
    view.unmount()
    act(() => window.dispatchEvent(new Event('shadowchat:app-badge-refresh')))
    expect(postMessage).toHaveBeenCalledTimes(calls)
  })

  it('uses one notification_events subscription, atomically claims, routes, and clears', async () => {
    render(
      <NotificationCoordinatorProvider>
        <main>App</main>
      </NotificationCoordinatorProvider>,
    )
    await waitFor(() => expect(insertHandler).toBeDefined())
    expect(client.channel).toHaveBeenCalledTimes(1)
    expect(channel.on).toHaveBeenCalledTimes(2)

    act(() => {
      insertHandler?.({
        new: {
          id: 'event-1',
          user_id: 'user-1',
          type: 'dm_message',
          category: 'dm',
          entity_id: 'message-1',
          conversation_id: 'conversation-1',
          message_id: null,
          dm_message_id: 'message-1',
          actor_id: 'actor-1',
          route: '/?view=dms&conversation=conversation-1&message=message-1',
          payload: { title: 'JJ', body: 'Check this out' },
          sent_at: null,
          read_at: null,
          presented_at: null,
          resolved_at: null,
          created_at: new Date(Date.now() + 100).toISOString(),
          presentation_expires_at: new Date(Date.now() + 90_000).toISOString(),
        },
      })
    })

    await waitFor(() => expect(claimNotificationEvent).toHaveBeenCalledWith('event-1'))
    const alert = await screen.findByRole('button', { name: /JJ. Open DM/i })
    fireEvent.click(alert)

    expect(new URL(window.location.href).searchParams.get('conversation')).toBe('conversation-1')
    expect(markNotificationEventRead).toHaveBeenCalledWith('event-1')
    await waitFor(() => expect(clearNotificationEventFromSystemTray).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'event-1',
      notificationType: 'dm_message',
      conversationId: 'conversation-1',
      messageId: 'message-1',
    })))
  })

  it('refreshes destination badges when an event is read in another tab', async () => {
    render(
      <NotificationCoordinatorProvider>
        <main>App</main>
      </NotificationCoordinatorProvider>,
    )
    await waitFor(() => expect(updateHandler).toBeDefined())

    act(() => {
      updateHandler?.({ new: { id: 'event-read' } })
    })

    expect(requestAppBadgeRefresh).toHaveBeenCalled()
  })

  it('presents a current foreground event even when another device delivery set sent_at', async () => {
    render(
      <NotificationCoordinatorProvider>
        <main>App</main>
      </NotificationCoordinatorProvider>,
    )
    await waitFor(() => expect(insertHandler).toBeDefined())

    act(() => {
      insertHandler?.({
        new: {
          id: 'multi-device-event',
          user_id: 'user-1',
          type: 'dm_message',
          category: 'dm',
          entity_id: 'message-2',
          conversation_id: 'conversation-1',
          message_id: null,
          dm_message_id: 'message-2',
          actor_id: 'actor-1',
          route: '/?view=dms&conversation=conversation-1&message=message-2',
          payload: { title: 'Mills', body: 'Delivered elsewhere too' },
          sent_at: new Date().toISOString(),
          read_at: null,
          presented_at: null,
          resolved_at: null,
          created_at: new Date(Date.now() + 100).toISOString(),
          presentation_expires_at: new Date(Date.now() + 90_000).toISOString(),
        },
      })
    })

    await waitFor(() => expect(claimNotificationEvent).toHaveBeenCalledWith('multi-device-event'))
    expect(await screen.findByText('Delivered elsewhere too')).toBeInTheDocument()
  })

  it('claims but does not toast or read an event whose source is already open', async () => {
    window.history.replaceState({}, '', '/?view=dms&conversation=conversation-1')
    render(
      <NotificationCoordinatorProvider>
        <main>App</main>
      </NotificationCoordinatorProvider>,
    )
    await waitFor(() => expect(insertHandler).toBeDefined())

    act(() => {
      insertHandler?.({
        new: {
          id: 'active-source-event',
          user_id: 'user-1',
          type: 'dm_message',
          category: 'dm',
          entity_id: 'message-3',
          conversation_id: 'conversation-1',
          message_id: null,
          dm_message_id: 'message-3',
          actor_id: 'actor-1',
          route: '/?view=dms&conversation=conversation-1&message=message-3',
          payload: { title: 'APOLDER', body: 'Already visible' },
          sent_at: null,
          read_at: null,
          presented_at: null,
          resolved_at: null,
          created_at: new Date(Date.now() + 100).toISOString(),
          presentation_expires_at: new Date(Date.now() + 90_000).toISOString(),
        },
      })
    })

    await waitFor(() => expect(claimNotificationEvent).toHaveBeenCalledWith('active-source-event'))
    expect(screen.queryByText('Already visible')).not.toBeInTheDocument()
    expect(markNotificationEventRead).not.toHaveBeenCalledWith('active-source-event')
  })

  it('does not replay a pre-session unread event and hard-dismisses a fresh event', async () => {
    render(
      <NotificationCoordinatorProvider>
        <main>App</main>
      </NotificationCoordinatorProvider>,
    )
    await waitFor(() => expect(insertHandler).toBeDefined())

    act(() => {
      insertHandler?.({
        new: {
          id: 'old-event',
          user_id: 'user-1',
          type: 'dm_message',
          category: 'dm',
          entity_id: 'old-message',
          conversation_id: 'conversation-1',
          message_id: null,
          dm_message_id: 'old-message',
          actor_id: null,
          route: null,
          payload: { title: 'Old alert' },
          sent_at: null,
          read_at: null,
          presented_at: null,
          resolved_at: null,
          created_at: new Date(Date.now() - 60_000).toISOString(),
          presentation_expires_at: new Date(Date.now() + 30_000).toISOString(),
        },
      })
    })
    await act(async () => Promise.resolve())
    expect(claimNotificationEvent).not.toHaveBeenCalledWith('old-event')
    expect(screen.queryByText('Old alert')).not.toBeInTheDocument()

    jest.useFakeTimers()
    await act(async () => {
      insertHandler?.({
        new: {
          id: 'fresh-event',
          user_id: 'user-1',
          type: 'dm_message',
          category: 'dm',
          entity_id: 'fresh-message',
          conversation_id: 'conversation-1',
          message_id: null,
          dm_message_id: 'fresh-message',
          actor_id: null,
          route: null,
          payload: { title: 'Fresh alert' },
          sent_at: null,
          read_at: null,
          presented_at: null,
          resolved_at: null,
          created_at: new Date(Date.now() + 100).toISOString(),
          presentation_expires_at: new Date(Date.now() + 90_000).toISOString(),
        },
      })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByTestId('notification-banner-v2')).toHaveTextContent('Fresh alert')
    act(() => {
      jest.advanceTimersByTime(7_000)
    })
    expect(screen.queryByTestId('notification-banner-v2')).not.toBeInTheDocument()
    jest.useRealTimers()
  })
  const freshEvent = (id: string, body = 'Recovered foreground text') => ({
    id, user_id: 'user-1', type: 'dm_message', category: 'dm', entity_id: 'm',
    conversation_id: 'c', dm_message_id: 'm', message_id: null, actor_id: null,
    route: '/?view=dms&conversation=c', payload: { title: 'JJ', body },
    sent_at: null, read_at: null, presented_at: null, resolved_at: null,
    created_at: new Date(Date.now() + 100).toISOString(),
    presentation_expires_at: new Date(Date.now() + 90_000).toISOString(),
  })

  it('rejects an old account claim result after identity changes', async () => {
    let resolveClaim!: (value: boolean) => void
    ;(claimNotificationEvent as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { resolveClaim = resolve }))
    const view = render(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
    await waitFor(() => expect(insertHandler).toBeDefined())
    act(() => insertHandler?.({ new: freshEvent('old-account', 'A private preview') }))
    await waitFor(() => expect(resolveClaim).toBeDefined())
    ;(useAuth as jest.Mock).mockReturnValue({ user: { id: 'user-2' } })
    view.rerender(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
    await act(async () => resolveClaim(true))
    expect(screen.queryByText('A private preview')).not.toBeInTheDocument()
  })

  it('applies a privacy settings save that races a delayed claim', async () => {
    let resolveClaim!: (value: boolean) => void
    ;(fetchNotificationCoordinatorPreferences as jest.Mock).mockResolvedValue({ notifications_enabled: true, dm_enabled: true, notification_preview_mode: 'full' })
    ;(claimNotificationEvent as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { resolveClaim = resolve }))
    render(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
    await waitFor(() => expect(insertHandler).toBeDefined())
    act(() => insertHandler?.({ new: freshEvent('settings-race', 'Secret message preview') }))
    await waitFor(() => expect(resolveClaim).toBeDefined())
    ;(fetchNotificationCoordinatorPreferences as jest.Mock).mockResolvedValue({ notifications_enabled: true, dm_enabled: true, notification_preview_mode: 'private', notification_foreground_sounds_enabled: false })
    act(() => window.dispatchEvent(new CustomEvent('shadowchat:notification-preferences-changed', { detail: { userId: 'user-1' } })))
    await act(async () => resolveClaim(true))
    await waitFor(() => expect(screen.getByTestId('notification-banner-v2')).toBeInTheDocument())
    expect(screen.queryByText('Secret message preview')).not.toBeInTheDocument()
    expect(screen.queryByText('JJ')).not.toBeInTheDocument()
  })

  it('uses fresh cached preferences across a burst and invalidates after a settings save', async () => {
    render(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
    await waitFor(() => expect(insertHandler).toBeDefined())
    await waitFor(() => expect(fetchNotificationCoordinatorPreferences).toHaveBeenCalled())
    ;(fetchNotificationCoordinatorPreferences as jest.Mock).mockClear()
    await act(async () => { insertHandler?.({ new: freshEvent('burst-1') }); await Promise.resolve() })
    await act(async () => { insertHandler?.({ new: freshEvent('burst-2') }); await Promise.resolve() })
    expect(fetchNotificationCoordinatorPreferences).not.toHaveBeenCalled()
    act(() => window.dispatchEvent(new CustomEvent('shadowchat:notification-preferences-changed', { detail: { userId: 'user-1' } })))
    await waitFor(() => expect(fetchNotificationCoordinatorPreferences).toHaveBeenCalledTimes(1))
  })

  it('recovers canonical events after the worker suppresses push with realtime unavailable', async () => {
    const serviceWorker = new EventTarget()
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker })
    render(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
    await waitFor(() => expect(insertHandler).toBeDefined())
    ;(fetchForegroundNotificationEvents as jest.Mock).mockResolvedValueOnce([freshEvent('suppressed')])
    act(() => serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED' } })))
    expect(await screen.findByText('Recovered foreground text')).toBeInTheDocument()
  })

  describe.each([
    ['full', NotificationCoordinatorProvider],
    ['streamlined', StreamlinedNotificationCoordinatorProvider],
  ] as const)('%s foreground ownership', (_edition, Provider) => {
    const start = async () => {
      render(<Provider><main>App</main></Provider>)
      await waitFor(() => expect(insertHandler).toBeDefined())
    }
    const insert = async (id: string) => {
      const event = { ...freshEvent(id, `Private ${id}`), actor_id: 'sender', dm_message_id: `message-${id}` }
      await act(async () => insertHandler?.({ new: event }))
      return event
    }
    it('acknowledges an actually rendered group once and plays one cue', async () => {
      const postMessage = jest.fn()
      window.ReactNativeWebView = { postMessage }
      await start()
      await insert('first')
      expect(await screen.findByText('Private first')).toBeInTheDocument()
      expect(confirmForegroundNotificationDisplay).toHaveBeenCalledWith(['first'])
      await insert('second')
      expect(await screen.findByText('Private second')).toBeInTheDocument()
      expect(confirmForegroundNotificationDisplay).toHaveBeenCalledWith(['second'])
      expect(postMessage).toHaveBeenCalledWith(JSON.stringify({
        version: 1, type: 'notifications_foreground_displayed', eventIds: ['second'],
      }))
      expect(mockPlayCue).toHaveBeenCalledTimes(1)
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    })
    it('sends no display receipt for a queued banner until it appears', async () => {
      await start()
      await insert('front')
      expect(await screen.findByText('Private front')).toBeInTheDocument()
      await act(async () => insertHandler?.({ new: { ...freshEvent('queued'), conversation_id: 'other', route: '/?view=dms&conversation=other' } }))
      expect(confirmForegroundNotificationDisplay).not.toHaveBeenCalledWith(['queued'])
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
      expect(await screen.findByText('Recovered foreground text')).toBeInTheDocument()
      expect(confirmForegroundNotificationDisplay).toHaveBeenCalledWith(['queued'])
    })
    it('removes only the externally read member of a group', async () => {
      await start()
      await insert('one')
      const event = await insert('two')
      await act(async () => updateHandler?.({ new: { ...event, resolved_at: new Date().toISOString() } }))
      expect(screen.queryByText('Private two')).not.toBeInTheDocument()
      expect(await screen.findByText('Private one')).toBeInTheDocument()
    })
    it('suppresses a matching visibly rendered Hype celebration', async () => {
      const celebration = document.createElement('div')
      celebration.setAttribute('data-hype-event-ids', 'matching-hype')
      celebration.getBoundingClientRect = () => ({ width: 40, height: 40, top: 10, bottom: 50, left: 10, right: 50 }) as DOMRect
      document.body.append(celebration)
      try {
        window.history.replaceState({}, '', '/?view=settings')
        await start()
        await act(async () => insertHandler?.({ new: {
          ...freshEvent('hype-notification'), type: 'hype_event', category: 'interactions', entity_id: 'matching-hype',
          conversation_id: null, dm_message_id: null, message_id: 'chat-message', route: '/?view=chat',
        } }))
        expect(confirmForegroundNotificationDisplay).toHaveBeenCalledWith(['hype-notification'])
        expect(screen.queryByTestId('notification-banner-v2')).not.toBeInTheDocument()
        expect(mockPlayCue).not.toHaveBeenCalled()
      } finally { celebration.remove() }
    })
    it('reloads the authenticated durable feed for a native wake and confirms to a waiting service worker', async () => {
      const serviceWorker = new EventTarget()
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker })
      await start()
      ;(fetchForegroundNotificationEvents as jest.Mock).mockResolvedValue([freshEvent('sw-visible')])
      const port = { postMessage: jest.fn(), close: jest.fn() }
      const push = new MessageEvent('message', { data: { type: 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED', eventId: 'sw-visible' } })
      Object.defineProperty(push, 'ports', { value: [port] })
      act(() => {
        serviceWorker.dispatchEvent(push)
        window.dispatchEvent(new Event('shadowchat:native-notification-received'))
      })
      expect(port.postMessage).not.toHaveBeenCalled()
      expect(await screen.findByText('Recovered foreground text')).toBeInTheDocument()
      expect(port.postMessage).toHaveBeenCalledWith({ displayed: true, eventId: 'sw-visible' })
      expect(claimNotificationEvent).toHaveBeenCalledTimes(1)
    })
    it('withdraws on pagehide and ignores a wake until the page becomes active again', async () => {
      await start()
      await insert('before-hide')
      expect(await screen.findByText('Private before-hide')).toBeInTheDocument()
      act(() => window.dispatchEvent(new Event('pagehide')))
      expect(screen.queryByTestId('notification-banner-v2')).not.toBeInTheDocument()
      const fetchCount = (fetchForegroundNotificationEvents as jest.Mock).mock.calls.length
      await act(async () => window.dispatchEvent(new Event('focus')))
      expect(fetchForegroundNotificationEvents).toHaveBeenCalledTimes(fetchCount)
      await insert('while-hidden')
      expect(claimNotificationEvent).not.toHaveBeenCalledWith('while-hidden')
      await act(async () => window.dispatchEvent(new Event('pageshow')))
      await insert('after-show')
      expect(await screen.findByText('Private after-show')).toBeInTheDocument()
    })
    it('respects an active DM mute for both messages and reactions', async () => {
      ;(fetchNotificationCoordinatorPreferences as jest.Mock).mockResolvedValue({
        notifications_enabled: true, dm_enabled: true, reaction_enabled: true,
        notification_preview_mode: 'full', muted_conversations: { c: null },
      })
      await start()
      await insert('dm-muted')
      await act(async () => insertHandler?.({ new: { ...freshEvent('reaction-muted'), type: 'reaction', category: 'interactions' } }))
      expect(claimNotificationEvent).not.toHaveBeenCalled()
      expect(screen.queryByTestId('notification-banner-v2')).not.toBeInTheDocument()
    })
    it('withdraws a displayed preview as soon as its privacy policy changes', async () => {
      await start()
      await insert('protected')
      expect(await screen.findByText('Private protected')).toBeInTheDocument()
      ;(fetchNotificationCoordinatorPreferences as jest.Mock).mockResolvedValue({ notifications_enabled: true, dm_enabled: true, notification_preview_mode: 'private' })
      await act(async () => window.dispatchEvent(new CustomEvent('shadowchat:notification-preferences-changed', { detail: { userId: 'user-1' } })))
      expect(screen.queryByText('Private protected')).not.toBeInTheDocument()
    })
    it('clears only confirmed native Notification Center event ids and coalesces duplicate updates', async () => {
      const postMessage = jest.fn()
      window.ReactNativeWebView = { postMessage }
      await start()
      const id = '1dd20d30-0000-4000-8000-000000000001'
      const event = { ...freshEvent(id), read_at: new Date().toISOString() }
      act(() => {
        updateHandler?.({ new: event })
        updateHandler?.({ new: event })
        updateHandler?.({ new: { ...event, user_id: 'other', id: '1dd20d30-0000-4000-8000-000000000002' } })
      })
      const expected = JSON.stringify({ version: 1, type: 'notifications_clear_events', eventIds: [id] })
      await waitFor(() => expect(postMessage).toHaveBeenCalledWith(expected))
      expect(postMessage.mock.calls.filter(([raw]) => JSON.parse(raw).type === 'notifications_clear_events')).toEqual([[expected]])
    })
    it('withdraws a notification read on another device', async () => {
      await start()
      const event = await insert('external')
      expect(await screen.findByText('Private external')).toBeInTheDocument()
      await act(async () => updateHandler?.({ new: { ...event, read_at: new Date().toISOString() } }))
      expect(screen.queryByText('Private external')).not.toBeInTheDocument()
    })
    it('does not replay a pending claim after hiding and reopening', async () => {
      let release!: (v: boolean) => void
      ;(claimNotificationEvent as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
      await start()
      await insert('pre-hide')
      await waitFor(() => expect(release).toBeDefined())
      const previous = Object.getOwnPropertyDescriptor(document, 'visibilityState')
      try {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
        act(() => document.dispatchEvent(new Event('visibilitychange')))
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
        act(() => document.dispatchEvent(new Event('visibilitychange')))
        await act(async () => release(true))
        expect(screen.queryByText('Private pre-hide')).not.toBeInTheDocument()
      } finally {
        if (previous) Object.defineProperty(document, 'visibilityState', previous)
        else Reflect.deleteProperty(document, 'visibilityState')
      }
    })
    it('clears only successfully acknowledged group members using their own message ids', async () => {
      await start()
      await insert('older')
      await insert('newer')
      expect(await screen.findByText('Private newer')).toBeInTheDocument()
      ;(markNotificationEventRead as jest.Mock).mockImplementation(async id => id === 'older')
      await act(async () => fireEvent.click(screen.getByRole('button', { name: /Open DM/i })))
      expect(markNotificationEventRead).toHaveBeenCalledWith('older')
      expect(markNotificationEventRead).toHaveBeenCalledWith('newer')
      expect(clearNotificationEventFromSystemTray).toHaveBeenCalledTimes(1)
      expect(clearNotificationEventFromSystemTray).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'older', messageId: 'message-older' }))
    })
  })

})