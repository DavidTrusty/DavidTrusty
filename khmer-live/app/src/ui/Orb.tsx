import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, View, type ViewStyle } from 'react-native';
import { useTheme } from '../theme';
import type { IconName } from './kit';

/** What the interpreter is doing. The orb shows exactly this and nothing invented. */
export type OrbState = 'idle' | 'listening' | 'detecting' | 'translating' | 'generating' | 'speaking' | 'paused' | 'reconnecting' | 'error';

const ICON: Record<OrbState, IconName> = {
  idle: 'mic-outline', listening: 'mic', detecting: 'globe-outline', translating: 'language', generating: 'sparkles-outline',
  speaking: 'volume-high', paused: 'pause', reconnecting: 'cloud-offline-outline', error: 'alert',
};

type WebStyle = ViewStyle & { backgroundImage?: string; boxShadow?: string };

/**
 * The animated interpreter orb (Glacier + Titanium colours).
 *  - Its pulse follows the REAL microphone level (`subscribe`), and only while a session listens:
 *    an idle orb does not pretend to hear anything.
 *  - Translating / generating show a slow rotating sheen; reconnecting a slow breathe; error is static.
 *  - Level updates set an Animated value directly — no React re-render per audio frame, so the
 *    animation never competes with audio processing. Reduced motion: no loops, level shown as a
 *    simple static ring.
 */
export function Orb({ state, subscribe, size = 200, onPress, testID, label }: { state: OrbState; subscribe?: (fn: (level: number) => void) => () => void; size?: number; onPress?: () => void; testID?: string; label?: string }) {
  const th = useTheme();
  const level = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  const native = Platform.OS !== 'web';
  const live = state === 'listening' || state === 'detecting' || state === 'translating' || state === 'speaking' || state === 'generating';

  // real amplitude, only while live
  useEffect(() => {
    if (!live || !subscribe) { level.setValue(0); return; }
    let last = 0;
    return subscribe((l) => {
      const v = Math.min(1, Math.sqrt(l) * 2.6);
      last = th.reduceMotion ? v : last * 0.55 + v * 0.45; // smooth but responsive
      level.setValue(last);
    });
  }, [live, subscribe, level, th.reduceMotion]);

  useEffect(() => {
    if (th.reduceMotion) { spin.setValue(0); breathe.setValue(0); return; }
    const loops: Animated.CompositeAnimation[] = [];
    if (state === 'translating' || state === 'generating' || state === 'detecting') {
      loops.push(Animated.loop(Animated.timing(spin, { toValue: 1, duration: state === 'detecting' ? 1600 : 2600, easing: Easing.linear, useNativeDriver: native })));
    }
    if (state === 'reconnecting' || state === 'idle' || state === 'speaking') {
      loops.push(Animated.loop(Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: state === 'idle' ? 2800 : 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
        Animated.timing(breathe, { toValue: 0, duration: state === 'idle' ? 2800 : 1200, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      ])));
    }
    loops.forEach((l) => l.start());
    return () => { loops.forEach((l) => l.stop()); spin.setValue(0); breathe.setValue(0); };
  }, [state, th.reduceMotion, spin, breathe, native]);

  const p = th.hero;
  const tint = state === 'error' ? th.danger : state === 'reconnecting' ? th.warn : state === 'paused' ? p.textDim : p.accent;
  const core = size * 0.56;
  const coreStyle: WebStyle = Platform.OS === 'web'
    ? { backgroundImage: state === 'error' ? `radial-gradient(circle at 35% 30%, #FFD5D7 0%, ${th.danger} 75%)` : `radial-gradient(circle at 35% 28%, #FFFFFF 0%, #E0EAF9 28%, #8EAAD3 70%, #5E7DA8 100%)`, boxShadow: `0 0 ${Math.round(size * 0.22)}px rgba(142,170,211,0.55), inset 0 -10px 24px rgba(28,37,51,0.35)` }
    : { backgroundColor: tint };
  const ring = (k: number, o: number) => ({
    position: 'absolute' as const, width: size * k, height: size * k, borderRadius: (size * k) / 2,
    borderWidth: 1.5, borderColor: tint, opacity: o,
  });
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const levelScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.32] });
  const breatheScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  const body = (
    <View testID={testID} accessibilityLabel={label} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* outer rings: react to the real level */}
      <Animated.View pointerEvents="none" style={[ring(0.98, live ? 0.22 : 0.12), { transform: [{ scale: levelScale }] }]} />
      <Animated.View pointerEvents="none" style={[ring(0.82, live ? 0.4 : 0.2), { transform: [{ scale: Animated.add(1, Animated.multiply(level, 0.16)) }] }]} />
      {/* rotating sheen while working */}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', width: size * 0.7, height: size * 0.7, borderRadius: size * 0.35, borderWidth: 3, borderColor: 'transparent', borderTopColor: (state === 'translating' || state === 'generating' || state === 'detecting') ? p.accent : 'transparent', borderRightColor: (state === 'translating' || state === 'generating') ? 'rgba(142,170,211,0.35)' : 'transparent', transform: [{ rotate }] }} />
      {/* the core */}
      <Animated.View style={[{ width: core, height: core, borderRadius: core / 2, alignItems: 'center', justifyContent: 'center', transform: [{ scale: breatheScale }] }, coreStyle as ViewStyle]}>
        <Ionicons name={ICON[state]} size={core * 0.4} color={state === 'error' ? '#FFFFFF' : '#1C2533'} />
      </Animated.View>
    </View>
  );
  if (!onPress) return body;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }] })}>{body}</Pressable>;
}
