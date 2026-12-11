import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { useT } from '../i18n';
import { MONO, PRISM, useTheme, type Theme } from '../theme';
import type { IconName } from './kit';
import { Txt } from './kit';
import { useVisible } from './motion';

/**
 * What the interpreter is doing. The orb shows exactly this and nothing invented.
 * `waiting` (4.1) = a temporary provider limit is being waited out (rule 24); `reconnecting` = the
 * connection is being restored; `paused` = the user (or headphones) paused; `error` = stopped with a problem.
 */
export type OrbState = 'idle' | 'listening' | 'detecting' | 'translating' | 'generating' | 'speaking' | 'paused' | 'reconnecting' | 'waiting' | 'error';

const ICON: Record<OrbState, IconName> = {
  idle: 'mic-outline', listening: 'mic', detecting: 'globe-outline', translating: 'language', generating: 'sparkles-outline',
  speaking: 'volume-high', paused: 'pause', reconnecting: 'cloud-offline-outline', waiting: 'hourglass-outline', error: 'alert',
};

type WebStyle = ViewStyle & { backgroundImage?: string; boxShadow?: string; mixBlendMode?: string; animationPlayState?: string };
const web = Platform.OS === 'web';

/** The three light colours of the liquid for each state (Prism palette; calm amber only for reconnecting). */
export function orbColours(state: OrbState): { a: string; b: string; c: string; glow: string } {
  switch (state) {
    case 'listening': case 'detecting': return { a: PRISM.blue, b: PRISM.aqua, c: '#9FD8FF', glow: 'rgba(32,217,206,0.55)' };
    case 'translating': case 'generating': return { a: PRISM.blue, b: PRISM.violet, c: '#B49CFF', glow: 'rgba(147,112,255,0.55)' };
    case 'speaking': return { a: PRISM.aqua, b: '#5EE7F2', c: '#7FA6FF', glow: 'rgba(32,217,206,0.6)' };
    case 'reconnecting': return { a: PRISM.amber, b: '#7FA6FF', c: '#FFE2A6', glow: 'rgba(245,181,71,0.45)' };
    case 'waiting': return { a: PRISM.violet, b: '#7FA6FF', c: '#C9BCFF', glow: 'rgba(147,112,255,0.38)' };
    case 'paused': return { a: '#8E9AB4', b: '#C3CCDD', c: '#A7B3CB', glow: 'rgba(142,154,180,0.30)' };
    case 'error': return { a: '#E0707A', b: '#F3A3AA', c: '#B9A6FF', glow: 'rgba(224,112,122,0.40)' };
    default: return { a: PRISM.blue, b: PRISM.violet, c: '#7FE9E2', glow: 'rgba(66,123,255,0.42)' };
  }
}

/** The orb's body for a theme (also used by the small appearance previews). */
export function orbFill(th: Theme, mood: 'normal' | 'muted' | 'error' = 'normal'): WebStyle {
  if (!web) return { backgroundColor: mood === 'error' ? th.danger : th.prism ? PRISM.blue : th.sheen ? '#E9ECF0' : th.hero.accent };
  if (mood === 'error') return { backgroundImage: 'radial-gradient(circle at 34% 28%, #FFFFFF 0%, #FFE1E4 30%, #F3A3AA 75%, #E0707A 100%)' };
  if (th.prism) {
    const c = orbColours(mood === 'muted' ? 'paused' : 'idle');
    return { backgroundImage: `radial-gradient(circle at 32% 26%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0) 34%), radial-gradient(circle at 70% 75%, ${c.c} 0%, rgba(255,255,255,0) 45%), linear-gradient(140deg, ${c.a} 0%, ${c.b} 100%)` };
  }
  if (!th.sheen) return { backgroundImage: 'radial-gradient(circle at 35% 28%, #FFFFFF 0%, #E0EAF9 28%, #8EAAD3 70%, #5E7DA8 100%)' };
  if (mood === 'muted') return { backgroundImage: 'radial-gradient(circle at 34% 28%, #FFFFFF 0%, #EEF1F4 40%, #C9CED6 100%)' };
  return { backgroundImage: 'radial-gradient(circle at 34% 26%, #FFFFFF 0%, rgba(255,255,255,0.9) 14%, rgba(255,255,255,0) 44%), conic-gradient(from 210deg, #FFFFFF, #E4E8ED, #C3CAD3, #F2F4F6, #D3D9E0, #9EA6B1, #EDF0F3, #FFFFFF)' };
}

/** Brand mark: the translation glyph on a small Prism glass drop (Monochrome: black disc in a silver ring). */
export function BrandMark({ size = 40 }: { size?: number }) {
  const th = useTheme();
  if (th.prism) {
    return (
      <View testID="brand-mark" style={[{ width: size, height: size, borderRadius: size * 0.34, alignItems: 'center', justifyContent: 'center', backgroundColor: PRISM.blue, overflow: 'hidden' },
        web ? ({ backgroundImage: `radial-gradient(circle at 30% 22%, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0) 40%), linear-gradient(140deg, ${PRISM.blue} 0%, ${PRISM.violet} 62%, ${PRISM.aqua} 120%)`, boxShadow: `0 6px 16px ${th.prism.glow}, inset 0 1px 0 rgba(255,255,255,0.5)` } as WebStyle) : null]}>
        <Ionicons name="language" size={size * 0.52} color="#FFFFFF" />
      </View>
    );
  }
  const ring: WebStyle = web && th.sheen ? { backgroundImage: 'linear-gradient(150deg, #FFFFFF 0%, #C3CAD3 50%, #8E96A1 100%)' } : { backgroundColor: th.hero.border };
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, padding: 1.5, alignItems: 'center', justifyContent: 'center' }, ring]}>
      <View style={{ flex: 1, alignSelf: 'stretch', borderRadius: size / 2, backgroundColor: th.sheen ? (th.dark ? MONO.darkText : MONO.button) : th.hero.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="language" size={size * 0.5} color={th.sheen ? (th.dark ? MONO.text : '#FFFFFF') : th.accent} />
      </View>
    </View>
  );
}

// Web: looping motion runs as CSS animations on transform/opacity only (compositor, no JavaScript per frame).
const kf = (frames: Record<string, object>) => [frames];
const css = StyleSheet.create({
  spin: { animationKeyframes: kf({ '0%': { transform: [{ rotate: '0deg' }] }, '100%': { transform: [{ rotate: '360deg' }] } }), animationIterationCount: 'infinite', animationTimingFunction: 'linear' },
  spinBack: { animationKeyframes: kf({ '0%': { transform: [{ rotate: '360deg' }] }, '100%': { transform: [{ rotate: '0deg' }] } }), animationIterationCount: 'infinite', animationTimingFunction: 'linear' },
  // the liquid's slow deformation: a soft blob that stretches and drifts inside the sphere
  drift: { animationKeyframes: kf({ '0%': { transform: [{ translateX: 0 }, { translateY: 0 }, { scaleX: 1 }, { scaleY: 1 }] }, '33%': { transform: [{ translateX: 6 }, { translateY: -4 }, { scaleX: 1.14 }, { scaleY: 0.9 }] }, '66%': { transform: [{ translateX: -5 }, { translateY: 5 }, { scaleX: 0.92 }, { scaleY: 1.1 }] }, '100%': { transform: [{ translateX: 0 }, { translateY: 0 }, { scaleX: 1 }, { scaleY: 1 }] } }), animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
  breathe: { animationKeyframes: kf({ '0%': { transform: [{ scale: 1 }] }, '50%': { transform: [{ scale: 1.035 }] }, '100%': { transform: [{ scale: 1 }] } }), animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
  pulse: { animationKeyframes: kf({ '0%': { opacity: 0.35 }, '50%': { opacity: 0.9 }, '100%': { opacity: 0.35 } }), animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
  ripple: { animationKeyframes: kf({ '0%': { transform: [{ scale: 0.92 }], opacity: 0.6 }, '100%': { transform: [{ scale: 1.4 }], opacity: 0 } }), animationIterationCount: 'infinite', animationTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any) as Record<string, ViewStyle>;
const dur = (ms: number, delay = 0) => ({ animationDuration: `${ms}ms`, animationDelay: `${delay}ms` } as ViewStyle);

/** The liquid's tempo for each state: [swirl ms, drift ms, breathe ms]; 0 = still. */
function tempo(state: OrbState): [number, number, number] {
  switch (state) {
    case 'idle': return [26000, 9000, 6000];
    case 'listening': case 'detecting': return [11000, 5200, 0];
    case 'translating': case 'generating': return [3200, 2600, 0];
    case 'speaking': return [8000, 3200, 0];
    case 'reconnecting': return [0, 0, 3000];
    case 'waiting': return [0, 12000, 8000];
    default: return [0, 0, 0];
  }
}

/**
 * The PRISM LIQUID GLASS interpreter orb (4.1): a glass sphere filled with slowly moving blue, aqua
 * and violet light.
 *  - Listening: blue/aqua; the ripples and the sphere follow the REAL microphone level (`subscribe`),
 *    and only while a session listens.
 *  - Translating: blue/violet, a faster internal flow and a thin rotating arc (a processing sign, not sound).
 *  - Speaking: aqua/cyan; ripples follow the REAL level of the translated voice when the platform can
 *    measure it (`output`); otherwise a plain steady rhythm while the voice is queued.
 *  - Reconnecting: slow calm amber pulse. Waiting (temporary limit): quiet violet, very slow breathing.
 *  - Paused / stopped / error: still, muted, with the state named next to it by the screen.
 * Level updates set Animated values directly (no React render per audio frame). Nothing loops when
 * reduced motion is on, in reduced-effects mode, or while the page is hidden.
 */
export function Orb({ state, subscribe, output, size = 200, onPress, testID, label }: {
  state: OrbState;
  subscribe?: (fn: (level: number) => void) => () => void;
  /** real level of the translated voice playing now (null = cannot be measured) */
  output?: () => number | null;
  size?: number; onPress?: () => void; testID?: string; label?: string;
}) {
  const th = useTheme();
  const visible = useVisible();
  const level = useRef(new Animated.Value(0)).current;
  const voice = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  const listening = state === 'listening' || state === 'detecting';
  const micLive = listening || state === 'translating' || state === 'generating';
  const still = th.reduceMotion || !visible;
  const lite = th.effects === 'lite' || !th.prism;
  const [voiceMeasured, setVoiceMeasured] = useState(false);

  // real microphone amplitude, only while a session is listening
  useEffect(() => {
    if (!micLive || !subscribe) { level.setValue(0); return; }
    let last = 0;
    return subscribe((l) => {
      const v = Math.min(1, Math.sqrt(l) * 2.6);
      last = still ? v : last * 0.55 + v * 0.45;
      level.setValue(last);
    });
  }, [micLive, subscribe, level, still]);

  // real level of the translated voice, read ~15 times a second only while speaking and visible
  useEffect(() => {
    voice.setValue(0);
    if (state !== 'speaking' || !output || !visible) { setVoiceMeasured(false); return; }
    const first = output();
    if (first === null) { setVoiceMeasured(false); return; }
    setVoiceMeasured(true);
    let last = 0;
    const i = setInterval(() => {
      const l = output() ?? 0;
      const v = Math.min(1, Math.sqrt(l) * 2.2);
      last = th.reduceMotion ? v : last * 0.5 + v * 0.5;
      voice.setValue(last);
    }, 66);
    return () => { clearInterval(i); voice.setValue(0); };
  }, [state, output, visible, voice, th.reduceMotion]);

  // native platforms only: JS-driven loops (the web uses the CSS animations)
  useEffect(() => {
    if (web || still) { spin.setValue(0); breathe.setValue(0); return; }
    const [sw, , br] = tempo(state);
    const loops: Animated.CompositeAnimation[] = [];
    if (sw) loops.push(Animated.loop(Animated.timing(spin, { toValue: 1, duration: sw, easing: Easing.linear, useNativeDriver: true })));
    const d = br || (state === 'speaking' ? 700 : 0);
    if (d) loops.push(Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: d / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(breathe, { toValue: 0, duration: d / 2, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ])));
    loops.forEach((l) => l.start());
    return () => { loops.forEach((l) => l.stop()); spin.setValue(0); breathe.setValue(0); };
  }, [state, still, spin, breathe]);

  const col = orbColours(th.prism ? state : state === 'error' ? 'error' : 'paused');
  const core = size * 0.62;
  const [swirlMs, driftMs, breatheMs] = tempo(state);
  const animate = web && !still && !lite;
  const motion = still ? 'still' : lite ? 'lite' : 'full';
  const levelSource = micLive && subscribe ? 'mic' : state === 'speaking' && voiceMeasured ? 'voice' : 'none';

  const ring = (k: number, o: number, color = col.b, w = 1.5) => ({ position: 'absolute' as const, width: size * k, height: size * k, borderRadius: (size * k) / 2, borderWidth: w, borderColor: color, opacity: o });
  // rings stay inside the orb's box (≤ 1.0 of `size`) so they never cover the state text below
  const micScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });
  const voiceScale = voice.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] });
  const auraMic = level.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.25] });
  const auraVoice = voice.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.25] });
  const coreLevel = Animated.add(1, Animated.multiply(Animated.add(level, voice), 0.07));
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const breatheScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, state === 'speaking' ? 1.05 : 1.035] });

  // Monochrome and legacy appearances keep a simpler sphere in the same structure
  const sphereBase: WebStyle = web
    ? (th.prism
      ? { backgroundImage: `radial-gradient(circle at 50% 62%, ${col.b} 0%, ${col.a} 62%, ${th.dark ? '#16224A' : '#2A4BC9'} 130%)` }
      : orbFill(th, state === 'error' ? 'error' : state === 'paused' || state === 'reconnecting' || state === 'waiting' ? 'muted' : 'normal'))
    : { backgroundColor: th.prism ? col.a : th.hero.accent };
  const glass: WebStyle = web ? {
    backgroundImage: 'radial-gradient(circle at 32% 22%, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.35) 14%, rgba(255,255,255,0) 36%), radial-gradient(circle at 70% 88%, rgba(255,255,255,0.32) 0%, rgba(255,255,255,0) 32%)',
    boxShadow: `inset 0 -${core * 0.09}px ${core * 0.22}px rgba(16,24,39,${th.dark ? 0.42 : 0.24}), inset 0 ${core * 0.04}px ${core * 0.1}px rgba(255,255,255,0.65), inset 0 0 0 1px rgba(255,255,255,0.35)`,
  } : {};
  const shadow: WebStyle = web ? { boxShadow: th.prism ? `0 ${size * 0.07}px ${size * 0.2}px ${th.dark ? 'rgba(0,0,0,0.55)' : 'rgba(38,62,140,0.22)'}, 0 0 ${size * 0.16}px ${col.glow}` : `0 0 ${size * 0.18}px rgba(160,168,180,0.35)` } : {};
  const iconColor = th.prism || state === 'error' ? '#FFFFFF' : MONO.text;

  const body = (
    <View testID={testID} accessibilityLabel={label}
      {...({ dataSet: { orbState: state, orbMotion: motion, orbLevel: levelSource } } as object)}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {/* the aura: soft coloured light around the sphere (follows the real level while live) */}
      {th.prism && (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2 },
          web ? ({ backgroundImage: `radial-gradient(circle, ${col.glow} 0%, rgba(255,255,255,0) 66%)` } as WebStyle) : { backgroundColor: col.glow, opacity: 0.25 },
          { opacity: state === 'paused' || state === 'error' || state === 'idle' ? 0.55 : 0.9, transform: [{ scale: levelSource === 'voice' ? auraVoice : auraMic }] },
          animate && (state === 'reconnecting' || state === 'waiting') ? [css.pulse, dur(state === 'waiting' ? 8000 : 3000)] : null]} />
      )}
      {/* listening: two rings breathe with the real microphone level */}
      {listening && <Animated.View pointerEvents="none" testID={testID ? `${testID}-mic-ring` : undefined} style={[ring(0.96, 0.32), { transform: [{ scale: micScale }] }]} />}
      {listening && <Animated.View pointerEvents="none" style={[ring(0.78, 0.5), { transform: [{ scale: Animated.add(1, Animated.multiply(level, 0.2)) }] }]} />}
      {/* speaking: the real voice level (when measurable) and outward ripples while the voice plays */}
      {state === 'speaking' && <Animated.View pointerEvents="none" style={[ring(0.84, 0.45, col.b, 2), { transform: [{ scale: levelSource === 'voice' ? voiceScale : 1 }] }]} />}
      {state === 'speaking' && !still && web && <View pointerEvents="none" style={[ring(0.7, 1, col.a, 2), css.ripple, dur(1700)]} />}
      {state === 'speaking' && !still && web && !lite && <View pointerEvents="none" style={[ring(0.7, 1, col.b, 1.5), css.ripple, dur(1700, 850)]} />}
      {/* translating: a thin arc that turns (a processing sign, not a sound display) */}
      {(state === 'translating' || state === 'generating' || state === 'reconnecting') && (
        <View pointerEvents="none" testID={testID ? `${testID}-arc` : undefined}
          style={[{ position: 'absolute', width: size * 0.82, height: size * 0.82, borderRadius: size * 0.41, borderWidth: 2, borderColor: 'transparent', borderTopColor: col.b, borderRightColor: col.c, opacity: state === 'reconnecting' ? 0.6 : 0.85 },
            web && !still ? [css.spin, dur(state === 'reconnecting' ? 2800 : 1400)] : null]} />
      )}
      {/* the glass sphere */}
      <Animated.View style={[{ width: core, height: core, borderRadius: core / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, shadow as ViewStyle,
        { transform: [{ scale: coreLevel }] }]}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: core / 2, alignItems: 'center', justifyContent: 'center' },
          web ? (animate && breatheMs ? [css.breathe, dur(breatheMs)] : null) : { transform: [{ scale: breatheScale }] }]}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: core / 2 }, sphereBase as ViewStyle]} />
          {/* liquid light: an oversized coloured swirl turning slowly inside the glass */}
          {th.prism && (
            <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: core * 1.5, height: core * 1.5, left: -core * 0.25, top: -core * 0.25, borderRadius: core * 0.75, opacity: state === 'paused' || state === 'error' ? 0.35 : 0.8 },
              web ? ({ backgroundImage: `conic-gradient(from 20deg, ${col.a}, ${col.c}, ${col.b}, rgba(255,255,255,0.65), ${col.a})` } as WebStyle) : { backgroundColor: col.b },
              web ? (animate && swirlMs ? [css.spin, dur(swirlMs)] : null) : { transform: [{ rotate }] }]} />
          )}
          {/* the moving highlight blob (subtle deformation of the liquid) */}
          {th.prism && !lite && (
            <View pointerEvents="none" style={[{ position: 'absolute', width: core * 0.7, height: core * 0.55, left: core * 0.12, top: core * 0.1, borderRadius: core * 0.35 },
              web ? ({ backgroundImage: 'radial-gradient(ellipse at center, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0) 70%)' } as WebStyle) : null,
              animate && driftMs ? [css.drift, dur(driftMs)] : null]} />
          )}
          {th.prism && !lite && (
            <View pointerEvents="none" style={[{ position: 'absolute', width: core * 0.6, height: core * 0.6, right: -core * 0.05, bottom: -core * 0.08, borderRadius: core * 0.3 },
              web ? ({ backgroundImage: `radial-gradient(circle, ${col.c} 0%, rgba(255,255,255,0) 70%)` } as WebStyle) : null,
              animate && driftMs ? [css.drift, dur(Math.round(driftMs * 1.3), 400)] : null]} />
          )}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: core / 2 }, glass as ViewStyle]} />
          <Ionicons name={ICON[state]} size={core * 0.26} color={iconColor} style={[{ opacity: 0.94 }, web ? ({ textShadow: '0 1px 6px rgba(16,24,39,0.35)' } as object) : null]} />
        </Animated.View>
      </Animated.View>
    </View>
  );
  if (!onPress) return body;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.96 : 1 }] }, web ? ({ transition: 'transform 160ms cubic-bezier(0.34, 1.36, 0.64, 1)' } as object) : null]}>{body}</Pressable>;
}

/**
 * Profile → Appearance: every state of the orb side by side, so the owner can see what each one looks
 * like. The listening and speaking examples here are driven by a clearly labelled demonstration level,
 * never presented as a real sound.
 */
export function OrbTour() {
  const th = useTheme();
  const { t } = useT();
  const states: { s: OrbState; label: string }[] = [
    { s: 'idle', label: t.ready }, { s: 'listening', label: t.listening }, { s: 'translating', label: t.translating },
    { s: 'speaking', label: t.h_speaking }, { s: 'reconnecting', label: t.reconnecting }, { s: 'waiting', label: t.h_waiting },
    { s: 'paused', label: t.paused }, { s: 'error', label: t.h_error },
  ];
  // a demonstration level (sine), only on this page; labelled as such below
  const subs = useRef(new Set<(l: number) => void>()).current;
  const demoOut = useRef(0);
  useEffect(() => {
    if (th.reduceMotion) return;
    let k = 0;
    const i = setInterval(() => { k += 1; const l = 0.04 + 0.05 * (1 + Math.sin(k / 2.2)) * (0.6 + 0.4 * Math.sin(k / 7)); demoOut.current = l; subs.forEach((f) => f(l)); }, 90);
    return () => clearInterval(i);
  }, [subs, th.reduceMotion]);
  const subscribe = useRef((fn: (l: number) => void) => { subs.add(fn); return () => { subs.delete(fn); }; }).current;
  const output = useRef(() => demoOut.current).current;
  return (
    <View testID="orb-tour" style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
        {states.map((x) => (
          <View key={x.s} style={{ width: 104, alignItems: 'center' }}>
            <Orb state={x.s} size={96} subscribe={subscribe} output={output} testID={`orb-tour-${x.s}`} label={x.label} />
            <Txt size={13} weight="medium" color={th.textDim} center numberOfLines={2}>{x.label}</Txt>
          </View>
        ))}
      </View>
      <Txt size={12} color={th.textFaint} center>{t.ap_orbDemo}</Txt>
    </View>
  );
}
