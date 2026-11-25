import '../../features/notifications/notifications.css'
import type { CSSProperties } from 'react'
import { ToastBar, Toaster, type Toast } from 'react-hot-toast'
import { useComfortPreferences } from '../../hooks/useComfortPreferences'
import { useIsDesktop } from '../../hooks/useIsDesktop'

// Same custom property the banner publishes (NOTIFICATION_BANNER_CLEARANCE_VAR
// in NotificationBannerContent). Named here as a literal so the app shell does
// not load the banner and its media renderer just to read a CSS variable.
const CLEARANCE = 'var(--shadowchat-notification-banner-clearance, 0px)'

// react-hot-toast stamps every toast with polite status props, and those win
// over the Toaster's per-type defaults. Errors are re-stamped at render so the
// element that is really in the DOM is an assertive alert.
const ERROR_ARIA_PROPS = { role: 'alert', 'aria-live': 'assertive' } as const

// Phones: the same top anchor the notification tray uses, pushed below a live
// banner by its measured height. The bottom of a phone belongs to the composer,
// the tab bar and the keyboard, so feedback never goes there.
const PHONE_CONTAINER: CSSProperties = {
  top: `calc(var(--shadowchat-toast-top, calc(env(safe-area-inset-top) + 4.5rem)) + ${CLEARANCE})`,
  left: '1rem',
  right: '1rem',
  maxHeight: `calc(var(--shadowchat-visual-viewport-height, 100vh) - var(--shadowchat-toast-top-space, 5rem) - ${CLEARANCE} - 1rem)`,
}

// Tablet and desktop: banners own the top-right corner, feedback sits at the
// bottom centre. The top inset only matters for a toast that asks for the top
// (the long ban notice); it still clears a live banner.
const DESKTOP_CONTAINER: CSSProperties = {
  top: `calc(1.25rem + ${CLEARANCE})`,
  bottom: 'calc(env(safe-area-inset-bottom) + 1.5rem)',
}

const getMotionStyle = (motion: unknown, toast: Toast): CSSProperties | undefined => {
  if (motion === 'reduced') {
    return {
      animation: toast.visible ? 'sc-notify-fade 80ms ease-out both' : 'none',
      opacity: toast.visible ? 1 : 0,
    }
  }
  if (motion === 'none') return { animation: 'none', opacity: toast.visible ? 1 : 0 }
  return undefined
}

/**
 * The one home for short confirmations and errors ("Saved", "Could not send").
 * Deliberately not a notification: a compact pill with no sender, headline or
 * actions, announced politely (errors assertively) to screen readers.
 */
export function NotificationFeedbackToaster() {
  const isDesktop = useIsDesktop()
  const { effectivePreferences } = useComfortPreferences()
  const motion = effectivePreferences.motion
  const position = isDesktop ? 'bottom-center' : 'top-center'

  return (
    <Toaster
      position={position}
      gutter={6}
      containerStyle={isDesktop ? DESKTOP_CONTAINER : PHONE_CONTAINER}
      toastOptions={{
        duration: 4000,
        className: 'sc-feedback-toast',
        success: {
          duration: 3000,
          iconTheme: { primary: 'var(--state-success)', secondary: 'var(--bg-shell)' },
        },
        error: {
          duration: 5000,
          className: 'sc-feedback-toast sc-feedback-toast--error',
          ariaProps: ERROR_ARIA_PROPS,
          iconTheme: { primary: 'var(--state-danger)', secondary: 'var(--bg-shell)' },
        },
        loading: {
          iconTheme: { primary: 'var(--theme-accent)', secondary: 'var(--bg-shell)' },
        },
        blank: {
          iconTheme: { primary: 'var(--theme-accent)', secondary: 'var(--bg-shell)' },
        },
      }}
    >
      {toast => (
        <ToastBar
          toast={toast.type === 'error' ? { ...toast, ariaProps: ERROR_ARIA_PROPS } : toast}
          position={toast.position ?? position}
          style={getMotionStyle(motion, toast)}
        />
      )}
    </Toaster>
  )
}
