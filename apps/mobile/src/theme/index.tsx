import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, useColorScheme } from 'react-native';
import { useSettings } from '@/lib/settings';
import { darkTheme, lightTheme, motion, type Theme } from './tokens';

const ThemeContext = createContext<Theme>(lightTheme);
const MotionContext = createContext(false);

/** True when the person has asked the OS to reduce motion. Animations then jump to their end state. */
export const useReducedMotion = () => useContext(MotionContext);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const pref = useSettings((s) => s.appearance);
  const theme = useMemo(() => ((pref === 'system' ? system : pref) === 'dark' ? darkTheme : lightTheme), [pref, system]);
  const [reduced, setReduced] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);

  // A short cross-fade makes switching between light and dark feel deliberate rather than a flash.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reduced) return;
    fade.setValue(0.55);
    Animated.timing(fade, { toValue: 1, duration: motion.slow, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [theme, reduced, fade]);

  return (
    <MotionContext.Provider value={reduced}>
      <ThemeContext.Provider value={theme}>
        <Animated.View style={{ flex: 1, opacity: fade, backgroundColor: theme.color.bg }}>{children}</Animated.View>
      </ThemeContext.Provider>
    </MotionContext.Provider>
  );
}
export const useTheme = () => useContext(ThemeContext);
/** Renders children with a different theme (used for the dark canopy band on light screens). */
export function ThemeScope({ theme, children }: { theme: Theme; children: ReactNode }) {
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}
export * from './tokens';
