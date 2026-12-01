import { useState } from 'react'
import { AlertCircle, Music2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { NotificationSoundPicker } from '../../components/settings/NotificationSoundPicker'
import {
  NOTIFICATION_EVENT_PRESENTATION_OPTIONS,
  getNotificationSoundLabel,
} from '../../features/notifications/notificationPresentationPreferences'
import { useNotificationTonePreferences } from '../../hooks/useNotificationTonePreferences'
import { SettingsActionRow, SettingsChoice, SettingsLoading, SettingsNotice, SettingsNoticeAction } from './SettingsRows'

const events = NOTIFICATION_EVENT_PRESENTATION_OPTIONS.filter(option =>
  option.section === 'Messages' || option.section === 'Social & ShadowPin')

export function StreamlinedNotificationTones({ userId }: { userId: string }) {
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [event, setEvent] = useState(events[0])
  const tones = useNotificationTonePreferences(expanded ? userId : null)
  const selected = tones.sounds?.[event.eventType]

  return <>
    <SettingsActionRow icon={Music2} title="Notification tones" expanded={expanded} controls="streamlined-tone-options"
      help="Choose a sound for each kind of alert." onClick={() => setExpanded(!expanded)} />
    {expanded && <div id="streamlined-tone-options">
      {tones.failed ? <SettingsNotice icon={AlertCircle} tone="warning" live="alert"
        action={<SettingsNoticeAction onClick={tones.retry}>Try again</SettingsNoticeAction>}>
        Couldn’t load your notification tones.
      </SettingsNotice> : !selected ? <SettingsLoading label="Loading notification tones…" /> : <>
        <SettingsChoice label="Alert type" asSelect value={event.eventType}
          options={events.map(option => ({ value: option.eventType, label: option.label }))}
          onChange={eventType => setEvent(events.find(option => option.eventType === eventType) ?? events[0])} />
        <SettingsActionRow title="Choose tone" trailing={getNotificationSoundLabel(selected)}
          onClick={() => setEditing(true)} />
        {editing && <NotificationSoundPicker open title={event.label} description={event.description} value={selected}
          onClose={() => setEditing(false)} onApply={async soundId => {
            try {
              await tones.save(event.eventType, soundId)
              return true
            } catch {
              toast.error('Couldn’t save this notification tone.')
              return false
            }
          }} />}
      </>}
    </div>}
  </>
}
