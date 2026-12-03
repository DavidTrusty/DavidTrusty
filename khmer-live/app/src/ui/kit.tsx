import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import { TOUCH, font, lh, useTheme } from '../theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

interface TxtProps extends TextProps {
  size?: number;
  weight?: keyof typeof font;
  color?: string;
  center?: boolean;
}

/** All text goes through here so Khmer always gets the right font and enough line height. */
export function Txt({ size = 17, weight = 'regular', color, center, style, ...rest }: TxtProps) {
  const th = useTheme();
  return (
    <Text
      {...rest}
      style={[{ fontFamily: font[weight], fontSize: size, lineHeight: lh(size), color: color ?? th.text, textAlign: center ? 'center' : undefined }, style]}
    />
  );
}

export function Chip({ icon, label, tone = 'neutral', testID, onPress }: { icon: IconName; label: string; tone?: 'neutral' | 'good' | 'warn' | 'bad'; testID?: string; onPress?: () => void }) {
  const th = useTheme();
  const fg = tone === 'good' ? th.accent : tone === 'warn' ? th.warn : tone === 'bad' ? th.danger : th.textDim;
  const bg = tone === 'good' ? th.accentSoft : tone === 'warn' ? th.warnSoft : tone === 'bad' ? th.dangerSoft : th.surface;
  return (
    <Pressable testID={testID} disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : undefined} style={[styles.chip, { backgroundColor: bg, borderColor: tone === 'neutral' ? th.border : 'transparent', minHeight: onPress ? 44 : undefined }]}>
      <Ionicons name={icon} size={18} color={fg} />
      <Txt size={14} weight="medium" color={fg} numberOfLines={1} style={{ flexShrink: 1 }}>{label}</Txt>
      {onPress && <Ionicons name="swap-horizontal" size={14} color={fg} />}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, testID, active, disabled, compact }: { icon: IconName; label: string; onPress: () => void; testID?: string; active?: boolean; disabled?: boolean; compact?: boolean }) {
  const th = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconBtn, { opacity: disabled ? 0.35 : pressed ? 0.7 : 1, minWidth: compact ? TOUCH : 76 }]}
    >
      <View style={[styles.iconCircle, { backgroundColor: active ? th.accentSoft : th.surface, borderColor: active ? th.accent : th.border }]}>
        <Ionicons name={icon} size={24} color={active ? th.accent : th.text} />
      </View>
      {!compact && <Txt size={13} weight="medium" color={th.textDim} center numberOfLines={1}>{label}</Txt>}
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange, testID }: { options: { value: T; label: string; icon?: IconName }[]; value: T; onChange: (v: T) => void; testID?: string }) {
  const th = useTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: th.raised }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={testID ? `${testID}-${o.value}` : undefined}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, on && { backgroundColor: th.accent }]}
          >
            {o.icon && <Ionicons name={o.icon} size={20} color={on ? th.accentText : th.textDim} />}
            <Txt size={16} weight={on ? 'semibold' : 'medium'} color={on ? th.accentText : th.textDim} numberOfLines={1}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper({ value, min, max, step, format, onChange, testID }: { value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; testID?: string }) {
  const th = useTheme();
  const set = (d: number) => onChange(Math.round(Math.min(max, Math.max(min, value + d)) * 100) / 100);
  const btn = (icon: IconName, d: number, id: string) => (
    <Pressable
      testID={testID ? `${testID}-${id}` : undefined}
      accessibilityRole="button"
      accessibilityLabel={id}
      onPress={() => set(d)}
      disabled={d < 0 ? value <= min : value >= max}
      style={({ pressed }) => [styles.stepBtn, { backgroundColor: th.raised, opacity: (d < 0 ? value <= min : value >= max) ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <Ionicons name={icon} size={26} color={th.text} />
    </Pressable>
  );
  const frac = (value - min) / (max - min);
  return (
    <View style={styles.stepper}>
      {btn('remove', -step, 'minus')}
      <View style={{ flex: 1, alignItems: 'center', gap: 6 }}>
        <Txt size={18} weight="semibold" testID={testID ? `${testID}-value` : undefined}>{format(value)}</Txt>
        <View style={[styles.track, { backgroundColor: th.raised }]}>
          <View style={[styles.trackFill, { backgroundColor: th.accent, width: `${Math.round(frac * 100)}%` }]} />
        </View>
      </View>
      {btn('add', step, 'plus')}
    </View>
  );
}

export function ToggleRow({ label, hint, value, onChange, testID }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; testID?: string }) {
  const th = useTheme();
  return (
    <Pressable onPress={() => onChange(!value)} style={styles.toggleRow} accessibilityRole="switch" accessibilityState={{ checked: value }} testID={testID}>
      <View style={{ flex: 1 }}>
        <Txt size={17} weight="medium">{label}</Txt>
        {hint ? <Txt size={13} color={th.textFaint}>{hint}</Txt> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: th.accent, false: th.raised }} thumbColor="#FFFFFF" />
    </Pressable>
  );
}

export function Section({ title, children, style }: { title: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const th = useTheme();
  return (
    <View style={[{ gap: 10 }, style]}>
      <Txt size={14} weight="semibold" color={th.accent}>{title}</Txt>
      <View style={[styles.card, { backgroundColor: th.surface, borderColor: th.border }]}>{children}</View>
    </View>
  );
}

/** Top bar of every inner screen: a large back button, the title, and optional actions on the right. */
export function ScreenHeader({ title, onBack, right, testID }: { title: string; onBack: () => void; right?: ReactNode; testID?: string }) {
  const th = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 8 }}>
      <Pressable testID={testID ?? 'back'} accessibilityRole="button" accessibilityLabel="back" onPress={onBack} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="chevron-back" size={26} color={th.text} />
      </Pressable>
      <Txt size={22} weight="bold" style={{ flex: 1 }} numberOfLines={1}>{title}</Txt>
      {right}
    </View>
  );
}

export function Label({ children }: { children: ReactNode }) {
  const th = useTheme();
  return <Txt size={14} weight="medium" color={th.textDim}>{children}</Txt>;
}

export function Button({ label, icon, onPress, kind = 'primary', testID, disabled }: { label: string; icon?: IconName; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger'; testID?: string; disabled?: boolean }) {
  const th = useTheme();
  const bg = kind === 'primary' ? th.accent : kind === 'danger' ? th.dangerSoft : th.raised;
  const fg = kind === 'primary' ? th.accentText : kind === 'danger' ? th.danger : th.text;
  return (
    <Pressable testID={testID} accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      {icon && <Ionicons name={icon} size={20} color={fg} />}
      <Txt size={16} weight="semibold" color={fg} numberOfLines={1}>{label}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1, flexShrink: 1 },
  iconBtn: { alignItems: 'center', gap: 2, minHeight: TOUCH },
  iconCircle: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  segmented: { flexDirection: 'row', borderRadius: 16, padding: 4, gap: 4 },
  segment: { flex: 1, minHeight: TOUCH - 4, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 6 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepBtn: { width: TOUCH, height: TOUCH, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, alignSelf: 'stretch', overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 3 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH },
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 14 },
  button: { minHeight: TOUCH - 4, borderRadius: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
});
