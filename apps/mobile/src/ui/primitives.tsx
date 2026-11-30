import { Feather } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, RefreshControl, ScrollView, StyleSheet, View, type PressableProps, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { haptic } from '@/lib/haptics';
import { MAX_CONTENT_WIDTH, canopyBand, elevation, motion, radius, space, useReducedMotion, useTheme, type Theme } from '@/theme';
import { CanopyBand, CanopyStatusBar } from './Canopy';
import { Text } from './Text';

export type IconName = ComponentProps<typeof Feather>['name'];
export function Icon({ name, size = 20, color = 'text' }: { name: IconName; size?: number; color?: keyof Theme['color'] }) {
  const theme = useTheme();
  return <Feather name={name} size={size} color={theme.color[color]} />;
}

/**
 * Screen scaffold: safe areas, max content width for tablets/foldables, optional scroll + pull-to-refresh.
 * `canopy` puts that content in the black band at the top (see `CanopyBand`); the strip behind the
 * status bar and environment pill takes the band colour so the band reads as running to the top edge.
 */
export function Screen({ children, scroll = true, edges = ['top'], padded = true, refreshing, onRefresh, footer, testID, bg = 'bg', bottomInset = 0, canopy, canopyOverlap = 0 }: {
  children: ReactNode; scroll?: boolean; edges?: Edge[]; padded?: boolean; refreshing?: boolean; onRefresh?: () => void; footer?: ReactNode; testID?: string; bg?: keyof Theme['color']; bottomInset?: number; canopy?: ReactNode; canopyOverlap?: number;
}) {
  const theme = useTheme();
  // Insets come from context (not the native SafeAreaView) so the environment banner can own the top inset.
  const insets = useSafeAreaInsets();
  const inner: StyleProp<ViewStyle> = { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', paddingHorizontal: padded ? space.xl : 0 };
  const top = edges.includes('top') ? insets.top : 0;
  const band = canopy ? canopyBand(theme.dark) : undefined;
  const body = canopy ? (
    <>
      <CanopyBand overlap={canopyOverlap}>{canopy}</CanopyBand>
      <View style={[inner, { marginTop: canopyOverlap ? -canopyOverlap : space.sm }, scroll ? null : { flex: 1 }]}>{children}</View>
    </>
  ) : children;
  return (
    <View style={{ flex: 1, backgroundColor: theme.color[bg], paddingTop: top, paddingLeft: insets.left, paddingRight: insets.right }} testID={testID}>
      {band ? <><CanopyStatusBar /><View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top, backgroundColor: band }} /></> : null}
      {scroll ? (
        <ScrollView
          contentContainerStyle={canopy ? { paddingBottom: space.huge + bottomInset, flexGrow: 1 } : [inner, { paddingBottom: space.huge + bottomInset, flexGrow: 1 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={canopy ? '#C9CED8' : theme.color.textMuted} /> : undefined}
        >
          {body}
        </ScrollView>
      ) : canopy ? (
        <View style={{ flex: 1 }}>{body}</View>
      ) : (
        <View style={[inner, { flex: 1 }]}>{children}</View>
      )}
      {footer ? <View style={[inner, { paddingTop: space.md, paddingBottom: space.lg + insets.bottom }]}>{footer}</View> : null}
    </View>
  );
}

export function Header({ title, onBack, right, subtitle, large }: { title?: string; onBack?: () => void; right?: ReactNode; subtitle?: string; large?: boolean }) {
  if (large) {
    return (
      <View style={{ paddingTop: space.md, paddingBottom: space.lg, gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
          {onBack ? <IconButton name="arrow-left" onPress={onBack} label="Back" /> : <View />}
          {right}
        </View>
        {title ? <Text variant="h1" accessibilityRole="header">{title}</Text> : null}
        {subtitle ? <Text variant="callout" color="textMuted">{subtitle}</Text> : null}
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 60, gap: space.md }}>
      <View style={{ width: 44 }}>{onBack ? <IconButton name="arrow-left" onPress={onBack} label="Back" /> : null}</View>
      <View style={{ flex: 1, alignItems: 'center' }}>
        {title ? <Text variant="h3" numberOfLines={1} accessibilityRole="header">{title}</Text> : null}
        {subtitle ? <Text variant="caption" color="textMuted" numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      <View style={{ minWidth: 44, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

const OUTER_KEYS = ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical', 'position', 'top', 'left', 'right', 'bottom', 'maxWidth'] as const;

/**
 * Pressable with a quick, springy scale/opacity response. Layout-in-parent styles (flex, margins,
 * percentage widths) are applied to the outer Pressable so the control sizes correctly in rows.
 */
export function Tap({ children, onPress, style, disabled, hapticOnPress = true, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; hapticOnPress?: boolean }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  const to = (n: number) => (reduced ? v.setValue(0) : Animated.spring(v, { toValue: n, speed: 40, bounciness: n ? 0 : 6, useNativeDriver: true }).start());
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = { ...flat };
  for (const k of OUTER_KEYS) if (k in flat) { outer[k] = flat[k]; delete inner[k]; }
  if (typeof flat.width === 'string') { outer.width = flat.width; inner.width = '100%'; }
  if (flat.flex !== undefined) inner.flex = 1;
  return (
    <Pressable
      {...rest}
      style={outer as ViewStyle}
      disabled={disabled}
      onPressIn={() => to(1)}
      onPressOut={() => to(0)}
      onPress={(e) => {
        if (hapticOnPress) haptic.tap();
        onPress?.(e);
      }}
    >
      <Animated.View style={[inner as ViewStyle, { opacity: disabled ? 0.4 : v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.86] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) }] }]}>{children as ReactNode}</Animated.View>
    </Pressable>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'lime';
export function Button({ label, onPress, variant = 'primary', icon, iconColor, loading, disabled, testID, size = 'lg', accessibilityLabel }: {
  label: string; onPress?: () => void; variant?: ButtonVariant; icon?: IconName; iconColor?: keyof Theme['color']; loading?: boolean; disabled?: boolean; testID?: string; size?: 'lg' | 'md'; accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const c = theme.color;
  const bg = { primary: c.accent, secondary: c.surfaceAlt, outline: 'transparent', ghost: 'transparent', danger: c.dangerSoft, lime: c.lime }[variant];
  const fg: keyof Theme['color'] = ({ primary: 'onAccent', secondary: 'text', outline: 'text', ghost: 'accentText', danger: 'danger', lime: 'onLime' } as const)[variant];
  return (
    <Tap
      onPress={loading ? undefined : onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      testID={testID}
      style={{ minHeight: size === 'lg' ? 58 : 48, borderRadius: size === 'lg' ? radius.lg : radius.md, backgroundColor: bg, borderWidth: variant === 'outline' ? 1.5 : 0, borderColor: c.border, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: size === 'lg' ? space.sm : 6, paddingHorizontal: size === 'lg' ? space.xl : space.md }}
    >
      {loading ? <ActivityIndicator color={theme.color[fg]} /> : (
        <>
          {icon ? <Icon name={icon} size={size === 'lg' ? 19 : 17} color={iconColor ?? fg} /> : null}
          <Text variant="bodyStrong" color={fg} numberOfLines={1} style={{ fontSize: size === 'lg' ? 17 : 15 }}>{label}</Text>
        </>
      )}
    </Tap>
  );
}

export function IconButton({ name, onPress, label, badge, tone = 'surface', testID, size = 44 }: { name: IconName; onPress?: () => void; label: string; badge?: boolean; tone?: 'surface' | 'plain' | 'onDark' | 'ink'; testID?: string; size?: number }) {
  const theme = useTheme();
  const bg = tone === 'surface' ? theme.color.surface : tone === 'onDark' ? 'rgba(255,255,255,0.16)' : tone === 'ink' ? theme.color.accent : 'transparent';
  const fg: keyof Theme['color'] = tone === 'onDark' ? 'onBrand' : tone === 'ink' ? 'onAccent' : 'text';
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} hitSlop={8}
      style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: tone === 'surface' ? 1 : 0, borderColor: theme.color.border }}>
      <Icon name={name} size={20} color={fg} />
      {badge ? <View style={{ position: 'absolute', top: 10, right: 11, width: 9, height: 9, borderRadius: 5, backgroundColor: theme.color.danger, borderWidth: 2, borderColor: theme.color.surface }} /> : null}
    </Tap>
  );
}

export function Card({ children, style, padded = true, flat, ...rest }: ViewProps & { padded?: boolean; flat?: boolean }) {
  const theme = useTheme();
  return (
    <View {...rest} style={[{ backgroundColor: theme.color.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: theme.color.border, padding: padded ? space.lg : 0 }, !flat && !theme.dark ? {} : null, style]}>
      {children}
    </View>
  );
}

/** Small uppercase label above a group, with an optional text action on the right. */
export function Section({ title, action, onAction, children, actionTestID }: { title: string; action?: string; onAction?: () => void; children: ReactNode; actionTestID?: string }) {
  return (
    <View style={{ marginTop: space.xxl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm }}>
        <Text variant="overline" color="textMuted" accessibilityRole="header">{title}</Text>
        {action ? <Tap onPress={onAction} accessibilityRole="button" hitSlop={10} testID={actionTestID}><Text variant="caption" weight="bold" color="accentText">{action}</Text></Tap> : null}
      </View>
      {children}
    </View>
  );
}

export function Row({ icon, title, subtitle, right, onPress, danger, testID, last }: { icon?: IconName; title: string; subtitle?: string; right?: ReactNode; onPress?: () => void; danger?: boolean; testID?: string; last?: boolean }) {
  const theme = useTheme();
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 13, minHeight: 56, borderBottomWidth: last ? 0 : 1, borderBottomColor: theme.color.border }}>
      {icon ? (
        <View style={{ width: 36, height: 36, borderRadius: radius.pill, backgroundColor: danger ? theme.color.dangerSoft : theme.color.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={17} color={danger ? 'danger' : 'text'} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text variant="callout" weight="semibold" color={danger ? 'danger' : 'text'}>{title}</Text>
        {subtitle ? <Text variant="caption" color="textMuted">{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={18} color="textFaint" /> : null)}
    </View>
  );
  return onPress ? <Tap onPress={onPress} accessibilityRole="button" testID={testID}>{body}</Tap> : body;
}

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'violet' | 'lime';
function toneColors(theme: Theme, tone: Tone): [string, keyof Theme['color']] {
  const c = theme.color;
  return ({ success: [c.successSoft, 'success'], warning: [c.warningSoft, 'warning'], danger: [c.dangerSoft, 'danger'], info: [c.infoSoft, 'info'], neutral: [c.surfaceAlt, 'textMuted'], violet: [c.violetSoft, 'violet'], lime: [c.lime, 'onLime'] } as const)[tone] as [string, keyof Theme['color']];
}
export function Badge({ label, tone = 'neutral', icon, center, strong }: { label: string; tone?: Tone; icon?: IconName; center?: boolean; strong?: boolean }) {
  const theme = useTheme();
  const [bg, fg] = toneColors(theme, tone);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: center ? 'center' : 'flex-start', backgroundColor: bg, paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill }}>
      {icon ? <Icon name={icon} size={11} color={fg} /> : null}
      <Text variant="caption" color={fg} weight={strong ? 'heavy' : 'bold'} style={{ fontSize: 12, letterSpacing: strong ? 0.8 : 0 }}>{label}</Text>
    </View>
  );
}

export function Notice({ tone = 'info', title, body, icon, testID }: { tone?: Tone; title?: string; body: string; icon?: IconName; testID?: string }) {
  const theme = useTheme();
  const [bg, fg] = toneColors(theme, tone);
  const defIcon: IconName = ({ success: 'check-circle', warning: 'alert-triangle', danger: 'alert-octagon', info: 'info', neutral: 'info', violet: 'info', lime: 'info' } as const)[tone];
  return (
    <View testID={testID} accessibilityRole="alert" style={{ flexDirection: 'row', gap: space.md, backgroundColor: bg, borderRadius: radius.lg, padding: space.md, borderWidth: tone === 'warning' ? 1 : 0, borderColor: theme.color.warningLine }}>
      <View style={{ paddingTop: 2 }}><Icon name={icon ?? defIcon} size={16} color={fg} /></View>
      <View style={{ flex: 1 }}>
        {title ? <Text variant="callout" color={fg} weight="bold">{title}</Text> : null}
        <Text variant="caption" color={tone === 'neutral' ? 'textMuted' : fg}>{body}</Text>
      </View>
    </View>
  );
}

/** Shimmering placeholder shown while content loads (static when reduced motion is on). */
export function Skeleton({ height = 16, width = '100%', radius: r = 8, style }: { height?: number; width?: number | `${number}%`; radius?: number; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0.5, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v, reduced]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no" style={[{ height, width, borderRadius: r, backgroundColor: theme.color.skeleton, opacity: v }, style]} />;
}
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <View style={{ gap: space.lg, paddingVertical: space.xs }} accessibilityLabel="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <Skeleton width={42} height={42} radius={21} />
          <View style={{ flex: 1, gap: 8 }}><Skeleton width="58%" /><Skeleton width="32%" height={12} /></View>
          <Skeleton width={60} />
        </View>
      ))}
    </View>
  );
}

export function EmptyState({ icon, title, body, action, onAction }: { icon: IconName; title: string; body?: string; action?: string; onAction?: () => void }) {
  const theme = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxxl, gap: space.sm }}>
      <View style={{ width: 60, height: 60, borderRadius: 30, borderWidth: 1, borderColor: theme.color.border, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm }}>
        <Icon name={icon} size={24} color="text" />
      </View>
      <Text variant="h3" align="center">{title}</Text>
      {body ? <Text variant="callout" color="textMuted" align="center" style={{ maxWidth: 300 }}>{body}</Text> : null}
      {action ? <View style={{ marginTop: space.md }}><Button label={action} onPress={onAction} size="md" variant="outline" /></View> : null}
    </View>
  );
}

export function Divider({ spacing = space.md }: { spacing?: number }) {
  const theme = useTheme();
  return <View style={{ height: 1, backgroundColor: theme.color.border, marginVertical: spacing }} />;
}

export function KeyValue({ label, value, strong, tone, hint, testID }: { label: string; value: string; strong?: boolean; tone?: keyof Theme['color']; hint?: string; testID?: string }) {
  return (
    <View style={{ paddingVertical: strong ? 10 : 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.lg }}>
        <Text variant={strong ? 'bodyStrong' : 'callout'} color={strong ? 'text' : 'textMuted'} style={{ flex: 1 }}>{label}</Text>
        <Text variant={strong ? 'h2' : 'callout'} weight={strong ? 'heavy' : 'semibold'} color={tone ?? 'text'} tabular align="right" style={{ flexShrink: 0, maxWidth: '66%' }} testID={testID}>{value}</Text>
      </View>
      {hint ? <Text variant="caption" color="textFaint" style={{ marginTop: 2 }}>{hint}</Text> : null}
    </View>
  );
}

/** Segmented control (e.g. USD | KHR). */
export function Segmented<T extends string>({ options, value, onChange, testID }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; testID?: string }) {
  const theme = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', backgroundColor: theme.color.surfaceAlt, borderRadius: radius.pill, padding: 3 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Tap key={o.value} testID={testID ? `${testID}-${o.value}` : undefined} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={{ flex: 1, minHeight: 36, paddingHorizontal: space.lg, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? theme.color.surface : 'transparent', ...(on && !theme.dark ? { shadowColor: '#101319', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 } : {}) }}>
            <Text variant="caption" weight="bold" color={on ? 'text' : 'textMuted'}>{o.label}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

/**
 * Text that briefly rolls up into a new value (amounts, totals). The value itself is always the
 * exact string from the formatter; only its entrance is animated, so no intermediate numbers appear.
 */
export function AnimatedValue({ children, variant = 'h2', color = 'text', testID, align }: { children: string; variant?: Parameters<typeof Text>[0]['variant']; color?: keyof Theme['color']; testID?: string; align?: 'left' | 'center' | 'right' }) {
  const reduced = useReducedMotion();
  const y = useRef(new Animated.Value(0)).current;
  const o = useRef(new Animated.Value(1)).current;
  const [shown, setShown] = useState(children);
  useEffect(() => {
    if (children === shown) return;
    setShown(children);
    if (reduced) return;
    y.setValue(10);
    o.setValue(0.2);
    Animated.parallel([
      Animated.timing(y, { toValue: 0, duration: motion.base, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(o, { toValue: 1, duration: motion.base, useNativeDriver: true }),
    ]).start();
  }, [children]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View style={{ transform: [{ translateY: y }], opacity: o }}>
      <Text variant={variant} color={color} tabular testID={testID} align={align} adjustsFontSizeToFit numberOfLines={1}>{shown}</Text>
    </Animated.View>
  );
}

/** Round initials avatar used for merchants and the customer. */
export function Initials({ name, size = 42, inverted }: { name: string; size?: number; inverted?: boolean }) {
  const theme = useTheme();
  const letters = name.replace(/^DEMO\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '•';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: inverted ? 0 : 1, borderColor: theme.color.border, backgroundColor: inverted ? theme.color.brand : theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
      <Text weight="bold" color={inverted ? 'onBrand' : 'text'} style={{ fontSize: size * 0.32, letterSpacing: 0.5 }}>{letters}</Text>
    </View>
  );
}
void elevation;
