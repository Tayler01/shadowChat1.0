const STATIC_ASSET_CACHE = 'shadowchat-static-assets-v5'
const STATIC_ASSET_CACHE_PREFIX = 'shadowchat-static-assets-'

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

const cleanupOldStaticAssetCaches = async () => {
  if (typeof caches === 'undefined' || !caches.keys || !caches.delete) {
    return
  }

  const cacheNames = await caches.keys()
  await Promise.all(
    cacheNames
      .filter((cacheName) => (
        cacheName.startsWith(STATIC_ASSET_CACHE_PREFIX) &&
        cacheName !== STATIC_ASSET_CACHE
      ))
      .map((cacheName) => caches.delete(cacheName))
  )
}

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    cleanupOldStaticAssetCaches(),
  ]))
})

// The recovery page ships with this worker. No app documents, auth
// callbacks, user data, or media are added to Cache Storage.
const OFFLINE_SCRIPT = '/.well-known/shadochat-offline-v1.js'
const offlinePage = () => new Response(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0c0c0e">
<title>Reconnect to ShadoChat</title>
<style>
* { box-sizing: border-box }
body { margin:0; background:#0c0c0e; color:#fffaf0; font:1rem/1.55 system-ui,sans-serif }
main { margin:auto; max-width:30rem; padding:max(12vh,env(safe-area-inset-top)) max(1.5rem,env(safe-area-inset-right)) max(2rem,env(safe-area-inset-bottom)) max(1.5rem,env(safe-area-inset-left)) }
strong { color:#f7ce7a }
h1 { font-size:1.75rem; line-height:1.15; margin:1rem 0 }
p { color:#d5d1c9 }
a { display:block; text-align:center; border-radius:1rem; padding:.85rem; margin-top:1.5rem; background:#f7ce7a; color:#19140b; font-weight:700; text-decoration:none }
a:focus-visible { outline:3px solid white; outline-offset:5px }
</style></head>
<body><main><strong>ShadoChat</strong><h1>Let’s reconnect</h1>
<p id="status" role="status">We couldn’t reach ShadoChat. Check your connection and try again.</p>
<a href="/">Try again</a></main><script src="${OFFLINE_SCRIPT}"></script></body></html>`, {
  headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  },
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === OFFLINE_SCRIPT && request.destination === 'script') {
    event.respondWith(new Response(`
      const update = () => {
        document.getElementById('status').textContent = navigator.onLine
          ? 'You’re connected to a network. Try opening ShadoChat again.'
          : 'You’re offline. Connect to Wi-Fi or mobile data, then try again.'
      }
      window.addEventListener('online', update)
      window.addEventListener('offline', update)
      if (!navigator.onLine) update()
    `, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' } }))
    return
  }
  if (request.mode !== 'navigate' || (url.pathname !== '/' && url.pathname !== '/index.html')) return
  event.respondWith(fetch(request).catch(offlinePage))
})

const normalizeBadgeCount = (value) => {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0
  }

  return Math.min(99, Math.floor(numeric))
}

const getPayloadBadgeCount = (payload) => {
  const count = payload.badgeCount ?? payload.unreadCount ?? payload.data?.badgeCount ?? payload.data?.unreadCount
  if (count === undefined || count === null) {
    return null
  }

  return normalizeBadgeCount(count)
}

const asObject = (value) => (
  value && typeof value === 'object' && !Array.isArray(value) ? value : {}
)

const asBoundedString = (value, maxLength) => (
  typeof value === 'string' && value.trim()
    ? value.trim().slice(0, maxLength)
    : null
)

const normalizeSameOriginRoute = (value) => {
  const candidate = asBoundedString(value, 1024)
  if (!candidate) return '/'
  try {
    const parsed = new URL(candidate, self.location.origin)
    if (
      parsed.origin !== self.location.origin ||
      !parsed.pathname.startsWith('/') ||
      parsed.pathname.startsWith('//')
    ) {
      return '/'
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return '/'
  }
}

const normalizeEnvelopeV2 = (payload) => {
  const data = asObject(payload.data)
  const candidate = asObject(
    payload.envelopeV2 ??
    data.envelopeV2 ??
    data.notificationEnvelopeV2
  )
  if (
    candidate.schemaVersion !== 2 ||
    typeof candidate.eventId !== 'string' ||
    typeof candidate.type !== 'string' ||
    typeof candidate.groupKey !== 'string'
  ) {
    return null
  }

  const expiresAt = Date.parse(candidate.expiresAt)
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
    return { expired: true }
  }

  const content = asObject(candidate.content)
  const actor = asObject(candidate.actor)
  const media = asObject(candidate.media)
  const eventIds = Array.isArray(candidate.eventIds)
    ? candidate.eventIds.filter(value => typeof value === 'string').slice(0, 32)
    : [candidate.eventId]
  const actionKeys = Array.isArray(candidate.actions)
    ? candidate.actions.filter(value => value === 'open' || value === 'mark_read')
    : []

  const privacy = candidate.privacy === 'full' || candidate.privacy === 'sender_only' ? candidate.privacy : 'private'
  return {
    expired: false,
    schemaVersion: 2,
    eventId: candidate.eventId,
    eventIds: eventIds.length ? eventIds : [candidate.eventId],
    type: candidate.type,
    category: asBoundedString(candidate.category, 64) || 'system',
    entityId: asBoundedString(candidate.entityId, 128),
    route: normalizeSameOriginRoute(candidate.route),
    groupKey: asBoundedString(candidate.groupKey, 160) || `notification:${candidate.eventId}`,
    priority: asBoundedString(candidate.priority, 16) || 'normal',
    title: privacy === 'full' ? asBoundedString(content.title, 120) || 'ShadoChat'
      : privacy === 'sender_only' ? asBoundedString(actor.label, 120) || 'ShadoChat' : 'ShadoChat',
    body: privacy === 'full' ? asBoundedString(content.body, 240) || '' : 'Open ShadoChat to view it.',
    icon: privacy === 'full' ? asBoundedString(actor.avatarUrl, 2048) : null,
    image: privacy === 'full' ? asBoundedString(media.thumbnailUrl, 2048) : null,
    actions: privacy === 'private' ? [] : actionKeys,
    soundId: asBoundedString(candidate.soundId, 64) || 'system_default',
    createdAt: asBoundedString(candidate.createdAt, 64),
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let badgeUpdateVersion = 0

const applyAppBadge = async (count) => {
  try {
    if (count > 0 && typeof self.navigator?.setAppBadge === 'function') {
      await self.navigator.setAppBadge(count)
    } else if (count === 0 && typeof self.navigator?.clearAppBadge === 'function') {
      await self.navigator.clearAppBadge()
    }
  } catch {
    // Badging is best-effort: install state and OS policy can still reject it.
  }
}

const updateAppBadge = async (count) => {
  badgeUpdateVersion += 1
  await applyAppBadge(count)
}

// Older recovered General alerts sometimes carried the parent and reply
// only in the route. Keep that scope for tray cleanup on upgrading clients.
const chatRouteIds = data => {
  const url = new URL(normalizeSameOriginRoute(data.envelopeV2?.route || data.route || data.url), self.location.origin)
  if (url.searchParams.get('view') !== 'chat') return {}
  return { messageId: url.searchParams.get('message'), threadId: url.searchParams.get('thread') }
}

const notificationMatchesClearRequest = (notification, request) => {
  const data = notification.data || {}
  const tag = notification.tag || ''
  const notificationType = data.type

  if (request.notificationType === 'dm_message') {
    const isDM =
      notificationType === 'dm_message' ||
      (notificationType === 'reaction' && data.isDm === true) ||
      tag.startsWith('dm:') ||
      tag.startsWith('bridge-dm:') ||
      tag.startsWith('reaction:dm:')

    if (!isDM) {
      return false
    }
  } else if (request.notificationType === 'group_message') {
    const isGroup =
      notificationType === 'group_message' ||
      notificationType === 'mention' ||
      notificationType === 'reply' ||
      (notificationType === 'reaction' && data.isDm !== true) ||
      tag.startsWith('group:') ||
      tag.startsWith('bridge-group:') ||
      tag.startsWith('reaction:group:')

    if (!isGroup) {
      return false
    }
  } else if (request.notificationType && notificationType !== request.notificationType) {
    return false
  }

  if (request.conversationId) {
    const conversationTagMatches =
      tag === `dm:${request.conversationId}` ||
      tag === `bridge-dm:${request.conversationId}`

    if (data.conversationId !== request.conversationId && !conversationTagMatches) {
      return false
    }
  }

  const routeIds = (!data.messageId || (request.threadId && !data.threadId)) ? chatRouteIds(data) : {}
  const messageId = data.messageId || routeIds.messageId
  if (request.messageId && messageId !== request.messageId) {
    return false
  }

  if (Array.isArray(request.messageIds) && request.messageIds.length > 0 && !request.messageIds.includes(messageId)) {
    return false
  }

  if (request.threadId && (data.threadId || routeIds.threadId) !== request.threadId) {
    return false
  }

  if (request.eventId && data.eventId !== request.eventId) {
    return false
  }

  if (request.imageId && data.imageId !== request.imageId) {
    return false
  }

  if (request.commentId && data.commentId !== request.commentId) {
    return false
  }

  if (request.matchId && (
    data.matchId || (notificationType === 'shadow_checkers_turn' ? data.entityId : null)
  ) !== request.matchId) {
    return false
  }

  if (request.invitationId && (
    data.invitationId || (notificationType === 'shadow_checkers_invite' ? data.entityId : null)
  ) !== request.invitationId) {
    return false
  }

  if (request.roomId && data.roomId !== request.roomId) {
    return false
  }

  return true
}

const clearNotifications = async (request = {}) => {
  if (!self.registration.getNotifications) {
    return
  }

  const notifications = await self.registration.getNotifications()
  notifications
    .filter((notification) => notificationMatchesClearRequest(notification, request))
    .forEach((notification) => notification.close())
}

const settleAppBadge = async (count) => {
  const normalizedCount = normalizeBadgeCount(count)
  badgeUpdateVersion += 1
  const settleVersion = badgeUpdateVersion
  await applyAppBadge(normalizedCount)

  if (normalizedCount === 0) {
    return
  }

  // iOS can wake a Home Screen web app service worker in stages after a push.
  // Keeping retries inside waitUntil gives the icon badge more chances to stick.
  await wait(650)
  if (settleVersion !== badgeUpdateVersion) {
    return
  }
  await applyAppBadge(normalizedCount)
  await wait(1800)
  if (settleVersion !== badgeUpdateVersion) {
    return
  }
  await applyAppBadge(normalizedCount)
}

// A visible tab may be on sign-in or have a suspended coordinator. Give the
// authenticated client a bounded opportunity to confirm this exact event.
const confirmForegroundPresentation = (clients, data, eventId) => {
  const type = 'SHADOWCHAT_FOREGROUND_PUSH_SUPPRESSED'
  const hint = eventId
    ? { type, version: 2, eventId, data: { type: data.type, eventId } }
    : { type, data }
  if (!eventId) {
    clients.forEach(client => client.postMessage?.(hint))
    // Legacy payloads without a canonical event cannot prove that a tab showed them.
    return Promise.resolve(false)
  }
  return new Promise(resolve => {
    const ports = []
    const finish = (displayed) => {
      clearTimeout(timer)
      ports.forEach(port => port.close())
      resolve(displayed)
    }
    const timer = setTimeout(() => finish(false), 1300)
    for (const client of clients) {
      if (typeof MessageChannel === 'undefined') { client.postMessage?.(hint); continue }
      const channel = new MessageChannel()
      ports.push(channel.port1)
      channel.port1.onmessage = ({ data: receipt }) => {
        if (receipt?.displayed === true && receipt.eventId === eventId) finish(true)
      }
      try { client.postMessage(hint, [channel.port2]) } catch { channel.port1.close() }
    }
  })
}

self.addEventListener('push', (event) => {
  let payload = {}

  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { title: 'Shadow Chat', body: event.data ? event.data.text() : '' }
  }

  event.waitUntil((async () => {
    const rawData = asObject(payload.data || payload)
    const envelopeV2 = normalizeEnvelopeV2(payload)
    const data = envelopeV2 ? Object.fromEntries(
      ['conversationId','messageId','threadId','imageId','commentId','matchId','invitationId','isDm','badgeCount','unreadCount']
        .filter(key => Object.prototype.hasOwnProperty.call(rawData, key)).map(key => [key, rawData[key]])
    ) : rawData
    if (envelopeV2?.expired) return
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const visibleAppClients = clients.filter((client) => {
      try {
        return client.visibilityState === 'visible' && new URL(client.url).origin === self.location.origin
      } catch {
        return false
      }
    })
    if (visibleAppClients.length && await confirmForegroundPresentation(
      visibleAppClients, { ...data, ...(envelopeV2 ? { eventId: envelopeV2.eventId, type: envelopeV2.type } : {}) }, envelopeV2?.eventId || data.eventId
    )) return

    const privateLegacy = !envelopeV2 && data.previewMode === 'private'
    const hiddenBody = privateLegacy || (!envelopeV2 && data.previewMode === 'sender_only')
    const title = envelopeV2 ? envelopeV2.title : privateLegacy ? 'ShadoChat' : payload.title || 'ShadoChat'
    const notificationData = envelopeV2
      ? {
          ...data,
          type: envelopeV2.type,
          eventId: envelopeV2.eventId,
          eventIds: envelopeV2.eventIds,
          entityId: envelopeV2.entityId,
          route: envelopeV2.route,
          url: envelopeV2.route,
          category: envelopeV2.category,
          envelopeV2,
        }
      : data
    const silent = rawData.pushSilent === true || envelopeV2?.soundId === 'silent'
    const options = {
      body: envelopeV2 ? envelopeV2.body : hiddenBody ? 'Open ShadoChat to view it.' : payload.body || '',
      icon: (envelopeV2 ? envelopeV2.icon : !hiddenBody && payload.icon) || '/icons/app-icon-192.png',
      badge: payload.badge || '/icons/badge.svg',
      image: (envelopeV2 ? envelopeV2.image : !hiddenBody && payload.image) || undefined,
      tag: envelopeV2?.groupKey || payload.tag || undefined,
      timestamp: envelopeV2?.createdAt
        ? Date.parse(envelopeV2.createdAt)
        : undefined,
      renotify: envelopeV2?.priority === 'urgent',
      silent,
      // The Notification API rejects any vibration pattern on a silent alert.
      ...(!silent && rawData.vibrationEnabled === false ? { vibrate: [] } : {}),
      actions: (envelopeV2 ? envelopeV2.actions.includes('mark_read') :
        data.previewMode !== 'private' && data.eventId && Array.isArray(data.richActions) && data.richActions.includes('mark_read'))
        ? [{ action: 'mark_read', title: 'Mark read' }]
        : undefined,
      data: notificationData,
    }

    const tasks = [self.registration.showNotification(title, options)]
    const badgeCount = getPayloadBadgeCount(payload)
    if (badgeCount !== null) {
      tasks.push(settleAppBadge(badgeCount))
    }
    await Promise.allSettled(tasks)
  })())
})

let nextClickIntent = 0

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const data = event.notification.data || {}
  const envelopeV2 = data.envelopeV2 && data.envelopeV2.schemaVersion === 2
    ? data.envelopeV2
    : null
  const action = event.action === 'mark_read' ? 'mark_read' : 'open'
  let targetUrl = envelopeV2
    ? normalizeSameOriginRoute(envelopeV2.route)
    : data.url || data.route || '/'
  if (!envelopeV2 && data.type === 'dm_message' && data.conversationId && data.messageId) {
    targetUrl = `/?view=dms&conversation=${encodeURIComponent(data.conversationId)}&message=${encodeURIComponent(data.messageId)}`
  } else if (!envelopeV2 && (
    (data.type === 'group_message' || data.type === 'mention' || data.type === 'reply') &&
    data.messageId
  )) {
    targetUrl = `/?view=chat&message=${encodeURIComponent(data.messageId)}`
  } else if (!envelopeV2 && data.type === 'reaction' && data.messageId) {
    targetUrl = data.isDm && data.conversationId
      ? `/?view=dms&conversation=${encodeURIComponent(data.conversationId)}&message=${encodeURIComponent(data.messageId)}`
      : `/?view=chat&message=${encodeURIComponent(data.messageId)}`
  } else if (!envelopeV2 && data.type === 'hype_event') {
    targetUrl = data.messageId
      ? `/?view=chat&message=${encodeURIComponent(data.messageId)}`
      : '/?view=chat'
  } else if (!envelopeV2 && data.type === 'presence_active') {
    targetUrl = '/?view=active-users'
  } else if (!envelopeV2 && (
    (data.type === 'shadow_pin_post' ||
      data.type === 'shadow_pin_comment' ||
      data.type === 'shadow_pin_reply') &&
    data.imageId
  )) {
    targetUrl = `/?view=pins&pin=${encodeURIComponent(data.imageId)}`
    if (data.type !== 'shadow_pin_post') {
      targetUrl += '&panel=comments'
      if (data.commentId) {
        targetUrl += `&comment=${encodeURIComponent(data.commentId)}`
      }
    }
  } else if (!envelopeV2 && data.type === 'shadow_checkers_turn' && data.matchId) {
    targetUrl = `/?view=games&experience=shadow-checkers&item=${encodeURIComponent(data.matchId)}`
  } else if (!envelopeV2 && data.type === 'shadow_checkers_invite' && data.invitationId) {
    targetUrl = `/?view=games&experience=shadow-checkers&invite=${encodeURIComponent(data.invitationId)}`
  }
  // Keep action parameters out of a warm tab's history. Only the navigation
  // fallback needs to carry them for a cold start or an older, silent client.
  const target = new URL(normalizeSameOriginRoute(targetUrl), self.location.origin)
  target.searchParams.delete('notificationAction')
  target.searchParams.delete('notificationEvents')
  if (target.searchParams.get('view') === 'chat' && target.searchParams.has('message')) {
    target.searchParams.delete('thread')
  }
  const eventId = envelopeV2?.eventId || data.eventId
  const ids = envelopeV2?.eventIds || data.eventIds
  const eventIds = [...new Set((Array.isArray(ids) ? ids : [eventId])
    .filter(value => typeof value === 'string' && value.length > 0))].slice(0, 32)
  const fallback = new URL(target.href)
  if (action === 'mark_read' && eventIds.length) {
    fallback.searchParams.set('notificationAction', 'mark_read')
    fallback.searchParams.set('notificationEvents', eventIds.join(','))
  }

  const sendClickIntent = (client) => {
    if (typeof MessageChannel === 'undefined' || typeof client.postMessage !== 'function') return Promise.resolve(false)
    const intentId = self.crypto?.randomUUID?.() || `${Date.now()}:${++nextClickIntent}`
    return new Promise(resolve => {
      const channel = new MessageChannel()
      const finish = (accepted) => {
        clearTimeout(timer)
        channel.port1.close()
        resolve(accepted)
      }
      const timer = setTimeout(() => finish(false), 1_300)
      channel.port1.onmessage = ({ data: receipt }) => {
        if (receipt?.accepted === true && receipt.intentId === intentId) finish(true)
      }
      try {
        // A distinct type keeps a pre-upgrade listener from also consuming it.
        client.postMessage({
          type: 'SHADOWCHAT_NOTIFICATION_INTENT_V2',
          intentId,
          expiresAt: Date.now() + 1_200,
          targetHref: target.href,
          action,
          eventId,
          eventIds,
        }, [channel.port2])
      } catch {
        finish(false)
      }
    })
  }

  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const candidates = clients.filter(client => {
      try {
        const url = new URL(client.url)
        return url.origin === self.location.origin && ['/', '/index.html'].includes(url.pathname)
      } catch { return false }
    })
    const client = candidates.find(item => item.focused) ||
      candidates.find(item => item.visibilityState === 'visible') || candidates[0]
    if (client) {
      try { await client.focus?.() } catch { /* A suspended tab can still accept navigation. */ }
      if (await sendClickIntent(client)) return
      if (client.navigate) {
        try {
          await client.navigate(fallback.href)
          return
        } catch { /* A closing tab needs a new window. */ }
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(fallback.href)
  })())
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting()
  } else if (event.data?.type === 'SHADOWCHAT_BADGE_UPDATE') {
    const task = updateAppBadge(event.data.count)
    if (event.waitUntil) {
      event.waitUntil(task)
    }
  } else if (event.data?.type === 'SHADOWCHAT_NOTIFICATIONS_CLEAR') {
    const task = clearNotifications(event.data)
    if (event.waitUntil) {
      event.waitUntil(task)
    }
  }
})
