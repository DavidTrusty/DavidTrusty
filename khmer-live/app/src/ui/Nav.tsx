import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { tap } from './haptics';
import { Txt, primaryFill, type IconName } from './kit';
import { SPRING } from './motion';

export type Tab = 'home' | 'activity' | 'library' | 'profile';

type WebStyle = ViewStyle & { backdropFilter?: string; WebkitBackdropFilter?: string; boxShadow?: string; backgroundImage?: string };

/** Wide screens (tablet landscape, desktop) get a side rail instead of the bottom bar. */
const isRail = (w: number, h: number) => w >= 900 && w > h;

/**
 * Floating Liquid Glass navigation (4.1). Phones and portrait tablets: a floating glass bar above the
 * safe area. Landscape tablets and desktops: a slim glass rail on the left. One luminous indicator
 * glides to the selected tab (a spring on transform only); icons fill when selected; labels stay
 * visible for clarity. Reduced motion: the indicator jumps.
 */
export function FloatingNav({ tab, onTab, labels }: { tab: Tab; onTab: (t: Tab) => void; labels: Record<Tab, string> }) {
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const rail = isRail(width, height);
  const items: { id: Tab; icon: IconName; iconOn: IconName }[] = [
    { id: 'home', icon: 'home-outline', iconOn: 'home' },
    { id: 'activity', icon: 'pulse-outline', iconOn: 'pulse' },
    { id: 'library', icon: 'folder-open-outline', iconOn: 'folder-open' },
    { id: 'profile', icon: 'person-circle-outline', iconOn: 'person-circle' },
  ];
  const idx = Math.max(0, items.findIndex((i) => i.id === tab));
  const pos = useRef(new Animated.Value(idx)).current;
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (th.reduceMotion) { pos.setValue(idx); return; }
    const a = Animated.spring(pos, { toValue: idx, ...SPRING.snappy, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [idx, th.reduceMotion, pos]);

  const PAD = 6;
  const GAP = rail ? 6 : 0;
  const itemW = rail ? 76 : (box.w - PAD * 2) / items.length;
  const itemH = rail ? 60 : 58;
  const glass: WebStyle = {
    backgroundColor: th.nav.bg, borderColor: th.nav.border, borderWidth: 1,
    ...(Platform.OS === 'web'
      ? {
        backdropFilter: th.blur ? 'blur(24px) saturate(180%)' : undefined, WebkitBackdropFilter: th.blur ? 'blur(24px) saturate(180%)' : undefined,
        boxShadow: th.prism
          ? `0 16px 40px ${th.shadow}, inset 0 1px 0 ${th.dark ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.9)'}`
          : `0 14px 38px ${th.shadow}`,
        backgroundImage: th.prism && th.effects === 'full' ? `linear-gradient(150deg, ${th.dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.7)'} 0%, rgba(255,255,255,0) 50%)` : undefined,
      }
      : { shadowColor: th.shadow, shadowOpacity: 1, shadowRadius: 20, elevation: 8 }),
  };
  const ready = rail || box.w > 0;
  const translate = rail
    ? { translateY: pos.interpolate({ inputRange: [0, items.length - 1], outputRange: [0, (itemH + GAP) * (items.length - 1)] }) }
    : { translateX: pos.interpolate({ inputRange: [0, items.length - 1], outputRange: [0, itemW * (items.length - 1)] }) };
  return (
    <View
      testID="nav"
      accessibilityRole="tablist"
      {...({ dataSet: { navLayout: rail ? 'rail' : 'bar' } } as object)}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={[glass, rail
        ? { position: 'absolute', left: 14, top: 90, borderRadius: 32, padding: PAD, gap: GAP }
        : { position: 'absolute', left: 14, right: 14, bottom: Math.max(12, insets.bottom), borderRadius: 32, flexDirection: 'row', padding: PAD, maxWidth: 560, alignSelf: 'center', marginHorizontal: 'auto' }]}
    >
      {ready && (
        <Animated.View pointerEvents="none" testID="nav-indicator"
          style={[{ position: 'absolute', left: PAD, top: PAD, width: itemW, height: itemH, borderRadius: 26, backgroundColor: th.nav.active }, primaryFill(th, true), { transform: [translate] }]} />
      )}
      {items.map((it) => {
        const on = tab === it.id;
        return (
          <Pressable
            key={it.id}
            testID={`nav-${it.id}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            {...({ 'aria-selected': on } as object)}
            accessibilityLabel={labels[it.id]}
            onPress={() => { tap(); onTab(it.id); }}
            style={({ pressed }) => ({
              flex: rail ? undefined : 1, height: itemH, width: rail ? itemW : undefined, borderRadius: 26, alignItems: 'center', justifyContent: 'center', gap: 1,
              backgroundColor: ready ? 'transparent' : on ? th.nav.active : 'transparent', opacity: pressed ? 0.7 : 1, paddingVertical: 4,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            })}
          >
            <Ionicons name={on ? it.iconOn : it.icon} size={23} color={on ? th.nav.activeText : th.nav.text} />
            <Txt size={11} weight={on ? 'semibold' : 'medium'} color={on ? th.nav.activeText : th.nav.text} numberOfLines={1} style={{ lineHeight: 18 }}>{labels[it.id]}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Space to leave at the bottom of scrolling content so the floating bar does not cover it. */
export function useNavInset(): number {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  return isRail(width, height) ? 16 : 92 + Math.max(12, insets.bottom);
}

/** Space to leave on the left for the side rail on wide screens (0 on phones). */
export function useRailInset(): number {
  const { width, height } = useWindowDimensions();
  return isRail(width, height) ? 104 : 0;
}
