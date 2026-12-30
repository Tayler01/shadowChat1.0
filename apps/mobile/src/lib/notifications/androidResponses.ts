import notifee, { EventType, type Event as AndroidEvent } from '@notifee/react-native';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
  baseAppRuntime,
  communityRegistry,
  readTransportScope,
  scopeMatchesInstallation,
} from '../../community/communityBindings';
import { communityStorageKeys, restoreCommunitySelection } from '../../community/communityRuntime';
import { parseNotifeeEnvelope } from './androidPresenter';
import { readNativeNotificationData } from './transportData';
import { readRichBinding, permittedRichActions } from './richPolicy';

const storageOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const responseStorageKey = (project: string, user: string, installation: string) =>
  ['shadowchat', 'notification-actions', 'v1', project, user, installation].join('.');
type Pending = { at: number; event: Pick<AndroidEvent, 'type' | 'detail'> };
let tail: Promise<unknown> = Promise.resolve();
let notified: (() => void) | undefined;
const serialize = <T>(f: () => Promise<T>) => {
  const next = tail.then(f, f);
  tail = next.catch(() => undefined);
  return next;
};
const readPendingResponses = async (storageKey: string): Promise<Pending[]> => {
  const raw = await SecureStore.getItemAsync(storageKey);
  try {
    const entries: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(entries)) return [];
    return entries
      .filter(
        (value): value is Pending =>
          value &&
          typeof value.at === 'number' &&
          value.at <= Date.now() &&
          Date.now() - value.at < 86_400_000 &&
          (value.event?.type === EventType.PRESS || value.event?.type === EventType.ACTION_PRESS) &&
          typeof value.event?.detail?.notification?.id === 'string' &&
          typeof value.event?.detail?.notification?.data === 'object' &&
          ['open', 'default', 'reply', 'mark_read'].includes(value.event?.detail?.pressAction?.id)
      )
      .slice(-16);
  } catch {
    return [];
  }
};
export const observeAndroidResponses = (listener: () => void) => {
  notified = listener;
  return () => {
    if (notified === listener) notified = undefined;
  };
};
export const consumeAndroidResponses = async (
  project: string,
  user: string,
  installation: string,
  handle: (event: Pending['event']) => Promise<void>
) => {
  const storageKey = responseStorageKey(project, user, installation);
  for (const entry of await readPendingResponses(storageKey)) {
    await handle(entry.event);
    await serialize(async () => {
      const list = await readPendingResponses(storageKey);
      await SecureStore.setItemAsync(
        storageKey,
        JSON.stringify(
          list.filter(
            (x) =>
              x.at !== entry.at ||
              x.event.detail.notification?.id !== entry.event.detail.notification?.id
          )
        ),
        storageOptions
      );
    });
  }
};
export function registerAndroidNotificationResponses() {
  if (Platform.OS !== 'android' || !baseAppRuntime.streamlined) return;
  notifee.onBackgroundEvent(async (event) => {
    if (
      (event.type !== EventType.PRESS && event.type !== EventType.ACTION_PRESS) ||
      !communityRegistry
    )
      return;
    const selected = restoreCommunitySelection(
      communityRegistry,
      await SecureStore.getItemAsync('shadowchat-community-selection-v1')
    );
    const community =
      selected === 'member'
        ? communityRegistry.member
        : selected === 'demo'
          ? communityRegistry.demo
          : null;
    if (!community) return;
    const keys = communityStorageKeys(community);
    if (
      (await SecureStore.getItemAsync(keys.optOut)) === 'true' ||
      (await SecureStore.getItemAsync(keys.credential + '.pending-enrollment'))
    )
      return;
    const raw = await SecureStore.getItemAsync(keys.credential);
    if (!raw) return;
    let identity;
    try {
      identity = JSON.parse(raw);
    } catch {
      return;
    }
    const data = readNativeNotificationData(event.detail.notification?.data);
    if (
      !scopeMatchesInstallation(community, identity, data) ||
      (await SecureStore.getItemAsync(keys.selection)) !== selected
    )
      return;
    const envelope = parseNotifeeEnvelope(event.detail.notification, {
      interaction: true,
      scopedProjectRef: community.projectRef,
    });
    if (!envelope || !data) return;
    const action = event.detail.pressAction?.id ?? 'open';
    if (!['open', 'default', 'reply', 'mark_read'].includes(action)) return;
    if (
      ['reply', 'mark_read'].includes(action) &&
      !permittedRichActions(data, readTransportScope(data), envelope, readRichBinding()).includes(
        action
      )
    )
      return;
    if (action === 'mark_read') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(
          community.supabaseUrl + '/rest/v1/rpc/mark_notification_read_by_credential_v2',
          {
            method: 'POST',
            signal: controller.signal,
            headers: {
              apikey: community.publicKey,
              ...(community.publicKey.startsWith('sb_publishable_')
                ? {}
                : { Authorization: 'Bearer ' + community.publicKey }),
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              target_installation_key: identity.installationKey,
              target_credential: identity.credential,
              target_event_id: envelope.eventId,
            }),
          }
        );
        if (response.ok) {
          const ack = await response.json();
          if (ack === true) {
            if (event.detail.notification?.id)
              await notifee.cancelNotification(event.detail.notification.id);
            return;
          }
          if (ack === false) return;
        }
      } catch {
        /* Retry through the authenticated host when it next opens. */
      } finally {
        clearTimeout(timer);
      }
    }
    const record: Pending = {
      at: Date.now(),
      event: {
        type: event.type,
        detail: {
          pressAction: { id: action },
          input: action === 'reply' ? event.detail.input : undefined,
          notification: {
            id: envelope.eventId,
            data: {
              communityScope: JSON.stringify(readTransportScope(data)),
              richNotificationVersion: String(data.richNotificationVersion ?? ''),
              richActions:
                typeof data.richActions === 'string'
                  ? data.richActions
                  : JSON.stringify(data.richActions ?? []),
              envelopeV2: JSON.stringify({
                ...envelope,
                actor: null,
                media: null,
                content: {
                  eyebrow: 'ShadoChat',
                  title: 'ShadoChat',
                  body: null,
                  privateTitle: 'ShadoChat',
                  privateBody: null,
                },
              }),
            },
          },
        },
      },
    };
    const storageKey = responseStorageKey(
      community.projectRef,
      identity.userId,
      identity.installationKey
    );
    await serialize(async () => {
      const pending = (await readPendingResponses(storageKey)).filter(
        (x) =>
          x.event.detail.notification?.id !== envelope.eventId ||
          x.event.detail.pressAction?.id !== action
      );
      pending.push(record);
      await SecureStore.setItemAsync(
        storageKey,
        JSON.stringify(pending.slice(-16)),
        storageOptions
      );
    });
    notified?.();
  });
}
