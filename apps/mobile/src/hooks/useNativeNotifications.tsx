import type { Session } from '@supabase/supabase-js';
import notifee, { EventType, type Event as NotifeeEvent } from '@notifee/react-native';
import * as Notifications from 'expo-notifications';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Alert, Platform, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getSupabase, isSupabaseConfigured, nativeRealtimeOptions, nativeRealtimeTopic } from '@/lib/supabase';
import { appRuntime } from '@/lib/appRuntime';
import {useCommunityBinding} from '@/community/NativeCommunityBoundary';
import {isCurrentCommunity,runCommunityOperation,scopeMatchesInstallation,rememberedInstallation} from '@/community/communityBindings';
import {
  consumeAndroidResponses,
  observeAndroidResponses,
} from '@/lib/notifications/androidResponses';
import { createNotificationActionLedger } from '@/lib/notifications/actionLedger';
import {
  readRichBinding,
  permittedRichActions,
  sameBinding,
  type NotificationPolicy,
  type RichBinding,
} from '@/lib/notifications/richPolicy';
import { readReplyDrafts, storeReplyDraft, forgetReplyDraft } from '@/lib/notifications/replyDraft';
import { useRichNotificationPolicy } from './useRichNotificationPolicy';
import { currentForegroundLifecycle, type ForegroundAuthRequest, type PresentationDecision } from '@/lib/notifications/foregroundArbitration';
import { configureNativeNotifications } from '@/lib/notifications/config';
import {
  bindCommunityRegistration,
  isNativeNotificationCredentialRejectedError,
} from '@/lib/notifications/registration';
import {
  parseNotifeeEnvelope,
  reconcileAndroidNotificationGroups,
} from '@/lib/notifications/androidPresenter';
import { notifyForegroundReceipt, publishNativeNotificationRoute } from '@/lib/nativeAppBridge';
import { normalizeNotificationRoute } from '@/lib/notifications/routes';
import { readNativeNotificationData, readNativeNotificationEnvelope, type RouteDiagnostics } from '@/lib/notifications/transportData';
import {
  parseNotificationEnvelopeV2,
  type NotificationEnvelopeV2,
} from '@/types/notification-envelope-v2';
import { runNotificationStage } from '@/lib/notifications/registrationPipeline';
import type { NativeNotificationStage } from '@/lib/nativeAppBridge';
import { reconcileDeliveredReadState, type DeliveredNotification } from '@/lib/notifications/deliveredReadState';
import { createBadgeSynchronizer, queueBadgeWrite } from '@/lib/notifications/badgeSynchronizer';
import { subscribeBadgeLifecycle } from '@/lib/notifications/badgeLifecycle';
import { diagnosedBadgeOperations, type BadgeDiagnostics } from '@/lib/notifications/badgeDiagnostics';

type NativeNotificationsContextValue = {
  updatePolicy: (hint: NotificationPolicy & { userId: string; pending: boolean }) => void;
  confirmDisplayed: (eventIds: string[], userId: string) => Promise<void>;
  authorizeForeground: (request:ForegroundAuthRequest)=>Promise<PresentationDecision>;
  clearEvents: (eventIds: string[], userId: string) => Promise<void>;
  routeDiagnostics: RouteDiagnostics | null;
  iosAllowsPreviews: Notifications.IosAllowsPreviews | null;
  enabled: boolean;
  deviceOptOut: boolean | null;
  permission: Notifications.PermissionStatus | 'unknown';
  busy: boolean;
  error: string | null;
  requestId: string | null;
  stage: NativeNotificationStage;
  enable: (
    requestId?: string | null,
    enrollmentTicket?: string | null,
    enrollmentVerifier?: string | null,
    installationCredential?: string | null,
    enrollmentUserId?: string | null
  ) => Promise<void>;
  disableThisDevice: (requestId?: string | null, optOut?: boolean) => Promise<void>;
  refreshBadge: () => Promise<void>;
  badgeDiagnostics: BadgeDiagnostics | null;
};

const NativeNotificationsContext =
  createContext<NativeNotificationsContextValue | null>(null);

const createNativeNotificationRequestId = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const parseEnvelopeFromNotification = (
  notification: Notifications.Notification,
  interaction = false,
  scopedProjectRef?: string
) => {
  const data = readNativeNotificationData(notification.request.content.data);
  return parseNotificationEnvelopeV2(readNativeNotificationEnvelope(data), {
    interaction: appRuntime.streamlined && interaction,
    scopedProjectRef,
  });
};

function NativeNotificationBanner({
  envelope,
  onDismiss,
  onOpen,
}: {
  envelope: NotificationEnvelopeV2;
  onDismiss: () => void;
  onOpen: () => void;
}) {
  const insets = useSafeAreaInsets();
  const actor = envelope.privacy === 'private' ? null : envelope.actor;
  const body = envelope.privacy === 'full'
    ? envelope.content.body
    : 'Open ShadowChat to view it.';

  return (
    <View pointerEvents="box-none" style={[styles.bannerLayer, { top: insets.top + 10 }]}>
      <View accessibilityLiveRegion="polite" style={styles.banner}>
        {!appRuntime.streamlined && actor?.avatarUrl ? (
          <Image accessibilityIgnoresInvertColors source={{ uri: actor.avatarUrl }} style={styles.avatar} />
        ) : (
          <View style={styles.avatarFallback}>
            <Text style={styles.avatarInitial}>
              {(actor?.label ?? 'S').slice(0, 1).toUpperCase()}
            </Text>
          </View>
        )}
        <Pressable
          accessibilityLabel={`${envelope.content.title}. Open notification.`}
          accessibilityRole="button"
          onPress={onOpen}
          style={({ pressed }) => [styles.bannerContent, pressed && styles.pressed]}
        >
          <Text style={styles.eyebrow}>{envelope.content.eyebrow}</Text>
          <Text numberOfLines={1} style={styles.bannerTitle}>{envelope.content.title}</Text>
          {body ? <Text numberOfLines={2} style={styles.bannerBody}>{body}</Text> : null}
        </Pressable>
        {!appRuntime.streamlined && envelope.privacy === 'full' && envelope.media?.thumbnailUrl ? (
          <Pressable accessibilityRole="button" onPress={onOpen}>
            <Image
              accessibilityIgnoresInvertColors
              source={{ uri: envelope.media.thumbnailUrl }}
              style={styles.media}
            />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityLabel="Dismiss notification"
          accessibilityRole="button"
          onPress={onDismiss}
          style={({ pressed }) => [styles.dismiss, pressed && styles.pressed]}
        >
          <Text style={styles.dismissText}>×</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function NativeNotificationsProvider({ children }: { children: ReactNode }) {
  const {context}=useCommunityBinding();
  const registration=useMemo(()=>bindCommunityRegistration(context),[context]);
  const client=useMemo(()=>getSupabase(context),[context]);
  const valid=useCallback(()=>isCurrentCommunity(context),[context]);
  const getEnvelopeFromNotification=useCallback((notification:Notifications.Notification, interaction = false)=>{
    const identity=rememberedInstallation(context.community);
    if(!valid()||(appRuntime.streamlined && (identity?.userId!==sessionRef.current?.user.id||!scopeMatchesInstallation(context.community,identity,readNativeNotificationData(notification.request.content.data)))))return null;
    return parseEnvelopeFromNotification(
      notification,
      interaction,
      appRuntime.streamlined ? context.community.projectRef : undefined
    );
  },[context,valid]);
  const scopedNotifee=useCallback((notification:Parameters<typeof parseNotifeeEnvelope>[0], interaction = false)=>{
    const identity=rememberedInstallation(context.community);
    if(!valid()||(appRuntime.streamlined && (identity?.userId!==sessionRef.current?.user.id||!scopeMatchesInstallation(context.community,identity,readNativeNotificationData(notification?.data)))))return null;
    return parseNotifeeEnvelope(notification, {
      interaction: appRuntime.streamlined && interaction,
      scopedProjectRef: appRuntime.streamlined ? context.community.projectRef : undefined,
    });
  },[context,valid]);
  const [iosAllowsPreviews, setIosAllowsPreviews] = useState<Notifications.IosAllowsPreviews | null>(null);
  const [routeDiagnostics, setRouteDiagnostics] = useState<RouteDiagnostics | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [deviceOptOut, setDeviceOptOut] = useState<boolean | null>(null);
  const preferenceVersion = useRef(0);
  const [permission, setPermission] =
    useState<Notifications.PermissionStatus | 'unknown'>('unknown');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [stage, setStage] = useState<NativeNotificationStage>('idle');
  const [presentation, setPresentation] = useState<NotificationEnvelopeV2 | null>(null);
  const [badgeDiagnostics, setBadgeDiagnostics] = useState<BadgeDiagnostics | null>(null);
  const lastOpen = useRef<{ key: string; source: string; at: number } | null>(null);
  const runAction = useRef(createNotificationActionLedger()).current;
  const richPolicy = useRichNotificationPolicy(
    context,
    client,
    registration,
    session?.user.id,
    enabled
  );
  const clearRich = richPolicy.clear;
  const pendingResponses = useRef<Notifications.NotificationResponse[]>([]);
  const pendingNotifeeEvents = useRef<Pick<NotifeeEvent, 'type' | 'detail'>[]>([]);
  const sessionRef = useRef<Session | null>(null);
  const badgeProviderActive = useRef(true);
  const accountGeneration = useRef(0);
  const badgeUpdatesAllowed = useRef(true);
  useEffect(() => {
    badgeProviderActive.current = true;
    return () => { badgeProviderActive.current = false; };
  }, []);
  const registrationInFlightRef = useRef<{
    requestId: string;
    promise: Promise<void>;
  } | null>(null);
  const credentialReconcileInFlightRef = useRef<Promise<void> | null>(null);
  const lastCredentialReconcileAtRef = useRef(0);

  const handleCredentialRejection = useCallback(async (caught: unknown) => {
    if (!isNativeNotificationCredentialRejectedError(caught)) return false;
    try{await registration.clearNativeNotificationInstallationCredential();}
    catch{if(valid()){setEnabled(false);setError('Previous notification enrollment needs to be resolved. Retry setup.');}return true;}
    if(!valid())return true;
    setEnabled(false);
    setError('Notification access expired on this device. Turn it on again.');
    return true;
  }, [registration, valid]);

  const reconcileCredential = useCallback((force = false) => {
    if (credentialReconcileInFlightRef.current) {
      return credentialReconcileInFlightRef.current;
    }
    if (
      !force &&
      Date.now() - lastCredentialReconcileAtRef.current < 5 * 60_000
    ) {
      return Promise.resolve();
    }

    lastCredentialReconcileAtRef.current = Date.now();
    const request = (async () => {
      try {
        const reconciled = await registration.reconcileNativeNotificationInstallation();
        if (reconciled) setEnabled(true);
      } catch (caught) {
        await handleCredentialRejection(caught);
      }
    })().finally(() => {
      if (credentialReconcileInFlightRef.current === request) {
        credentialReconcileInFlightRef.current = null;
      }
    });
    credentialReconcileInFlightRef.current = request;
    return request;
  }, [handleCredentialRejection, registration]);

  const badgeSynchronizer = useMemo(() => {
    const identity = () => badgeProviderActive.current && badgeUpdatesAllowed.current && valid() ? sessionRef.current?.user.id ?? null : null;
    const read = async () => {
      const { data, error: badgeError, status } = await client.rpc('get_app_badge_state_v2');
      if (badgeError) {
        if (appRuntime.streamlined) throw Object.assign(new Error('Unread count request failed.'), { status });
        throw badgeError;
      }
      return data;
    };
    const apply = async (count: number) => {
      await Promise.all([
        Notifications.setBadgeCountAsync(count),
        notifee.setBadgeCount(count),
      ]);
    };
    const operations = appRuntime.streamlined ? diagnosedBadgeOperations({
      identity, read, write: apply, readOS: () => Notifications.getBadgeCountAsync(), report: setBadgeDiagnostics,
    }) : { read, apply };
    return createBadgeSynchronizer({ identity, ...operations });
  }, [client, valid]);
  const syncBadgeCount = useCallback(() => runCommunityOperation(context,
    () => badgeSynchronizer.sync()), [badgeSynchronizer, context]);

  const dismissEnvelopeNotifications = useCallback((eventIds?: string[]) => runCommunityOperation(context, async () => {
    const userId = sessionRef.current?.user.id;
    if (!userId) return;
    const generation = accountGeneration.current;
    const installationKey = rememberedInstallation(context.community)?.installationKey;
    const current = () => valid() && badgeProviderActive.current && accountGeneration.current === generation &&
      sessionRef.current?.user.id === userId &&
      (!appRuntime.streamlined || rememberedInstallation(context.community)?.installationKey === installationKey);
    const targetIds = eventIds ? new Set(eventIds) : null;
    const matches = (envelope: NotificationEnvelopeV2 | null) =>
      envelope && (!targetIds || envelope.eventIds.some(id => targetIds.has(id)));
    const [presented, displayed] = await Promise.all([
      Notifications.getPresentedNotificationsAsync().catch(() => []),
      notifee.getDisplayedNotifications().catch(() => []),
    ]);
    if (!current()) return;
    const items: DeliveredNotification[] = [];
    const changedGroups = new Set<string>();
    for (const item of presented) {
      const envelope = getEnvelopeFromNotification(item, true);
      if (envelope && matches(envelope)) {
        items.push({ eventIds: envelope.eventIds, dismiss: () => Notifications.dismissNotificationAsync(item.request.identifier) });
      }
    }
    for (const item of displayed) {
      const id = item.notification.id;
      const envelope = scopedNotifee(item.notification, true);
      if (id && envelope && matches(envelope)) {
        items.push({ eventIds: envelope.eventIds, dismiss: async () => {
          await notifee.cancelNotification(id);
          if (envelope.groupKey) changedGroups.add(envelope.groupKey);
        } });
      }
    }
    await reconcileDeliveredReadState({
      notifications: items, current,
      read: async ids => {
        const { data, error } = await client.from('notification_events').select('id,read_at,resolved_at')
          .eq('user_id', userId).in('id', ids);
        if (error) throw error;
        return (data ?? []).filter(row => row.read_at || row.resolved_at).map(row => row.id);
      },
    });
    if (current() && changedGroups.size) {
      await reconcileAndroidNotificationGroups(changedGroups).catch(() => undefined);
    }
  }), [client, context, getEnvelopeFromNotification, scopedNotifee, valid]);

  // Coalesce bursts from web read commits, app resume and channel joins. If
  // a read lands during the tray scan, perform one more scan after it.
  const reconcileTray = useMemo(() => {
    let pending: Promise<void> | null = null;
    let dirty = false;
    return () => {
      dirty = true;
      if (!pending) {
        pending = (async () => {
          try {
            while (dirty) {
              dirty = false;
              try { await dismissEnvelopeNotifications(); }
              catch (error) { if (!dirty) throw error; }
            }
          } finally { pending = null; }
        })();
      }
      return pending;
    };
  }, [dismissEnvelopeNotifications]);
  const reconcileNotifications = useCallback(async () => {
    await Promise.all([syncBadgeCount(), reconcileTray()]);
  }, [reconcileTray, syncBadgeCount]);

  const markEnvelopeRead = useCallback(async (
    envelope: NotificationEnvelopeV2
  ) => runCommunityOperation(context,async () => {
    if(!valid())return;
    for (const eventId of envelope.eventIds) {
      const { error: readError } = await client.rpc(
        'mark_my_notification_event_read',
        { target_event_id: eventId }
      );
      if (readError) throw readError;
    }
    await Promise.all([
      dismissEnvelopeNotifications(envelope.eventIds).catch(() => undefined),
      syncBadgeCount(),
    ]);
  }), [client, context, dismissEnvelopeNotifications, syncBadgeCount, valid]);

  const openEnvelope = useCallback(async (envelope: NotificationEnvelopeV2) => {
    if(!valid())return;
    setPresentation(null);
    // The destination owns visible reads. Opening is only navigation.
    const userId = sessionRef.current?.user.id;
    const route = normalizeNotificationRoute(envelope.route);
    // Only the primary event belongs to the destination. Never clear an
    // entire group on open or pass a receipt for a fallback destination.
    if (userId) publishNativeNotificationRoute(route, userId, route === envelope.route ? envelope.eventId : undefined);
  }, [valid]);

  const sendReply = useCallback(
    async (binding: RichBinding, eventId: string, type: string, text: string) => {
      if (
        !valid() ||
        !sameBinding(readRichBinding(), binding) ||
        sessionRef.current?.user.id !== binding.userId
      )
        throw new Error('Reopen this community to send your reply.');
      const { data, error: replyError } = await client.rpc('reply_to_my_notification', {
        target_event_id: eventId,
        reply_text: text,
      });
      if (replyError || typeof data !== 'string')
        throw new Error(
          'Your notification reply was saved on this device. Open the conversation or retry when connected.'
        );
      await forgetReplyDraft(binding, eventId);
      if (!valid()) return;
      void client.functions
        .invoke('send-push', {
          body: { type: type === 'dm_message' ? 'dm_message' : 'group_message', messageId: data },
        })
        .catch(() => undefined);
      await Promise.allSettled([dismissEnvelopeNotifications([eventId]), syncBadgeCount()]);
    },
    [client, dismissEnvelopeNotifications, syncBadgeCount, valid]
  );
  const warnedDrafts = useRef(new Set<string>());
  const showSavedReply = useCallback((binding: RichBinding, eventId: string, type: string, text: string) => {
    const canShow = () => AppState.currentState === 'active' && valid() &&
      sessionRef.current?.user.id === binding.userId && sameBinding(readRichBinding(), binding);
    const key = [binding.projectRef, binding.userId, binding.installationKey, eventId].join(':');
    if (!canShow() || warnedDrafts.current.has(key)) return;
    warnedDrafts.current.add(key);
    Alert.alert('Reply saved on this device', text, [
      { text: 'Keep draft', style: 'cancel' },
      { text: 'Discard draft', style: 'destructive', onPress: () => {
        if (canShow()) void forgetReplyDraft(binding, eventId).catch(() => setError('Could not discard your saved reply.'));
      } },
      { text: 'Retry', onPress: () => {
        if (canShow()) void sendReply(binding, eventId, type, text).catch(() => {
          if (canShow()) Alert.alert('Reply still saved', 'ShadoChat will retry when you reopen this community.');
        });
      } },
    ]);
  }, [sendReply, valid]);
  const dispatchResponse = useCallback(
    async (
      envelope: NotificationEnvelopeV2,
      data: Record<string, unknown> | null,
      action: string | undefined,
      input: string | undefined,
      source: 'expo' | 'notifee',
      identifier?: string
    ) => {
      const normalized =
        action === Notifications.DEFAULT_ACTION_IDENTIFIER ||
        action === 'default' ||
        action === 'open' ||
        !action
          ? 'open'
          : action;
      if (!['open', 'mark_read', 'reply'].includes(normalized)) return;
      const identity = rememberedInstallation(context.community);
      const userId = sessionRef.current?.user.id;
      if (
        !valid() ||
        !userId ||
        (appRuntime.streamlined && (!identity || identity.userId !== userId))
      )
        return;
      const binding = appRuntime.streamlined ? readRichBinding() : null;
      const scope =
        appRuntime.streamlined && identity
          ? {
              version: 1,
              projectRef: context.community.projectRef,
              userId,
              installationKey: identity.installationKey,
            }
          : null;
      const isRich = data?.richNotificationVersion === 1 || data?.richNotificationVersion === '1';
      const allowed =
        appRuntime.streamlined && isRich
          ? permittedRichActions(data, scope, envelope, binding)
          : envelope.actions;
      if (normalized !== 'open' && !allowed.includes(normalized)) return;
      const eventKey = [
        context.community.projectRef,
        userId,
        identity?.installationKey,
        envelope.eventId,
        normalized,
      ].join(':');
      if (
        normalized === 'open' &&
        lastOpen.current?.key === eventKey &&
        lastOpen.current.source !== source &&
        Date.now() - lastOpen.current.at < 2000
      )
        return;
      if (normalized === 'open') lastOpen.current = { key: eventKey, source, at: Date.now() };
      await runAction(
        normalized === 'open' ? eventKey + ':' + (identifier ?? '') : eventKey,
        async () => {
          if (!valid() || sessionRef.current?.user.id !== userId) return;
          if (normalized === 'open') {
            await openEnvelope(envelope);
            return;
          }
          if (normalized === 'mark_read') {
            await markEnvelopeRead(envelope);
            return;
          }
          const message = input?.trim();
          if (!binding || !message || Array.from(message).length > 2000) {
            Alert.alert('Reply could not be sent', 'Reply with 1 to 2,000 characters.');
            return;
          }
          await storeReplyDraft(binding, envelope, message);
          try {
            await sendReply(binding, envelope.eventId, envelope.type, message);
          } catch (caught) {
            showSavedReply(binding, envelope.eventId, envelope.type, message);
            throw caught;
          }
        }
      );
    },
    [context, markEnvelopeRead, openEnvelope, runAction, sendReply, showSavedReply, valid]
  );
  useEffect(() => {
    if (!appRuntime.streamlined || !session?.user.id || !enabled) return;
    const recover = async () => {
      const binding = readRichBinding();
      if (
        !binding ||
        !binding.quickActionsEnabled ||
        binding.previewMode !== 'full' ||
        binding.userId !== session.user.id ||
        binding.projectRef !== context.community.projectRef
      )
        return;
      for (const draft of await readReplyDrafts(binding)) {
        if (!valid()) return;
        await runAction(
          [
            binding.projectRef,
            binding.userId,
            binding.installationKey,
            draft.eventId,
            'reply',
          ].join(':'),
          () => sendReply(binding, draft.eventId, draft.type, draft.text)
        ).catch(() => showSavedReply(binding, draft.eventId, draft.type, draft.text));
      }
    };
    void recover().catch(() => undefined);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void recover().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [context, enabled, runAction, sendReply, showSavedReply, session?.user.id, valid]);
  const consumeResponse = useCallback(
    async (response: Notifications.NotificationResponse) => {
      if (!valid()) return;
      await registration.getNativeNotificationInstallationCredential();
      if (!valid()) return;
      if (!sessionRef.current?.user) {
        if (appRuntime.streamlined)
          setRouteDiagnostics({ source: 'expo', status: 'waiting_for_session', at: Date.now() });
        pendingResponses.current = [...pendingResponses.current.filter(prior =>
          prior.notification.request.identifier !== response.notification.request.identifier || prior.actionIdentifier !== response.actionIdentifier
        ), response].slice(-16);
        return;
      }

      if (appRuntime.streamlined)
        setRouteDiagnostics({ source: 'expo', status: 'received', at: Date.now() });
      const envelope = getEnvelopeFromNotification(response.notification, true);
      if (!envelope) {
        if (appRuntime.streamlined) {
          const identity = rememberedInstallation(context.community);
          const scoped =
            identity?.userId === sessionRef.current?.user.id &&
            scopeMatchesInstallation(
              context.community,
              identity,
              readNativeNotificationData(response.notification.request.content.data)
            );
          setRouteDiagnostics({
            source: 'expo',
            status: scoped ? 'envelope_rejected' : 'scope_rejected',
            at: Date.now(),
          });
        }
        return;
      }
      await dispatchResponse(
        envelope,
        readNativeNotificationData(response.notification.request.content.data),
        response.actionIdentifier,
        response.userText,
        'expo',
        response.notification.request.identifier
      );
      if (appRuntime.streamlined && valid())
        setRouteDiagnostics({ source: 'expo', status: 'route_requested', at: Date.now() });
      return true;
    },
    [context, dispatchResponse, getEnvelopeFromNotification, registration, valid]
  );

  const consumeNotifeeEvent = useCallback(
    async (event: Pick<NotifeeEvent, 'type' | 'detail'>) => {
      if (event.type !== EventType.PRESS && event.type !== EventType.ACTION_PRESS) return;
      if (!valid()) return;
      await registration.getNativeNotificationInstallationCredential();
      if (!valid()) return;
      if (!sessionRef.current?.user) {
        if (appRuntime.streamlined)
          setRouteDiagnostics({ source: 'notifee', status: 'waiting_for_session', at: Date.now() });
        pendingNotifeeEvents.current = [...pendingNotifeeEvents.current.filter(prior =>
          prior.detail.notification?.id !== event.detail.notification?.id || prior.detail.pressAction?.id !== event.detail.pressAction?.id
        ), event].slice(-16);
        return;
      }
      const envelope = scopedNotifee(event.detail.notification, true);
      if (!envelope) {
        if (appRuntime.streamlined) {
          const identity = rememberedInstallation(context.community);
          const scoped =
            identity?.userId === sessionRef.current?.user.id &&
            scopeMatchesInstallation(
              context.community,
              identity,
              readNativeNotificationData(event.detail.notification?.data)
            );
          setRouteDiagnostics({
            source: 'notifee',
            status: scoped ? 'envelope_rejected' : 'scope_rejected',
            at: Date.now(),
          });
        }
        return;
      }
      await dispatchResponse(
        envelope,
        readNativeNotificationData(event.detail.notification?.data),
        event.detail.pressAction?.id,
        event.detail.input,
        'notifee',
        event.detail.notification?.id
      );
      if (appRuntime.streamlined && valid())
        setRouteDiagnostics({ source: 'notifee', status: 'route_requested', at: Date.now() });
    },
    [context, dispatchResponse, registration, scopedNotifee, valid]
  );

  useEffect(() => {
    if (Platform.OS !== 'android' || !appRuntime.streamlined || !session?.user.id) return;
    let running = false;
    const recover = async () => {
      if (running || !valid()) return;
      running = true;
      try {
        const identity = await registration.getNativeNotificationInstallationCredential();
        if (
          identity &&
          !identity.enrollmentPending &&
          identity.userId === session.user.id &&
          valid()
        )
          await consumeAndroidResponses(
            context.community.projectRef,
            identity.userId,
            identity.installationKey,
            consumeNotifeeEvent
          );
      } finally {
        running = false;
      }
    };
    const wake = () => {
      void recover().catch(() => undefined);
    };
    wake();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') wake();
    });
    const stop = observeAndroidResponses(wake);
    return () => {
      stop();
      subscription.remove();
    };
  }, [consumeNotifeeEvent, context, registration, session?.user.id, valid]);

  const register = useCallback((
    requestPermission: boolean,
    providedRequestId?: string | null,
    enrollmentTicket?: string | null,
    enrollmentVerifier?: string | null,
    installationCredential?: string | null,
    enrollmentUserId?: string | null
  ) => {
    const activeRequestId =
      providedRequestId ??
      createNativeNotificationRequestId(requestPermission ? 'enable' : 'refresh');
    const pending = registrationInFlightRef.current;
    if (pending?.requestId === activeRequestId) return pending.promise;

    const registrationWork = runCommunityOperation(context,async () => {
      const isCurrent = () =>
        valid() && registrationInFlightRef.current?.requestId === activeRequestId;
      setRequestId(activeRequestId);
      setBusy(true);
      setStage('reading_permission');
      setError(null);

      try {
        if (requestPermission) {
          preferenceVersion.current++;
          await runNotificationStage({
            stage: 'reading_permission',
            operation: () => registration.setNativeNotificationDeviceOptOut(false),
          });
          if (isCurrent()) setDeviceOptOut(false);
        }

        if (
          !enrollmentTicket ||
          !enrollmentVerifier ||
          !installationCredential ||
          !enrollmentUserId
        ) {
          throw new Error('A secure notification enrollment handshake is required.');
        }

        const result = await registration.registerNativeNotificationInstallation({
          requestPermission,
          enrollmentTicket,
          enrollmentVerifier,
          installationCredential,
          enrollmentUserId,
          requestId: activeRequestId,
          onStage: nextStage => {
            if (isCurrent()) setStage(nextStage);
          },
          onPermission: nextPermission => {
            if (isCurrent()) setPermission(nextPermission);
          },
        });
        if (isCurrent()) {
          badgeUpdatesAllowed.current = result.enabled;
          setEnabled(result.enabled);
          setPermission(result.permission);
          setStage(result.enabled ? 'ready' : 'idle');
        }
      } catch (caught) {
        if (isCurrent()) {
          setEnabled(false);
          setStage('failed');
          setError(
            caught instanceof Error
              ? caught.message
              : 'Notification setup failed.'
          );
        }
        throw caught;
      } finally {
        if (isCurrent()) {
          registrationInFlightRef.current = null;
          setBusy(false);
        }
      }
    });

    registrationInFlightRef.current = {
      requestId: activeRequestId,
      promise: registrationWork,
    };
    return registrationWork;
  }, [context, registration, valid]);

  const enable = useCallback(
    (
      nextRequestId?: string | null,
      enrollmentTicket?: string | null,
      enrollmentVerifier?: string | null,
      installationCredential?: string | null,
      enrollmentUserId?: string | null
    ) => register(
      true,
      nextRequestId,
      enrollmentTicket,
      enrollmentVerifier,
      installationCredential,
      enrollmentUserId
    ),
    [register]
  );

  const disableThisDevice = useCallback(
    (nextRequestId?: string | null, optOut = true) =>
      runCommunityOperation(context, async () => {
        badgeUpdatesAllowed.current = false;
        setRequestId(nextRequestId ?? createNativeNotificationRequestId('disable'));
        setBusy(true);
        setStage('idle');
        setError(null);
        try {
          clearRich();
          // Revoking an old account's installation is a privacy requirement.
          // It is not a decision to suppress setup after reauthentication.
          if (optOut) {
            preferenceVersion.current++;
            setDeviceOptOut(true);
            await registration.setNativeNotificationDeviceOptOut(true);
          }
          setEnabled(false);
          await registration.revokeNativeNotificationInstallation();
          await Promise.all([
            Notifications.dismissAllNotificationsAsync(),
            notifee.cancelAllNotifications(),
            queueBadgeWrite(async () => {
              await Promise.all([Notifications.setBadgeCountAsync(0), notifee.setBadgeCount(0)]);
            }),
          ]);
          setEnabled(false);
          setStage('idle');
          setError(null);
        } catch (caught) {
          setError(
            caught instanceof Error ? caught.message : 'Notification device revocation failed.'
          );
          throw caught;
        } finally {
          setBusy(false);
        }
      }),
    [clearRich, context, registration]
  );

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    // client is permanently bound to this provider context.
    let active = true;
    let authEventVersion = 0;
    const initialPreference = preferenceVersion.current;
    void configureNativeNotifications()
      .then(() => Notifications.getPermissionsAsync())
      .then(async (nextPermissions) => {
        if (!active) return;
        const [optedOut, installationCredential] = await Promise.all([
          registration.getNativeNotificationDeviceOptOut(),
          registration.getNativeNotificationInstallationCredential(),
        ]);
        if (!active || !valid() || initialPreference !== preferenceVersion.current) return;
        setDeviceOptOut(optedOut);
        setPermission(nextPermissions.status);
        setIosAllowsPreviews(nextPermissions.ios?.allowsPreviews ?? null);
        const locallyEnabled =
          nextPermissions.status === 'granted' &&
          !optedOut &&
          Boolean(installationCredential && !installationCredential.enrollmentPending);
        setEnabled(locallyEnabled);
        if (locallyEnabled) void reconcileCredential(true);
        if (optedOut && installationCredential) {
          void registration.revokeNativeNotificationInstallation().catch(() => undefined);
        }
      })
      .catch((caught) => {
        if (active)
          setError(caught instanceof Error ? caught.message : 'Notification setup failed.');
      });

    const applySession = (nextSession: Session | null) => {
      const priorSession = sessionRef.current;
      if (nextSession?.user.id !== priorSession?.user.id) {
        accountGeneration.current++;
        badgeUpdatesAllowed.current = Boolean(nextSession?.user);
        setBadgeDiagnostics(null);
        setRouteDiagnostics(null);
      }
      sessionRef.current = nextSession;
      setSession(nextSession);

      if (priorSession?.user && priorSession.user.id !== nextSession?.user.id) {
        clearRich();
        setPresentation(null);
      }
    };

    void client.auth.getSession().then(({ data }) => {
      if (active && valid() && authEventVersion === 0) applySession(data.session);
    });
    const { data: authListener } = client.auth.onAuthStateChange((_event, nextSession) => {
      authEventVersion += 1;
      if (active && valid()) applySession(nextSession);
    });
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [clearRich, client.auth, reconcileCredential, registration, valid]);

  useEffect(() => {
    if (!enabled || permission !== 'granted') return;
    const subscription = Notifications.addPushTokenListener(devicePushToken => {
      void registration.refreshNativeNotificationToken(devicePushToken).catch(caught => {
        if (isNativeNotificationCredentialRejectedError(caught)) {
          void handleCredentialRejection(caught);
          return;
        }
        setError(caught instanceof Error
          ? caught.message
          : 'Notification token refresh failed.');
      });
    });
    return () => subscription.remove();
  }, [enabled, handleCredentialRejection, permission, registration]);

  useEffect(() => {
    if (!enabled) return;
    const syncLease = (foreground: boolean) => {
      void registration.updateNativeNotificationForegroundLease(foreground).catch(caught => {
        void handleCredentialRejection(caught);
      });
    };
    syncLease(AppState.currentState === 'active');
    const appStateSubscription = AppState.addEventListener('change', state => {
      syncLease(state === 'active');
    });
    const intervalId = setInterval(() => {
      if (AppState.currentState === 'active') syncLease(true);
    }, 30_000);
    return () => {
      clearInterval(intervalId);
      appStateSubscription.remove();
      if(valid())syncLease(false);
    };
  }, [permission, enabled, session?.user, syncBadgeCount, handleCredentialRejection, registration, valid]);

  useEffect(() => {
    if (!session?.user.id) return;
    if (appRuntime.streamlined) return subscribeBadgeLifecycle({
      refresh: reconcileNotifications,
      subscribeState: listener => AppState.addEventListener('change', listener),
      subscribeReceived: listener => Notifications.addNotificationReceivedListener(listener),
    });
    void syncBadgeCount().catch(() => undefined);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void syncBadgeCount().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [session?.user.id, reconcileNotifications, syncBadgeCount]);

  useEffect(() => {
    const refreshPermission = async () => {
      const version = preferenceVersion.current;
      const nextPermissions = await Notifications.getPermissionsAsync();
      const [optedOut, installationCredential] = await Promise.all([
        registration.getNativeNotificationDeviceOptOut(),
        registration.getNativeNotificationInstallationCredential(),
      ]);
      if(!valid() || version !== preferenceVersion.current)return;
      setDeviceOptOut(optedOut);
      setPermission(nextPermissions.status);
      setIosAllowsPreviews(nextPermissions.ios?.allowsPreviews ?? null);
      const locallyEnabled =
        nextPermissions.status === 'granted' &&
        !optedOut &&
        Boolean(installationCredential && !installationCredential.enrollmentPending)
      setEnabled(locallyEnabled);
      if (locallyEnabled) void reconcileCredential();
    };
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void refreshPermission().catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, [reconcileCredential, registration, valid]);

  useEffect(() => {
    const receiveSubscription = Notifications.addNotificationReceivedListener(notification => {
      if(!valid())return;
      void registration.getNativeNotificationInstallationCredential().then(()=>{
      const envelope = getEnvelopeFromNotification(notification);
      if (envelope && AppState.currentState === 'active') {
        if (appRuntime.streamlined) notifyForegroundReceipt();
        else setPresentation(envelope);
      }
      }).catch(()=>undefined);
    });
    const responseSubscription = Notifications.addNotificationResponseReceivedListener(response => {
      void consumeResponse(response).catch(()=>undefined);
    });
    const notifeeSubscription = notifee.onForegroundEvent(event => {
      void consumeNotifeeEvent(event).catch(()=>undefined);
    });
    void Notifications.getLastNotificationResponseAsync().then(response => {
      if (!response) return;
      return consumeResponse(response).then(async (handled) => {
        if (!handled) return;
        const latest = await Notifications.getLastNotificationResponseAsync();
        if (
          latest?.notification.request.identifier === response.notification.request.identifier &&
          latest?.actionIdentifier === response.actionIdentifier
        )
          await Notifications.clearLastNotificationResponseAsync();
      });
    }).catch(()=>undefined);
    void notifee.getInitialNotification().then(initial => {
      if (!initial) return;
      return consumeNotifeeEvent({
        type: EventType.PRESS,
        detail: {
          notification: initial.notification,
          pressAction: initial.pressAction,
        },
      });
    }).catch(()=>undefined);
    return () => {
      receiveSubscription.remove();
      responseSubscription.remove();
      notifeeSubscription();
    };
  }, [consumeNotifeeEvent, consumeResponse, getEnvelopeFromNotification, registration, valid]);

  useEffect(() => {
    if (!session?.user) return;
    const responses = pendingResponses.current.splice(0);
    const events = pendingNotifeeEvents.current.splice(0);
    void (async () => {
      for (const response of responses) {
        try {
          if (!await consumeResponse(response)) continue;
          const latest = await Notifications.getLastNotificationResponseAsync();
          if (latest?.notification.request.identifier === response.notification.request.identifier &&
              latest.actionIdentifier === response.actionIdentifier) await Notifications.clearLastNotificationResponseAsync();
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : 'Could not finish notification action.');
        }
      }
      for (const event of events) {
        try { await consumeNotifeeEvent(event); }
        catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not finish notification action.'); }
      }
    })();
  }, [consumeNotifeeEvent, consumeResponse, session?.user]);

  useEffect(() => {
    if (!session?.user) return;
    // client is permanently bound to this provider context.
    const channel = client
      .channel(nativeRealtimeTopic(`native-notifications:${session.user.id}`), nativeRealtimeOptions)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notification_events',
          filter: `user_id=eq.${session.user.id}`,
        },
        payload => {
          if(!valid())return;
          void syncBadgeCount().catch(() => undefined);
          if (payload.eventType !== 'UPDATE') return;
          const updated = payload.new as {
            id?: string;
            read_at?: string | null;
            resolved_at?: string | null;
          };
          if (updated.id && (updated.read_at || updated.resolved_at)) {
            void reconcileTray().catch(() => undefined);
          }
        }
      )
      .subscribe(status => {
        if (status === 'SUBSCRIBED' && valid()) void reconcileNotifications().catch(() => undefined);
      });
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, reconcileTray, reconcileNotifications, session?.user, syncBadgeCount, valid]);

  useEffect(() => {
    if (!presentation) return;
    const eventId = presentation.eventId;
    const timeoutId = setTimeout(() => {
      setPresentation(current => current?.eventId === eventId ? null : current);
    }, 6_000);
    return () => clearTimeout(timeoutId);
  }, [presentation]);

  const value = useMemo<NativeNotificationsContextValue>(
    () => ({
      routeDiagnostics,
      iosAllowsPreviews,
      enabled,
      deviceOptOut,
      permission,
      busy,
      error,
      requestId,
      stage,
      enable,
      disableThisDevice,
      refreshBadge: reconcileNotifications,
      updatePolicy: richPolicy.change,
      confirmDisplayed: registration.confirmForegroundDisplay,
      authorizeForeground: (request) =>
        registration.authorizeForegroundPresentation(request.userId, request.eventId, request.requestId, () => {
          const lifecycle = currentForegroundLifecycle();
          return valid() && sessionRef.current?.user.id === request.userId &&
            lifecycle?.active === true && lifecycle.generation === request.generation;
        }),
      clearEvents: async (eventIds, userId) => {
        if (valid() && sessionRef.current?.user.id === userId)
          await dismissEnvelopeNotifications(eventIds);
      },
      badgeDiagnostics,
    }),
    [
      badgeDiagnostics,
      richPolicy.change,
      registration,
      dismissEnvelopeNotifications,
      valid,
      routeDiagnostics,
      iosAllowsPreviews,
      busy,
      disableThisDevice,
      enable,
      enabled,
      deviceOptOut,
      error,
      permission,
      requestId,
      stage,
      reconcileNotifications,
    ]
  );

  return (
    <NativeNotificationsContext.Provider value={value}>
      {children}
      {presentation ? (
        <NativeNotificationBanner
          envelope={presentation}
          onDismiss={() => setPresentation(null)}
          onOpen={() => void openEnvelope(presentation)}
        />
      ) : null}
    </NativeNotificationsContext.Provider>
  );
}

export const useNativeNotifications = () => {
  const value = useContext(NativeNotificationsContext);
  if (!value) {
    throw new Error('useNativeNotifications must be inside NativeNotificationsProvider.');
  }
  return value;
};

const styles = StyleSheet.create({
  bannerLayer: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 1000,
  },
  banner: {
    minHeight: 78,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(233, 199, 102, 0.32)',
    borderRadius: 20,
    backgroundColor: 'rgba(13, 14, 15, 0.98)',
    padding: 12,
    boxShadow: '0 14px 36px rgba(0, 0, 0, 0.52)',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(233, 199, 102, 0.44)',
  },
  avatarFallback: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(233, 199, 102, 0.44)',
    backgroundColor: '#181816',
  },
  avatarInitial: {
    color: '#E9C766',
    fontSize: 17,
    fontWeight: '800',
  },
  bannerContent: {
    minHeight: 48,
    flex: 1,
    justifyContent: 'center',
  },
  eyebrow: {
    color: '#E9C766',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  bannerTitle: {
    marginTop: 2,
    color: '#F7F0DE',
    fontSize: 14,
    fontWeight: '800',
  },
  bannerBody: {
    marginTop: 2,
    color: '#A69B82',
    fontSize: 12,
    lineHeight: 17,
  },
  media: {
    width: 52,
    height: 52,
    borderRadius: 12,
  },
  dismiss: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
  },
  dismissText: {
    color: '#A69B82',
    fontSize: 28,
    fontWeight: '300',
    lineHeight: 30,
  },
  pressed: {
    opacity: 0.7,
  },
});
