import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { MONO, useTheme, type Theme } from '../theme';
import type { IconName } from './kit';

/** What the interpreter is doing. The orb shows exactly this and nothing invented. */
export type OrbState = 'idle' | 'listening' | 'detecting' | 'translating' | 'generating' | 'speaking' | 'paused' | 'reconnecting' | 'error';

const ICON: Record<OrbState, IconName> = {
  idle: 'mic-outline', listening: 'mic', detecting: 'globe-outline', translating: 'language', generating: 'sparkles-outline',
  speaking: 'volume-high', paused: 'pause', reconnecting: 'cloud-offline-outline', error: 'alert',
};

type WebStyle = ViewStyle & { backgroundImage?: string; boxShadow?: string };
const web = Platform.OS === 'web';

/** The pearl's body for a theme: brushed silver light moving over white (also used by the appearance previews). */
export function orbFill(th: Theme, mood: 'normal' | 'muted' | 'error' = 'normal'): WebStyle {
  if (!web) return { backgroundColor: mood === 'error' ? th.danger : th.sheen ? '#E9ECF0' : th.hero.accent };
  if (mood === 'error') return { backgroundImage: 'radial-gradient(circle at 34% 28%, #FFFFFF 0%, #FFE1E4 30%, #F3A3AA 75%, #E0707A 100%)' };
  if (!th.sheen) return { backgroundImage: 'radial-gradient(circle at 35% 28%, #FFFFFF 0%, #E0EAF9 28%, #8EAAD3 70%, #5E7DA8 100%)' };
  if (mood === 'muted') return { backgroundImage: 'radial-gradient(circle at 34% 28%, #FFFFFF 0%, #EEF1F4 40%, #C9CED6 100%)' };
  return { backgroundImage: 'radial-gradient(circle at 34% 26%, #FFFFFF 0%, rgba(255,255,255,0.9) 14%, rgba(255,255,255,0) 44%), conic-gradient(from 210deg, #FFFFFF, #E4E8ED, #C3CAD3, #F2F4F6, #D3D9E0, #9EA6B1, #EDF0F3, #FFFFFF)' };
}

/** Small brand mark: the translation glyph on a black disc (pearl at night) inside a thin silver ring. */
export function BrandMark({ size = 40 }: { size?: number }) {
  const th = useTheme();
  const ring: WebStyle = web && th.sheen ? { backgroundImage: 'linear-gradient(150deg, #FFFFFF 0%, #C3CAD3 50%, #8E96A1 100%)' } : { backgroundColor: th.hero.border };
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, padding: 1.5, alignItems: 'center', justifyContent: 'center' }, ring]}>
      <View style={{ flex: 1, alignSelf: 'stretch', borderRadius: size / 2, backgroundColor: th.sheen ? (th.dark ? MONO.darkText : MONO.button) : th.hero.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="language" size={size * 0.5} color={th.sheen ? (th.dark ? MONO.text : '#FFFFFF') : th.accent} />
      </View>
    </View>
  );
}

// Web: looping motion runs as CSS animations (compositor, no JavaScript per frame — easy on the battery).
const css = StyleSheet.create({
  spinSlow: { animationKeyframes: [{ '0%': { transform: [{ rotate: '0deg' }] }, '100%': { transform: [{ rotate: '360deg' }] } }], animationDuration: '28s', animationIterationCount: 'infinite', animationTimingFunction: 'linear' },
  spinMid: { animationKeyframes: [{ '0%': { transform: [{ rotate: '0deg' }] }, '100%': { transform: [{ rotate: '360deg' }] } }], animationDuration: '7s', animationIterationCount: 'infinite', animationTimingFunction: 'linear' },
  spinFast: { animationKeyframes: [{ '0%': { transform: [{ rotate: '0deg' }] }, '100%': { transform: [{ rotate: '360deg' }] } }], animationDuration: '2.6s', animationIterationCount: 'infinite', animationTimingFunction: 'linear' },
  breatheSlow: { animationKeyframes: [{ '0%': { transform: [{ scale: 1 }] }, '50%': { transform: [{ scale: 1.035 }] }, '100%': { transform: [{ scale: 1 }] } }], animationDuration: '5.6s', animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
  breatheFast: { animationKeyframes: [{ '0%': { transform: [{ scale: 1 }] }, '50%': { transform: [{ scale: 1.06 }] }, '100%': { transform: [{ scale: 1 }] } }], animationDuration: '1.4s', animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
  ripple: { animationKeyframes: [{ '0%': { transform: [{ scale: 0.9 }], opacity: 0.55 }, '100%': { transform: [{ scale: 1.45 }], opacity: 0 } }], animationDuration: '1.8s', animationIterationCount: 'infinite', animationTimingFunction: 'ease-out' },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any) as Record<string, ViewStyle>;

/**
 * The Monochrome Glass interpreter orb: a translucent pearl with slowly moving silver light.
 *  - Its halo follows the REAL microphone level (`subscribe`), and only while a session listens:
 *    an idle orb does not pretend to hear anything (it only breathes slowly and shows a mic outline).
 *  - Recognising: slow swirl + globe. Translating: faster swirl. Speaking: ripples + volume icon.
 *    Paused: grey pearl, still. Disconnected: grey pearl with a cloud, slow breathe. Error: rose, still.
 *  - Level updates set an Animated value directly (no re-render per audio frame). Reduced motion: no loops.
 */
export function Orb({ state, subscribe, size = 200, onPress, testID, label }: { state: OrbState; subscribe?: (fn: (level: number) => void) => () => void; size?: number; onPress?: () => void; testID?: string; label?: string }) {
  const th = useTheme();
  const level = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  const live = state === 'listening' || state === 'detecting' || state === 'translating' || state === 'speaking' || state === 'generating';
  const still = th.reduceMotion;

  // real amplitude, only while live
  useEffect(() => {
    if (!live || !subscribe) { level.setValue(0); return; }
    let last = 0;
    return subscribe((l) => {
      const v = Math.min(1, Math.sqrt(l) * 2.6);
      last = still ? v : last * 0.55 + v * 0.45;
      level.setValue(last);
    });
  }, [live, subscribe, level, still]);

  // native platforms only: JS-driven loops (the web uses the CSS animations above)
  useEffect(() => {
    if (web || still) { spin.setValue(0); breathe.setValue(0); return; }
    const loops: Animated.CompositeAnimation[] = [];
    const spinMs = state === 'translating' || state === 'generating' ? 2600 : state === 'detecting' ? 7000 : 0;
    if (spinMs) loops.push(Animated.loop(Animated.timing(spin, { toValue: 1, duration: spinMs, easing: Easing.linear, useNativeDriver: true })));
    if (state === 'reconnecting' || state === 'idle' || state === 'speaking') {
      const d = state === 'speaking' ? 700 : 2800;
      loops.push(Animated.loop(Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: d, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: d, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])));
    }
    loops.forEach((l) => l.start());
    return () => { loops.forEach((l) => l.stop()); spin.setValue(0); breathe.setValue(0); };
  }, [state, still, spin, breathe]);

  const mood = state === 'error' ? 'error' : state === 'paused' || state === 'reconnecting' ? 'muted' : 'normal';
  const ringColor = state === 'error' ? th.danger : state === 'reconnecting' ? th.warn : th.sheen ? (th.dark ? 'rgba(255,255,255,0.38)' : 'rgba(17,17,17,0.22)') : th.hero.accent;
  const core = size * 0.6;
  const swirl = state === 'translating' || state === 'generating' ? css.spinFast : state === 'detecting' ? css.spinMid : css.spinSlow;
  const spinning = !still && (mood === 'normal');
  const breatheCss = still ? null : state === 'speaking' ? css.breatheFast : state === 'idle' || state === 'reconnecting' ? css.breatheSlow : null;

  const glow: WebStyle = web
    ? { boxShadow: mood === 'error' ? `0 0 ${size * 0.25}px rgba(224,112,122,0.45)` : mood === 'muted' ? `0 0 ${size * 0.18}px rgba(160,168,180,0.35)` : th.sheen ? `0 0 ${size * 0.2}px ${th.dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.95)'}, 0 ${size * 0.08}px ${size * 0.22}px ${th.dark ? 'rgba(0,0,0,0.55)' : 'rgba(17,17,17,0.14)'}` : `0 0 ${Math.round(size * 0.22)}px rgba(142,170,211,0.55)` }
    : {};
  const pearl: WebStyle = web
    ? { backgroundImage: 'radial-gradient(circle at 33% 25%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.4) 16%, rgba(255,255,255,0) 40%), radial-gradient(circle at 68% 82%, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 38%)', boxShadow: `inset 0 -${core * 0.08}px ${core * 0.2}px rgba(17,17,17,${th.dark ? 0.32 : 0.16}), inset 0 ${core * 0.05}px ${core * 0.12}px rgba(255,255,255,0.75)` }
    : {};
  const ring = (k: number, o: number) => ({ position: 'absolute' as const, width: size * k, height: size * k, borderRadius: (size * k) / 2, borderWidth: 1.5, borderColor: ringColor, opacity: o });
  const levelScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.3] });
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const breatheScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, state === 'speaking' ? 1.06 : 1.035] });
  const iconColor = state === 'error' ? '#FFFFFF' : MONO.text;

  const body = (
    <View testID={testID} accessibilityLabel={label} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* halo rings follow the real microphone level, only while live */}
      <Animated.View pointerEvents="none" style={[ring(0.98, live ? 0.28 : 0), { transform: [{ scale: levelScale }] }]} />
      <Animated.View pointerEvents="none" style={[ring(0.8, live ? 0.45 : 0.14), { transform: [{ scale: Animated.add(1, Animated.multiply(level, 0.14)) }] }]} />
      {/* speaking: ripples outward from the pearl */}
      {state === 'speaking' && !still && web && <View pointerEvents="none" style={[ring(0.66, 1), { borderWidth: 2 }, css.ripple]} />}
      {/* the pearl */}
      <Animated.View style={[{ width: core, height: core, borderRadius: core / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, glow as ViewStyle, web ? breatheCss : { transform: [{ scale: breatheScale }] }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: core / 2 }, orbFill(th, mood) as ViewStyle, web ? (spinning ? swirl : null) : { transform: [{ rotate }] }]} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: core / 2 }, pearl as ViewStyle]} />
        <Ionicons name={ICON[state]} size={core * 0.3} color={iconColor} style={{ opacity: state === 'error' ? 1 : 0.82 }} />
      </Animated.View>
    </View>
  );
  if (!onPress) return body;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }] })}>{body}</Pressable>;
}
