export const NOTIFICATION_SOUND_IDS = [
  'shadow_whisper',
  'low_glass',
  'gold_signal',
  'hype_burst',
  'pin_shutter',
  'connection_chime',
  'presence_pulse',
  'live_beacon',
  'checkers_move',
  'war_drum',
  'weather_glass',
  'security_signal',
  'system_default',
  'silent',
] as const

export type NotificationSoundId = typeof NOTIFICATION_SOUND_IDS[number]
