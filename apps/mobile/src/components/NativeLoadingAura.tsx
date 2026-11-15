/*
 * Decorative gold signal rings behind the native loading mark.
 *
 * Adapted from the Magic UI "Ripple" component (web/Tailwind source,
 * https://magicui.design/docs/components/ripple). This React Native version
 * keeps its idea of concentric circles that breathe inward with a small
 * per-ring stagger. It uses fewer rings, ShadoChat gold hairlines and
 * Reanimated instead of CSS keyframes. Motion stops while the app is
 * inactive/backgrounded and never starts when the OS requests reduced motion;
 * the rings then remain as a still composition.
 *
 * MIT License
 *
 * Copyright (c) Magic UI
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View, type AppStateStatus } from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withTiming,
} from 'react-native-reanimated';

// Diameter as a fraction of the aura, border alpha and faint inner wash.
const RINGS = [
  { scale: 0.5, border: 0.42, wash: 0.06 },
  { scale: 0.7, border: 0.24, wash: 0.03 },
  { scale: 0.88, border: 0.13, wash: 0.015 },
  { scale: 1, border: 0.06, wash: 0 },
] as const;
const BREATH_MS = 2600;
const STAGGER_MS = 140;

// "unknown" can be reported before the first native lifecycle event at cold start.
const visible = (state: AppStateStatus) => state !== 'background' && state !== 'inactive';

export function NativeLoadingAura({ size }: { size: number }) {
  const reduceMotion = useReducedMotion();
  const [foreground, setForeground] = useState(() => visible(AppState.currentState));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(visible(state)));
    return () => subscription.remove();
  }, []);
  const running = foreground && !reduceMotion;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.aura, { width: size, height: size }]}
    >
      {RINGS.map((ring, index) => (
        <AuraRing key={index} index={index} diameter={Math.round(size * ring.scale)} border={ring.border} wash={ring.wash} running={running} />
      ))}
    </View>
  );
}

function AuraRing({ index, diameter, border, wash, running }: {
  index: number; diameter: number; border: number; wash: number; running: boolean;
}) {
  const breath = useSharedValue(0);
  useEffect(() => {
    if (!running) return;
    breath.value = withDelay(index * STAGGER_MS, withRepeat(
      withTiming(1, { duration: BREATH_MS, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
      -1, true, undefined, ReduceMotion.System,
    ), ReduceMotion.System);
    return () => { cancelAnimation(breath); breath.value = 0; };
  }, [breath, index, running]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - breath.value * 0.25,
    transform: [{ scale: 1 - breath.value * 0.06 }],
  }));
  return (
    <Animated.View
      style={[styles.ring, {
        width: diameter, height: diameter, borderRadius: diameter / 2,
        borderColor: `rgba(233, 199, 102, ${border})`, backgroundColor: `rgba(233, 199, 102, ${wash})`,
      }, style]}
    />
  );
}

const styles = StyleSheet.create({
  aura: { position: 'absolute', top: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1 },
});
