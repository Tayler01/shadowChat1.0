import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { NotificationCoordinatorProvider } from '../src/features/notifications/NotificationCoordinator'
import { onChatNotification } from '../src/lib/generalReadCleanup'
import { NotificationCoordinatorProvider as StreamlinedNotificationCoordinatorProvider } from '../apps/streamlined/src-overrides/features/notifications/NotificationCoordinator'
import {
  claimNotificationEvent,
  confirmForegroundNotificationDisplay,
  clearNotificationEventFromSystemTray,
  fetchForegroundNotificationEvents,
  fetchNotificationCoordinatorPreferences,
  markNotificationEventRead,
} from '../src/features/notifications/notificationApi'
import { getNativeForegroundLifecycle, isNativeForegroundPresentationManaged, requestNativeForegroundPresentation } from '../src/lib/nativeAppBridge'
import { claimWebNotificationPresentation } from '../src/lib/notificationInstallation'
import { useAuth } from '../src/hooks/useAuth'
import { useIsDesktop } from '../src/hooks/useIsDesktop'
import { getRealtimeClient, getWorkingClient } from '../src/lib/supabase'
import {
  refreshAppBadgeState,
  requestAppBadgeRefresh,
} from '../src/lib/appBadge'

const mockPlayCue = jest.fn()
const mockPlayTimelineCue = jest.fn()
let mockUiSounds = false

jest.mock('../src/lib/nativeAppBridge', () => ({
  ...jest.requireActual('../src/lib/nativeAppBridge'),
  getNativeForegroundLifecycle: jest.fn(),
  isNativeForegroundPresentationManaged: jest.fn(),
  requestNativeForegroundPresentation: jest.fn(),
}))
jest.mock('../src/hooks/useAuth', () => ({ useAuth: jest.fn() }))
jest.mock('../apps/streamlined/src-overrides/hooks/useAuth', () => jest.requireMock('../src/hooks/useAuth'))
jest.mock('../apps/streamlined/src-overrides/lib/supabase', () => jest.requireMock('../src/lib/supabase'))
jest.mock('../apps/streamlined/src-overrides/lib/notificationInstallation', () => jest.requireMock('../src/lib/notificationInstallation'))
jest.mock('../src/hooks/useIsDesktop', () => ({ useIsDesktop: jest.fn() }))
jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => ({ playNotificationCue: mockPlayCue, playTimelineCue: mockPlayTimelineCue, enabled: mockUiSounds }),
}))
jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({
    effectivePreferences: { motion: 'full' },
  }),
}))
jest.mock('../src/lib/notificationInstallation', () => ({
  resetWebNotificationInstallationForUser: jest.fn(),
  claimWebNotificationPresentation: jest.fn(),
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
    ;(getNativeForegroundLifecycle as jest.Mock).mockReturnValue(null)
    ;(isNativeForegroundPresentationManaged as jest.Mock).mockReturnValue(false)
    ;(requestNativeForegroundPresentation as jest.Mock).mockReset()
    ;(claimWebNotificationPresentation as jest.Mock).mockReset().mockResolvedValue(true)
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

  it.each([
    ['full', NotificationCoordinatorProvider],
    ['streamlined', StreamlinedNotificationCoordinatorProvider],
  ] as const)('%s embedded confirmed-read refresh reaches native without inventing a badge count', async (_, Provider) => {
    const postMessage = jest.fn()
    window.ReactNativeWebView = { postMessage }
    const view = render(<Provider><main>App</main></Provider>)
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

  describe.each([
    ['full', NotificationCoordinatorProvider],
    ['streamlined', StreamlinedNotificationCoordinatorProvider],
  ] as const)('%s General interactions on older replies', (_edition, Provider) => {
    const setRect = (element: Element, top: number, bottom: number) => {
      element.getBoundingClientRect = () => ({ width: 80, height: bottom - top, top, bottom, left: 10, right: 90 }) as DOMRect
    }
    const show = async () => {
      window.history.replaceState({}, '', '/?view=chat')
      const view = render(<Provider>
        <main data-testid="message-scroll">
          <div data-message-row="true" data-message-id="older" data-message-reply="true">
            <button><span className="message-reaction-chip__emoji">🔥</span></button>
          </div>
        </main>
        <footer data-mobile-chat-footer="true" />
        <div data-hype-event-ids="wave" />
      </Provider>)
      const row = document.querySelector<HTMLElement>('[data-message-id="older"]')!
      const chip = row.querySelector<HTMLElement>('span')!
      const wave = document.querySelector<HTMLElement>('[data-hype-event-ids]')!
      setRect(screen.getByTestId('message-scroll'), 30, 500)
      setRect(document.querySelector('footer')!, 400, 500)
      setRect(row, 100, 180)
      setRect(chip, 145, 169)
      setRect(wave, 50, 230)
      await waitFor(() => expect(insertHandler).toBeDefined())
      return { row, chip, wave, view }
    }
    const receive = async (type: 'reaction' | 'hype_event') => {
      await act(async () => insertHandler?.({ new: {
        ...freshEvent('new-alert'), type, category: 'interactions', entity_id: 'wave',
        conversation_id: null, dm_message_id: null, message_id: 'older', route: '/?view=chat&message=older',
        payload: { emoji: '🔥' }, actor_id: 'other-user',
      } }))
    }
    it.each(['reaction', 'hype_event'] as const)('reads just the new %s after both target and visual are seen', async type => {
      await show()
      await receive(type)
      expect(markNotificationEventRead).toHaveBeenCalledTimes(1)
      expect(markNotificationEventRead).toHaveBeenCalledWith('new-alert')
      expect(clearNotificationEventFromSystemTray).toHaveBeenCalledWith({ eventId: 'new-alert' })
    })
    it('leaves same-emoji reactions to the mounted actor-aware reader', async () => {
      await show()
      const reader = jest.fn(() => true)
      const remove = onChatNotification(reader)
      try {
        await receive('reaction')
        expect(reader).toHaveBeenCalledWith(expect.any(String), null, 'older', {
          source_id: 'older', actor_id: 'other-user', emoji: '🔥', reaction_id: 'wave',
        })
        expect(markNotificationEventRead).not.toHaveBeenCalled()
      } finally {
        remove()
      }
    })
    it.each(['covered', 'other row', 'other emoji', 'other wave', 'modal'])('keeps an unseen interaction unread (%s)', async reason => {
      const { row, chip, wave } = await show()
      if (reason === 'covered') setRect(row, 405, 480)
      if (reason === 'other row') row.dataset.messageId = 'not-older'
      if (reason === 'other emoji') chip.textContent = '🌊'
      if (reason === 'other wave') wave.dataset.hypeEventIds = 'another-wave'
      if (reason === 'modal') document.querySelector('footer')!.setAttribute('aria-modal', 'true')
      await receive(reason === 'other emoji' ? 'reaction' : 'hype_event')
      expect(markNotificationEventRead).not.toHaveBeenCalled()
      expect(clearNotificationEventFromSystemTray).not.toHaveBeenCalled()
    })
    it.each([false, true])('waits for the matching delayed reaction only in its original session (switch=%s)', async switched => {
      const { chip, view } = await show()
      chip.textContent = '🌊'
      await receive('reaction')
      expect(markNotificationEventRead).not.toHaveBeenCalled()
      if (switched) {
        ;(useAuth as jest.Mock).mockReturnValue({ user: { id: 'user-2' } })
        view.rerender(<Provider><main>Another account</main></Provider>)
      }
      await act(async () => { chip.textContent = '🔥' })
      expect(markNotificationEventRead).toHaveBeenCalledTimes(switched ? 0 : 1)
    })
    it('leaves the exact tray item alone after a rejected read', async () => {
      await show()
      ;(markNotificationEventRead as jest.Mock).mockResolvedValueOnce(false)
      await receive('hype_event')
      expect(markNotificationEventRead).toHaveBeenCalledWith('new-alert')
      expect(clearNotificationEventFromSystemTray).not.toHaveBeenCalled()
    })
    it('never treats a replacement screen as evidence for an unmounted session', async () => {
      const { row, view } = await show()
      setRect(row, 405, 480)
      await receive('hype_event')
      view.unmount()
      await show()
      expect(markNotificationEventRead).not.toHaveBeenCalled()
    })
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

  describe('scoped iPhone presentation', () => {
    const permit = requestNativeForegroundPresentation as jest.Mock
    afterEach(() => { mockUiSounds = false })
    const lifecycle = getNativeForegroundLifecycle as jest.Mock
    const start = async () => {
      const view = render(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
      await waitFor(() => expect(insertHandler).toBeDefined())
      return view
    }
    const receive = async (id: string, conversation = 'c', extra = {}) => {
      await act(async () => insertHandler?.({ new: {
        ...freshEvent(id, `Preview ${id}`), conversation_id: conversation,
        route: `/?view=dms&conversation=${conversation}`, ...extra,
      } }))
    }
    const transition = (active: boolean, generation: number, activeSince = Date.now()) => {
      lifecycle.mockReturnValue({ active, generation, activeSince })
      act(() => window.dispatchEvent(new Event('shadowchat:native-notification-lifecycle')))
    }
    beforeEach(() => {
      ;(isNativeForegroundPresentationManaged as jest.Mock).mockReturnValue(true)
      lifecycle.mockReturnValue({ active: true, generation: 1, activeSince: Date.now() - 10_000 })
    })
    it('honors an exact response from the iPhone bridge before exposing a real event', async () => {
      const actual = jest.requireActual<typeof import('../src/lib/nativeAppBridge')>('../src/lib/nativeAppBridge')
      const account = '00000000-0000-4000-8000-000000000001'
      const eventId = '00000000-0000-4000-8000-000000000002'
      ;(useAuth as jest.Mock).mockReturnValue({ user: { id: account } })
      ;(isNativeForegroundPresentationManaged as jest.Mock).mockImplementation(actual.isNativeForegroundPresentationManaged)
      lifecycle.mockImplementation(actual.getNativeForegroundLifecycle)
      permit.mockImplementation(actual.requestNativeForegroundPresentation)
      window.__SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__ = true
      window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__ = { active: true, generation: 7, activeSince: Date.now() - 5_000 }
      const postMessage = jest.fn()
      window.ReactNativeWebView = { postMessage }
      try {
        await start()
        await receive(eventId, 'c', { user_id: account })
        const authorization = () => postMessage.mock.calls.map(([raw]) => JSON.parse(raw))
          .find(message => message.type === 'notifications_foreground_authorize')
        await waitFor(() => expect(authorization()).toBeDefined())
        const request = authorization()
        expect(request).toMatchObject({ version: 1, generation: 7, userId: account, eventId })
        const respond = (detail: Record<string, unknown>) => act(async () => {
          window.dispatchEvent(new CustomEvent('shadowchat:native-foreground-decision', { detail: { ...request, decision: 'granted', ...detail } }))
        })
        await respond({ eventId: '00000000-0000-4000-8000-000000000003' })
        await respond({ generation: 6 })
        expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
        expect(mockPlayCue).not.toHaveBeenCalled()
        await respond({})
        expect(await screen.findByText(`Preview ${eventId}`)).toBeInTheDocument()
        expect(mockPlayCue).toHaveBeenCalledTimes(1)
      } finally {
        delete window.__SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__
        delete window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__
      }
    })
    it('holds all presentation until this device decides, even if another device claimed the event', async () => {
      let resolve!: (value: string) => void
      permit.mockImplementation(() => new Promise(done => { resolve = done }))
      await start()
      await receive('system-first', 'c', { presented_at: new Date().toISOString() })
      await waitFor(() => expect(permit).toHaveBeenCalledWith('user-1', 'system-first'))
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
      expect(mockPlayCue).not.toHaveBeenCalled()
      expect(confirmForegroundNotificationDisplay).not.toHaveBeenCalled()
      expect(claimNotificationEvent).not.toHaveBeenCalled()
      await act(async () => resolve('system'))
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
      expect(mockPlayCue).not.toHaveBeenCalled()
      expect(markNotificationEventRead).not.toHaveBeenCalled()
      permit.mockResolvedValue('granted')
      await receive('device-local', 'c', { presented_at: new Date().toISOString() })
      expect(await screen.findByText('Preview device-local')).toBeInTheDocument()
      expect(mockPlayCue).toHaveBeenCalledTimes(1)
    })
    it('retries a pending native decision without spending any web/global claim or waiting for new realtime', async () => {
      permit.mockResolvedValueOnce('wait').mockResolvedValueOnce('granted')
      await start()
      await receive('eventually')
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
      expect(await screen.findByText('Preview eventually')).toBeInTheDocument()
      expect(permit).toHaveBeenCalledTimes(2)
      expect(claimNotificationEvent).not.toHaveBeenCalled()
      expect(claimWebNotificationPresentation).not.toHaveBeenCalled()
      expect(mockPlayCue).toHaveBeenCalledTimes(1)
    })
    it('uses only an installation-specific claim when native confirms push is unmanaged', async () => {
      permit.mockResolvedValue('unmanaged')
      await start()
      await receive('no-native-target')
      expect(await screen.findByText('Preview no-native-target')).toBeInTheDocument()
      expect(claimWebNotificationPresentation).toHaveBeenCalledWith('no-native-target')
      expect(claimNotificationEvent).not.toHaveBeenCalled()
    })
    it('retains an in-flight native winner across more high-priority arrivals than the queue can hold', async () => {
      window.history.replaceState({}, '', '/?view=settings')
      let resolveLow!: (status: string) => void
      let resolveHigh!: (status: string) => void
      permit.mockImplementation(async (_userId, eventId) => {
        if (eventId === 'low') return new Promise(resolve => { resolveLow = resolve })
        if (eventId === 'high-1') return new Promise(resolve => { resolveHigh = resolve })
        return 'system'
      })
      await start()
      await receive('low', 'c', { type: 'group_message', category: 'group', conversation_id: null, route: '/?view=chat' })
      await waitFor(() => expect(resolveLow).toBeDefined())
      for (let number = 1; number <= 5; number += 1) await receive(`high-${number}`, `different-${number}`)
      await waitFor(() => expect(resolveHigh).toBeDefined())
      await act(async () => resolveLow('granted'))
      await act(async () => resolveHigh('system'))
      expect(await screen.findByText('Preview low')).toBeInTheDocument()
      expect(permit.mock.calls.filter(([, id]) => id === 'low')).toHaveLength(1)
    })
    it('neither requests nor announces the next group before it reaches the front', async () => {
      permit.mockResolvedValue('granted')
      await start()
      await receive('front', 'one')
      expect(await screen.findByText('Preview front')).toBeInTheDocument()
      await receive('behind', 'two')
      expect(permit).not.toHaveBeenCalledWith('user-1', 'behind')
      expect(screen.queryByText('Preview behind')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
      expect(await screen.findByText('Preview behind')).toBeInTheDocument()
      expect(permit).toHaveBeenCalledWith('user-1', 'behind')
    })
    it('scopes grouped Open to admitted members and preserves a pending member after dismissal', async () => {
      let late!: (result: string) => void
      permit.mockImplementation(async (_userId, eventId) => {
        if (eventId === 'pending') return new Promise(resolve => { late = resolve })
        return eventId === 'owned-by-system' ? 'system' : 'granted'
      })
      await start()
      await receive('granted')
      await receive('owned-by-system')
      await receive('pending')
      await waitFor(() => expect(late).toBeDefined())
      expect(screen.getByText('Preview granted')).toBeInTheDocument()
      expect(screen.queryByText('Preview pending')).toBeNull()
      expect(screen.queryByText('Preview owned-by-system')).toBeNull()
      expect(confirmForegroundNotificationDisplay).toHaveBeenCalledTimes(1)
      fireEvent.click(screen.getByRole('button', { name: /Open DM/i }))
      expect((markNotificationEventRead as jest.Mock).mock.calls).toEqual([['granted']])
      await act(async () => late('granted'))
      // Open navigated to this DM; its ordinary timeline now owns the content.
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
    })
    it('does not abandon grouped waiters when the user dismisses the already-admitted item', async () => {
      let late!: (result: string) => void
      permit.mockImplementation(async (_u, id) => id === 'waiting' ?
        new Promise(resolve => { late = resolve }) : 'granted')
      await start()
      await receive('shown')
      await receive('waiting')
      await waitFor(() => expect(late).toBeDefined())
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
      await act(async () => late('granted'))
      expect(await screen.findByText('Preview waiting')).toBeInTheDocument()
      expect(permit.mock.calls.filter(([, id]) => id === 'waiting')).toHaveLength(1)
    })
    it('invalidates grants on lock, account switch and native policy-generation changes', async () => {
      let late!: (result: string) => void
      permit.mockResolvedValueOnce('granted').mockImplementation(() => new Promise(resolve => { late = resolve }))
      const view = await start()
      await receive('previously-visible')
      expect(await screen.findByText('Preview previously-visible')).toBeInTheDocument()
      await receive('old-result')
      await waitFor(() => expect(late).toBeDefined())
      transition(false, 2)
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
      transition(true, 3)
      await act(async () => late('granted'))
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
      await receive('revoked')
      await waitFor(() => expect(permit).toHaveBeenCalledWith('user-1', 'revoked'))
      transition(true, 4)
      await act(async () => late('granted'))
      expect(screen.queryByText('Preview revoked')).toBeNull()
      await receive('before-sign-out')
      await waitFor(() => expect(permit).toHaveBeenCalledWith('user-1', 'before-sign-out'))
      ;(useAuth as jest.Mock).mockReturnValue({ user: { id: 'other' } })
      view.rerender(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
      await act(async () => late('granted'))
      expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
      expect(mockPlayCue).toHaveBeenCalledTimes(1)
    })
    it('does not replay the incoming account’s events from before an account switch', async () => {
      permit.mockResolvedValue('granted')
      const view = await start()
      const beforeSwitch = new Date(Date.now() - 3_000).toISOString()
      ;(useAuth as jest.Mock).mockReturnValue({ user: { id: 'second-user' } })
      view.rerender(<NotificationCoordinatorProvider><main>App</main></NotificationCoordinatorProvider>)
      await waitFor(() => expect(client.channel).toHaveBeenCalledTimes(2))
      await receive('prior-other-account', 'c', { user_id: 'second-user', created_at: beforeSwitch })
      expect(permit).not.toHaveBeenCalled()
      await receive('after-switch', 'c', { user_id: 'second-user' })
      expect(await screen.findByText('Preview after-switch')).toBeInTheDocument()
    })
    it('recovers arrivals after native activation but before WebView mount and waits for real lifecycle state', async () => {
      const activation = Date.now() - 20_000
      lifecycle.mockReturnValue(null)
      permit.mockResolvedValue('granted')
      ;(fetchForegroundNotificationEvents as jest.Mock).mockResolvedValue([{
        ...freshEvent('during-mount', 'While JavaScript was loading'),
        created_at: new Date(activation + 1_000).toISOString(),
      }])
      await start()
      expect(permit).not.toHaveBeenCalled()
      transition(true, 1, activation)
      expect(await screen.findByText('While JavaScript was loading')).toBeInTheDocument()
      expect(fetchForegroundNotificationEvents).toHaveBeenCalledWith('user-1', activation)
    })
    it('leaves the actual visible timeline available without generating a second attention surface', async () => {
      window.history.replaceState({}, '', '/?view=dms&conversation=c')
      const message = document.createElement('div')
      message.dataset.messageId = 'm'
      message.textContent = 'Already readable'
      message.getBoundingClientRect = () => ({ width: 40, height: 40, top: 10, bottom: 50, left: 10, right: 50 }) as DOMRect
      document.body.append(message)
      try {
        await start()
        await receive('natural-timeline')
        await waitFor(() => expect(confirmForegroundNotificationDisplay).toHaveBeenCalledWith(['natural-timeline']))
        expect(mockPlayCue).not.toHaveBeenCalled()
        expect(permit).not.toHaveBeenCalled()
        expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
        expect(screen.getByText('Already readable')).toBeInTheDocument()
      } finally { message.remove() }
    })
    it.each(['granted', 'system', 'wait'])('only sounds a live visible timeline after iPhone grants it (%s)', async outcome => {
      mockUiSounds = true
      permit.mockResolvedValue(outcome)
      window.history.replaceState({}, '', '/?view=dms&conversation=c')
      const message = document.createElement('div')
      message.dataset.messageId = 'm'
      message.textContent = 'Already readable'
      message.getBoundingClientRect = () => ({ width: 40, height: 40, top: 10, bottom: 50, left: 10, right: 50 }) as DOMRect
      document.body.append(message)
      try {
        await start()
        await receive('natural-timeline')
        await waitFor(() => expect(confirmForegroundNotificationDisplay).toHaveBeenCalledWith(['natural-timeline']))
        expect(mockPlayCue).not.toHaveBeenCalled()
        expect(permit).toHaveBeenCalledWith('user-1', 'natural-timeline')
        if (outcome === 'granted') expect(mockPlayTimelineCue).toHaveBeenCalledWith('message', expect.any(Function))
        else expect(mockPlayTimelineCue).not.toHaveBeenCalled()
        expect(screen.queryByTestId('notification-banner-v2')).toBeNull()
        expect(screen.getByText('Already readable')).toBeInTheDocument()
      } finally { message.remove() }
    })
  })

  it.each([
    ['full', NotificationCoordinatorProvider],
    ['streamlined', StreamlinedNotificationCoordinatorProvider],
  ] as const)('connects a real service worker hint to the %s listener and suppresses only the displayed alert', async (_edition, Provider) => {
    const serviceWorker = new EventTarget()
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker })
    render(<Provider><main>App</main></Provider>)
    await waitFor(() => expect(insertHandler).toBeDefined())
    await act(async () => insertHandler?.({ new: freshEvent('visible', 'Displayed DM') }))
    expect(await screen.findByText('Displayed DM')).toBeInTheDocument()
    const showNotification = jest.fn()
    const hint = jest.fn((data, ports) => {
      const message = new MessageEvent('message', { data })
      Object.defineProperty(message, 'ports', { value: ports })
      serviceWorker.dispatchEvent(message)
    })
    class Channel {
      port1 = { close() {}, onmessage: null as null | ((receipt: {data: unknown}) => void) }
      port2 = { close() {}, postMessage: (receipt: unknown) => this.port1.onmessage?.({ data: receipt }) }
    }
    const listeners: Record<string, (event: unknown) => void> = {}
    const origin = window.location.origin
    vm.runInNewContext(readFileSync('public/sw.js', 'utf8'), {
      URL, Promise, setTimeout, clearTimeout, MessageChannel: Channel,
      self: {
        location: { origin },
        addEventListener: (type: string, handler: (event: unknown) => void) => { listeners[type] = handler },
        registration: { showNotification },
        clients: { matchAll: async () => [{ url: origin, visibilityState: 'visible', postMessage: hint }] },
      },
    })
    const tasks: Promise<unknown>[] = []
    listeners.push({
      data: { json: () => ({ title: 'Displayed DM', data: { type: 'dm_message', eventId: 'visible' } }) },
      waitUntil: (p: Promise<unknown>) => tasks.push(p),
    })
    await Promise.all(tasks)
    expect(hint).toHaveBeenCalledWith(expect.objectContaining({
      version: 2, eventId: 'visible', data: { type: 'dm_message', eventId: 'visible' },
    }), expect.any(Array))
    expect(showNotification).not.toHaveBeenCalled()
  })

  describe.each([
    ['full', NotificationCoordinatorProvider],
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
