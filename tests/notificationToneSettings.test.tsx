import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StreamlinedNotificationTones } from '../src/streamlined/components/StreamlinedNotificationTones'
import { fetchNotificationEventPresentationPreferences } from '../src/features/notifications/notificationPresentationPreferences'

const mockQuery = jest.fn()
const mockUpsert = jest.fn()
const mockPreview = jest.fn().mockResolvedValue(true)
const mockStop = jest.fn()
jest.mock('../src/lib/supabase', () => ({
  getWorkingClient: async () => ({
    from: (table: string) => ({
      select: () => ({ eq: (key: string, userId: string) => mockQuery(table, key, userId) }),
      upsert: (row: unknown, options: unknown) => mockUpsert(table, row, options),
    }),
  }),
}))
jest.mock('../src/hooks/useSoundEffects', () => ({
  useSoundEffects: () => ({ previewNotificationCue: mockPreview, stopNotificationCuePreview: mockStop }),
}))

const categoryTable = 'notification_category_presentation_preferences'
const eventTable = 'notification_event_presentation_preferences'
beforeEach(() => {
  jest.clearAllMocks()
  mockQuery.mockResolvedValue({ data: [], error: null })
  mockUpsert.mockResolvedValue({ error: null })
})

test('only explicitly saved category and event choices override individual delivery defaults', async () => {
  let tones = await fetchNotificationEventPresentationPreferences('member-a')
  expect(tones.shadow_pin_reply).toBe('gold_signal')
  expect(tones.shadow_pin_post).toBe('pin_shutter')
  expect(tones.shado_live_room_ended).toBe('silent')
  mockQuery.mockImplementation(async table => ({ error: null, data: table === categoryTable
    ? [{ category_key: 'shadow_pin', sound_id: 'silent' }]
    : [{ event_type: 'shadow_pin_post', sound_id: 'system_default' }] }))
  tones = await fetchNotificationEventPresentationPreferences('member-a')
  expect(tones.shadow_pin_reply).toBe('silent')
  expect(tones.shadow_pin_post).toBe('system_default')
  expect(mockQuery.mock.calls.every(call => call[1] === 'user_id' && call[2] === 'member-a')).toBe(true)
})

test('a missing preference table falls back but a permission failure is surfaced', async () => {
  mockQuery.mockResolvedValue({ data: null, error: { code: '42P01' } })
  expect((await fetchNotificationEventPresentationPreferences('member-a')).shadow_pin_reply).toBe('gold_signal')
  mockQuery.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } })
  await expect(fetchNotificationEventPresentationPreferences('member-a')).rejects.toMatchObject({ code: '42501' })
})

test('streamlined lets the member retry, select an alert, preview and save only its event row', async () => {
  mockQuery.mockResolvedValueOnce({ error: { code: 'NETWORK' } })
  render(<StreamlinedNotificationTones userId="member-b" />)
  fireEvent.click(screen.getByRole('button', { name: /Notification tones/i }))
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  const select = await screen.findByRole('combobox', { name: 'Alert type' })
  expect(screen.queryByRole('option', { name: 'Shadow War turn' })).not.toBeInTheDocument()
  fireEvent.change(select, { target: { value: 'shadow_pin_reply' } })
  fireEvent.click(screen.getByRole('button', { name: /choose tone/i }))
  expect(screen.getByRole('radio', { name: /gold signal/i })).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: /play pin shutter sample/i }))
  expect(mockPreview).toHaveBeenCalledWith('pin_shutter')
  expect(mockUpsert).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('radio', { name: /silent/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Use sound' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(mockUpsert).toHaveBeenCalledWith(eventTable,
    expect.objectContaining({ user_id: 'member-b', event_type: 'shadow_pin_reply', sound_id: 'silent' }),
    { onConflict: 'user_id,event_type' })
  expect(screen.getByRole('button', { name: /choose tone/i })).toHaveTextContent(/silent/i)
})
