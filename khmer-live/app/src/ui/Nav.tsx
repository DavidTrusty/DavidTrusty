import { Ionicons } from '@expo/vector-icons';
import { Platform, Pressable, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { tap } from './haptics';
import { Txt, type IconName } from './kit';

export type Tab = 'home' | 'activity' | 'library' | 'profile';

type WebStyle = ViewStyle & { backdropFilter?: string; WebkitBackdropFilter?: string; boxShadow?: string };

/**
 * Floating glass navigation (graphite in Hybrid/Titanium, frosted white in Glacier).
 * Phones: a floating pill at the bottom. Tablets in landscape: a slim rail on the left.
 */
/** In Simple mode only Home and Profile are shown (Activity and Library live in Full mode). */
export function FloatingNav({ tab, onTab, labels, simple }: { tab: Tab; onTab: (t: Tab) => void; labels: Record<Tab, string>; simple?: boolean }) {
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const rail = width >= 900 && width > height;
  const items: { id: Tab; icon: IconName; iconOn: IconName }[] = [
    { id: 'home', icon: 'home-outline', iconOn: 'home' },
    { id: 'activity', icon: 'pulse-outline', iconOn: 'pulse' },
    { id: 'library', icon: 'folder-open-outline', iconOn: 'folder-open' },
    { id: 'profile', icon: 'person-circle-outline', iconOn: 'person-circle' },
  ].filter((it) => !simple || it.id === 'home' || it.id === 'profile') as { id: Tab; icon: IconName; iconOn: IconName }[];
  const glass: WebStyle = {
    backgroundColor: th.nav.bg, borderColor: th.nav.border, borderWidth: 1,
    ...(Platform.OS === 'web'
      ? { backdropFilter: th.blur ? 'blur(22px) saturate(170%)' : undefined, WebkitBackdropFilter: th.blur ? 'blur(22px) saturate(170%)' : undefined, boxShadow: `0 14px 38px ${th.shadow}` }
      : { shadowColor: th.shadow, shadowOpacity: 1, shadowRadius: 20, elevation: 8 }),
  };
  return (
    <View
      testID="nav"
      accessibilityRole="tablist"
      style={[glass, rail
        ? { position: 'absolute', left: 14, top: 90, borderRadius: 30, paddingVertical: 10, paddingHorizontal: 6, gap: 6 }
        : { position: 'absolute', left: 14, right: 14, bottom: Math.max(12, insets.bottom), borderRadius: 30, flexDirection: 'row', padding: 6, maxWidth: 560, alignSelf: 'center', marginHorizontal: 'auto' }]}
    >
      {items.map((it) => {
        const on = tab === it.id;
        return (
          <Pressable
            key={it.id}
            testID={`nav-${it.id}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={labels[it.id]}
            onPress={() => { tap(); onTab(it.id); }}
            style={({ pressed }) => ({
              flex: rail ? undefined : 1, minHeight: 56, minWidth: rail ? 72 : undefined, borderRadius: 24, alignItems: 'center', justifyContent: 'center', gap: 1,
              backgroundColor: on ? th.nav.active : 'transparent', opacity: pressed ? 0.75 : 1, paddingVertical: 4,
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
  return width >= 900 && width > height ? 16 : 92 + Math.max(12, insets.bottom);
}
