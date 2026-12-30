import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { appRuntime } from '../appRuntime';

export type ForegroundLifecycle = { active: boolean; generation: number; activeSince: number };
export type PresentationDecision = 'granted' | 'system' | 'wait' | 'unmanaged';
export type ForegroundAuthRequest = {
  requestId: string;
  userId: string;
  eventId: string;
  generation: number;
};
type Evidence = 'suppressed' | 'system' | 'unknown' | 'unavailable';
type NativeHost = {
  available(): boolean;
  presentationLifecycle?(): ForegroundLifecycle;
  presentationDisposition?(
    project: string,
    user: string,
    install: string,
    event: string
  ): Promise<Evidence>;
  addListener(
    event: string,
    listener: (lifecycle: ForegroundLifecycle) => void
  ): { remove(): void };
};
const host = requireOptionalNativeModule<NativeHost>('ShadowChatNotificationState');

export function managesForegroundPresentation() {
  return (
    appRuntime.streamlined &&
    Platform.OS === 'ios' &&
    typeof host?.presentationDisposition === 'function' &&
    typeof host.presentationLifecycle === 'function' &&
    host.available()
  );
}
export function currentForegroundLifecycle(): ForegroundLifecycle | null {
  return managesForegroundPresentation() ? host!.presentationLifecycle!() : null;
}
export function listenForForegroundLifecycleChange(
  listener: (lifecycle: ForegroundLifecycle) => void
) {
  if (!managesForegroundPresentation()) return () => {};
  const subscription = host!.addListener('onForegroundPresentationChange', listener);
  return () => subscription.remove();
}
export function foregroundBootstrapScript(origin: string): string {
  const managed = managesForegroundPresentation();
  const lifecycle = currentForegroundLifecycle();
  return (
    'if(window===window.top && window.location.origin===' +
    JSON.stringify(origin) +
    '){' +
    'window.__SHADOWCHAT_NATIVE_FOREGROUND_ARBITRATION__=' +
    JSON.stringify(managed) +
    ';' +
    'window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__=' +
    JSON.stringify(lifecycle) +
    ';}'
  );
}
export async function notificationDisposition(
  project: string,
  userId: string,
  installationKey: string,
  eventId: string
): Promise<Evidence> {
  return (
    host?.presentationDisposition?.(project, userId, installationKey, eventId) ?? 'unavailable'
  );
}

export type Installation = {
  installationKey: string;
  credential: string;
  userId: string;
  enrollmentPending?: boolean;
};
type Dependencies = {
  current: () => boolean;
  device: () => Promise<{ identity: Installation | null; pending: boolean; enabled: boolean }>;
  observe: (installation: Installation) => Promise<Evidence>;
  enable: (installation: Installation) => Promise<boolean>;
  claim: (installation: Installation, suppressed: boolean) => Promise<string>;
};
export async function arbitrateForegroundEvent(
  userId: string,
  deps: Dependencies
): Promise<PresentationDecision> {
  try {
    if (!deps.current()) return 'wait';
    const { identity, pending, enabled } = await deps.device();
    if (
      !deps.current() ||
      pending ||
      identity?.enrollmentPending ||
      (identity && identity.userId !== userId)
    )
      return 'wait';
    if (!identity) return enabled ? 'wait' : 'unmanaged';
    const observed = await deps.observe(identity);
    if (!deps.current() || observed === 'unavailable') return 'wait';
    if (observed === 'system') return 'system';
    // A denied permission or explicit opt-out allows an in-app alert. If an
    // already-delivered system copy exists it retains priority, even now.
    if (!enabled) return 'unmanaged';
    if (!(await deps.enable(identity)) || !deps.current()) return 'wait';
    const owner = await deps.claim(identity, observed === 'suppressed');
    if (!deps.current()) return 'wait';
    if (owner === 'granted') return 'granted';
    if (owner === 'already_claimed') return 'system';
    // APNs can still arrive; only a native willPresent callback can transfer it.
    // The native receipt wakes WebView recovery after that callback returns [].
    return 'wait';
  } catch {
    return 'wait';
  }
}
