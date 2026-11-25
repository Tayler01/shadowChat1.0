/** Resolve lock-screen policy before handing a payload to the push provider. */
export type WebPushPresentationPreferences = {
  notification_preview_mode?: 'full' | 'sender_only' | 'private'
  notification_media_enabled?: boolean
  notification_quick_actions_enabled?: boolean
}

export const resolveWebPushPayload = (
  payload: Record<string, unknown>,
  preferences: WebPushPresentationPreferences | null | undefined,
  eventId?: string,
  actor?: { label: string; avatarUrl: string | null } | null,
) => {
  const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? { ...payload.data as Record<string, unknown> } : {}
  const resolved: Record<string, unknown> = { ...payload, data }
  const candidate = preferences?.notification_preview_mode
  const mode = candidate === 'full' || candidate === 'sender_only' ? candidate : 'private'
  // Send only canonical routing metadata, never an older nested presentation that could override current privacy.
  delete resolved.envelopeV2
  delete data.envelopeV2
  delete data.notificationEnvelopeV2
  delete resolved.icon
  delete data.richActions
  data.previewMode = mode
  if (mode === 'full' && preferences?.notification_media_enabled !== false && actor?.avatarUrl) resolved.icon = actor.avatarUrl
  if (mode === 'sender_only') resolved.title = actor?.label || 'ShadoChat'
  if (eventId && mode !== 'private' && preferences?.notification_quick_actions_enabled === true &&
      ['dm_message', 'group_message', 'mention', 'reply', 'reaction', 'hype_event', 'shadow_pin_post', 'shadow_pin_comment',
        'shadow_pin_reply', 'connection_request', 'connection_accepted', 'presence_active'].includes(String(data.type))) {
    data.richActions = ['mark_read']
  }
  if (eventId) data.eventId = eventId
  if (mode !== 'full') {
    resolved.body = 'Open ShadowChat to view it.'
    for (const key of ['body', 'title', 'content', 'preview', 'body_preview', 'actor', 'sender', 'profile', 'envelopeV2', 'notificationEnvelopeV2']) delete data[key]
    delete resolved.envelopeV2
    if (mode === 'private') {
      resolved.title = 'New ShadowChat notification'
      for (const key of ['senderId', 'actorId', 'sender_id', 'actor_id']) delete data[key]
    }
  }
  if (mode !== 'full' || preferences?.notification_media_enabled === false) {
    delete resolved.icon
    delete resolved.image
    for (const key of ['avatarUrl', 'thumbnailUrl', 'image', 'icon', 'media']) delete data[key]
  }
  // An unknown aggregate must not erase a previously confirmed launcher count.
  for (const record of [resolved, data]) {
    for (const key of ['badgeCount', 'unreadCount']) {
      if (record[key] === null || record[key] === undefined) delete record[key]
    }
  }
  return resolved
}

export const recoveryNotificationTag = (event: {
  type: string; entityId: string; conversationId?: string | null;
  messageId?: string | null; isDm?: boolean; moveCount?: number;
}) => {
  if (event.type === 'dm_message' && event.conversationId) return `dm:${event.conversationId}`
  if (event.type === 'reaction' && event.messageId) return `reaction:${event.isDm ? 'dm' : 'group'}:${event.messageId}`
  if (event.type === 'shadow_checkers_turn') return `shadow-checkers-turn:${event.entityId}:${event.moveCount}`
  return `notification:${event.type}:${event.entityId}`
}
