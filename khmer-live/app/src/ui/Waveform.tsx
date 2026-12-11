import { useEffect, useMemo, useRef } from 'react';
import { Animated, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { PRISM, useTheme } from '../theme';
import { useVisible } from './motion';

const BARS = 31;
type WebStyle = ViewStyle & { backgroundImage?: string };

/**
 * PRISM WAVEFORM (4.1). Shows REAL sound only:
 *  - `listen`: the microphone / captured sound level from the engine (`subscribe`, ≈10 updates a second),
 *    blue → aqua; the newest sound sits in the middle and fades to the sides.
 *  - `speak`: the translated voice's real level (`output`, read ~15× a second only while it plays), aqua → cyan.
 *  - active but no level available: a clearly different "processing" indicator (three soft dots), never
 *    an invented wave.
 *  - silence: a calm, almost flat line. Inactive: a faint flat line and nothing runs.
 * Bars are Animated values set directly (no React render per audio frame); transforms only.
 */
export function Waveform({ subscribe, output, active, mode = 'listen', height = 64, testID }: {
  subscribe?: (fn: (level: number) => void) => () => void;
  output?: () => number | null;
  active: boolean;
  mode?: 'listen' | 'speak';
  height?: number;
  testID?: string;
}) {
  const th = useTheme();
  const visible = useVisible();
  const bars = useMemo(() => Array.from({ length: BARS }, () => new Animated.Value(0)), []);
  const hist = useRef<number[]>(new Array(BARS).fill(0));
  const mid = (BARS - 1) / 2;
  const canSpeak = mode === 'speak' && !!output && output() !== null;
  const source: 'mic' | 'voice' | 'processing' | 'off' = !active ? 'off' : mode === 'speak' ? (canSpeak ? 'voice' : 'processing') : subscribe ? 'mic' : 'processing';

  useEffect(() => {
    const draw = (v: number) => {
      const h = hist.current;
      if (th.reduceMotion) h.fill(v); else { h.shift(); h.push(v); }
      for (let i = 0; i < BARS; i++) {
        const d = Math.abs(i - mid);
        const x = h[BARS - 1 - Math.round(d * 2)] ?? 0;
        bars[i]!.setValue(x * (1 - d / (mid * 1.6)));
      }
    };
    const reset = () => { hist.current.fill(0); bars.forEach((b) => b.setValue(0)); };
    if (source === 'mic' && subscribe) {
      const off = subscribe((level) => draw(Math.min(1, Math.sqrt(level) * 2.4)));
      return () => { off(); reset(); };
    }
    if (source === 'voice' && output && visible) {
      const i = setInterval(() => draw(Math.min(1, Math.sqrt(output() ?? 0) * 2.2)), 66);
      return () => { clearInterval(i); reset(); };
    }
    reset();
  }, [source, subscribe, output, visible, bars, mid, th.reduceMotion]);

  const [c1, c2] = mode === 'speak' ? (th.prism ? th.prism.speak : [th.accent, th.accentStrong]) : th.prism ? th.prism.listen : [th.accent, th.accentStrong];
  const web = Platform.OS === 'web';
  return (
    <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      {...({ dataSet: { waveSource: source } } as object)}
      style={{ height, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
      {source === 'processing' ? <Processing color={c2} height={height} /> : bars.map((b, i) => {
        const d = Math.abs(i - mid);
        return (
          <Animated.View key={i} style={[{ width: 4, height, borderRadius: 2, backgroundColor: active ? (i % 2 ? c1 : c2) : th.textFaint, opacity: active ? 1 - d / (mid * 1.4) : 0.3 },
            web && active && th.prism ? ({ backgroundImage: `linear-gradient(180deg, ${c2} 0%, ${c1} 100%)` } as WebStyle) : null,
            // calm minimum (≈4 px) during silence; the real level stretches the bar
            { transform: [{ scaleY: b.interpolate({ inputRange: [0, 1], outputRange: [4 / height, 1] }) }] }]} />
        );
      })}
    </View>
  );
}

const css = StyleSheet.create({
  dot: { animationKeyframes: [{ '0%': { opacity: 0.25, transform: [{ scale: 0.8 }] }, '50%': { opacity: 1, transform: [{ scale: 1 }] }, '100%': { opacity: 0.25, transform: [{ scale: 0.8 }] } }], animationDuration: '1200ms', animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any) as Record<string, ViewStyle>;

/** "Working" without a measurable level: three soft dots, visibly not a sound wave. */
function Processing({ color, height }: { color: string; height: number }) {
  const th = useTheme();
  const move = Platform.OS === 'web' && !th.reduceMotion;
  return (
    <View testID="wave-processing" style={{ flexDirection: 'row', gap: 10, alignItems: 'center', height }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[{ width: 10, height: 10, borderRadius: 5, backgroundColor: color || PRISM.blue, opacity: move ? undefined : 0.7 }, move ? [css.dot, { animationDelay: `${i * 180}ms` } as ViewStyle] : null]} />
      ))}
    </View>
  );
}
