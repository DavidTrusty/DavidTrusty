import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { useTheme } from '../theme';

const BARS = 31;

/**
 * Live microphone level, newest in the middle and fading to the sides. Driven directly by the
 * audio engine's level callback (≈10 updates a second), not by React state higher up, so the rest
 * of the screen does not re-render with it.
 */
export function Waveform({ subscribe, active, height = 64, testID }: { subscribe: (fn: (level: number) => void) => () => void; active: boolean; height?: number; testID?: string }) {
  const th = useTheme();
  const [levels, setLevels] = useState<number[]>(() => new Array(BARS).fill(0));
  const reduce = useRef(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduce.current = v; });
  }, []);

  useEffect(() => {
    if (!active) { setLevels(new Array(BARS).fill(0)); return; }
    return subscribe((level) => {
      // perceptual scaling: quiet speech should still be visible
      const v = Math.min(1, Math.sqrt(level) * 2.4);
      setLevels((prev) => (reduce.current ? new Array(BARS).fill(v) : [...prev.slice(1), v]));
    });
  }, [active, subscribe]);

  const mid = (BARS - 1) / 2;
  return (
    <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
      {levels.map((_, i) => {
        // mirror the history around the centre so the newest sound is in the middle
        const d = Math.abs(i - mid);
        const v = levels[BARS - 1 - Math.round(d * 2)] ?? 0;
        const h = Math.max(4, v * height * (1 - d / (mid * 1.6)));
        return <View key={i} style={{ width: 4, height: h, borderRadius: 2, backgroundColor: active ? (i % 2 ? th.accent : th.accentStrong) : th.textFaint, opacity: active ? 1 - d / (mid * 1.4) : 0.3 }} />;
      })}
    </View>
  );
}
