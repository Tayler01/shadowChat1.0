/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react'
import { NotificationCoordinatorRuntime } from '../../../../../src/features/notifications/NotificationCoordinatorRuntime'
import { getNotificationTypePolicyV2 } from '../../../../../src/features/notifications/notificationEnvelopeV2'
import type { NotificationEventRecord } from '../../../../../src/features/notifications/notificationModel'
import { STREAMLINED_EDITION } from '../../config/featureFlags'
import { streamlinedNotificationMediaUrlPolicy } from '../../lib/notificationMediaPolicy'
import { NotificationBannerV2 } from './NotificationBannerV2'
export { useNotificationCoordinator } from '../../../../../src/features/notifications/NotificationCoordinatorRuntime'

const excludePausedEvent = (event: NotificationEventRecord) =>
  event.category === 'games' || event.category === 'live' ||
  ['shado_live', 'shadow_checkers', 'shadow_war', 'weather'].includes(getNotificationTypePolicyV2(event.type).category)

export function NotificationCoordinatorProvider({ children }: { children: ReactNode }) {
  return (
    <NotificationCoordinatorRuntime
      Banner={NotificationBannerV2}
      excludeEvent={STREAMLINED_EDITION ? excludePausedEvent : undefined}
      mediaUrlPolicy={streamlinedNotificationMediaUrlPolicy}
    >
      {children}
    </NotificationCoordinatorRuntime>
  )
}
