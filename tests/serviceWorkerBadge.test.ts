import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { acceptNotificationClick, foregroundPushEventId } from '../src/lib/webNotificationBridge'

type ListenerMap = Record<string, (event: any) => void>

const flushPromises = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

const loadServiceWorker = (options: { caches?: unknown; messageChannel?: unknown; origin?: string } = {}) => {
  const listeners: ListenerMap = {}
  const setAppBadge = jest.fn().mockResolvedValue(undefined)
  const clearAppBadge = jest.fn().mockResolvedValue(undefined)
  const notifications: Array<{
    close: jest.Mock
    data?: Record<string, unknown>
    tag?: string
  }> = []

  const selfMock = {
    addEventListener: jest.fn((type: string, listener: (event: any) => void) => {
      listeners[type] = listener
    }),
    clients: {
      claim: jest.fn().mockResolvedValue(undefined),
      matchAll: jest.fn().mockResolvedValue([]),
      openWindow: jest.fn().mockResolvedValue(undefined),
    },
    location: {
      origin: options.origin ?? 'https://shadowchat.test',
    },
    navigator: {
      setAppBadge,
      clearAppBadge,
    },
    registration: {
      getNotifications: jest.fn().mockImplementation(() => Promise.resolve(notifications)),
      showNotification: jest.fn().mockResolvedValue(undefined),
    },
    skipWaiting: jest.fn().mockResolvedValue(undefined),
  }

  const context = vm.createContext({
    caches: options.caches,
    MessageChannel: options.messageChannel,
    clearTimeout,
    navigator: selfMock.navigator,
    Promise,
    self: selfMock,
    setTimeout,
    URL,
  })

  vm.runInContext(readFileSync('public/sw.js', 'utf8'), context)

  return {
    clearAppBadge,
    clients: selfMock.clients,
    listeners,
    notifications,
    showNotification: selfMock.registration.showNotification,
    setAppBadge,
  }
}

describe('service worker app badge handling', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('applies push badge counts in the worker and clears them on page sync', async () => {
    const { clearAppBadge, listeners, setAppBadge } = loadServiceWorker()
    const pending: Promise<unknown>[] = []

    listeners.push({
      data: {
        json: () => ({
          badgeCount: 1,
          body: 'New DM',
          title: 'Shadow Chat',
          type: 'dm_message',
        }),
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await flushPromises()
    expect(setAppBadge).toHaveBeenCalledWith(1)

    listeners.message({
      data: {
        count: 0,
        type: 'SHADOWCHAT_BADGE_UPDATE',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await flushPromises()
    expect(clearAppBadge).toHaveBeenCalledTimes(1)

    await jest.advanceTimersByTimeAsync(3000)
    await Promise.allSettled(pending)

    expect(setAppBadge).toHaveBeenCalled()
    expect(clearAppBadge).toHaveBeenCalledTimes(1)
  })

  it('uses the latest capped badge count during repeated pushes', async () => {
    const { listeners, setAppBadge } = loadServiceWorker()
    const pending: Promise<unknown>[] = []

    const pushBadge = (count: number) => {
      listeners.push({
        data: {
          json: () => ({
            badgeCount: count,
            body: 'New DM',
            title: 'Shadow Chat',
            type: 'dm_message',
          }),
        },
        waitUntil: (task: Promise<unknown>) => pending.push(task),
      })
    }

    pushBadge(1)
    await flushPromises()
    pushBadge(120)
    await flushPromises()

    await jest.advanceTimersByTimeAsync(3000)
    await Promise.allSettled(pending)

    expect(setAppBadge).toHaveBeenCalledWith(1)
    expect(setAppBadge).toHaveBeenCalledWith(99)
  })

  it('keeps legacy push visible when its event cannot be confirmed by the open tab', async () => {
    const { clients, listeners, showNotification } = loadServiceWorker()
    const postMessage = jest.fn()
    clients.matchAll.mockResolvedValueOnce([{
      url: 'https://shadowchat.test/?view=chat',
      visibilityState: 'visible',
      postMessage,
    }])
    const pending: Promise<unknown>[] = []

    listeners.push({
      data: {
        json: () => ({
          title: 'New DM',
          data: { type: 'dm_message', url: '/?view=dms' },
        }),
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)
    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(postMessage).toHaveBeenCalledWith({
      type: 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED',
      data: { type: 'dm_message', url: '/?view=dms' },
    })
  })

  it.each(['displayed','wrong event','no response'])('requires matching confirmation from a visible tab: %s', async scenario => {
    class Channel {
      port1 = { close() {}, onmessage: null as null | ((receipt: {data: unknown}) => void) }
      port2 = { postMessage: (receipt: unknown) => this.port1.onmessage?.({ data: receipt }) }
    }
    const { clients, listeners, showNotification } = loadServiceWorker({ messageChannel: Channel })
    const postMessage = jest.fn((_hint, [port]) => {
      if (scenario !== 'no response') port.postMessage({ displayed: true, eventId: scenario === 'displayed' ? 'event' : 'wrong' })
    })
    clients.matchAll.mockResolvedValueOnce([{ url:'https://shadowchat.test/?view=chat',visibilityState:'visible',postMessage }])
    const pending: Promise<unknown>[] = []
    listeners.push({ data: { json: () => ({ title: 'New message', data: { type:'dm_message',eventId:'event' } }) },
      waitUntil: (task: Promise<unknown>) => pending.push(task) })
    await flushPromises()
    await jest.advanceTimersByTimeAsync(1400)
    await Promise.all(pending)
    expect(showNotification).toHaveBeenCalledTimes(scenario === 'displayed' ? 0 : 1)
  })

  it.each([
    [true, true, true], [true, false, true], [false, false, false], [false, true, false],
  ])('honors saved browser audio and vibration without hiding the alert', async (pushSilent, vibrationEnabled, expectedSilent) => {
    const { listeners, showNotification } = loadServiceWorker()
    const pending: Promise<unknown>[] = []
    listeners.push({ data: { json: () => ({ title: 'Update', data: { type:'dm_message', pushSilent, vibrationEnabled } }) },
      waitUntil: (task: Promise<unknown>) => pending.push(task) })
    await Promise.all(pending)
    expect(showNotification).toHaveBeenCalledTimes(1)
    const options = (showNotification.mock.calls as unknown as [string,NotificationOptions][])[0][1]
    expect(options.silent).toBe(expectedSilent)
    if (pushSilent || vibrationEnabled) expect(options).not.toHaveProperty('vibrate')
    else expect(options).toHaveProperty('vibrate',[])
  })

  it('groups same-minute Hype pushes while keeping the exact event and destination for each tap', async () => {
    const { listeners, showNotification } = loadServiceWorker()
    for (const id of ['one', 'two']) {
      const pending: Promise<unknown>[] = []
      listeners.push({
        data: { json: () => ({ title: 'Hype', tag: 'hype:30102030',
          data: { type: 'hype_event', eventId: id, messageId: 'message-' + id } }) },
        waitUntil: (task: Promise<unknown>) => pending.push(task),
      })
      await Promise.all(pending)
      expect(showNotification).toHaveBeenLastCalledWith('Hype', expect.objectContaining({
        tag: 'hype:30102030', renotify: false, data: expect.objectContaining({ eventId: id, messageId: 'message-' + id }),
      }))
    }
    expect(showNotification).toHaveBeenCalledTimes(2)
  })

  it('renders a current v2 envelope with rich media, grouping, and mark-read action', async () => {
    const { listeners, showNotification } = loadServiceWorker()
    const pending: Promise<unknown>[] = []
    const createdAt = new Date().toISOString()

    listeners.push({
      data: {
        json: () => ({
          envelopeV2: {
            schemaVersion: 2,
            eventId: 'event-rich',
            eventIds: ['event-rich'],
            type: 'shadow_pin_post',
            category: 'shadow_pin',
            entityId: 'pin-1',
            route: '/?view=pins&pin=pin-1',
            groupKey: 'pin:pin-1',
            priority: 'normal',
            privacy: 'full',
            actor: {
              avatarUrl: 'https://cdn.example.com/avatar.jpg',
            },
            content: {
              title: 'New pin from JJ',
              body: 'Night flight',
            },
            media: {
              thumbnailUrl: 'https://cdn.example.com/pin.jpg',
            },
            actions: ['open', 'mark_read'],
            soundId: 'pin_shutter',
            createdAt,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
        }),
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)

    expect(showNotification).toHaveBeenCalledWith(
      'New pin from JJ',
      expect.objectContaining({
        body: 'Night flight',
        icon: 'https://cdn.example.com/avatar.jpg',
        image: 'https://cdn.example.com/pin.jpg',
        tag: 'pin:pin-1',
        timestamp: Date.parse(createdAt),
        actions: [{ action: 'mark_read', title: 'Mark read' }],
        data: expect.objectContaining({
          eventId: 'event-rich',
          route: '/?view=pins&pin=pin-1',
        }),
      }),
    )
  })

  it('does not rehydrate redacted content, photos, or actions from a mixed legacy payload', async () => {
    const { listeners, showNotification } = loadServiceWorker()
    const pending: Promise<unknown>[] = []
    listeners.push({ data: { json: () => ({
      title: 'Old sender', body: 'Private message', icon: 'sensitive-avatar', image: 'sensitive-media',
      data: { richActions: ['mark_read'], envelopeV2: {
        schemaVersion: 2, type: 'dm_message', eventId: 'event', groupKey: 'dm:fixture', privacy: 'private',
        actor: { avatarUrl: 'private-avatar' }, media: { thumbnailUrl: 'private-preview' },
        actions: ['mark_read'], content: {title:'Alex',body:'Hidden text'},
      } },
    }) }, waitUntil: (task: Promise<unknown>) => pending.push(task) })
    await Promise.all(pending)
    expect(showNotification).toHaveBeenCalledWith('ShadoChat',expect.objectContaining({
      body:'Open ShadoChat to view it.', icon:'/icons/app-icon-192.png',image:undefined,actions:undefined,
    }))
  })

  it('drops an expired v2 envelope instead of creating a stale tray item', async () => {
    const { listeners, showNotification } = loadServiceWorker()
    const pending: Promise<unknown>[] = []

    listeners.push({
      data: {
        json: () => ({
          envelopeV2: {
            schemaVersion: 2,
            eventId: 'event-expired',
            type: 'dm_message',
            groupKey: 'dm:one',
            expiresAt: new Date(Date.now() - 1_000).toISOString(),
          },
        }),
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('routes v2 mark-read actions through navigation alone when a channel is unavailable', async () => {
    const { clients, listeners } = loadServiceWorker()
    const postMessage = jest.fn()
    const focus = jest.fn().mockResolvedValue(undefined)
    const navigate = jest.fn().mockResolvedValue(null)
    clients.matchAll.mockResolvedValueOnce([{
      url: 'https://shadowchat.test/?view=chat',
      postMessage,
      focus,
      navigate,
    }])
    const pending: Promise<unknown>[] = []

    listeners.notificationclick({
      action: 'mark_read',
      notification: {
        close: jest.fn(),
        data: {
          envelopeV2: {
            schemaVersion: 2,
            eventId: 'event-a',
            eventIds: ['event-a', 'event-b'],
            route: '/?view=dms&conversation=conversation-a',
          },
        },
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)

    expect(navigate).toHaveBeenCalledWith(
      expect.stringContaining(
        'notificationAction=mark_read&notificationEvents=event-a%2Cevent-b',
      ),
    )
    expect(postMessage).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalled()
  })

  it('confines legacy notification routes to the ShadowChat origin', async () => {
    const { clients, listeners } = loadServiceWorker()
    const pending: Promise<unknown>[] = []

    listeners.notificationclick({
      notification: {
        close: jest.fn(),
        data: {
          type: 'system',
          url: 'https://malicious.example/phish',
        },
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)

    expect(clients.openWindow).toHaveBeenCalledWith('https://shadowchat.test/')
  })

  it('closes only DM notifications for the conversation that was read', async () => {
    const { listeners, notifications } = loadServiceWorker()
    const closeReadConversation = jest.fn()
    const closeOtherConversation = jest.fn()
    const closeGroup = jest.fn()
    const pending: Promise<unknown>[] = []

    notifications.push(
      {
        close: closeReadConversation,
        data: {
          conversationId: 'conversation-a',
          messageId: 'message-a',
          type: 'dm_message',
        },
        tag: 'dm:conversation-a',
      },
      {
        close: closeOtherConversation,
        data: {
          conversationId: 'conversation-b',
          messageId: 'message-b',
          type: 'dm_message',
        },
        tag: 'dm:conversation-b',
      },
      {
        close: closeGroup,
        data: {
          messageId: 'group-message',
          type: 'group_message',
        },
        tag: 'group:global',
      }
    )

    listeners.message({
      data: {
        conversationId: 'conversation-a',
        notificationType: 'dm_message',
        type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)

    expect(closeReadConversation).toHaveBeenCalledTimes(1)
    expect(closeOtherConversation).not.toHaveBeenCalled()
    expect(closeGroup).not.toHaveBeenCalled()
  })

  it('closes group notifications without closing DM notifications', async () => {
    const { listeners, notifications } = loadServiceWorker()
    const closeGroup = jest.fn()
    const closeBridgeGroup = jest.fn()
    const closeDM = jest.fn()
    const closeUnknown = jest.fn()
    const pending: Promise<unknown>[] = []

    notifications.push(
      {
        close: closeGroup,
        data: {
          messageId: 'group-message-a',
          type: 'group_message',
        },
        tag: 'group:group-message-a',
      },
      {
        close: closeBridgeGroup,
        data: {
          messageId: 'group-message-b',
          type: 'group_message',
        },
        tag: 'bridge-group:group-message-b',
      },
      {
        close: closeDM,
        data: {
          conversationId: 'conversation-a',
          messageId: 'dm-message-a',
          type: 'dm_message',
        },
        tag: 'dm:conversation-a',
      },
      {
        close: closeUnknown,
        data: {},
        tag: 'misc',
      }
    )

    listeners.message({
      data: {
        notificationType: 'group_message',
        type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)

    expect(closeGroup).toHaveBeenCalledTimes(1)
    expect(closeBridgeGroup).toHaveBeenCalledTimes(1)
    expect(closeDM).not.toHaveBeenCalled()
    expect(closeUnknown).not.toHaveBeenCalled()
  })

  it('closes only the presented message ids when advancing a partial read cursor', async () => {
    const { listeners, notifications } = loadServiceWorker()
    const closePresented = jest.fn()
    const closeStillUnread = jest.fn()
    const pending: Promise<unknown>[] = []

    notifications.push(
      { close: closePresented, data: { messageId: 'm-seen', type: 'group_message' }, tag: 'group:m-seen' },
      { close: closeStillUnread, data: { messageId: 'm-new', type: 'group_message' }, tag: 'group:m-new' }
    )
    listeners.message({
      data: {
        messageIds: ['m-seen'],
        notificationType: 'group_message',
        type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)
    expect(closePresented).toHaveBeenCalledTimes(1)
    expect(closeStillUnread).not.toHaveBeenCalled()
  })

  it('closes only the requested Shadow Checkers turn notification', async () => {
    const { listeners, notifications } = loadServiceWorker()
    const closeRequested = jest.fn()
    const closeOther = jest.fn()
    const pending: Promise<unknown>[] = []

    notifications.push(
      {
        close: closeRequested,
        data: { eventId: 'event-a', matchId: 'match-a', type: 'shadow_checkers_turn' },
        tag: 'shadow-checkers-turn:match-a',
      },
      {
        close: closeOther,
        data: { eventId: 'event-b', matchId: 'match-b', type: 'shadow_checkers_turn' },
        tag: 'shadow-checkers-turn:match-b',
      }
    )

    listeners.message({
      data: {
        eventId: 'event-a',
        matchId: 'match-a',
        notificationType: 'shadow_checkers_turn',
        type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)
    expect(closeRequested).toHaveBeenCalledTimes(1)
    expect(closeOther).not.toHaveBeenCalled()
  })

  it('closes a v2 Shadow Checkers turn by its entity id and exact event id', async () => {
    const { listeners, notifications } = loadServiceWorker()
    const closeRequested = jest.fn()
    const closeNewerTurn = jest.fn()
    const pending: Promise<unknown>[] = []

    notifications.push(
      {
        close: closeRequested,
        data: { eventId: 'event-a', entityId: 'match-a', type: 'shadow_checkers_turn' },
        tag: 'checkers:match-a',
      },
      {
        close: closeNewerTurn,
        data: { eventId: 'event-b', entityId: 'match-a', type: 'shadow_checkers_turn' },
        tag: 'checkers:match-a',
      },
    )
    listeners.message({
      data: {
        eventId: 'event-a',
        matchId: 'match-a',
        notificationType: 'shadow_checkers_turn',
        type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)
    expect(closeRequested).toHaveBeenCalledTimes(1)
    expect(closeNewerTurn).not.toHaveBeenCalled()
  })

  it('closes only notifications for the Shado Live room that was opened', async () => {
    const { listeners, notifications } = loadServiceWorker()
    const closeRequested = jest.fn()
    const closeOther = jest.fn()
    const pending: Promise<unknown>[] = []

    notifications.push(
      {
        close: closeRequested,
        data: { eventId: 'live-a', roomId: 'room-a', type: 'shado_live_room_started' },
        tag: 'shado-live:room-a',
      },
      {
        close: closeOther,
        data: { eventId: 'live-b', roomId: 'room-b', type: 'shado_live_room_started' },
        tag: 'shado-live:room-b',
      }
    )

    listeners.message({
      data: {
        roomId: 'room-a',
        type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)
    expect(closeRequested).toHaveBeenCalledTimes(1)
    expect(closeOther).not.toHaveBeenCalled()
  })

  it('classifies targeted and reaction notifications by their active chat surface', async () => {
    const { listeners, notifications } = loadServiceWorker()
    const closeMention = jest.fn()
    const closeReply = jest.fn()
    const closeGroupReaction = jest.fn()
    const closeDmReaction = jest.fn()
    const pending: Promise<unknown>[] = []

    notifications.push(
      { close: closeMention, data: { type: 'mention', messageId: 'm1' }, tag: 'group:m1' },
      { close: closeReply, data: { type: 'reply', messageId: 'm2' }, tag: 'group:m2' },
      { close: closeGroupReaction, data: { type: 'reaction', isDm: false, messageId: 'm3' }, tag: 'reaction:group:m3' },
      { close: closeDmReaction, data: { type: 'reaction', isDm: true, conversationId: 'c1', messageId: 'm4' }, tag: 'reaction:dm:m4' }
    )

    listeners.message({
      data: {
        notificationType: 'group_message',
        type: 'SHADOWCHAT_NOTIFICATIONS_CLEAR',
      },
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)

    expect(closeMention).toHaveBeenCalledTimes(1)
    expect(closeReply).toHaveBeenCalledTimes(1)
    expect(closeGroupReaction).toHaveBeenCalledTimes(1)
    expect(closeDmReaction).not.toHaveBeenCalled()
  })

  it('cleans up old static asset caches on activation', async () => {
    const caches = {
      delete: jest.fn().mockResolvedValue(true),
      keys: jest.fn().mockResolvedValue([
        'shadowchat-static-assets-v0',
        'shadowchat-static-assets-v1',
        'other-cache',
      ]),
    }
    const { listeners } = loadServiceWorker({ caches })
    const pending: Promise<unknown>[] = []

    listeners.activate({
      waitUntil: (task: Promise<unknown>) => pending.push(task),
    })

    await Promise.allSettled(pending)

    expect(caches.delete).toHaveBeenCalledTimes(2)
    expect(caches.delete).toHaveBeenCalledWith('shadowchat-static-assets-v0')
    expect(caches.delete).toHaveBeenCalledWith('shadowchat-static-assets-v1')
  })
})

describe('versioned worker to app handoff', () => {
  class Channel {
    port1 = { close() {}, onmessage: null as null | ((receipt: {data: unknown}) => void) }
    port2 = { close() {}, postMessage: (receipt: unknown) => this.port1.onmessage?.({ data: receipt }) }
  }

  it('accepts the deployed nested hint, the top-level id and a matching v2 hint only', () => {
    const type = 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED'
    expect(foregroundPushEventId({ type, data: { eventId: 'a' } })).toBe('a')
    expect(foregroundPushEventId({ type, eventId: 'a' })).toBe('a')
    expect(foregroundPushEventId({ type, version: 2, data: { eventId: 'a' }, eventId: 'a' })).toBe('a')
    expect(foregroundPushEventId({ type, version: 2, data: { eventId: 'a' }, eventId: 'b' })).toBeNull()
    expect(foregroundPushEventId({ type, version: 3, eventId: 'a' })).toBeNull()
  })

  it('routes and applies a warm action once without refreshing the app or replaying URL actions', async () => {
    const { clients, listeners } = loadServiceWorker({ messageChannel: Channel, origin: window.location.origin })
    const apply = jest.fn()
    const postMessage = jest.fn((data, ports) => {
      const event = { data, ports } as MessageEvent
      acceptNotificationClick(event, apply)
      acceptNotificationClick(event, apply)
    })
    const navigate = jest.fn()
    const focus = jest.fn()
    const otherTab = jest.fn()
    clients.matchAll.mockResolvedValueOnce([
      { url:window.location.href,visibilityState:'hidden',postMessage:otherTab },
      { url:window.location.href,visibilityState:'visible',postMessage,navigate,focus },
    ])
    const pending: Promise<unknown>[] = []
    listeners.notificationclick({
      action:'mark_read',
      notification: { close:jest.fn(), data:{
        envelopeV2:{schemaVersion:2,eventId:'a',eventIds:['a','a','b'],route:'/?view=chat&thread=root&message=reply'},
      } },
      waitUntil:(task: Promise<unknown>)=>pending.push(task),
    })
    await Promise.all(pending)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0].search).toBe('?view=chat&message=reply')
    expect(apply.mock.calls[0][1]).toEqual(['a','b'])
    expect(focus).toHaveBeenCalledTimes(1)
    expect(otherTab).not.toHaveBeenCalled()
    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
    expect(clients.openWindow).not.toHaveBeenCalled()
  })

  it('a suspended tab navigates once and its expired handoff cannot consume the action again', async () => {
    jest.useFakeTimers()
    try {
      const { clients,listeners }=loadServiceWorker({messageChannel:Channel,origin:window.location.origin})
      const postMessage=jest.fn()
      const navigate=jest.fn()
      clients.matchAll.mockResolvedValue([{url:window.location.href,postMessage,navigate,focus:jest.fn()}])
      const pending:Promise<unknown>[]=[]
      listeners.notificationclick({
        action:'mark_read',notification:{close:jest.fn(),data:{type:'dm_message',eventId:'a',conversationId:'c',messageId:'m'}},
        waitUntil:(p:Promise<unknown>)=>pending.push(p),
      })
      await jest.advanceTimersByTimeAsync(1500)
      await Promise.all(pending)
      const [data,ports]=postMessage.mock.calls[0]
      const apply=jest.fn()
      acceptNotificationClick({data,ports} as MessageEvent,apply)
      expect(apply).not.toHaveBeenCalled()
      expect(navigate).toHaveBeenCalledTimes(1)
      expect(navigate).toHaveBeenCalledWith(expect.stringContaining('?view=dms&conversation=c&message=m&notificationAction=mark_read&notificationEvents=a'))
    } finally { jest.useRealTimers() }
  })

  it('matches legacy recovery reply identifiers from a same-origin route without clearing unrelated messages', async () => {
    const {listeners,notifications}=loadServiceWorker()
    const pending:Promise<unknown>[]=[]
    const closeSeen=jest.fn(),closeOther=jest.fn(),closeNew=jest.fn(),closeForeign=jest.fn()
    notifications.push(
      {close:closeSeen,data:{type:'reply',route:'/?view=chat&thread=one&message=seen'}},
      {close:closeOther,data:{type:'reply',route:'/?view=chat&thread=two&message=seen'}},
      {close:closeNew,data:{type:'reply',route:'/?view=chat&thread=one&message=new'}},
      {close:closeForeign,data:{type:'reply',route:'https://elsewhere.invalid/?view=chat&thread=one&message=seen'}},
    )
    listeners.message({data:{type:'SHADOWCHAT_NOTIFICATIONS_CLEAR',messageIds:['seen'],threadId:'one',notificationType:'group_message'},
      waitUntil:(p:Promise<unknown>)=>pending.push(p)})
    await Promise.all(pending)
    expect(closeSeen).toHaveBeenCalledTimes(1)
    expect(closeOther).not.toHaveBeenCalled()
    expect(closeNew).not.toHaveBeenCalled()
    expect(closeForeign).not.toHaveBeenCalled()
  })
})
