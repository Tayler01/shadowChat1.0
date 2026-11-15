/*
 * Decorative motion for the native loading lockup, in two variants:
 *
 * "halo" (default) is a soft gold light field behind the unframed mark. It has
 * no outline or enclosing shape; a tight glow breathes slowly over a wider
 * still one.
 *
 * "wave" is the small pulsing dot grid beside the stage text. It is adapted
 * from the Beautiful UI "LoadingState" pixel-grid loader, "Dots" variant
 * (web/Tailwind source, https://www.beautifului.dev/r/loading-state.json).
 * This React Native version keeps its 3x3 grid of round cells crossed by a
 * chevron wavefront driving right, where each cell's pulse is delayed by its
 * distance from the front's origin. It is slowed, drawn as ShadoChat gold dots
 * and driven by one Reanimated clock instead of per-cell CSS keyframes. The
 * upstream elapsed timer, label shimmer and video variant are not used.
 *
 * Motion stops while the app is inactive/backgrounded and never starts when
 * the OS requests reduced motion; the halo then rests as a still glow and the
 * grid as a still chevron.
 *
 * MIT License
 *
 * Copyright (c) 2026 Shane Levine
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
  withRepeat, withTiming, type SharedValue,
} from 'react-native-reanimated';

const BREATH_MS = 3200;
// Glow disc diameter as a fraction of the mark; it stays hidden behind the mark.
const CORE = 0.8;

const CELLS = 3;
const CYCLE_MS = 1600;
// Fractions of one cycle: delay per chevron step, and how long a dot stays lit.
const STEP = 0.12;
const PULSE = 0.5;
// Clock position shown while still; it freezes the front mid-grid.
const REST = 0.37;
const DIM = 0.2;
const LIT = 0.8;

// The front starts at the middle of the left edge and spreads right and outward.
const GRID = Array.from({ length: CELLS }, (_, row) =>
  Array.from({ length: CELLS }, (_, column) =>
    (column + Math.abs(row - (CELLS - 1) / 2)) * STEP));

// "unknown" can be reported before the first native lifecycle event at cold start.
const visible = (state: AppStateStatus) => state !== 'background' && state !== 'inactive';

function useDecorativeMotion() {
  const reduceMotion = useReducedMotion();
  const [foreground, setForeground] = useState(() => visible(AppState.currentState));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(visible(state)));
    return () => subscription.remove();
  }, []);
  return foreground && !reduceMotion;
}

export function NativeLoadingAura({ size, variant = 'halo' }: { size: number; variant?: 'halo' | 'wave' }) {
  return variant === 'wave' ? <DotWave size={size} /> : <Halo size={size} />;
}

function Halo({ size }: { size: number }) {
  const running = useDecorativeMotion();
  const breath = useSharedValue(0);
  useEffect(() => {
    if (!running) return;
    breath.value = withRepeat(
      withTiming(1, { duration: BREATH_MS, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }),
      -1, true, undefined, ReduceMotion.System,
    );
    return () => { cancelAnimation(breath); breath.value = 0; };
  }, [breath, running]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.6 + breath.value * 0.4,
    transform: [{ scale: 1 + breath.value * 0.05 }],
  }));
  const core = Math.round(size * CORE);
  const disc = { width: core, height: core, borderRadius: core / 2 };
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.halo, { width: size, height: size }]}
    >
      <View
        style={[styles.glow, disc, {
          boxShadow: `0 0 ${Math.round(size * 1.1)}px ${Math.round(size * 0.25)}px rgba(233, 199, 102, 0.08)`,
        }]}
      />
      <Animated.View
        style={[styles.glow, disc, {
          boxShadow: `0 0 ${Math.round(size * 0.35)}px ${Math.round(size * 0.04)}px rgba(233, 199, 102, 0.22)`,
        }, style]}
      />
    </View>
  );
}

function DotWave({ size }: { size: number }) {
  const running = useDecorativeMotion();
  const clock = useSharedValue(REST);
  useEffect(() => {
    if (!running) return;
    clock.value = withRepeat(
      withTiming(REST + 1, { duration: CYCLE_MS, easing: Easing.linear, reduceMotion: ReduceMotion.System }),
      -1, false, undefined, ReduceMotion.System,
    );
    return () => { cancelAnimation(clock); clock.value = REST; };
  }, [clock, running]);
  const dot = Math.max(2, Math.round(size / 4.6));
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      {GRID.map((offsets, row) => (
        <View key={row} style={styles.row}>
          {offsets.map((offset, column) => (
            <View key={column} style={styles.cell}>
              <WaveDot clock={clock} offset={offset} size={dot} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function WaveDot({ clock, offset, size }: { clock: SharedValue<number>; offset: number; size: number }) {
  const style = useAnimatedStyle(() => {
    const phase = (((clock.value - offset) % 1) + 1) % 1;
    const lift = phase < PULSE ? Math.sin((phase / PULSE) * Math.PI) : 0;
    return { opacity: DIM + LIT * lift * lift };
  });
  return <Animated.View style={[styles.dot, { width: size, height: size, borderRadius: size / 2 }, style]} />;
}

const styles = StyleSheet.create({
  halo: { position: 'absolute', top: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  // Panel-colored and covered by the mark, so the shadow never depends on a
  // transparent view casting one.
  glow: { position: 'absolute', backgroundColor: '#0d0f10' },
  row: { flex: 1, flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dot: { backgroundColor: '#E9C766' },
});
