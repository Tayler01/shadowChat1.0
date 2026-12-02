const mockSingle = jest.fn()
const mockSelect = jest.fn(() => ({ single: mockSingle }))
const mockUpsert = jest.fn(() => ({ select: mockSelect }))
const mockMaybeSingle = jest.fn()
const mockLookup = jest.fn(() => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }))
const mockFrom = jest.fn(() => ({ upsert: mockUpsert, select: mockLookup }))

jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: jest.fn(async () => ({
    from: mockFrom,
  })),
}))

import { fetchNotificationPreferences, getDefaultNotificationPreferences, upsertNotificationPreferences } from '../src/lib/push'

beforeEach(() => {
  jest.clearAllMocks()
  mockSingle.mockResolvedValue({
    data: {
      user_id: 'user-1',
      notifications_enabled: true,
      dm_enabled: true,
      mention_enabled: true,
      reply_enabled: true,
      reaction_enabled: true,
      group_enabled: true,
      hype_enabled: true,
      shadow_pin_new_post_enabled: true,
      shadow_pin_comment_enabled: true,
      shadow_pin_reply_enabled: true,
      connection_notifications_enabled: true,
      shado_live_in_app_enabled: true,
      presence_in_app_enabled: true,
      presence_push_enabled: true,
      presence_notification_scope: 'connections',
      badge_dm_enabled: true,
      badge_group_enabled: true,
      badge_interactions_enabled: true,
      badge_connections_enabled: true,
      badge_shadow_pin_enabled: true,
      general_chat_muted: false,
      quiet_hours_start: null,
      quiet_hours_end: null,
      quiet_hours_timezone: 'UTC',
      mute_until: null,
    },
    error: null,
  })
})

test('upserts only the changed preference and preserves the missing capability on older schemas', async () => {
  const row = await upsertNotificationPreferences('user-1', { group_enabled: true })

  expect(getDefaultNotificationPreferences('user-1').notification_quick_actions_enabled).toBe(false)
  expect(row).not.toHaveProperty('notification_quick_actions_enabled')
  expect(row).not.toHaveProperty('notification_push_sounds_enabled')
  expect(row).not.toHaveProperty('notification_push_vibration_enabled')
  expect(getDefaultNotificationPreferences('user-1')).toMatchObject({
    notification_push_sounds_enabled: true, notification_push_vibration_enabled: true,
  })
  expect(mockSelect).toHaveBeenCalledWith('*')

  expect(mockFrom).toHaveBeenCalledWith('notification_preferences')
  expect(mockUpsert).toHaveBeenCalledWith(
    {
      user_id: 'user-1',
      group_enabled: true,
    },
    { onConflict: 'user_id' }
  )
})

test('accepts opt-in only after confirmation and reports an unsupported write on older schemas', async () => {
  mockSingle.mockResolvedValueOnce({ data: { user_id: 'user-1', notification_quick_actions_enabled: true }, error: null })
  const confirmed = await upsertNotificationPreferences('user-1', { notification_quick_actions_enabled: true })
  expect(confirmed.notification_quick_actions_enabled).toBe(true)
  const unsupported = { code: 'PGRST204', message: 'Unknown notification_quick_actions_enabled column' }
  mockSingle.mockResolvedValueOnce({ data: null, error: unsupported })
  await expect(upsertNotificationPreferences('user-1', { notification_quick_actions_enabled: true })).rejects.toEqual(unsupported)
})

test('a new account takes the server default without writing a preview override', async () => {
  const defaults = getDefaultNotificationPreferences('user-1')
  expect(defaults.notification_preview_mode).toBe('full')
  mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null })
  mockSingle.mockResolvedValueOnce({ data: defaults, error: null })
  const preferences = await fetchNotificationPreferences('user-1')
  expect(preferences.notification_preview_mode).toBe('full')
  expect(mockUpsert).toHaveBeenCalledWith({ user_id: 'user-1' }, { onConflict: 'user_id' })
})

test.each(['private', 'sender_only', 'full'] as const)(
  'restores saved %s and keeps a mode change independent of the media setting',
  async mode => {
    const saved = { ...getDefaultNotificationPreferences('user-1'), notification_preview_mode: mode, notification_media_enabled: false }
    mockMaybeSingle.mockResolvedValueOnce({ data: saved, error: null })
    expect(await fetchNotificationPreferences('user-1')).toEqual(saved)
    expect(mockUpsert).not.toHaveBeenCalled()
    const next = mode === 'private' ? 'full' : 'private'
    mockSingle.mockResolvedValueOnce({ data: { ...saved, notification_preview_mode: next }, error: null })
    const updated = await upsertNotificationPreferences('user-1', { notification_preview_mode: next })
    expect(mockUpsert).toHaveBeenCalledWith({ user_id: 'user-1', notification_preview_mode: next }, { onConflict: 'user_id' })
    expect(updated).toMatchObject({ notification_preview_mode: next, notification_media_enabled: false })
  },
)
