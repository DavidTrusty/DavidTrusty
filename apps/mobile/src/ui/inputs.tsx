import { useEffect, useRef, useState } from 'react';
import { Animated, TextInput, View, type TextInputProps } from 'react-native';
import { haptic } from '@/lib/haptics';
import { fonts, radius, space, useReducedMotion, useTheme } from '@/theme';
import { Icon, Tap } from './primitives';
import { Text } from './Text';

export function Field({ label, error, hint, left, ...rest }: TextInputProps & { label: string; error?: string | null; hint?: string; left?: React.ReactNode }) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text variant="caption" weight="semibold" color="textMuted">{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, borderRadius: radius.lg, borderWidth: 1.5, borderColor: error ? theme.color.danger : focused ? theme.color.text : theme.color.border, backgroundColor: theme.color.surface, paddingHorizontal: space.lg, gap: space.sm }}>
        {left}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={theme.color.textFaint}
          selectionColor={theme.color.text}
          {...rest}
          onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
          style={[{ flex: 1, fontFamily: fonts.latin.semibold, fontSize: 16, color: theme.color.text, paddingVertical: 15, outlineStyle: 'none' } as any, rest.style]}
        />
      </View>
      {error ? <Text variant="caption" color="danger" accessibilityRole="alert">{error}</Text> : hint ? <Text variant="caption" color="textFaint">{hint}</Text> : null}
    </View>
  );
}

/** Six dots + numeric keypad for passcodes. Never renders the digits. */
export function PasscodePad({ value, onChange, length = 6, error, onComplete, biometricIcon, onBiometric, testID = 'passcode' }: {
  value: string; onChange: (v: string) => void; length?: number; error?: boolean; onComplete?: (v: string) => void; biometricIcon?: 'smile' | 'aperture'; onBiometric?: () => void; testID?: string;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const shake = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!error) return;
    haptic.error();
    if (!reduced) Animated.sequence([7, -7, 5, -5, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: true }))).start();
  }, [error, shake, reduced]);
  const press = (d: string) => {
    if (value.length >= length) return;
    const next = value + d;
    onChange(next);
    if (next.length === length) onComplete?.(next);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'];
  return (
    <View style={{ alignItems: 'center', gap: space.xxl }}>
      <Animated.View style={{ flexDirection: 'row', gap: 16, transform: [{ translateX: shake }] }} accessibilityLabel={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }, (_, i) => {
          const filled = i < value.length;
          return <View key={i} style={{ width: 13, height: 13, borderRadius: 7, borderWidth: 1.5, borderColor: error ? theme.color.danger : filled ? theme.color.text : theme.color.border, backgroundColor: filled ? (error ? theme.color.danger : theme.color.text) : 'transparent' }} />;
        })}
      </Animated.View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 300, rowGap: 6, justifyContent: 'space-between' }}>
        {keys.map((k) => {
          if (k === 'bio' && !onBiometric) return <View key={k} style={{ width: 92, height: 66 }} />;
          return (
            <Tap key={k} testID={`${testID}-key-${k}`} accessibilityRole="button" accessibilityLabel={k === 'del' ? 'Delete' : k === 'bio' ? 'Use biometrics' : k}
              onPress={() => (k === 'del' ? onChange(value.slice(0, -1)) : k === 'bio' ? onBiometric?.() : press(k))}
              style={{ width: 92, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center' }}>
              {k === 'del' ? <Icon name="delete" size={22} color="textMuted" /> : k === 'bio' ? <Icon name={biometricIcon ?? 'smile'} size={26} color="text" /> : <Text variant="h1" weight="semibold" tabular style={{ fontSize: 28 }}>{k}</Text>}
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

/** Amount keypad for static KHQR codes. Works in text so no floating point is involved. */
export function AmountPad({ value, onChange, decimals, compact }: { value: string; onChange: (v: string) => void; decimals: number; compact?: boolean }) {
  const press = (k: string) => {
    if (k === 'del') return onChange(value.slice(0, -1));
    if (k === '.') {
      if (decimals === 0 || value.includes('.')) return;
      return onChange(value === '' ? '0.' : value + '.');
    }
    const [whole = '', frac] = value.split('.');
    if (frac !== undefined && frac.length >= decimals) return;
    if (frac === undefined && whole.length >= 9) return;
    if (value === '0') return onChange(k);
    onChange(value + k);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', decimals ? '.' : '', '0', 'del'];
  const h = compact ? 50 : 58;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
      {keys.map((k, i) => (k === '' ? <View key={i} style={{ width: '33%', height: h }} /> : (
        <Tap key={k} testID={`amount-key-${k}`} accessibilityRole="button" accessibilityLabel={k === 'del' ? 'Delete' : k === '.' ? 'Decimal point' : k} onPress={() => press(k)} hapticOnPress
          style={{ width: '33%', height: h, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' }}>
          {k === 'del' ? <Icon name="delete" size={22} color="textMuted" /> : <Text variant="h2" weight="semibold" tabular style={{ fontSize: 26 }}>{k}</Text>}
        </Tap>
      )))}
    </View>
  );
}

export function Chip({ label, selected, onPress, testID, icon }: { label: string; selected?: boolean; onPress?: () => void; testID?: string; icon?: React.ReactNode }) {
  const theme = useTheme();
  return (
    <Tap onPress={onPress} testID={testID} accessibilityRole="button" accessibilityState={{ selected: !!selected }}
      style={{ paddingHorizontal: 14, minHeight: 38, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: selected ? theme.color.accent : theme.color.surface, borderWidth: 1, borderColor: selected ? theme.color.accent : theme.color.border }}>
      {icon}
      <Text variant="caption" weight="bold" color={selected ? 'onAccent' : 'text'} style={{ fontSize: 14 }}>{label}</Text>
    </Tap>
  );
}

/** On/off switch drawn in the design-system style (lime knob on obsidian when on). */
export function Toggle({ value, onChange, testID, label, disabled }: { value: boolean; onChange: (v: boolean) => void; testID?: string; label: string; disabled?: boolean }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const x = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) x.setValue(value ? 1 : 0);
    else Animated.spring(x, { toValue: value ? 1 : 0, speed: 30, bounciness: 4, useNativeDriver: true }).start();
  }, [value, x, reduced]);
  return (
    <Tap testID={testID} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value, disabled }} disabled={disabled} onPress={() => onChange(!value)}
      style={{ width: 52, height: 32, borderRadius: 16, backgroundColor: value ? theme.color.text : theme.color.surfaceAlt, borderWidth: value ? 0 : 1, borderColor: theme.color.border, justifyContent: 'center' }}>
      <Animated.View style={{ width: 26, height: 26, borderRadius: 13, marginLeft: 3, backgroundColor: value ? theme.color.lime : theme.color.surface, borderWidth: value ? 0 : 1, borderColor: theme.color.border, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }} />
    </Tap>
  );
}
