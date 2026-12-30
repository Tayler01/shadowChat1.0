import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import notifee from '@notifee/react-native';
import { appRuntime } from '@/lib/appRuntime';
import {
  isCurrentCommunity,
  rememberedInstallation,
  scopeMatchesInstallation,
} from '@/community/communityBindings';
import type { CommunityContext } from '@/community/communityRuntime';
import type { bindCommunityRegistration } from '@/lib/notifications/registration';
import type { getSupabase } from '@/lib/supabase';
import {
  privatePolicy,
  readRichBinding,
  replaceRichBinding,
  restrictPolicy,
  sameBinding,
  supportsRichNotifications,
  type NotificationPolicy,
  type RichBinding,
} from '@/lib/notifications/richPolicy';

type SettingsHint = NotificationPolicy & { userId: string; pending: boolean };
function isMoreRestrictive(previous: NotificationPolicy, next: NotificationPolicy) {
  const effective = restrictPolicy(previous, next);
  return (
    effective.previewMode !== previous.previewMode ||
    effective.mediaEnabled !== previous.mediaEnabled ||
    effective.quickActionsEnabled !== previous.quickActionsEnabled
  );
}
function apply(next: RichBinding | null) {
  const prior = readRichBinding();
  replaceRichBinding(next);
  if (prior && (!next || !sameBinding(prior, next) || isMoreRestrictive(prior, next))) {
    // iOS stores the rendered notification; updating the mirror alone cannot retract a prior lock-screen preview.
    void Promise.allSettled([
      Notifications.dismissAllNotificationsAsync(),
      notifee.cancelAllNotifications(),
    ]);
  }
}
export function useRichNotificationPolicy(
  context: CommunityContext,
  client: ReturnType<typeof getSupabase>,
  registration: ReturnType<typeof bindCommunityRegistration>,
  userId: string | undefined,
  enabled: boolean
) {
  const revision = useRef(0);
  const pending = useRef(false);
  const invalidate = useCallback(() => {
    revision.current++;
  }, []);
  const user = useRef(userId);
  user.current = userId;
  const clear = useCallback(() => {
    revision.current++;
    pending.current = false;
    if (appRuntime.streamlined && supportsRichNotifications()) apply(null);
  }, []);
  const refresh = useCallback(async () => {
    if (
      !appRuntime.streamlined ||
      !isCurrentCommunity(context) ||
      !supportsRichNotifications() ||
      pending.current ||
      !userId ||
      !enabled
    )
      return;
    const at = ++revision.current;
    const valid = () =>
      at === revision.current &&
      user.current === userId &&
      isCurrentCommunity(context) &&
      !pending.current;
    const [identity, optedOut] = await Promise.all([
      registration.getNativeNotificationInstallationCredential(),
      registration.getNativeNotificationDeviceOptOut(),
    ]);
    if (!valid()) return;
    if (!identity || identity.userId !== userId || identity.enrollmentPending || optedOut) {
      clear();
      return;
    }
    const scope = {
      version: 1 as const,
      projectRef: context.community.projectRef,
      userId,
      installationKey: identity.installationKey,
    };
    if (
      !scopeMatchesInstallation(context.community, rememberedInstallation(context.community), {
        communityScope: scope,
      })
    ) {
      clear();
      return;
    }
    const { data, error } = await client
      .from('notification_preferences')
      .select(
        'notifications_enabled,notification_preview_mode,notification_media_enabled,notification_quick_actions_enabled'
      )
      .eq('user_id', userId)
      .maybeSingle();
    if (!valid()) return;
    if (
      error ||
      !data ||
      !['private', 'sender_only', 'full'].includes(data.notification_preview_mode)
    ) {
      apply({ ...scope, ...privatePolicy });
      return;
    }
    const confirmed = await registration.confirmRichCapability(userId);
    if (!valid()) return;
    if (!confirmed) {
      apply({ ...scope, ...privatePolicy });
      return;
    }
    const [latest, disabled] = await Promise.all([
      registration.getNativeNotificationInstallationCredential(),
      registration.getNativeNotificationDeviceOptOut(),
    ]);
    if (!valid()) return;
    if (
      disabled ||
      !latest ||
      latest.enrollmentPending ||
      latest.installationKey !== identity.installationKey ||
      latest.userId !== userId ||
      latest.credential !== identity.credential
    ) {
      clear();
      return;
    }
    apply({
      ...scope,
      ...(data.notifications_enabled === true
        ? {
            previewMode: data.notification_preview_mode,
            mediaEnabled: data.notification_media_enabled === true,
            quickActionsEnabled: data.notification_quick_actions_enabled === true,
          }
        : privatePolicy),
    });
  }, [client, context, registration, enabled, userId, clear]);
  useEffect(() => {
    if (!appRuntime.streamlined || !supportsRichNotifications()) return;
    const old = readRichBinding();
    if (
      old &&
      (old.projectRef !== context.community.projectRef || (userId && old.userId !== userId))
    )
      clear();
    if (userId && enabled) void refresh().catch(() => undefined);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh().catch(() => undefined);
    });
    return () => {
      invalidate();
      subscription.remove();
    };
  }, [context, enabled, userId, clear, refresh, invalidate]);
  const change = useCallback(
    (hint: SettingsHint) => {
      if (
        !appRuntime.streamlined ||
        !isCurrentCommunity(context) ||
        !supportsRichNotifications() ||
        hint.userId !== user.current
      )
        return;
      ++revision.current;
      pending.current = hint.pending;
      const current = readRichBinding();
      if (
        current &&
        current.userId === hint.userId &&
        current.projectRef === context.community.projectRef
      )
        apply({ ...current, ...restrictPolicy(current, hint) });
      if (!pending.current) void refresh().catch(() => undefined);
    },
    [context, refresh]
  );
  return { change, clear };
}
