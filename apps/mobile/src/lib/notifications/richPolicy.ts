import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type PreviewMode = 'private' | 'sender_only' | 'full';
export type NotificationPolicy = {
  previewMode: PreviewMode;
  mediaEnabled: boolean;
  quickActionsEnabled: boolean;
};
export type NotificationScope = {
  version: 1;
  projectRef: string;
  userId: string;
  installationKey: string;
};
export type RichBinding = NotificationPolicy & NotificationScope;
const validatedModes: PreviewMode[] = ['private', 'sender_only', 'full'];
const mirrorKey = 'shadowchat-notification-presentation-v1';
const host = requireOptionalNativeModule<{
  available(): boolean;
  replace(value: string | null): void;
}>('ShadowChatNotificationState');
export const supportsRichNotifications = () =>
  Platform.OS === 'android' || (Platform.OS === 'ios' && host?.available() === true);
export const restrictPolicy = (
  current: NotificationPolicy,
  requested: NotificationPolicy
): NotificationPolicy => ({
  previewMode:
    validatedModes[
      Math.min(
        validatedModes.indexOf(current.previewMode),
        validatedModes.indexOf(requested.previewMode)
      )
    ] ?? 'private',
  mediaEnabled: current.mediaEnabled && requested.mediaEnabled,
  quickActionsEnabled: current.quickActionsEnabled && requested.quickActionsEnabled,
});
export const privatePolicy: NotificationPolicy = {
  previewMode: 'private',
  mediaEnabled: false,
  quickActionsEnabled: false,
};
export const replyTypes = new Set(['dm_message', 'group_message', 'mention', 'reply']);
export function sameBinding(
  binding: RichBinding | null,
  scope: Record<string, unknown> | null
): boolean {
  return (
    !!binding &&
    scope?.version === 1 &&
    binding.projectRef === scope.projectRef &&
    binding.userId === scope.userId &&
    binding.installationKey === scope.installationKey
  );
}
export function readRichBinding(): RichBinding | null {
  try {
    const raw = SecureStore.getItem(mirrorKey);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return data &&
      data.version === 1 &&
      /^[a-z0-9]{20}$/.test(data.projectRef) &&
      uuid.test(data.userId) &&
      uuid.test(data.installationKey) &&
      validatedModes.includes(data.previewMode) &&
      typeof data.mediaEnabled === 'boolean' &&
      typeof data.quickActionsEnabled === 'boolean'
      ? data
      : null;
  } catch {
    return null;
  }
}
// Scope and policy are replaced as one record. Invalidation is synchronous so no
// earlier async fetch can briefly republish the prior account after a switch.
export function replaceRichBinding(value: RichBinding | null) {
  const json = value && JSON.stringify(value);
  if (Platform.OS === 'ios' && host?.available()) host.replace(json);
  // An empty value is a synchronous tombstone. No auth or enrollment secret is mirrored.
  SecureStore.setItem(mirrorKey, json ?? '', {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}
export function readWireActions(value: unknown): string[] {
  if (typeof value === 'string' && value.length < 100) {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(value) && value.every((a) => a === 'reply' || a === 'mark_read')
    ? value
    : [];
}
export function permittedRichActions(
  data: Record<string, unknown> | null,
  scope: Record<string, unknown> | null,
  envelope: { type: string; privacy: PreviewMode; actions: string[] },
  binding: RichBinding | null
): string[] {
  if (
    !binding ||
    !sameBinding(binding, scope) ||
    !binding.quickActionsEnabled ||
    !(data?.richNotificationVersion === 1 || data?.richNotificationVersion === '1')
  )
    return [];
  const mode = restrictPolicy(binding, { ...binding, previewMode: envelope.privacy }).previewMode;
  if (mode === 'private') return [];
  const allowed = readWireActions(data.richActions);
  return allowed.filter((action) =>
    action === 'mark_read'
      ? envelope.actions.includes('mark_read')
      : mode === 'full' && replyTypes.has(envelope.type)
  );
}

// Runs before the hosted application's JS, exclusively in its approved top-level origin.
export function notificationCapabilityScript(origin: string, supported: boolean): string {
  return (
    'window.__SHADOWCHAT_NATIVE_NOTIFICATION_ACTIONS__ = window === window.top && window.location.origin === ' +
    JSON.stringify(origin) +
    ' && ' +
    JSON.stringify(supported) +
    ';'
  );
}
