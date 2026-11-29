import { Feather } from '@expo/vector-icons';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, RefreshControl, ScrollView, StyleSheet, View, type PressableProps, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { haptic } from '@/lib/haptics';
import { MAX_CONTENT_WIDTH, elevation, radius, space, useTheme, type Theme } from '@/theme';
import { Text } from './Text';

export type IconName = ComponentProps<typeof Feather>['name'];
export function Icon({ name, size = 20, color = 'text' }: { name: IconName; size?: number; color?: keyof Theme['color'] }) {
  const theme = useTheme();
  return <Feather name={name} size={size} color={theme.color[color]} />;
}

/** Screen scaffold: safe areas, max content width for tablets/foldables, optional scroll + pull-to-refresh. */
export function Screen({ children, scroll = true, edges = ['top'], padded = true, refreshing, onRefresh, footer, testID, bg = 'bg' }: {
  children: ReactNode; scroll?: boolean; edges?: Edge[]; padded?: boolean; refreshing?: boolean; onRefresh?: () => void; footer?: ReactNode; testID?: string; bg?: keyof Theme['color'];
}) {
  const theme = useTheme();
  // Insets come from context (not the native SafeAreaView) so the environment banner can own the top inset.
  const insets = useSafeAreaInsets();
  const inner: StyleProp<ViewStyle> = { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', paddingHorizontal: padded ? space.xl : 0 };
  return (
    <View style={{ flex: 1, backgroundColor: theme.color[bg], paddingTop: edges.includes('top') ? insets.top : 0, paddingLeft: insets.left, paddingRight: insets.right }} testID={testID}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[inner, { paddingBottom: space.huge, flexGrow: 1 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={theme.color.accent} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[inner, { flex: 1 }]}>{children}</View>
      )}
      {footer ? (
        <View style={[inner, { paddingTop: space.md, paddingBottom: space.lg + insets.bottom }]}>{footer}</View>
      ) : null}
    </View>
  );
}

export function Header({ title, onBack, right, subtitle }: { title?: string; onBack?: () => void; right?: ReactNode; subtitle?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: space.md }}>
      {onBack ? <IconButton name="arrow-left" onPress={onBack} label="Back" /> : null}
      <View style={{ flex: 1 }}>
        {title ? <Text variant="h3" numberOfLines={1} accessibilityRole="header">{title}</Text> : null}
        {subtitle ? <Text variant="caption" color="textMuted" numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

const OUTER_KEYS = ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical', 'position', 'top', 'left', 'right', 'bottom', 'maxWidth'] as const;

/**
 * Pressable with a quick scale/opacity response. Layout-in-parent styles (flex, margins, percentage
 * widths) are applied to the outer Pressable so the control sizes correctly inside rows and grids.
 */
export function Tap({ children, onPress, style, disabled, hapticOnPress = true, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; hapticOnPress?: boolean }) {
  const v = useRef(new Animated.Value(0)).current;
  const to = (n: number) => Animated.timing(v, { toValue: n, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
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
      <Animated.View style={[inner as ViewStyle, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [disabled ? 0.45 : 1, 0.82] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.975] }) }] }]}>{children as ReactNode}</Animated.View>
    </Pressable>
  );
}

export function Button({ label, onPress, variant = 'primary', icon, loading, disabled, testID, size = 'lg' }: {
  label: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; icon?: IconName; loading?: boolean; disabled?: boolean; testID?: string; size?: 'lg' | 'md';
}) {
  const theme = useTheme();
  const c = theme.color;
  const bg = { primary: c.accent, secondary: c.surfaceAlt, ghost: 'transparent', danger: c.dangerSoft }[variant];
  const fg: keyof Theme['color'] = ({ primary: 'onAccent', secondary: 'text', ghost: 'accentText', danger: 'danger' } as const)[variant];
  return (
    <Tap
      onPress={loading ? undefined : onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      testID={testID}
      style={{ minHeight: size === 'lg' ? 54 : 44, borderRadius: radius.lg, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: space.sm, paddingHorizontal: space.xl }}
    >
      {loading ? <ActivityIndicator color={theme.color[fg]} /> : (
        <>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          <Text variant="bodyStrong" color={fg} numberOfLines={1}>{label}</Text>
        </>
      )}
    </Tap>
  );
}

export function IconButton({ name, onPress, label, badge, tone = 'surface', testID }: { name: IconName; onPress?: () => void; label: string; badge?: boolean; tone?: 'surface' | 'plain' | 'onDark'; testID?: string }) {
  const theme = useTheme();
  const bg = tone === 'surface' ? theme.color.surface : tone === 'onDark' ? 'rgba(255,255,255,0.16)' : 'transparent';
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} hitSlop={8}
      style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: tone === 'surface' ? 1 : 0, borderColor: theme.color.border }}>
      <Icon name={name} size={20} color={tone === 'onDark' ? 'onBrand' : 'text'} />
      {badge ? <View style={{ position: 'absolute', top: 10, right: 11, width: 9, height: 9, borderRadius: 5, backgroundColor: theme.color.danger, borderWidth: 1.5, borderColor: theme.color.surface }} /> : null}
    </Tap>
  );
}

export function Card({ children, style, padded = true, flat, ...rest }: ViewProps & { padded?: boolean; flat?: boolean }) {
  const theme = useTheme();
  return (
    <View {...rest} style={[{ backgroundColor: theme.color.surface, borderRadius: radius.xl, borderWidth: 1, borderColor: theme.color.border, padding: padded ? space.lg : 0 }, !flat && elevation(theme.dark), style]}>
      {children}
    </View>
  );
}

export function Section({ title, action, onAction, children }: { title: string; action?: string; onAction?: () => void; children: ReactNode }) {
  return (
    <View style={{ marginTop: space.xxl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md }}>
        <Text variant="h3" accessibilityRole="header">{title}</Text>
        {action ? <Tap onPress={onAction} accessibilityRole="button" hitSlop={10}><Text variant="callout" color="accentText">{action}</Text></Tap> : null}
      </View>
      {children}
    </View>
  );
}

export function Row({ icon, title, subtitle, right, onPress, danger, testID, last }: { icon?: IconName; title: string; subtitle?: string; right?: ReactNode; onPress?: () => void; danger?: boolean; testID?: string; last?: boolean }) {
  const theme = useTheme();
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 56, borderBottomWidth: last ? 0 : 1, borderBottomColor: theme.color.border }}>
      {icon ? (
        <View style={{ width: 36, height: 36, borderRadius: radius.md, backgroundColor: danger ? theme.color.dangerSoft : theme.color.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={17} color={danger ? 'danger' : 'accentText'} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text variant="callout" color={danger ? 'danger' : 'text'} style={{ fontSize: 15 }}>{title}</Text>
        {subtitle ? <Text variant="caption" color="textMuted">{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={18} color="textFaint" /> : null)}
    </View>
  );
  return onPress ? <Tap onPress={onPress} accessibilityRole="button" testID={testID}>{body}</Tap> : body;
}

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'violet';
export function Badge({ label, tone = 'neutral', icon, center }: { label: string; tone?: Tone; icon?: IconName; center?: boolean }) {
  const theme = useTheme();
  const map: Record<Tone, [string, keyof Theme['color']]> = {
    success: [theme.color.successSoft, 'success'], warning: [theme.color.warningSoft, 'warning'], danger: [theme.color.dangerSoft, 'danger'],
    info: [theme.color.infoSoft, 'info'], neutral: [theme.color.surfaceAlt, 'textMuted'], violet: [theme.color.violetSoft, 'violet'],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: center ? 'center' : 'flex-start', backgroundColor: bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill }}>
      {icon ? <Icon name={icon} size={11} color={fg} /> : null}
      <Text variant="caption" color={fg} weight="semibold" style={{ fontSize: 12 }}>{label}</Text>
    </View>
  );
}

export function Notice({ tone = 'info', title, body, icon }: { tone?: Tone; title?: string; body: string; icon?: IconName }) {
  const theme = useTheme();
  const map: Record<Tone, [string, keyof Theme['color'], IconName]> = {
    success: [theme.color.successSoft, 'success', 'check-circle'], warning: [theme.color.warningSoft, 'warning', 'alert-triangle'], danger: [theme.color.dangerSoft, 'danger', 'alert-octagon'],
    info: [theme.color.infoSoft, 'info', 'info'], neutral: [theme.color.surfaceAlt, 'textMuted', 'info'], violet: [theme.color.violetSoft, 'violet', 'info'],
  };
  const [bg, fg, defIcon] = map[tone];
  return (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: space.md, backgroundColor: bg, borderRadius: radius.lg, padding: space.md }}>
      <View style={{ paddingTop: 2 }}><Icon name={icon ?? defIcon} size={16} color={fg} /></View>
      <View style={{ flex: 1 }}>
        {title ? <Text variant="callout" color={fg} weight="semibold">{title}</Text> : null}
        <Text variant="caption" color={tone === 'neutral' ? 'textMuted' : 'text'}>{body}</Text>
      </View>
    </View>
  );
}

/** Shimmering placeholder shown while content loads. */
export function Skeleton({ height = 16, width = '100%', radius: r = 8, style }: { height?: number; width?: number | `${number}%`; radius?: number; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const v = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0.45, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no" style={[{ height, width, borderRadius: r, backgroundColor: theme.color.skeleton, opacity: v }, style]} />;
}
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <View style={{ gap: space.lg }} accessibilityLabel="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <Skeleton width={44} height={44} radius={22} />
          <View style={{ flex: 1, gap: 8 }}><Skeleton width="60%" /><Skeleton width="35%" height={12} /></View>
          <Skeleton width={64} />
        </View>
      ))}
    </View>
  );
}

export function EmptyState({ icon, title, body, action, onAction }: { icon: IconName; title: string; body?: string; action?: string; onAction?: () => void }) {
  const theme = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xxxl, gap: space.sm }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: theme.color.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm }}>
        <Icon name={icon} size={26} color="accentText" />
      </View>
      <Text variant="h3" align="center">{title}</Text>
      {body ? <Text variant="callout" color="textMuted" align="center" style={{ maxWidth: 300 }}>{body}</Text> : null}
      {action ? <View style={{ marginTop: space.md }}><Button label={action} onPress={onAction} size="md" variant="secondary" /></View> : null}
    </View>
  );
}

export function Divider() {
  const theme = useTheme();
  return <View style={{ height: 1, backgroundColor: theme.color.border, marginVertical: space.md }} />;
}

export function KeyValue({ label, value, strong, tone, hint, testID }: { label: string; value: string; strong?: boolean; tone?: keyof Theme['color']; hint?: string; testID?: string }) {
  return (
    <View style={{ paddingVertical: 7 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.lg }}>
        <Text variant={strong ? 'bodyStrong' : 'callout'} color={strong ? 'text' : 'textMuted'} style={{ flex: 1 }}>{label}</Text>
        <Text variant={strong ? 'bodyStrong' : 'callout'} color={tone ?? 'text'} tabular align="right" style={{ flexShrink: 0, maxWidth: '66%' }} testID={testID}>{value}</Text>
      </View>
      {hint ? <Text variant="caption" color="textFaint">{hint}</Text> : null}
    </View>
  );
}
