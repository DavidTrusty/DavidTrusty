import { useEffect, useRef, useState } from 'react';
import { Animated, TextInput, View, type TextInputProps } from 'react-native';
import { haptic } from '@/lib/haptics';
import { fonts, radius, space, useTheme } from '@/theme';
import { Icon, Tap } from './primitives';
import { Text } from './Text';

export function Field({ label, error, hint, left, ...rest }: TextInputProps & { label: string; error?: string | null; hint?: string; left?: React.ReactNode }) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text variant="callout" color="textMuted">{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54, borderRadius: radius.lg, borderWidth: 1.5, borderColor: error ? theme.color.danger : focused ? theme.color.accent : theme.color.border, backgroundColor: theme.color.surface, paddingHorizontal: space.lg, gap: space.sm }}>
        {left}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={theme.color.textFaint}
          {...rest}
          onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
          style={[{ flex: 1, fontFamily: fonts.latin.medium, fontSize: 16, color: theme.color.text, paddingVertical: 14, outlineStyle: 'none' } as any, rest.style]}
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
  const shake = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!error) return;
    haptic.error();
    Animated.sequence([6, -6, 4, -4, 0].map((x) => Animated.timing(shake, { toValue: x, duration: 55, useNativeDriver: true }))).start();
  }, [error, shake]);
  const press = (d: string) => {
    if (value.length >= length) return;
    const next = value + d;
    onChange(next);
    if (next.length === length) onComplete?.(next);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'];
  return (
    <View style={{ alignItems: 'center', gap: space.xxl }}>
      <Animated.View style={{ flexDirection: 'row', gap: 14, transform: [{ translateX: shake }] }} accessibilityLabel={`${value.length} of ${length} digits entered`}>
        {Array.from({ length }, (_, i) => (
          <View key={i} style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: error ? theme.color.danger : i < value.length ? theme.color.accent : theme.color.border, backgroundColor: i < value.length ? (error ? theme.color.danger : theme.color.accent) : 'transparent' }} />
        ))}
      </Animated.View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 288, rowGap: 10, justifyContent: 'space-between' }}>
        {keys.map((k) => {
          if (k === 'bio' && !onBiometric) return <View key={k} style={{ width: 84, height: 64 }} />;
          return (
            <Tap key={k} testID={`${testID}-key-${k}`} accessibilityRole="button" accessibilityLabel={k === 'del' ? 'Delete' : k === 'bio' ? 'Use biometrics' : k}
              onPress={() => (k === 'del' ? onChange(value.slice(0, -1)) : k === 'bio' ? onBiometric?.() : press(k))}
              style={{ width: 84, height: 64, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: k === 'del' || k === 'bio' ? 'transparent' : theme.color.surface, borderWidth: k === 'del' || k === 'bio' ? 0 : 1, borderColor: theme.color.border }}>
              {k === 'del' ? <Icon name="delete" size={22} color="textMuted" /> : k === 'bio' ? <Icon name={biometricIcon ?? 'smile'} size={24} color="accentText" /> : <Text variant="h2" tabular>{k}</Text>}
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

/** Amount keypad for static KHQR codes. Works in text so no floating point is involved. */
export function AmountPad({ value, onChange, decimals }: { value: string; onChange: (v: string) => void; decimals: number }) {
  const theme = useTheme();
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
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, justifyContent: 'space-between' }}>
      {keys.map((k, i) => (k === '' ? <View key={i} style={{ width: '31.5%', height: 56 }} /> : (
        <Tap key={k} testID={`amount-key-${k}`} accessibilityRole="button" accessibilityLabel={k === 'del' ? 'Delete' : k === '.' ? 'Decimal point' : k} onPress={() => press(k)}
          style={{ width: '31.5%', height: 56, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.border }}>
          {k === 'del' ? <Icon name="delete" size={20} color="textMuted" /> : <Text variant="h2" tabular>{k}</Text>}
        </Tap>
      )))}
    </View>
  );
}

export function Chip({ label, selected, onPress, testID }: { label: string; selected?: boolean; onPress?: () => void; testID?: string }) {
  const theme = useTheme();
  return (
    <Tap onPress={onPress} testID={testID} accessibilityRole="button" accessibilityState={{ selected: !!selected }}
      style={{ paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: selected ? theme.color.accent : theme.color.surface, borderWidth: 1, borderColor: selected ? theme.color.accent : theme.color.border }}>
      <Text variant="callout" color={selected ? 'onAccent' : 'text'}>{label}</Text>
    </Tap>
  );
}
