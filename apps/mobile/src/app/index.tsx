import { createHapticController, hapticCapabilityScript } from '@/lib/hapticFeedback';
import { NATIVE_LOADING_PRESENTATION_SCRIPT } from '@/lib/nativeLoadingPresentation';
import type { Session } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewNavigation,
} from 'react-native-webview';

import { notificationCapabilityScript, supportsRichNotifications } from '@/lib/notifications/richPolicy';
import { currentForegroundLifecycle, foregroundBootstrapScript, listenForForegroundLifecycleChange, managesForegroundPresentation, type ForegroundLifecycle, type PresentationDecision } from '@/lib/notifications/foregroundArbitration';
import { useNativeNotifications } from '@/hooks/useNativeNotifications';
import { useNativeClipboardBridge } from '@/hooks/useNativeClipboardBridge';
import {
  parseNativeWebMessage,
  listenForForegroundReceipt,
  publishNativeNotificationEnrollmentChallenge,
  publishNativeNotificationState,
  subscribeToNativeNotificationRoutes,
  type NativeNotificationBridgeState,
  type NativeWebMessage,
} from '@/lib/nativeAppBridge';
import { runNotificationStage } from '@/lib/notifications/registrationPipeline';
import { isRunnerRoute } from '@/lib/runnerRoute';
import { getNotificationWebUrl, type NotificationNavigationTarget } from '@/lib/notifications/routes';
import {
  getNativeNotificationInstallationCredential,
  getNativeNotificationInstallationKey,
  settleNativeNotificationEnrollmentAttempt,
} from '@/lib/notifications/registration';
import {
  createSerializedCommandQueue,
  type SerializedCommandQueue,
} from '@/lib/serializedCommandQueue';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { appRuntime } from '@/lib/appRuntime';
import { failedMainDocument, pageLaunchProgress, parseLaunchProgress, STREAMLINED_LAUNCH_SCRIPT } from '@/lib/nativeLaunch';
import { decideAppNavigation, NATIVE_MAIN_DOCUMENT_LINK_SCRIPT, type AppNavigationRequest } from '@/lib/webViewNavigation';
import { useCommunityBinding } from '@/community/NativeCommunityBoundary';
import { addCommunityCleanup,announceCommunityChange,communityController,isCurrentCommunity,runCommunityOperation } from '@/community/communityBindings';
import { resetCommunityMemory } from '@/lib/supabase';
import { createCommunityChooserTransition } from '@/community/communityChooserTransition';

const NATIVE_BOOTSTRAP_SCRIPT = `
  (function () {
    window.__SHADOWCHAT_NATIVE_APP__ = true;
    window.__SHADOWCHAT_NATIVE_COMMUNITY_CHOOSER__ = ${JSON.stringify(appRuntime.streamlined)};
    if (document.documentElement) {
      document.documentElement.dataset.shadowchatNativeApp = 'true';
    }

    function postToNative(message) {
      if (
        window.ReactNativeWebView &&
        typeof window.ReactNativeWebView.postMessage === 'function'
      ) {
        window.ReactNativeWebView.postMessage(JSON.stringify(message));
      }
    }

    postToNative({ version: 1, type: 'bridge_ready' });
  })();
  true;
`;

function ConfigurationNotice() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.centeredPanel}>
        <Text style={styles.brand}>ShadoChat</Text>
        <Text selectable style={styles.errorText}>
          This build is missing its public Supabase configuration.
        </Text>
      </View>
    </SafeAreaView>
  );
}

export default function ShadowChatAppScreen() {
  const {context,requestChooser,reportLaunch,restartLaunch}=useCommunityBinding();
  useEffect(() => {
    if (!isSupabaseConfigured) reportLaunch(1, 'Configuration required');
  }, [reportLaunch]);
  const haptics = useMemo(createHapticController, [context]);
  const APP_ORIGIN=context.community.origin;
  const APP_URL=new URL(`/?nativeApp=1&nativeBridge=${appRuntime.streamlined ? 4 : 3}`,APP_ORIGIN).href;
  const isAllowedAppUrl=useCallback((value:string)=>communityController?.acceptsBridge(context,value)===true || (value==='about:blank' && isCurrentCommunity(context)),[context]);
  // Cold taps wait for the matching signed-in web router.
  const [notificationTarget, setNotificationTarget] = useState<(NotificationNavigationTarget & { userId: string; eventId?: string }) | null>(null);
  const routeRevision = useRef(0);
  const [routerUserId, setRouterUserId] = useState<string | null>(null);
  const [documentLoaded, setDocumentLoaded] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const requestedDocument = useRef(APP_URL);
  const webViewRef = useRef<WebView>(null);
  const clipboardBridge = useNativeClipboardBridge(webViewRef, APP_ORIGIN);
  const commandQueueRef = useRef<SerializedCommandQueue | null>(null);
  const notificationCommandQueueRef = useRef<SerializedCommandQueue | null>(null);
  const handledNativeCommandIdsRef = useRef(new Set<string>());
  const notificationStatesByRequestIdRef =
    useRef(new Map<string, NativeNotificationBridgeState>());
  const enrollmentChallengesRef = useRef(new Map<string, Promise<{
    installationKey: string;
    verifier: string;
    challenge: string;
    installationCredential: string;
    credentialChallenge: string;
  }>>());
  const pendingSessionLossRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const communityChooserTransition = useRef(createCommunityChooserTransition());
  commandQueueRef.current ??= createSerializedCommandQueue();
  notificationCommandQueueRef.current ??= createSerializedCommandQueue();
  const nativeNotifications = useNativeNotifications();
  const [webReady, setWebReady] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [runnerActive, setRunnerActive] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [nativeUserId, setNativeUserId] = useState<string | null>(null);
  const [notificationPromptDismissed, setNotificationPromptDismissed] =
    useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const notificationState = useMemo(() => ({
    enabled: nativeNotifications.enabled,
    permission: nativeNotifications.permission,
    busy: nativeNotifications.busy,
    error: nativeNotifications.error,
    requestId: nativeNotifications.requestId,
    stage: nativeNotifications.stage,
    ...(appRuntime.streamlined ? { badgeDiagnostics: nativeNotifications.badgeDiagnostics } : {}),
    ...(appRuntime.streamlined ? { routeDiagnostics: nativeNotifications.routeDiagnostics, iosAllowsPreviews: nativeNotifications.iosAllowsPreviews } : {}),
  }), [
    nativeNotifications.busy,
    nativeNotifications.enabled,
    nativeNotifications.error,
    nativeNotifications.permission,
    nativeNotifications.requestId,
    nativeNotifications.stage,
    nativeNotifications.badgeDiagnostics,
    nativeNotifications.routeDiagnostics,
    nativeNotifications.iosAllowsPreviews,
  ]);

  const publishTrackedNotificationState = useCallback((
    state: NativeNotificationBridgeState
  ) => {
    if(!isCurrentCommunity(context))return;
    if (state.requestId) {
      const states = notificationStatesByRequestIdRef.current;
      states.set(state.requestId, state);
      if (states.size > 128) {
        const oldest = states.keys().next().value;
        if (typeof oldest === 'string') states.delete(oldest);
      }
    }
    publishNativeNotificationState(webViewRef.current, state);
  }, [context]);

  const publishNotificationState = useCallback(() => {
    publishTrackedNotificationState(notificationState);
  }, [notificationState, publishTrackedNotificationState]);

  useEffect(() => {
    if (!webReady) return;
    publishNotificationState();
  }, [publishNotificationState, webReady]);

  useEffect(() => {
    if (!appRuntime.streamlined || !webReady) return;
    return listenForForegroundReceipt(() => {
      if (isCurrentCommunity(context))
        webViewRef.current?.injectJavaScript(
          "window.dispatchEvent(new Event('shadowchat:native-notification-received'));true;"
        );
    });
  }, [context, webReady]);

  useEffect(() => {
    if (!webReady || !managesForegroundPresentation()) return;
    const publish = (state: ForegroundLifecycle) => {
      if (!isCurrentCommunity(context)) return;
      webViewRef.current?.injectJavaScript(`
        if (window === window.top && window.location.origin === ${JSON.stringify(APP_ORIGIN)}) {
          const state = ${JSON.stringify(state)};
          const old = window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__;
          window.__SHADOWCHAT_NATIVE_FOREGROUND_LIFECYCLE__ = state;
          if (!old || old.generation !== state.generation || old.active !== state.active) {
            window.dispatchEvent(new CustomEvent('shadowchat:native-notification-lifecycle',{detail:state}));
          }
          if (state.active) window.dispatchEvent(new Event('shadowchat:native-notification-received'));
        } true;`);
    };
    const stop = listenForForegroundLifecycleChange(publish);
    const state = currentForegroundLifecycle();
    if (state) publish(state);
    return stop;
  }, [APP_ORIGIN, context, webReady]);

  const navigateInsideApp = useCallback((url: string, userId?: string, eventId?: string) => {
    if (!userId || !isAllowedAppUrl(url) || new URL(url).pathname !== '/') return;
    setNotificationTarget({ url, userId, eventId, revision: ++routeRevision.current });
    setNotificationPromptDismissed(true);
  }, [isAllowedAppUrl]);

  useEffect(() => {
    if (!notificationTarget || !webReady || !nativeUserId || nativeUserId !== routerUserId) return;
    if (notificationTarget.userId !== nativeUserId) { setNotificationTarget(null); return; }
    const deliver = () => webViewRef.current?.injectJavaScript(`
      if (window === window.top && window.location.origin === ${JSON.stringify(APP_ORIGIN)}) {
        window.dispatchEvent(new CustomEvent('shadowchat:native-open', {detail:${JSON.stringify(notificationTarget)}}));
      }
      true;
    `);
    deliver();
    // WebKit can lose an injection during a process resume. Retries keep
    // the same revision and stop on acknowledgement or a document change.
    const retry = setTimeout(deliver, 700);
    const finalRetry = setTimeout(deliver, 2400);
    return () => { clearTimeout(retry); clearTimeout(finalRetry); };
  }, [APP_ORIGIN, nativeUserId, notificationTarget, routerUserId, webReady]);

  useEffect(() => {
    const show = Keyboard?.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard?.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show?.remove(); hide?.remove(); };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !appRuntime.streamlined || documentLoaded || loadError) return;
    const watchdog = setTimeout(() => {
      reportLaunch(1, 'Connection interrupted');
      setLoadError('This page is taking longer than usual. Check your connection or try again.');
    }, 25000);
    return () => clearTimeout(watchdog);
  }, [documentLoaded, loadError, reloadKey, reportLaunch]);

  useEffect(
    () => subscribeToNativeNotificationRoutes(navigateInsideApp),
    [navigateInsideApp]
  );

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!canGoBack) return false;
        webViewRef.current?.goBack();
        return true;
      }
    );
    return () => subscription.remove();
  }, [canGoBack]);

  const syncNativeSession=useCallback(async(nextSession:{accessToken:string;refreshToken:string;userId:string}|null):Promise<Session|null>=>{
    const client=getSupabase(context);
    let accepted:boolean;
    try{accepted=await runCommunityOperation(context,()=>communityController!.runSession(context,APP_ORIGIN,nextSession,{
      getUser:async token=>{const {data,error}=await runNotificationStage({stage:'syncing_session',operation:()=>client.auth.getUser(token)});if(error||!data.user)throw new Error('Account verification failed.');return {id:data.user.id};},
      setSession:async value=>{const {data,error}=await runNotificationStage({stage:'syncing_session',operation:()=>client.auth.setSession({access_token:value.accessToken,refresh_token:value.refreshToken})});if(error||!data.session)throw new Error('Session synchronization failed.');return {id:data.session.user.id};},
      clearSession:reason=>resetCommunityMemory(context,reason!=='signout'),
    }));}finally{announceCommunityChange();}
    if(!accepted||!isCurrentCommunity(context))return null;
    setNativeUserId(nextSession?.userId??null);setBridgeError(null);announceCommunityChange();
    return nextSession ? (await client.auth.getSession()).data.session : null;
  },[APP_ORIGIN,context]);

  const prepareEnrollmentChallenge = useCallback(async (requestId: string) => {
    await settleNativeNotificationEnrollmentAttempt();
    const challenges = enrollmentChallengesRef.current;
    let pending = challenges.get(requestId);
    if (!pending) {
      if (challenges.size >= 32) {
        const oldestRequestId = challenges.keys().next().value;
        if (typeof oldestRequestId === 'string') {
          challenges.delete(oldestRequestId);
        }
      }
      pending = (async () => {
        const [
          installationKey,
          verifierBytes,
          installationCredentialBytes,
        ] = await Promise.all([
          getNativeNotificationInstallationKey(),
          Crypto.getRandomBytesAsync(32),
          Crypto.getRandomBytesAsync(32),
        ]);
        const verifier = Array.from(verifierBytes)
          .map(value => value.toString(16).padStart(2, '0'))
          .join('');
        const challenge = await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          verifier
        );
        const installationCredential = Array.from(installationCredentialBytes)
          .map(value => value.toString(16).padStart(2, '0'))
          .join('');
        const credentialChallenge = await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          installationCredential
        );
        return {
          installationKey,
          verifier,
          challenge,
          installationCredential,
          credentialChallenge,
        };
      })();
      challenges.set(requestId, pending);
      setTimeout(() => {
        if (challenges.get(requestId) === pending) {
          challenges.delete(requestId);
        }
      }, 5 * 60_000);
    }
    const challenge = await pending;
    if(!isCurrentCommunity(context))return;
    publishNativeNotificationEnrollmentChallenge(webViewRef.current, {
      requestId,
      installationKey: challenge.installationKey,
      challenge: challenge.challenge,
      credentialChallenge: challenge.credentialChallenge,
    });
  }, [context]);

  const processNativeMessage = useCallback((message: NativeWebMessage) => {
    if(!isCurrentCommunity(context))return;
    if (message.type === 'notifications_foreground_authorize') {
      if (!managesForegroundPresentation()) return;
      const respond = (decision: PresentationDecision) => {
        if (!isCurrentCommunity(context)) return;
        const { requestId, userId, eventId, generation } = message;
        const detail = { version: 1, requestId, userId, eventId, generation, decision };
        webViewRef.current?.injectJavaScript(`
          if(window===window.top && window.location.origin===${JSON.stringify(APP_ORIGIN)}) {
            window.dispatchEvent(new CustomEvent('shadowchat:native-foreground-decision',{detail:${JSON.stringify(detail)}}));
          } true;`);
      };
      if (!nativeUserId || nativeUserId !== message.userId) respond('wait');
      else void nativeNotifications.authorizeForeground(message).then(respond, () => respond('wait'));
      return;
    }
    if (message.type === 'notifications_enrollment_prepare') {
      void prepareEnrollmentChallenge(message.requestId).catch(caught => {
        const messageText = caught instanceof Error
          ? caught.message
          : 'The native notification handshake failed.';
        setBridgeError(messageText);
      });
      return;
    }

    if (message.type === 'notifications_clear_events') {
        if (appRuntime.streamlined && nativeUserId)
          void nativeNotifications
            .clearEvents(message.eventIds, nativeUserId)
            .catch(() => undefined);
        return;
      }
      if (message.type === 'notifications_foreground_displayed') {
        if (appRuntime.streamlined && nativeUserId)
          void nativeNotifications
            .confirmDisplayed(message.eventIds, nativeUserId)
            .catch(() => undefined);
        return;
      }
      if (message.type === 'notification_preferences_changed') {
        if (appRuntime.streamlined && nativeUserId === message.userId)
          nativeNotifications.updatePolicy(message);
        return;
      }
      if (message.type === 'notifications_badge_refresh') {
      if (!appRuntime.streamlined) return;
      void nativeNotifications.refreshBadge().catch(() => undefined);
      return;
    }

    const publishMessageError = (
      caught: unknown,
      failedRequestId: string | null = null
    ) => {
      const messageText = caught instanceof Error
        ? caught.message
        : 'Native app synchronization failed.';
      setBridgeError(messageText);
      publishTrackedNotificationState({
        ...notificationState,
        busy: false,
        error: messageText,
        requestId: failedRequestId,
        stage: 'failed',
      });
    };

    if (message.type === 'community_choose') {
      if (!appRuntime.streamlined) return;
      if (pendingSessionLossRef.current) {
        clearTimeout(pendingSessionLossRef.current);
        pendingSessionLossRef.current = null;
      }
      // Explicit switching does not wait for the recovery grace period. Keep
      // revocation and native sign-out ordered before opening the chooser.
      void communityChooserTransition.current.request({
        notificationQueue: notificationCommandQueueRef.current!,
        sessionQueue: commandQueueRef.current!,
        isCurrent: () => isCurrentCommunity(context),
        revoke: () => nativeNotifications.disableThisDevice(`community-change-${Date.now()}`, false),
        clearSession: () => syncNativeSession(null),
        openChooser: requestChooser,
      }).catch(caught => publishMessageError(caught));
      return;
    }

    if (message.type === 'auth_session') {
      if (!communityChooserTransition.current.acceptsAuthSession()) return;
      const applySession = () => {
        void notificationCommandQueueRef.current?.enqueue(async () => {
          const installation =
            await getNativeNotificationInstallationCredential();
          const shouldDisableInstallation = Boolean(
            installation && (
              !message.session ||
              installation.userId !== message.session.userId
            )
          );
          let lifecycleError: unknown = null;
          if (shouldDisableInstallation) {
            try {
              await nativeNotifications.disableThisDevice(
                `identity-change-${Date.now()}`, false
              );
            } catch (caught) {
              lifecycleError = caught;
            }
          }
          return lifecycleError;
        }).then(lifecycleError =>
          commandQueueRef.current?.enqueue(async () => {
            await syncNativeSession(message.session);
            if (lifecycleError) throw lifecycleError;
          })
        ).catch(caught => publishMessageError(caught));
      };

      if (pendingSessionLossRef.current) {
        clearTimeout(pendingSessionLossRef.current);
        pendingSessionLossRef.current = null;
      }

      if (message.session) {
        applySession();
      } else {
        // A WebKit process recovery can briefly report no hydrated web session.
        // Give the persistent WebView store time to restore before treating it
        // as a real sign-out and revoking this device's notification identity.
        pendingSessionLossRef.current = setTimeout(() => {
          pendingSessionLossRef.current = null;
          applySession();
        }, 2_000);
      }
      return;
    }

    const commandRequestId = (
      message.type === 'notifications_enable' ||
      message.type === 'notifications_disable'
    ) ? message.requestId : null;
    if (commandRequestId) {
      const handled = handledNativeCommandIdsRef.current;
      if (handled.has(commandRequestId)) {
        const cachedState =
          notificationStatesByRequestIdRef.current.get(commandRequestId);
        if (cachedState) publishTrackedNotificationState(cachedState);
        return;
      }
      handled.add(commandRequestId);
      if (handled.size > 128) {
        const oldest = handled.values().next().value;
        if (typeof oldest === 'string') handled.delete(oldest);
      }
    }

    if (message.type === 'notifications_enable') {
      publishTrackedNotificationState({
        ...notificationState,
        busy: true,
        error: null,
        requestId: message.requestId,
        stage: 'reading_permission',
      });
    }

    const queue = (
      message.type === 'notifications_enable' ||
      message.type === 'notifications_disable'
    ) ? notificationCommandQueueRef.current : commandQueueRef.current;

    void queue?.enqueue(async () => {
      try {
        if (message.type === 'notifications_enable') {
          const pendingChallenge =
            enrollmentChallengesRef.current.get(message.requestId);
          if (!pendingChallenge) {
            throw new Error(
              'The secure notification handshake expired. Try enabling notifications again.'
            );
          }
          const challenge = await pendingChallenge;
          try {
            await nativeNotifications.enable(
              message.requestId,
              message.ticket,
              challenge.verifier,
              challenge.installationCredential,
              message.userId
            );
          } finally {
            enrollmentChallengesRef.current.delete(message.requestId);
          }
          return;
        }
        if (message.type === 'notifications_disable') {
          await nativeNotifications.disableThisDevice(message.requestId);
          return;
        }
        if (message.type === 'notifications_open_settings') {
          await Linking.openSettings();
          return;
        }
        if (
          message.type === 'bridge_ready' ||
          message.type === 'native_state_request'
        ) {
          publishNotificationState();
        }
      } catch (caught) {
        const requestId = (
          message.type === 'notifications_enable' ||
          message.type === 'notifications_disable'
        ) ? message.requestId : null;
        publishMessageError(caught, requestId);
      }
    });
  }, [
    APP_ORIGIN,
    context,
    nativeUserId,
    nativeNotifications,
    notificationState,
    prepareEnrollmentChallenge,
    publishNotificationState,
    publishTrackedNotificationState,
    syncNativeSession,
    requestChooser,
  ]);

  useEffect(()=>addCommunityCleanup(context,async()=>{
    clipboardBridge.reset();
    if(pendingSessionLossRef.current){clearTimeout(pendingSessionLossRef.current);pendingSessionLossRef.current=null;}
    commandQueueRef.current?.cancel();notificationCommandQueueRef.current?.cancel();
    await Promise.all([commandQueueRef.current?.drain(),notificationCommandQueueRef.current?.drain()]);
    enrollmentChallengesRef.current.clear();
  }),[clipboardBridge,context]);

  useEffect(() => () => {
    if (pendingSessionLossRef.current) {
      clearTimeout(pendingSessionLossRef.current);
      pendingSessionLossRef.current = null;
    }
  }, []);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    if (!communityController?.acceptsBridge(context,event.nativeEvent.url)) return;
    const launch = appRuntime.streamlined ? parseLaunchProgress(event.nativeEvent.data) : null;
    if (launch) {
      if (launch.progress === 1) {
        const ready = launch.stage === 'Ready';
        setDocumentLoaded(ready);
        setLoadError(ready ? null : 'Part of the app could not load. Check your connection and try again.');
      }
      reportLaunch(launch.progress, launch.stage);
      return;
    }
    try {
      const signal = JSON.parse(event.nativeEvent.data);
      if (signal?.version === 1 && typeof signal.userId === 'string') {
        if (signal.type === 'native_route_ready') { setRouterUserId(signal.userId); return; }
        if (signal.type === 'native_route_closed') {
          setRouterUserId(previous => previous === signal.userId ? null : previous);
          return;
        }
        if (signal.type === 'native_route_received') {
          setNotificationTarget(previous => previous?.revision === signal.revision && previous?.userId === signal.userId ? null : previous);
          return;
        }
      }
    } catch { /* Other bridge payloads are validated separately. */ }
    if (clipboardBridge.handle(event.nativeEvent.data, event.nativeEvent.url)) return;
    const message = parseNativeWebMessage(event.nativeEvent.data);
    if (message?.type === 'haptic_preferences' || message?.type === 'play_haptic') {
      haptics.handle(message);
      return;
    }
    if (message) processNativeMessage(message);
  }, [clipboardBridge, context, haptics, processNativeMessage, reportLaunch]);

  const handleNavigationChange = useCallback((navigation: WebViewNavigation) => {
    setCanGoBack(navigation.canGoBack);
    setRunnerActive(isRunnerRoute(navigation.url, APP_ORIGIN));
  }, [APP_ORIGIN]);

  // The '*' whitelist below delegates every scheme here; WebView otherwise
  // auto-opens excluded schemes before consulting our frame/gesture policy.
  const handleNavigationRequest = useCallback((request: AppNavigationRequest) => {
    const decision = decideAppNavigation(request, isAllowedAppUrl);
    if (decision === 'external') {
      void Linking.openURL(request.url).catch(() => {
        const help = request.url.startsWith('mailto:') ? request.url.slice(7).split('?')[0] : '';
        setBridgeError(help ? 'Mail could not open. Copy this address to your mail app. ' + help : 'This link could not open. Check that a compatible app is installed.');
      });
    }
    return decision === 'allow';
  }, [isAllowedAppUrl]);

  const showNotificationPrompt =
    Boolean(nativeUserId) && nativeUserId === routerUserId &&
    !loadError && !keyboardVisible && webReady &&
    nativeNotifications.deviceOptOut === false &&
    nativeNotifications.permission !== 'unknown' &&
    !nativeNotifications.busy &&
    !nativeNotifications.enabled &&
    !notificationPromptDismissed;

  if (!isSupabaseConfigured) {
    return <ConfigurationNotice />;
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <WebView
        key={reloadKey}
        accessibilityElementsHidden={Boolean(loadError)}
        importantForAccessibility={loadError ? 'no-hide-descendants' : 'auto'}
        ref={webViewRef}
        allowsBackForwardNavigationGestures={!runnerActive}
        allowsInlineMediaPlayback
        allowsLinkPreview={false}
        applicationNameForUserAgent="ShadoChatNative/1.0"
        automaticallyAdjustContentInsets={false}
        bounces={false}
        cacheEnabled
        incognito={false}
        hideKeyboardAccessoryView
        contentInsetAdjustmentBehavior="never"
        decelerationRate="normal"
        injectedJavaScriptBeforeContentLoaded={`${hapticCapabilityScript(APP_ORIGIN)}${foregroundBootstrapScript(APP_ORIGIN)}${notificationCapabilityScript(APP_ORIGIN, appRuntime.streamlined && supportsRichNotifications())}window.__SHADOWCHAT_NATIVE_CLIPBOARD__ = ${JSON.stringify(clipboardBridge.available)};${NATIVE_BOOTSTRAP_SCRIPT}${NATIVE_MAIN_DOCUMENT_LINK_SCRIPT}${appRuntime.streamlined ? NATIVE_LOADING_PRESENTATION_SCRIPT + STREAMLINED_LAUNCH_SCRIPT : ''}`}
        javaScriptCanOpenWindowsAutomatically={false}
        javaScriptEnabled
        mediaPlaybackRequiresUserAction={false}
        onContentProcessDidTerminate={() => {
          clipboardBridge.reset();
          setDocumentLoaded(false);
          setWebReady(false);
          setRouterUserId(null);
          setReloadKey(value => value + 1);
        }}
        onError={(event) => {
          reportLaunch(1, 'Connection interrupted');
          setLoadError(
            event.nativeEvent.description || 'Could not load ShadoChat.'
          );
        }}
        onHttpError={(event) => {
          if (failedMainDocument(event.nativeEvent.statusCode, event.nativeEvent.url, requestedDocument.current)) {
            reportLaunch(1, 'Connection interrupted');
            setLoadError(`ShadoChat returned ${event.nativeEvent.statusCode}.`);
          }
        }}
        onLoad={() => {
          setWebReady(true);
          publishNotificationState();
        }}
        onLoadStart={(event) => {
          requestedDocument.current = event.nativeEvent.url || APP_URL;
          setRouterUserId(null);
          setDocumentLoaded(false);
          setLoadError(null);
          clipboardBridge.reset();
          haptics.reset();
          setWebReady(false);
          reportLaunch(0.1, 'Loading community page');
        }}
        onLoadProgress={(event) => reportLaunch(pageLaunchProgress(event.nativeEvent.progress), 'Loading community page')}
        onMessage={(event) => {
          void handleMessage(event);
        }}
        onNavigationStateChange={handleNavigationChange}
        onShouldStartLoadWithRequest={handleNavigationRequest}
        originWhitelist={['*']}
        pullToRefreshEnabled={false}
        setSupportMultipleWindows={false}
        sharedCookiesEnabled={!appRuntime.streamlined}
        source={{
          uri: APP_URL,
          headers: {
            'Cache-Control': 'no-cache',
            Pragma: 'no-cache',
          },
        }}
        startInLoadingState={!appRuntime.streamlined}
        style={styles.webView}
        thirdPartyCookiesEnabled={!appRuntime.streamlined}
        renderLoading={() => (
          <View style={styles.loadingLayer}>
            <ActivityIndicator color="#E9C766" size="large" />
            <Text style={styles.loadingText}>Opening ShadoChat</Text>
          </View>
        )}
      />

      {loadError ? (
        <SafeAreaView accessibilityViewIsModal style={styles.blockingLayer}>
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.scrollPanel} contentContainerStyle={styles.centerContent}>
          <View style={styles.errorCard}>
            <Text style={styles.cardEyebrow}>Connection interrupted</Text>
            <Text accessibilityRole="alert" style={styles.cardTitle}>ShadoChat could not load</Text>
            <Text selectable style={styles.cardBody}>{loadError}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setDocumentLoaded(false);
                setWebReady(false);
                setRouterUserId(null);
                restartLaunch();
                setLoadError(null);
                setReloadKey(value => value + 1);
              }}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Try Again</Text>
            </Pressable>
          </View>
          </ScrollView>
        </SafeAreaView>
      ) : null}

      {showNotificationPrompt ? (
        <SafeAreaView pointerEvents="box-none" style={styles.promptLayer}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.promptCard}>
            <View style={styles.promptCopy}>
              <Text style={styles.cardEyebrow}>Native alerts</Text>
              <Text style={styles.promptTitle}>
                {nativeNotifications.permission === 'denied'
                  ? 'Notifications are off in iPhone Settings'
                  : 'Choose which alerts you want'}
              </Text>
              <Text style={styles.promptBody}>
                Choose alerts, sounds and badges. Lock-screen text depends on your preview choices in ShadoChat and iPhone Settings.
              </Text>
              {bridgeError || nativeNotifications.error ? (
                <Text selectable style={styles.inlineError}>
                  {bridgeError || nativeNotifications.error}
                </Text>
              ) : null}
            </View>
            <View style={styles.promptActions}>
              <Pressable
                accessibilityRole="button"
                disabled={nativeNotifications.busy}
                onPress={() => {
                  if (nativeNotifications.permission === 'denied') {
                    void Linking.openSettings().catch(() => setBridgeError('Open iPhone Settings and choose Notifications, then ShadoChat.'));
                  } else {
                    setNotificationPromptDismissed(true);
                    navigateInsideApp(getNotificationWebUrl(
                      '/?nativeApp=1&view=settings&settingsSection=notifications-audio'
                    ), nativeUserId ?? undefined);
                  }
                }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  nativeNotifications.busy && styles.disabled,
                  pressed && styles.pressed,
                ]}
              >
                {nativeNotifications.busy ? (
                  <ActivityIndicator color="#050505" />
                ) : (
                  <Text style={styles.primaryButtonText}>
                    {nativeNotifications.permission === 'denied'
                      ? 'Open Settings'
                      : 'Review notification settings'}
                  </Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setNotificationPromptDismissed(true)}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>Not Now</Text>
              </Pressable>
            </View>
          </ScrollView>
        </SafeAreaView>
      ) : null}

      {!loadError && !showNotificationPrompt && bridgeError ? (
        <SafeAreaView pointerEvents="box-none" style={styles.noticeLayer}>
          <View style={styles.notice}>
            <ScrollView style={{ flex: 1 }}><Text selectable accessibilityRole="alert" style={styles.noticeText}>{bridgeError}</Text></ScrollView>
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss notice" onPress={() => setBridgeError(null)} style={styles.dismissButton}>
              <Text style={styles.noticeDismiss}>×</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#050505',
  },
  webView: {
    flex: 1,
    backgroundColor: '#050505',
  },
  loadingLayer: {
    position: 'absolute',
    inset: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    backgroundColor: '#050505',
  },
  streamlinedLoadingLayer: {
    backgroundColor: '#0d0f10',
  },
  loadingText: {
    color: '#A69B82',
    fontSize: 14,
    fontWeight: '600',
  },
  centeredPanel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  brand: {
    color: '#F7E7B2',
    fontSize: 34,
    fontWeight: '800',
  },
  errorText: {
    color: '#F3A19D',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  blockingLayer: {
    position: 'absolute',
    inset: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(5, 5, 5, 0.92)',
    padding: 20,
  },
  scrollPanel: { width: '100%' },
  centerContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  dismissButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  errorCard: {
    width: '100%',
    maxWidth: 460,
    gap: 14,
    borderWidth: 1,
    borderColor: 'rgba(233, 199, 102, 0.28)',
    borderRadius: 24,
    backgroundColor: '#101112',
    padding: 22,
  },
  cardEyebrow: {
    color: '#E9C766',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  cardTitle: {
    color: '#F7F0DE',
    fontSize: 24,
    fontWeight: '800',
  },
  cardBody: {
    color: '#A69B82',
    fontSize: 15,
    lineHeight: 22,
  },
  promptLayer: {
    maxHeight: '75%',
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 14,
  },
  promptCard: {
    gap: 14,
    borderWidth: 1,
    borderColor: 'rgba(233, 199, 102, 0.38)',
    borderRadius: 24,
    backgroundColor: 'rgba(13, 14, 15, 0.98)',
    padding: 18,
    boxShadow: '0 18px 46px rgba(0, 0, 0, 0.58)',
  },
  promptCopy: {
    gap: 5,
  },
  promptTitle: {
    color: '#F7F0DE',
    fontSize: 18,
    fontWeight: '800',
  },
  promptBody: {
    color: '#A69B82',
    fontSize: 13,
    lineHeight: 19,
  },
  inlineError: {
    marginTop: 5,
    color: '#F3A19D',
    fontSize: 12,
    lineHeight: 17,
  },
  promptActions: {
    flexDirection: 'column',
    gap: 10,
  },
  primaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: '#E9C766',
    paddingHorizontal: 16,
  },
  primaryButtonText: {
    color: '#050505',
    fontSize: 14,
    fontWeight: '900',
  },
  secondaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(233, 199, 102, 0.28)',
    borderRadius: 16,
    paddingHorizontal: 16,
  },
  secondaryButtonText: {
    color: '#F7E7B2',
    fontSize: 14,
    fontWeight: '800',
  },
  noticeLayer: {
    maxHeight: '45%',
    position: 'absolute',
    left: 12,
    right: 12,
    top: 8,
  },
  notice: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(243, 161, 157, 0.38)',
    borderRadius: 16,
    backgroundColor: 'rgba(35, 18, 18, 0.97)',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  noticeText: {
    color: '#F3C4C0',
    fontSize: 12,
    lineHeight: 17,
  },
  noticeDismiss: {
    color: '#F3C4C0',
    fontSize: 24,
    fontWeight: '300',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.72,
  },
});
