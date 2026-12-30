import * as SecureStore from 'expo-secure-store';
import type { NotificationEnvelopeV2 } from '@/types/notification-envelope-v2';
import type { NotificationScope } from './richPolicy';
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const replyTypes = new Set(['dm_message', 'group_message', 'mention', 'reply']);
const draftStorageKey = (scope: NotificationScope) =>
  [
    'shadowchat.notification-replies.v1',
    scope.projectRef,
    scope.userId,
    scope.installationKey,
  ].join('.');
type PendingReply = { eventId: string; type: string; text: string };
const storageOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let pendingWrites: Promise<unknown> = Promise.resolve();
function serializeWrite<T>(run: () => Promise<T>): Promise<T> {
  const next = pendingWrites.then(run, run);
  pendingWrites = next.catch(() => undefined);
  return next;
}
export async function readReplyDrafts(scope: NotificationScope): Promise<PendingReply[]> {
  const raw = await SecureStore.getItemAsync(draftStorageKey(scope));
  if (!raw) return [];
  try {
    const result = JSON.parse(raw);
    return Array.isArray(result)
      ? result
          .filter(
            (e: PendingReply) =>
              e &&
              typeof e.eventId === 'string' &&
              idPattern.test(e.eventId) &&
              typeof e.text === 'string' &&
              e.text.trim().length > 0 &&
              Array.from(e.text).length <= 2000 &&
              replyTypes.has(e.type)
          )
          .slice(0, 8)
      : [];
  } catch {
    return [];
  }
}
export const storeReplyDraft = (
  scope: NotificationScope,
  envelope: Pick<NotificationEnvelopeV2, 'eventId' | 'type'>,
  text: string
) =>
  serializeWrite(async () => {
    const drafts = await readReplyDrafts(scope);
    if (drafts.some((d) => d.eventId === envelope.eventId && d.text !== text))
      throw new Error('A different reply to this notification is already waiting to send.');
    if (!drafts.some((d) => d.eventId === envelope.eventId)) {
      if (drafts.length >= 8)
        throw new Error('Finish your pending notification replies before sending another.');
      drafts.push({ eventId: envelope.eventId, type: envelope.type, text });
      await SecureStore.setItemAsync(
        draftStorageKey(scope),
        JSON.stringify(drafts),
        storageOptions
      );
    }
  });
export const forgetReplyDraft = (scope: NotificationScope, eventId: string) =>
  serializeWrite(async () => {
    const drafts = (await readReplyDrafts(scope)).filter((d) => d.eventId !== eventId);
    if (!drafts.length) await SecureStore.deleteItemAsync(draftStorageKey(scope));
    else
      await SecureStore.setItemAsync(
        draftStorageKey(scope),
        JSON.stringify(drafts),
        storageOptions
      );
  });
export const clearReplyDrafts = (scope: NotificationScope) =>
  serializeWrite(() => SecureStore.deleteItemAsync(draftStorageKey(scope)));
