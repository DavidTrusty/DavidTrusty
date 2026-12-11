import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../theme';

/**
 * PRISM MOTION SYSTEM (4.1). One place for durations, curves and springs so every animation in the
 * app feels the same. Rules:
 *  - only transform and opacity are animated (compositor-friendly, no layout per frame);
 *  - nothing waits for an animation: content is pressable from the first frame;
 *  - reduced motion (the system preference or the app setting) → every helper renders the end state;
 *  - looping motion runs only while the page is visible (`useVisible`) and never on idle screens.
 */
export const DURATION = { tap: 120, fast: 160, base: 240, slow: 380, page: 260 } as const;

/** Standard curves: `out` for things arriving, `inOut` for things moving, `emphasis` for reveals. */
export const EASE = {
  out: Easing.bezier(0.22, 1, 0.36, 1),
  inOut: Easing.bezier(0.65, 0, 0.35, 1),
  emphasis: Easing.bezier(0.2, 0.9, 0.1, 1),
} as const;

/** CSS versions of the same curves (web transitions and keyframes). */
export const CSS_EASE = {
  out: 'cubic-bezier(0.22, 1, 0.36, 1)',
  inOut: 'cubic-bezier(0.65, 0, 0.35, 1)',
  spring: 'cubic-bezier(0.34, 1.36, 0.64, 1)',
} as const;

/** Springs: `snappy` for indicators and toggles, `soft` for cards and panels. */
export const SPRING = {
  snappy: { damping: 20, stiffness: 260, mass: 0.9 },
  soft: { damping: 22, stiffness: 160, mass: 1 },
} as const;

export const nativeDriver = Platform.OS !== 'web';
const web = Platform.OS === 'web';

// Web: arrival animations are CSS keyframes (run by the browser, no JavaScript per frame, so they never compete
// with the screen that is being built). Measured in 4.1: the JavaScript-driven version slowed opening a screen.
const kf = (from: object) => [{ '0%': from, '100%': { opacity: 1, transform: [{ translateY: 0 }] } }];
const arrive = StyleSheet.create({
  page: { animationKeyframes: kf({ opacity: 0.35, transform: [{ translateY: 10 }] }), animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)', animationFillMode: 'both' },
  rise8: { animationKeyframes: kf({ opacity: 0, transform: [{ translateY: 8 }] }), animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)', animationFillMode: 'both' },
  rise10: { animationKeyframes: kf({ opacity: 0, transform: [{ translateY: 10 }] }), animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)', animationFillMode: 'both' },
  drop6: { animationKeyframes: kf({ opacity: 0, transform: [{ translateY: -6 }] }), animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)', animationFillMode: 'both' },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any) as Record<'page' | 'rise8' | 'rise10' | 'drop6', ViewStyle>;
const arriveFor = (d: number) => (d < 0 ? arrive.drop6 : d >= 10 ? arrive.rise10 : arrive.rise8);
const cssTime = (ms: number, delay = 0) => ({ animationDuration: `${ms}ms`, animationDelay: `${delay}ms` } as ViewStyle);

/** True while the page (or the Android WebView) is visible. Looping visuals stop when it is not. */
export function useVisible(): boolean {
  const [vis, setVis] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'));
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const on = () => setVis(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return vis;
}

/**
 * Fades and lifts its children in when they first appear (or when `k` changes): translation results,
 * banners, pages. 8 px and 240 ms; no motion at all when reduced motion is on.
 */
export function Reveal(props: { children: ReactNode; k?: string | number; style?: StyleProp<ViewStyle>; delay?: number; distance?: number; testID?: string }) {
  const th = useTheme();
  if (web) {
    const { children, k, style, delay = 0, distance = 8, testID } = props;
    // the key restarts the CSS animation when `k` changes (a new result or line)
    return <View key={k} testID={testID} style={[style, th.reduceMotion ? null : [arriveFor(distance), cssTime(DURATION.base, delay)]]}>{children}</View>;
  }
  return <RevealNative {...props} />;
}

function RevealNative({ children, k, style, delay = 0, distance = 8, testID }: { children: ReactNode; k?: string | number; style?: StyleProp<ViewStyle>; delay?: number; distance?: number; testID?: string }) {
  const th = useTheme();
  const v = useRef(new Animated.Value(th.reduceMotion ? 1 : 0)).current;
  useEffect(() => {
    if (th.reduceMotion) { v.setValue(1); return; }
    v.setValue(0);
    const a = Animated.timing(v, { toValue: 1, duration: DURATION.base, delay, easing: EASE.out, useNativeDriver: nativeDriver });
    a.start();
    return () => a.stop();
  }, [k, th.reduceMotion, v, delay]);
  return (
    <Animated.View testID={testID} style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * An expanding panel: content is mounted only while open (nothing hidden is laid out or read by a
 * screen reader); opening fades and slides it in, closing removes it at once so a tap is never delayed.
 */
export function Collapse({ open, children, testID }: { open: boolean; children: ReactNode; testID?: string }) {
  if (!open) return null;
  return <Reveal testID={testID} distance={-6}>{children}</Reveal>;
}

/**
 * Page transition: the new screen fades in with a small rise. Keyed by the screen name, so it runs on
 * navigation only, never on a re-render. The old screen is not kept alive (memory and audio stay
 * exactly as before).
 */
export function PageTransition({ k, children }: { k: string; children: ReactNode }) {
  const th = useTheme();
  const firstKey = useRef(k);
  if (web) {
    // no animation for the first screen after start-up; afterwards each navigation (new key) fades in by CSS
    const animate = !th.reduceMotion && k !== firstKey.current;
    if (k !== firstKey.current) firstKey.current = '\u0000';
    return <View key={k} testID="page" style={[{ flex: 1 }, animate ? [arrive.page, cssTime(DURATION.page)] : null]}>{children}</View>;
  }
  return <PageTransitionNative k={k}>{children}</PageTransitionNative>;
}

function PageTransitionNative({ k, children }: { k: string; children: ReactNode }) {
  const th = useTheme();
  const v = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (th.reduceMotion) { v.setValue(1); return; }
    v.setValue(0);
    const a = Animated.timing(v, { toValue: 1, duration: DURATION.page, easing: EASE.out, useNativeDriver: nativeDriver });
    a.start();
    return () => a.stop();
  }, [k, th.reduceMotion, v]);
  return (
    <Animated.View testID="page" style={{ flex: 1, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }), transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

/** A short notice that slides up, stays a moment and leaves by itself (copied, saved…). */
export function Toast({ text, k, testID = 'toast', ms = 2200 }: { text: string; k: number; testID?: string; ms?: number }) {
  const th = useTheme();
  const [shown, setShown] = useState(false);
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!k || !text) return;
    setShown(true);
    v.setValue(th.reduceMotion ? 1 : 0);
    if (!th.reduceMotion) Animated.spring(v, { toValue: 1, ...SPRING.snappy, useNativeDriver: nativeDriver }).start();
    const t = setTimeout(() => {
      if (th.reduceMotion) { setShown(false); return; }
      Animated.timing(v, { toValue: 0, duration: DURATION.fast, easing: EASE.inOut, useNativeDriver: nativeDriver }).start(() => setShown(false));
    }, ms);
    return () => clearTimeout(t);
  }, [k, text, ms, th.reduceMotion, v]);
  if (!shown) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 110, alignItems: 'center', zIndex: 50 }}>
      <Animated.View testID={testID} accessibilityLiveRegion="polite" {...({ role: 'status' } as object)}
        style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] },
          { backgroundColor: th.dark ? 'rgba(240,245,255,0.94)' : 'rgba(16,24,39,0.92)', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, maxWidth: 420 }]}>
        <Animated.Text style={{ color: th.dark ? '#101827' : '#F0F5FF', fontFamily: 'KantumruyPro_500Medium', fontSize: 15, lineHeight: 26, textAlign: 'center' }}>{text}</Animated.Text>
      </Animated.View>
    </View>
  );
}

/**
 * A softly drifting coloured light behind entry screens (setup, lock): two Prism glows moving very
 * slowly by CSS transform. Shown only where the user waits a moment; never behind live translation.
 * Still with reduced motion or reduced effects; nothing on legacy appearances.
 */
export function AuroraBackdrop() {
  const th = useTheme();
  const visible = useVisible();
  if (!th.prism || Platform.OS !== 'web') return null;
  const move = !th.reduceMotion && th.effects === 'full' && visible;
  const drift = (ms: number, dx: number, dy: number) => (move ? ({
    animationKeyframes: [{ '0%': { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] }, '50%': { transform: [{ translateX: dx }, { translateY: dy }, { scale: 1.12 }] }, '100%': { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] } }],
    animationDuration: `${ms}ms`, animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out',
  } as object) : null);
  const blob = (size: number, pos: object, color: string, anim: object | null) => (
    <View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2 }, pos, { backgroundImage: `radial-gradient(circle, ${color} 0%, rgba(255,255,255,0) 68%)` } as object, anim]} />
  );
  return (
    <View pointerEvents="none" testID="aurora" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' }}>
      {blob(520, { top: -160, left: -180 }, th.dark ? 'rgba(66,123,255,0.30)' : 'rgba(66,123,255,0.22)', drift(22000, 60, 40))}
      {blob(460, { top: 120, right: -200 }, th.dark ? 'rgba(147,112,255,0.28)' : 'rgba(147,112,255,0.20)', drift(26000, -50, 60))}
      {blob(420, { bottom: -180, left: 40 }, th.dark ? 'rgba(32,217,206,0.20)' : 'rgba(32,217,206,0.16)', drift(30000, 40, -50))}
    </View>
  );
}

/** A short horizontal shake for a wrong entry (code, unlock); no motion when reduced. */
export function useShake(): [Animated.Value, () => void] {
  const th = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const run = () => {
    if (th.reduceMotion) return;
    x.setValue(0);
    Animated.sequence([10, -9, 7, -5, 3, 0].map((v) => Animated.timing(x, { toValue: v, duration: 55, useNativeDriver: nativeDriver }))).start();
  };
  return [x, run];
}
