import { VITE_NOTIFICATION_APP_ORIGIN, VITE_SUPABASE_URL } from './env'
import { IOS_FULL } from './iosFull'

// Use build settings only. Payloads and navigation cannot choose a different community.
export const iosNotificationOrigins = IOS_FULL
  ? { app: VITE_NOTIFICATION_APP_ORIGIN, storage: VITE_SUPABASE_URL }
  : null
