/* eslint-disable react-refresh/only-export-components */
import { lazy, type ReactNode } from 'react'
import { NotificationCoordinatorRuntime } from './NotificationCoordinatorRuntime'
export { useNotificationCoordinator } from './NotificationCoordinatorRuntime'

const Banner = lazy(() => import('./NotificationBannerV2').then(module => ({ default: module.NotificationBannerV2 })))

export function NotificationCoordinatorProvider({ children }: { children: ReactNode }) {
  return <NotificationCoordinatorRuntime Banner={Banner}>{children}</NotificationCoordinatorRuntime>
}
