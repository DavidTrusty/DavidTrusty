import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, View } from 'react-native';
import type { Phase } from '../engine/TranslatorClient';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import { Txt } from './kit';

/** The one button: start / stop. Large enough to hit without looking for it. */
export function BigButton({ phase, onPress, size = 168, icon = 'mic' }: { phase: Phase; onPress: () => void; size?: number; icon?: 'mic' | 'play' }) {
  const th = useTheme();
  const { t } = useT();
  const on = phase !== 'off';
  const busy = phase === 'connecting' || phase === 'reconnecting';
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce || !on || phase === 'paused') { pulse.setValue(0); return; }
      loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: busy ? 900 : 2200, easing: Easing.out(Easing.quad), useNativeDriver: true }));
      loop.start();
    });
    return () => { cancelled = true; loop?.stop(); pulse.setValue(0); };
  }, [on, busy, phase, pulse]);

  const color = on ? th.danger : th.accent;
  const label = on ? t.stop : t.start;
  return (
    <View style={{ alignItems: 'center', gap: size < 140 ? 4 : 12 }}>
      <View style={{ width: size + 36, height: size + 36, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [on ? 0.35 : 0, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.26] }) }],
          }}
        />
        <View style={{ position: 'absolute', width: size + 22, height: size + 22, borderRadius: (size + 22) / 2, borderWidth: 1.5, borderColor: on ? color : th.textFaint, opacity: on ? 0.25 : 0.18 }} />
        <Pressable
          testID="main-button"
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onPress}
          style={({ pressed }) => ({
            width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center',
            transform: [{ scale: pressed ? 0.96 : 1 }],
            shadowColor: on ? color : th.shadow, shadowOpacity: on ? 0.45 : 1, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 10,
          })}
        >
          <Ionicons name={on ? 'stop' : icon} size={size * 0.4} color={on ? '#FFFFFF' : th.accentText} style={!on && icon === 'play' ? { marginLeft: size * 0.06 } : undefined} />
        </Pressable>
      </View>
      <Txt testID="main-button-label" size={size < 140 ? 20 : 24} weight="bold" center>{label}</Txt>
    </View>
  );
}
