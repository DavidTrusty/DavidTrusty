import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Switch, Text, View, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import { RADIUS, TOUCH, font, lh, useTheme, type Theme } from '../theme';
import { tap } from './haptics';

/**
 * HYBRID GLASS component kit. Every screen is built from these, so the look stays consistent and
 * the design tokens in theme.ts are the only place colours live.
 */
export type IconName = ComponentProps<typeof Ionicons>['name'];

interface TxtProps extends TextProps {
  size?: number;
  weight?: keyof typeof font;
  color?: string;
  center?: boolean;
}

/** All text goes through here so Khmer always gets the right font, enough line height and the large-text setting. */
export function Txt({ size = 17, weight = 'regular', color, center, style, ...rest }: TxtProps) {
  const th = useTheme();
  const s = Math.round(size * th.textScale);
  return (
    <Text
      {...rest}
      style={[{ fontFamily: font[weight], fontSize: s, lineHeight: lh(s), color: color ?? th.text, textAlign: center ? 'center' : undefined }, style]}
    />
  );
}

/** Web-only style keys (blur). React Native ignores them on other platforms. */
type WebStyle = ViewStyle & { backdropFilter?: string; WebkitBackdropFilter?: string; boxShadow?: string; backgroundImage?: string; transition?: string };

/** Frosted-glass style for a surface, or a solid one when blur is off. */
export function glassStyle(th: Theme, tone: 'page' | 'hero' = 'page', strength = 18): WebStyle {
  const panel = tone === 'hero' ? th.hero : null;
  const bg = panel ? (th.blur ? panel.glass : panel.bg) : th.blur ? th.glass : th.surface;
  const s: WebStyle = { backgroundColor: bg, borderColor: panel ? panel.border : th.border, borderWidth: StyleSheet.hairlineWidth * 2 };
  if (Platform.OS === 'web') {
    if (th.blur) { s.backdropFilter = `blur(${strength}px) saturate(160%)`; s.WebkitBackdropFilter = s.backdropFilter; }
    s.boxShadow = tone === 'hero' ? `0 18px 40px ${th.shadow}, inset 0 1px 0 rgba(255,255,255,0.08)` : `0 10px 30px ${th.shadow}, inset 0 1px 0 rgba(255,255,255,0.6)`;
  } else {
    Object.assign(s, { shadowColor: th.shadow, shadowOpacity: 1, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 });
  }
  return s;
}

/** A frosted card. `tone="hero"` is the dark Titanium interpreter panel (light in Glacier). */
export function Glass({ children, style, tone = 'page', testID, radius = RADIUS.lg }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'page' | 'hero'; testID?: string; radius?: number }) {
  const th = useTheme();
  return <View testID={testID} style={[glassStyle(th, tone), { borderRadius: radius }, style]}>{children}</View>;
}

/** The page background: glacier gradient (or titanium) with a faint light reflection. */
export function Backdrop({ children }: { children: ReactNode }) {
  const th = useTheme();
  const web: WebStyle = Platform.OS === 'web'
    ? { backgroundImage: th.dark
        ? `radial-gradient(120% 70% at 15% 0%, rgba(142,170,211,0.10) 0%, rgba(17,19,23,0) 60%), linear-gradient(180deg, ${th.bgTop} 0%, ${th.bg} 70%)`
        : `radial-gradient(110% 60% at 10% 0%, #FFFFFF 0%, rgba(255,255,255,0) 55%), radial-gradient(90% 60% at 100% 10%, rgba(224,234,249,0.9) 0%, rgba(224,234,249,0) 60%), linear-gradient(180deg, ${th.bgTop} 0%, ${th.bg} 80%)` }
    : {};
  return <View testID="backdrop" style={[{ flex: 1, backgroundColor: th.bg }, web]}>{children}</View>;
}

export function Chip({ icon, label, tone = 'neutral', testID, onPress }: { icon: IconName; label: string; tone?: 'neutral' | 'good' | 'warn' | 'bad'; testID?: string; onPress?: () => void }) {
  const th = useTheme();
  const fg = tone === 'good' ? th.success : tone === 'warn' ? th.warn : tone === 'bad' ? th.danger : th.textDim;
  const bg = tone === 'good' ? th.successSoft : tone === 'warn' ? th.warnSoft : tone === 'bad' ? th.dangerSoft : th.raised;
  return (
    <Pressable testID={testID} disabled={!onPress} onPress={onPress && (() => { tap(); onPress(); })} accessibilityRole={onPress ? 'button' : undefined} style={[styles.chip, { backgroundColor: bg, borderColor: tone === 'neutral' ? th.border : 'transparent', minHeight: onPress ? 44 : undefined }]}>
      <Ionicons name={icon} size={17} color={fg} />
      <Txt size={14} weight="medium" color={fg} numberOfLines={1} style={{ flexShrink: 1 }}>{label}</Txt>
      {onPress && <Ionicons name="swap-horizontal" size={14} color={fg} />}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, testID, active, disabled, compact, tone = 'page' }: { icon: IconName; label: string; onPress: () => void; testID?: string; active?: boolean; disabled?: boolean; compact?: boolean; tone?: 'page' | 'hero' }) {
  const th = useTheme();
  const p = tone === 'hero' ? th.hero : null;
  const fg = active ? th.accentText : p ? p.text : th.text;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => [styles.iconBtn, { opacity: disabled ? 0.35 : pressed ? 0.7 : 1, minWidth: compact ? TOUCH : 76 }]}
    >
      <View style={[styles.iconCircle, active ? { backgroundColor: th.accent, borderColor: th.accent } : p ? { backgroundColor: p.raised, borderColor: p.border } : glassStyle(th)]}>
        <Ionicons name={icon} size={23} color={fg} />
      </View>
      {!compact && <Txt size={13} weight="medium" color={p ? p.textDim : th.textDim} center numberOfLines={1}>{label}</Txt>}
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange, testID, tone = 'page' }: { options: { value: T; label: string; icon?: IconName }[]; value: T; onChange: (v: T) => void; testID?: string; tone?: 'page' | 'hero' }) {
  const th = useTheme();
  const p = tone === 'hero' ? th.hero : null;
  return (
    <View style={[styles.segmented, { backgroundColor: p ? p.raised : th.raised, borderColor: p ? p.border : th.border }]}>
      {options.map((o) => {
        const on = o.value === value;
        const fg = on ? th.accentText : p ? p.textDim : th.textDim;
        return (
          <Pressable
            key={o.value}
            testID={testID ? `${testID}-${o.value}` : undefined}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => { tap(); onChange(o.value); }}
            style={[styles.segment, on && { backgroundColor: th.accent }]}
          >
            {o.icon && <Ionicons name={o.icon} size={19} color={fg} />}
            <Txt size={15} weight={on ? 'semibold' : 'medium'} color={fg} numberOfLines={1}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper({ value, min, max, step, format, onChange, testID }: { value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void; testID?: string }) {
  const th = useTheme();
  const set = (d: number) => { tap(); onChange(Math.round(Math.min(max, Math.max(min, value + d)) * 100) / 100); };
  const btn = (icon: IconName, d: number, id: string) => {
    const off = d < 0 ? value <= min : value >= max;
    return (
      <Pressable testID={testID ? `${testID}-${id}` : undefined} accessibilityRole="button" accessibilityLabel={id} onPress={() => set(d)} disabled={off}
        style={({ pressed }) => [styles.stepBtn, { backgroundColor: th.raised, borderColor: th.border, opacity: off ? 0.35 : pressed ? 0.7 : 1 }]}>
        <Ionicons name={icon} size={24} color={th.text} />
      </Pressable>
    );
  };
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
    <Pressable onPress={() => { tap(); onChange(!value); }} style={styles.toggleRow} accessibilityRole="switch" accessibilityState={{ checked: value }} testID={testID}>
      <View style={{ flex: 1 }}>
        <Txt size={17} weight="medium">{label}</Txt>
        {hint ? <Txt size={13} color={th.textDim}>{hint}</Txt> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: th.accent, false: th.raised }} thumbColor="#FFFFFF" />
    </Pressable>
  );
}

/** A titled group of settings or content on a frosted card. */
export function Section({ title, children, style, testID }: { title: string; children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const th = useTheme();
  return (
    <View style={[{ gap: 8 }, style]} testID={testID}>
      <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.4, paddingHorizontal: 4 }}>{title}</Txt>
      <Glass style={{ padding: 16, gap: 14 }}>{children}</Glass>
    </View>
  );
}

/** Top bar of every inner screen: a large back button, the title, and optional actions on the right. */
export function ScreenHeader({ title, onBack, right, testID, subtitle }: { title: string; onBack: () => void; right?: ReactNode; testID?: string; subtitle?: string }) {
  const th = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 8 }}>
      <Pressable testID={testID ?? 'back'} accessibilityRole="button" accessibilityLabel="back" onPress={() => { tap(); onBack(); }} style={[{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' }, glassStyle(th)]}>
        <Ionicons name="chevron-back" size={26} color={th.text} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Txt size={22} weight="bold" numberOfLines={1}>{title}</Txt>
        {subtitle ? <Txt size={13} color={th.textDim} numberOfLines={1}>{subtitle}</Txt> : null}
      </View>
      {right}
    </View>
  );
}

export function Label({ children }: { children: ReactNode }) {
  const th = useTheme();
  return <Txt size={14} weight="medium" color={th.textDim}>{children}</Txt>;
}

export function Button({ label, icon, onPress, kind = 'primary', testID, disabled, tone = 'page' }: { label: string; icon?: IconName; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger'; testID?: string; disabled?: boolean; tone?: 'page' | 'hero' }) {
  const th = useTheme();
  const p = tone === 'hero' ? th.hero : null;
  const bg = kind === 'primary' ? th.accent : kind === 'danger' ? th.dangerSoft : p ? p.raised : th.raised;
  const fg = kind === 'primary' ? th.accentText : kind === 'danger' ? th.danger : p ? p.text : th.text;
  return (
    <Pressable testID={testID} accessibilityRole="button" disabled={disabled} onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, borderColor: kind === 'ghost' ? (p ? p.border : th.border) : 'transparent', opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      {icon && <Ionicons name={icon} size={20} color={fg} />}
      <Txt size={16} weight="semibold" color={fg} numberOfLines={1}>{label}</Txt>
    </Pressable>
  );
}

/** A full-width notification banner. */
export function Banner({ tone, text, icon, testID, children }: { tone: 'info' | 'warn' | 'error' | 'success'; text: string; icon?: IconName; testID?: string; children?: ReactNode }) {
  const th = useTheme();
  const fg = tone === 'warn' ? th.warn : tone === 'error' ? th.danger : tone === 'success' ? th.success : th.accentStrong;
  const bg = tone === 'warn' ? th.warnSoft : tone === 'error' ? th.dangerSoft : tone === 'success' ? th.successSoft : th.accentSoft;
  const ic: IconName = icon ?? (tone === 'warn' ? 'warning-outline' : tone === 'error' ? 'alert-circle-outline' : tone === 'success' ? 'checkmark-circle-outline' : 'information-circle-outline');
  return (
    <View testID={testID} style={{ backgroundColor: bg, borderRadius: RADIUS.md, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Ionicons name={ic} size={21} color={fg} style={{ marginTop: 2 }} />
        <Txt size={15} weight="medium" color={fg} style={{ flex: 1 }}>{text}</Txt>
      </View>
      {children}
    </View>
  );
}

/** A meaningful empty state: icon, one sentence, optional action. */
export function EmptyState({ icon, text, action, testID }: { icon: IconName; text: string; action?: ReactNode; testID?: string }) {
  const th = useTheme();
  return (
    <View testID={testID} style={{ alignItems: 'center', gap: 12, paddingVertical: 36, paddingHorizontal: 20 }}>
      <View style={[{ width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' }, glassStyle(th)]}>
        <Ionicons name={icon} size={34} color={th.accentStrong} />
      </View>
      <Txt size={16} color={th.textDim} center>{text}</Txt>
      {action}
    </View>
  );
}

/** Loading placeholder that shimmers gently (static when motion is reduced). */
export function Skeleton({ height = 18, width = '100%', radius = 8 }: { height?: number; width?: number | `${number}%`; radius?: number }) {
  const th = useTheme();
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (th.reduceMotion) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(v, { toValue: 0.5, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [th.reduceMotion, v]);
  return <Animated.View style={{ height, width, borderRadius: radius, backgroundColor: th.raised, opacity: v }} />;
}

/** A list row on a glass card: icon, title, subtitle, chevron. */
export function Row({ icon, title, subtitle, onPress, right, testID }: { icon: IconName; title: string; subtitle?: string; onPress?: () => void; right?: ReactNode; testID?: string }) {
  const th = useTheme();
  return (
    <Pressable testID={testID} disabled={!onPress} onPress={onPress && (() => { tap(); onPress(); })} accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH, opacity: pressed ? 0.7 : 1 }]}>
      <View style={{ width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accentSoft }}>
        <Ionicons name={icon} size={21} color={th.accentStrong} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt size={16} weight="semibold" numberOfLines={1}>{title}</Txt>
        {subtitle ? <Txt size={13} color={th.textDim} numberOfLines={2}>{subtitle}</Txt> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={20} color={th.textFaint} /> : null)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, borderWidth: 1, flexShrink: 1 },
  iconBtn: { alignItems: 'center', gap: 2, minHeight: TOUCH },
  iconCircle: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  segmented: { flexDirection: 'row', borderRadius: 18, padding: 4, gap: 4, borderWidth: 1 },
  segment: { flex: 1, minHeight: TOUCH - 6, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 6 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepBtn: { width: TOUCH, height: TOUCH, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  track: { height: 6, borderRadius: 3, alignSelf: 'stretch', overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 3 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH },
  button: { minHeight: TOUCH - 4, borderRadius: 16, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, borderWidth: 1 },
});
