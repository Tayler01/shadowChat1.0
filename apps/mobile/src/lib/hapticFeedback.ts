import { requireOptionalNativeModule } from 'expo';
import { AppState } from 'react-native';
import type { NativeWebMessage } from './nativeWebProtocol';

type HapticMessage = Extract<NativeWebMessage, { type: 'haptic_preferences' | 'play_haptic' }>;
type HapticStyle = HapticMessage['style'];
type PlayHaptic = Extract<HapticMessage, { type: 'play_haptic' }>;
const feedback = requireOptionalNativeModule<{
  play(cue: PlayHaptic['cue'], style: HapticStyle): Promise<boolean>;
}>('ShadoChatFeedback');

export const hapticCapabilityScript = (origin: string) =>
  'if(window===window.top && window.location.origin===' + JSON.stringify(origin) + ') {' +
  'window.__SHADOWCHAT_NATIVE_HAPTICS__=' + JSON.stringify(!!feedback) + ';} true;';

export function createHapticController() {
  let enabled = false;
  let preferredStyle: HapticStyle = 'standard';
  let lastFeedback = -Infinity;
  return {
    reset() {
      enabled = false;
      lastFeedback = -Infinity;
    },
    handle(message: HapticMessage) {
      if (message.type === 'haptic_preferences') {
        enabled = message.enabled;
        preferredStyle = message.style;
        return;
      }
      const now = performance.now();
      if (!feedback || !enabled || AppState.currentState !== 'active' || now - lastFeedback < 85) return;
      lastFeedback = now;
      const style = preferredStyle === 'light' ? 'light' : message.style;
      void feedback.play(message.cue, style).catch(() => undefined);
    },
  };
}
