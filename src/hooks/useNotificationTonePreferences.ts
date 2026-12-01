import { useCallback, useEffect, useState } from 'react'
import {
  fetchNotificationEventPresentationPreferences,
  updateNotificationEventSound,
  type ActiveNotificationEventType,
} from '../features/notifications/notificationPresentationPreferences'
import type { NotificationSoundId } from '../features/notifications/notificationEnvelopeV2'

type Sounds = Record<ActiveNotificationEventType, NotificationSoundId>
type Result = { userId: string; sounds: Sounds | null; failed: boolean }

export function useNotificationTonePreferences(userId?: string | null) {
  const [result, setResult] = useState<Result | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!userId) return
    let active = true
    setResult(null)
    void fetchNotificationEventPresentationPreferences(userId).then(sounds => {
      if (active) setResult({ userId, sounds, failed: false })
    }).catch(() => {
      if (active) setResult({ userId, sounds: null, failed: true })
    })
    return () => { active = false }
  }, [attempt, userId])

  const save = useCallback(async (eventType: ActiveNotificationEventType, soundId: NotificationSoundId) => {
    if (!userId || result?.userId !== userId || !result.sounds) throw new Error('Load your notification tones first.')
    await updateNotificationEventSound(userId, eventType, soundId)
    setResult(current => current?.userId === userId && current.sounds
      ? { ...current, sounds: { ...current.sounds, [eventType]: soundId } }
      : current)
  }, [userId, result])

  return {
    sounds: result?.userId === userId ? result?.sounds : null,
    failed: result?.userId === userId && result?.failed === true,
    retry: () => setAttempt(previous => previous + 1),
    save,
  }
}
