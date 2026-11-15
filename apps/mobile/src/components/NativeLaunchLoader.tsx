import { Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeLoadingAura } from './NativeLoadingAura';
import { NativeLoadingFill } from './NativeLoadingFill';

// Metro requires a static asset reference; these are the approved bundled pixels.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const NATIVE_LOADING_MARK = require('../../assets/images/shado-round-mark.png');

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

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
  const auraBasis = landscape ? height * 0.52 : Math.min(width - 48, height * (height < 700 ? 0.4 : 0.38));
  const auraSize = Math.round(clamp(auraBasis * (largeText ? 0.72 : 1), 140, 320));
  const markSize = Math.round(clamp(auraSize * 0.32, 64, 104));

  return (
    <ScrollView
      style={styles.panel}
      contentContainerStyle={[styles.content, {
        paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24,
        paddingLeft: insets.left + 24, paddingRight: insets.right + 24,
      }]}
      bounces={false}
      alwaysBounceVertical={false}
    >
      <View style={[styles.focus, landscape && styles.focusLandscape]}>
        <View style={[styles.emblem, { width: auraSize, height: auraSize }]}>
          <NativeLoadingAura size={auraSize} />
          <Image source={NATIVE_LOADING_MARK} style={{ width: markSize, height: markSize }} accessible={false} />
        </View>
        <View style={[styles.identity, landscape && styles.identityLandscape]}>
          <Text style={styles.brand} accessibilityRole="header">ShadoChat</Text>
          <View style={styles.rule} />
          <Text style={[styles.headline, landscape && styles.textStart]}>Where your community gathers</Text>
        </View>
      </View>
      <View
        style={styles.status}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={stage}
        accessibilityValue={measured === 1
          ? { min: 0, max: 100, now: 100, text: 'Ready' }
          : { text: stage }}
      >
        <Text style={styles.stage}>{stage}</Text>
        <View style={styles.track}>
          <NativeLoadingFill progress={measured} />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, alignSelf: 'stretch', backgroundColor: '#0d0f10' },
  content: { flexGrow: 1, alignItems: 'center' },
  focus: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 32 },
  focusLandscape: { flexDirection: 'row', gap: 40, paddingBottom: 20 },
  emblem: { alignItems: 'center', justifyContent: 'center' },
  identity: { alignItems: 'center', marginTop: 4 },
  identityLandscape: { alignItems: 'flex-start', flexShrink: 1, marginTop: 0 },
  brand: { color: '#F4EEDF', fontSize: 30, lineHeight: 36, fontWeight: '600', letterSpacing: 0.6 },
  rule: { width: 28, height: 1, marginTop: 14, marginBottom: 14, backgroundColor: 'rgba(233, 199, 102, 0.6)' },
  headline: { color: '#B9AE97', fontSize: 16, lineHeight: 22, letterSpacing: 0.2, textAlign: 'center' },
  textStart: { textAlign: 'left' },
  status: { width: '100%', maxWidth: 320, gap: 12 },
  stage: { color: '#D8CCB0', fontSize: 14, lineHeight: 20, fontWeight: '500' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(233, 199, 102, 0.16)' },
});
