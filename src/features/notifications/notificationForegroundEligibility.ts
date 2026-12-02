import type { NotificationEventRecord } from './notificationModel'

export const isNotificationPresentationCandidate = (
  event: NotificationEventRecord,
  visibleSinceMs: number,
  nowMs = Date.now(),
) => {
  // The invitation host presents Join/Decline; the generic banner would be a duplicate.
  if (event.type === 'shadow_checkers_invite') return false
  if (
    event.read_at ||
    event.presented_at ||
    event.resolved_at
  ) {
    return false
  }

  const createdAt = Date.parse(event.created_at)
  const expiresAt = Date.parse(event.presentation_expires_at)
  return (
    Number.isFinite(createdAt) &&
    Number.isFinite(expiresAt) &&
    createdAt >= visibleSinceMs &&
    expiresAt > nowMs
  )
}

const canonicalSearch = (url: URL) => (
  [...url.searchParams.entries()]
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => (
      leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue)
    ))
    .map(([key, value]) => `${key}=${value}`)
    .join('&')
)

export const isNotificationSourceActive = (
  route: string,
  currentHref: string,
) => {
  const expected = new URL(route, currentHref)
  const current = new URL(currentHref)
  if (
    expected.pathname === current.pathname &&
    canonicalSearch(expected) === canonicalSearch(current)
  ) {
    return true
  }

  const expectedView = expected.searchParams.get('view') ?? 'chat'
  const currentView = current.searchParams.get('view') ?? 'chat'
  if (expectedView !== currentView) return false

  if (expectedView === 'dms') {
    const expectedConversation = expected.searchParams.get('conversation')
    return Boolean(
      expectedConversation &&
      expectedConversation === current.searchParams.get('conversation'),
    )
  }

  if (expectedView === 'chat') {
    const expectedThread = expected.searchParams.get('thread')
    const currentThread = current.searchParams.get('thread')
    return expectedThread ? expectedThread === currentThread : !currentThread
  }

  if (expectedView === 'pins') {
    const expectedPin = expected.searchParams.get('pin')
    const expectedComment = expected.searchParams.get('comment')
    const currentPin = current.searchParams.get('pin')
    const currentComment = current.searchParams.get('comment')
    if (!expectedPin) return !currentPin
    if (expectedPin !== currentPin) return false
    return expectedComment ? expectedComment === currentComment : true
  }

  if (expectedView === 'games') {
    return (
      expected.searchParams.get('experience') === current.searchParams.get('experience') &&
      (
        !expected.searchParams.get('item') ||
        expected.searchParams.get('item') === current.searchParams.get('item')
      )
    )
  }

  if (expectedView === 'active-users' || expectedView === 'weather' || expectedView === 'catchup') {
    return true
  }

  return false
}
