import { useEffect, type ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeLoadingAura } from './NativeLoadingAura';
import { NativeLoadingFill } from './NativeLoadingFill';

// Metro requires a static asset reference; these are the approved bundled pixels.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const NATIVE_LOADING_MARK = require('../../assets/images/shado-round-mark.png');

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

// One centered lockup: the unframed mark on a soft light field, the name and
// tagline beneath it, then the progress line and stage as part of the same group,
// so nothing is stranded at a screen edge.
// The parent cover uses edges=[], so this surface owns its safe-area padding.
// Content flows (no absolute text) and scrolls when large text or a short
// landscape window cannot fit it. The tree shape is identical in every
// orientation so rotating never remounts the fill.
export function NativeLaunchLoader({ stage, progress }: { stage: string; progress?: number }) {
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const landscape = width > height && height < 600;
  const largeText = fontScale > 1.3;
  const measured = typeof progress === 'number' && Number.isFinite(progress)
    ? Math.max(0, Math.min(1, progress)) : undefined;
  const markBasis = Math.min(width, height) * (landscape ? 0.34 : 0.31);
  const markSize = Math.round(clamp(markBasis * (largeText ? 0.8 : 1), 80, 132));
  const waveSize = Math.round(14 * clamp(fontScale, 1, 1.6));

  return (
    <ScrollView
      style={styles.panel}
      contentContainerStyle={[styles.content, {
        // The extra bottom room lifts the lockup to the optical center in portrait.
        paddingTop: insets.top + 24, paddingBottom: insets.bottom + (landscape ? 24 : 56),
        paddingLeft: insets.left + 24, paddingRight: insets.right + 24,
      }]}
      bounces={false}
      alwaysBounceVertical={false}
    >
      <View style={[styles.lockup, landscape && styles.lockupLandscape]}>
        <View style={[styles.emblem, { width: markSize, height: markSize }]}>
          <NativeLoadingAura size={markSize} />
          <Image source={NATIVE_LOADING_MARK} style={{ width: markSize, height: markSize }} accessible={false} />
        </View>
        <View style={[styles.copy, landscape && styles.copyLandscape]}>
          <Text style={styles.brand} accessibilityRole="header">ShadoChat</Text>
          <Text style={[styles.headline, landscape && styles.textStart]}>Where your community gathers</Text>
          <View
            style={styles.status}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={stage}
            accessibilityValue={measured === 1
              ? { min: 0, max: 100, now: 100, text: 'Ready' }
              : { text: stage }}
          >
            <View style={styles.track}>
              <NativeLoadingFill progress={measured} />
            </View>
            <View style={[styles.stageRow, landscape && styles.stageRowLandscape]}>
              <NativeLoadingAura size={waveSize} variant="wave" />
              <Text style={[styles.stage, landscape && styles.textStart]}>{stage}</Text>
            </View>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const HANDOFF_MS = 180;

// Wraps the launch cover. Once the page beneath has reported it is ready, the
// cover stops taking touches and leaves the accessibility tree at once, then
// fades. The fade is presentation only: readiness is never held for it, and
// reduced motion skips it. The cover keeps its place in the tree while it
// leaves, so the lockup does not remount or move.
export function NativeLaunchHandoff({ leaving, onLeft, children }: { leaving: boolean; onLeft: () => void; children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (!leaving) return;
    if (reduceMotion) {
      onLeft();
      return;
    }
    opacity.value = withTiming(0, { duration: HANDOFF_MS, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.System });
    // Removal only tidies up a cover that is already invisible and inert.
    const removal = setTimeout(onLeft, HANDOFF_MS + 60);
    return () => { clearTimeout(removal); cancelAnimation(opacity); opacity.value = 1; };
  }, [leaving, onLeft, opacity, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      pointerEvents={leaving ? 'none' : 'auto'}
      accessibilityElementsHidden={leaving}
      importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
      style={[styles.handoff, style]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  handoff: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  panel: { flex: 1, alignSelf: 'stretch', backgroundColor: '#0d0f10' },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  lockup: { width: '100%', maxWidth: 360, alignItems: 'center' },
  lockupLandscape: { flexDirection: 'row', justifyContent: 'center', gap: 44, maxWidth: 600 },
  emblem: { alignItems: 'center', justifyContent: 'center' },
  copy: { alignSelf: 'stretch', alignItems: 'center', marginTop: 28 },
  copyLandscape: { alignSelf: 'center', alignItems: 'flex-start', flexShrink: 1, minWidth: 232, marginTop: 0 },
  brand: { color: '#F4EEDF', fontSize: 32, lineHeight: 38, fontWeight: '600', letterSpacing: 0.4 },
  headline: { color: '#B9AE97', fontSize: 15, lineHeight: 21, letterSpacing: 0.2, textAlign: 'center', marginTop: 6 },
  textStart: { textAlign: 'left' },
  status: { width: '100%', maxWidth: 232, marginTop: 32 },
  track: { height: 3, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(233, 199, 102, 0.16)' },
  stageRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 14 },
  stageRowLandscape: { justifyContent: 'flex-start' },
  stage: { flexShrink: 1, color: '#D8CCB0', fontSize: 14, lineHeight: 20, fontWeight: '500', textAlign: 'center' },
});
