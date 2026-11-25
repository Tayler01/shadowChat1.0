/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react'
import { NotificationCoordinatorRuntime } from '../../../../../src/features/notifications/NotificationCoordinatorRuntime'
import { STREAMLINED_EDITION } from '../../config/featureFlags'
import { streamlinedNotificationMediaUrlPolicy } from '../../lib/notificationMediaPolicy'
import { NotificationBannerV2 } from './NotificationBannerV2'
export { useNotificationCoordinator } from '../../../../../src/features/notifications/NotificationCoordinatorRuntime'

export function NotificationCoordinatorProvider({ children }: { children: ReactNode }) {
  return (
    <NotificationCoordinatorRuntime Banner={NotificationBannerV2} omitPaused={STREAMLINED_EDITION} mediaUrlPolicy={streamlinedNotificationMediaUrlPolicy}>
      {children}
    </NotificationCoordinatorRuntime>
  )
}
