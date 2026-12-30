import { resolveWebPushPayload, recoveryNotificationTag } from '../supabase/functions/_shared/web-push-policy'

const fullPayload = {
  title: 'JJ', body: 'Private message text', image: 'https://public.example/preview.jpg',
  badgeCount: null,
  data: { type: 'dm_message', senderId: 'actor-1', conversationId: 'conversation-1',
    messageId: 'message-1', route: '/?view=dms&conversation=conversation-1', unreadCount: null },
}

test.each(['dm_message', 'group_message', 'reaction', 'shadow_pin_post', 'shadow_checkers_turn', 'presence_active'])(
  'private policy strips identity, text and media before provider transmission for %s', type => {
    const result = resolveWebPushPayload({ ...fullPayload, data: { ...fullPayload.data, type } },
      { notification_preview_mode: 'private' }, 'event-1')
    expect(result).toMatchObject({ title: 'New ShadowChat notification', body: 'Open ShadowChat to view it.',
      data: { eventId: 'event-1', messageId: 'message-1', route: fullPayload.data.route } })
    expect(JSON.stringify(result)).not.toContain('Private message text')
    expect(JSON.stringify(result)).not.toContain('actor-1')
    expect(result).not.toHaveProperty('image')
    expect(result).not.toHaveProperty('badgeCount')
    expect(result.data).not.toHaveProperty('unreadCount')
  },
)

test('sender-only keeps the identity title but strips content and media', () => {
  const result = resolveWebPushPayload(fullPayload, { notification_preview_mode: 'sender_only' }, undefined, { label: 'JJ', avatarUrl: null })
  expect(result).toMatchObject({ title: 'JJ', body: 'Open ShadowChat to view it.' })
  expect(result).not.toHaveProperty('image')
})

test('full preview honors media opt-out and preserves confirmed zero badges', () => {
  const result = resolveWebPushPayload({ ...fullPayload, badgeCount: 0 },
    { notification_preview_mode: 'full', notification_media_enabled: false })
  expect(result).toMatchObject({ title: 'JJ', body: 'Private message text', badgeCount: 0 })
  expect(result).not.toHaveProperty('image')
})

test('unknown preferences fail closed to a generic preview', () => {
  expect(resolveWebPushPayload(fullPayload, null)).toMatchObject({ title: 'New ShadowChat notification' })
})

test('recovered DM and reaction tags retain immediate clearing semantics', () => {
  expect(recoveryNotificationTag({ type: 'dm_message', entityId: 'm', conversationId: 'c' })).toBe('dm:c')
  expect(recoveryNotificationTag({ type: 'reaction', entityId: 'r', messageId: 'm', isDm: true })).toBe('reaction:dm:m')
  expect(recoveryNotificationTag({ type: 'reaction', entityId: 'r', messageId: 'm', isDm: false })).toBe('reaction:group:m')
})

test('only opted-in full previews carry a canonical portrait and only opted-in eligible events expose actions', () => {
  const actor = { label: 'Kai', avatarUrl: 'https://photo.invalid/actor.jpg' }
  for (const mode of ['full','private','sender_only'] as const) {
    for (const enabled of [true, false]) {
      const payload = resolveWebPushPayload(fullPayload, {
        notification_preview_mode: mode, notification_media_enabled: enabled, notification_quick_actions_enabled: enabled,
      }, 'event', actor)
      expect(payload.icon).toBe(mode === 'full' && enabled ? actor.avatarUrl : undefined)
      expect((payload.data as Record<string,unknown>).richActions).toEqual(mode !== 'private' && enabled ? ['mark_read'] : undefined)
      if (mode==='sender_only') expect(payload.title).toBe('Kai')
    }
  }
})

test('saved Hype tone overrides its shared category, while an explicit silent device choice always wins', () => {
  const hype = { ...fullPayload, data: { ...fullPayload.data, type: 'hype_event' } }
  const audio = {
    event_sounds: [{ event_type: 'hype_event', sound_id: 'hype_burst' }],
    category_sounds: [{ category_key: 'reactions_hype', sound_id: 'silent' }],
  }
  expect(resolveWebPushPayload(hype, { audio }).data).toMatchObject({ pushSilent: false, vibrationEnabled: true })
  expect(resolveWebPushPayload(hype, { audio: { ...audio, event_sounds: [] } }).data).toMatchObject({ pushSilent: true })
  const muted = resolveWebPushPayload(hype, {
    audio, notification_push_sounds_enabled: false, notification_push_vibration_enabled: false,
  })
  expect(muted.data).toMatchObject({ pushSilent: true, vibrationEnabled: false, previewMode: 'private' })
})

test('older account rows and stale rich payloads cannot opt a member into actions or bypass privacy', () => {
  const data = { ...fullPayload.data, richActions: ['mark_read'], envelopeV2: { content: 'stale secret' } }
  const payload = resolveWebPushPayload({ ...fullPayload, data, envelopeV2: data.envelopeV2 }, {}, 'event')
  expect(JSON.stringify(payload)).not.toContain('stale secret')
  expect(payload.data).not.toHaveProperty('richActions')
  expect(payload.data).toMatchObject({ previewMode: 'private' })
})
