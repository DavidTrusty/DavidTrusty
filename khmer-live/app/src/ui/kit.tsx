import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Switch, Text, View, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import { RADIUS, TOUCH, font, lh, useTheme, type Theme } from '../theme';
import { tap } from './haptics';

/**
 * PRISM LIQUID GLASS component kit (4.1; Monochrome Glass (3.2) and the legacy Hybrid/Glacier/Titanium appearances use the same
 * components with their own tokens). Every screen is built from these, so the look stays consistent and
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

/**
 * The page light as CSS layers: pearl to soft grey with two very faint silver highlights (charcoal
 * at night). Static on purpose: a moving background costs battery and adds nothing to reading.
 */
export function pageBackground(th: Theme): string {
  if (th.prism) return th.effects === 'lite'
    ? `linear-gradient(180deg, ${th.bgTop} 0%, ${th.bg} 70%)`
    : `${th.prism.aura}, linear-gradient(180deg, ${th.bgTop} 0%, ${th.bg} 70%)`;
  if (!th.sheen) return th.dark
    ? `radial-gradient(120% 70% at 15% 0%, rgba(142,170,211,0.10) 0%, rgba(17,19,23,0) 60%), linear-gradient(180deg, ${th.bgTop} 0%, ${th.bg} 70%)`
    : `radial-gradient(110% 60% at 10% 0%, #FFFFFF 0%, rgba(255,255,255,0) 55%), radial-gradient(90% 60% at 100% 10%, rgba(224,234,249,0.9) 0%, rgba(224,234,249,0) 60%), linear-gradient(180deg, ${th.bgTop} 0%, ${th.bg} 80%)`;
  return th.dark
    ? [
      'radial-gradient(80% 45% at 18% 0%, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0) 70%)',
      'radial-gradient(70% 45% at 100% 38%, rgba(180,188,200,0.05) 0%, rgba(180,188,200,0) 70%)',
      `linear-gradient(180deg, ${th.bgTop} 0%, ${th.bg} 60%)`,
    ].join(', ')
    : [
      'radial-gradient(85% 45% at 12% 0%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0) 70%)',
      'radial-gradient(70% 50% at 100% 30%, rgba(214,220,228,0.55) 0%, rgba(214,220,228,0) 70%)',
      `linear-gradient(180deg, ${th.bg} 0%, ${th.bgTop} 100%)`,
    ].join(', ');
}

/** '#RRGGBB' + alpha → rgba() */
export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

/** Frosted-glass style for a surface, or a solid one when blur is off. */
export function glassStyle(th: Theme, tone: 'page' | 'hero' = 'page', strength = 18): WebStyle {
  const panel = tone === 'hero' ? th.hero : null;
  const bg = panel ? (th.blur ? panel.glass : panel.bg) : th.blur ? th.glass : th.surface;
  const border = th.blur ? (panel ? panel.border : th.border) : th.solidBorder;
  const s: WebStyle = { backgroundColor: bg, borderColor: border, borderWidth: StyleSheet.hairlineWidth * 2 };
  if (Platform.OS === 'web' && th.prism) {
    // Prism: frosted glass, a crisp top highlight, a soft coloured shadow and a faint diagonal reflection
    if (th.blur) { s.backdropFilter = `blur(${strength + 8}px) saturate(165%)`; s.WebkitBackdropFilter = s.backdropFilter; }
    s.boxShadow = th.dark
      ? `0 14px 36px ${th.shadow}, inset 0 1px 0 rgba(255,255,255,0.10), inset 0 0 0 1px rgba(255,255,255,0.02)`
      : `0 10px 30px ${th.shadow}, 0 1px 2px rgba(16,24,39,0.04), inset 0 1px 0 rgba(255,255,255,0.95)`;
    if (th.effects === 'full') s.backgroundImage = th.dark
      ? 'linear-gradient(150deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0) 42%), radial-gradient(120% 80% at 100% 100%, rgba(147,112,255,0.07) 0%, rgba(147,112,255,0) 60%)'
      : 'linear-gradient(150deg, rgba(255,255,255,0.80) 0%, rgba(255,255,255,0.20) 42%, rgba(255,255,255,0) 100%), radial-gradient(120% 80% at 100% 100%, rgba(147,112,255,0.06) 0%, rgba(147,112,255,0) 60%)';
    return s;
  }
  if (Platform.OS === 'web') {
    if (th.blur) { s.backdropFilter = `blur(${th.sheen ? strength + 6 : strength}px) saturate(${th.sheen ? 140 : 160}%)`; s.WebkitBackdropFilter = s.backdropFilter; }
    if (th.sheen) {
      // a soft shadow, a crisp top highlight and a faint monochrome reflection instead of a heavy border
      s.boxShadow = th.dark
        ? `0 12px 32px ${th.shadow}, inset 0 1px 0 rgba(255,255,255,0.08)`
        : `0 8px 28px ${th.shadow}, 0 1px 2px rgba(17,17,17,0.04), inset 0 1px 0 rgba(255,255,255,0.95)`;
      if (th.blur) s.backgroundImage = th.dark
        ? 'linear-gradient(150deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 45%)'
        : 'linear-gradient(150deg, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0.18) 45%, rgba(255,255,255,0) 100%)';
    } else {
      s.boxShadow = tone === 'hero' ? `0 18px 40px ${th.shadow}, inset 0 1px 0 rgba(255,255,255,0.08)` : `0 10px 30px ${th.shadow}, inset 0 1px 0 rgba(255,255,255,0.6)`;
    }
  } else {
    Object.assign(s, { shadowColor: th.shadow, shadowOpacity: 1, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 });
  }
  return s;
}

/** A frosted card. `tone="hero"` is the interpreter stage (white glass in Monochrome Glass, titanium in Hybrid). */
export function Glass({ children, style, tone = 'page', testID, radius = RADIUS.lg }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'page' | 'hero'; testID?: string; radius?: number }) {
  const th = useTheme();
  return <View testID={testID} style={[glassStyle(th, tone), { borderRadius: radius }, style]}>{children}</View>;
}

/** The page background: pearl/grey light (or the legacy glacier/titanium gradient). */
export function Backdrop({ children }: { children: ReactNode }) {
  const th = useTheme();
  if (Platform.OS === 'web') {
    return <View testID="backdrop" style={[{ flex: 1, backgroundColor: th.bg }, { backgroundImage: pageBackground(th) } as WebStyle]}>{children}</View>;
  }
  // native fallback: the plain page colour with one soft highlight at the top
  return (
    <View testID="backdrop" style={{ flex: 1, backgroundColor: th.bg, overflow: 'hidden' }}>
      {th.prism ? (
        <>
          <View pointerEvents="none" style={{ position: 'absolute', top: -180, left: -140, width: 440, height: 440, borderRadius: 220, backgroundColor: th.prism.tintBlue }} />
          <View pointerEvents="none" style={{ position: 'absolute', top: 40, right: -180, width: 380, height: 380, borderRadius: 190, backgroundColor: th.prism.tintViolet }} />
        </>
      ) : th.sheen && <View pointerEvents="none" style={{ position: 'absolute', top: -160, left: -120, width: 420, height: 420, borderRadius: 210, backgroundColor: th.dark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.8)' }} />}
      {children}
    </View>
  );
}

export function Chip({ icon, label, tone = 'neutral', testID, onPress }: { icon: IconName; label: string; tone?: 'neutral' | 'good' | 'warn' | 'bad'; testID?: string; onPress?: () => void }) {
  const th = useTheme();
  // Monochrome Glass: calm states (good network, headphones on) stay grey; only warnings and errors get colour
  const t2 = th.sheen && !th.prism && tone === 'good' ? 'neutral' : tone;
  const fg = t2 === 'good' ? th.success : t2 === 'warn' ? th.warn : t2 === 'bad' ? th.danger : th.text;
  const bg = t2 === 'good' ? th.successSoft : t2 === 'warn' ? th.warnSoft : t2 === 'bad' ? th.dangerSoft : th.raised;
  return (
    <Pressable testID={testID} disabled={!onPress} onPress={onPress && (() => { tap(); onPress(); })} accessibilityRole={onPress ? 'button' : undefined} style={[styles.chip, { backgroundColor: bg, borderColor: t2 === 'neutral' ? th.border : 'transparent', minHeight: onPress ? 44 : undefined }]}>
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
      <View style={[styles.iconCircle, active ? { backgroundColor: th.accent, borderColor: th.accent } : p ? { backgroundColor: p.raised, borderColor: p.border } : glassStyle(th), active ? primaryFill(th) : null]}>
        <Ionicons name={icon} size={23} color={fg} />
      </View>
      {!compact && <Txt size={13} weight="medium" color={p ? p.textDim : th.textDim} center numberOfLines={1}>{label}</Txt>}
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange, testID, tone = 'page' }: { options: { value: T; label: string; icon?: IconName }[]; value: T; onChange: (v: T) => void; testID?: string; tone?: 'page' | 'hero' }) {
  const th = useTheme();
  const p = tone === 'hero' ? th.hero : null;
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  // Prism: one selected pill that glides to the chosen segment (a spring on translateX; no layout per frame)
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(idx)).current;
  useEffect(() => {
    if (th.reduceMotion) { x.setValue(idx); return; }
    const a = Animated.spring(x, { toValue: idx, damping: 20, stiffness: 260, mass: 0.9, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [idx, th.reduceMotion, x]);
  const glide = !!th.prism && w > 0;
  const segW = (w - 8 - 4 * (options.length - 1)) / options.length;
  return (
    <View onLayout={th.prism ? (e) => setW(e.nativeEvent.layout.width) : undefined}
      style={[styles.segmented, { backgroundColor: p ? p.raised : th.raised, borderColor: th.sheen ? 'transparent' : p ? p.border : th.border }]}>
      {glide && (
        <Animated.View pointerEvents="none" testID={testID ? `${testID}-indicator` : undefined}
          style={[{ position: 'absolute', top: 4, bottom: 4, left: 4, width: segW, borderRadius: 999, backgroundColor: th.segOn },
            Platform.OS === 'web' ? ({ boxShadow: th.dark ? 'inset 0 1px 0 rgba(255,255,255,0.14), 0 4px 14px rgba(0,0,0,0.35)' : `0 4px 14px ${th.shadow}, 0 1px 2px rgba(16,24,39,0.08)` } as WebStyle) : null,
            { transform: [{ translateX: x.interpolate({ inputRange: [0, Math.max(1, options.length - 1)], outputRange: [0, (segW + 4) * Math.max(1, options.length - 1)] }) }] }]} />
      )}
      {options.map((o) => {
        const on = o.value === value;
        const fg = on ? th.segOnText : p ? p.textDim : th.textDim;
        return (
          <Pressable
            key={o.value}
            testID={testID ? `${testID}-${o.value}` : undefined}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            {...({ 'aria-pressed': on } as object)}
            onPress={() => { tap(); onChange(o.value); }}
            style={[styles.segment, on && !glide && { backgroundColor: th.segOn }, on && !glide && th.sheen && !th.dark && Platform.OS === 'web' ? ({ boxShadow: `0 3px 10px ${th.shadow}, 0 1px 2px rgba(17,17,17,0.08)` } as WebStyle) : null]}
          >
            {o.icon && <Ionicons name={o.icon} size={19} color={on && th.prism ? th.prism.iconBlue : fg} />}
            <Txt size={15} weight={on ? 'semibold' : 'medium'} color={fg} numberOfLines={2} center style={{ flexShrink: 1, lineHeight: 22 }}>{o.label}</Txt>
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
    <Pressable onPress={() => { tap(); onChange(!value); }} style={styles.toggleRow} accessibilityRole="switch" accessibilityState={{ checked: value }} {...({ 'aria-checked': value } as object)} testID={testID}>
      <View style={{ flex: 1 }}>
        <Txt size={17} weight="medium">{label}</Txt>
        {hint ? <Txt size={13} color={th.textDim}>{hint}</Txt> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: th.accent, false: th.dark ? 'rgba(255,255,255,0.18)' : 'rgba(17,19,21,0.14)' }} thumbColor={th.dark && value ? DARK_THUMB : '#FFFFFF'} {...({ activeThumbColor: th.dark ? DARK_THUMB : '#FFFFFF', activeTrackColor: th.accent } as object)} />
    </Pressable>
  );
}

/** A titled group of settings or content on a frosted card. */
export function Section({ title, children, style, testID }: { title: string; children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const th = useTheme();
  return (
    <View style={[{ gap: 8 }, style]} testID={testID}>
      <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.6, paddingHorizontal: 6, textTransform: 'uppercase' }}>{title}</Txt>
      <Glass style={{ paddingHorizontal: 18, paddingVertical: 14, gap: 12 }}>{children}</Glass>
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
      style={({ pressed }) => [styles.button, kind === 'ghost' && th.sheen && !p ? glassStyle(th) : null, kind === 'ghost' && th.sheen && !p ? null : { backgroundColor: bg, borderColor: kind === 'ghost' ? (p ? p.border : th.border) : 'transparent' }, kind === 'primary' ? primaryFill(th, true) : null, { opacity: disabled ? 0.4 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }, pressTransition]}>
      {icon && <Ionicons name={icon} size={20} color={fg} />}
      <Txt size={16} weight="semibold" color={fg} numberOfLines={2} center style={{ flexShrink: 1 }}>{label}</Txt>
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
      <View style={[{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accentSoft }, th.sheen && Platform.OS === 'web' ? ({ backgroundImage: bubbleFill(th) } as WebStyle) : null]}>
        <Ionicons name={icon} size={21} color={th.prism ? th.prism.iconBlue : th.accentStrong} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt size={16} weight="semibold" numberOfLines={2}>{title}</Txt>
        {subtitle ? <Txt size={13} color={th.textDim} numberOfLines={2}>{subtitle}</Txt> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={20} color={th.textFaint} /> : null)}
    </Pressable>
  );
}

/** The icon bubble: a small brushed white (light) or smoked glass (dark) disc. Monochrome everywhere. */
export function bubbleFill(th: Theme, hue: 'blue' | 'aqua' | 'violet' = 'blue'): string {
  if (th.prism) {
    const a = th.dark ? 0.26 : 0.16;
    const c = hue === 'aqua' ? `rgba(32,217,206,${a})` : hue === 'violet' ? `rgba(147,112,255,${a})` : `rgba(66,123,255,${a})`;
    const d = hue === 'aqua' ? `rgba(66,123,255,${a * 0.6})` : hue === 'violet' ? `rgba(66,123,255,${a * 0.55})` : `rgba(147,112,255,${a * 0.7})`;
    return `linear-gradient(145deg, ${c} 0%, ${d} 100%)`;
  }
  if (!th.sheen) return 'none';
  return th.dark
    ? 'linear-gradient(150deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.04) 100%)'
    : 'linear-gradient(150deg, #FFFFFF 0%, #ECEFF3 100%)';
}

const DARK_THUMB = '#111111';

/** Prism primary fill: the blue → violet gradient (with a soft glow when `glow`). Web only; native keeps the solid accent. */
export function primaryFill(th: Theme, glow = false): WebStyle | null {
  if (!th.prism || Platform.OS !== 'web') return null;
  const [a, b] = th.prism.primary;
  return {
    backgroundImage: `linear-gradient(135deg, ${a} 0%, ${b} 100%)`,
    ...(glow && th.effects === 'full' ? { boxShadow: `0 10px 24px ${th.prism.glow}, inset 0 1px 0 rgba(255,255,255,0.28)` } : {}),
  };
}

/** Web: a short transform/opacity transition so presses feel springy without any JavaScript per frame. */
export const pressTransition: WebStyle | null = Platform.OS === 'web' ? { transition: 'transform 140ms cubic-bezier(0.34, 1.36, 0.64, 1), opacity 140ms ease-out' } : null;

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth * 2, flexShrink: 1 },
  iconBtn: { alignItems: 'center', gap: 2, minHeight: TOUCH },
  iconCircle: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  segmented: { flexDirection: 'row', borderRadius: 999, padding: 4, gap: 4, borderWidth: 1 },
  segment: { flex: 1, minHeight: TOUCH - 6, borderRadius: 999, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 6 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepBtn: { width: TOUCH, height: TOUCH, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  track: { height: 6, borderRadius: 3, alignSelf: 'stretch', overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 3 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH },
  button: { minHeight: TOUCH - 4, borderRadius: 999, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, borderWidth: 1 },
});

/**
 * Compact interface-language switch ("ខ្មែរ | English"). Changes only the interface language (settings.ui);
 * it never touches the translation languages, the Khmer voice or the audio source.
 * The labels stay in their own script in both languages, so a user can always find their way back.
 */
export function LangSwitch({ value, onChange, label, testID = 'ui-switch' }: { value: 'km' | 'en'; onChange: (v: 'km' | 'en') => void; label: string; testID?: string }) {
  const th = useTheme();
  const opts: { v: 'km' | 'en'; text: string }[] = [{ v: 'km', text: 'ខ្មែរ' }, { v: 'en', text: 'English' }];
  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={label}
      style={[glassStyle(th), { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.pill, padding: 3, gap: 2 }]}>
      {opts.map((o) => {
        const on = o.v === value;
        return (
            <Pressable key={o.v} testID={`ui-${o.v}`} accessibilityRole="radio" accessibilityLabel={o.text} accessibilityState={{ checked: on, selected: on }}
              {...({ 'aria-checked': on, lang: o.v } as object)}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => { if (!on) { tap(); onChange(o.v); } }}
              style={({ pressed }) => [{ minHeight: 38, minWidth: 52, paddingHorizontal: 12, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 },
                on && { backgroundColor: th.accent }, on ? primaryFill(th) : null, pressTransition]}>
              <Txt size={14} weight={on ? 'semibold' : 'medium'} color={on ? th.accentText : th.textDim} numberOfLines={1} style={{ lineHeight: 20 }}>{o.text}</Txt>
            </Pressable>
        );
      })}
    </View>
  );
}
