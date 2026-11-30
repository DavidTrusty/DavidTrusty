import { Redirect, Tabs, router, usePathname } from 'expo-router';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { MAX_CONTENT_WIDTH, useTheme } from '@/theme';
import { Icon, Tap, Text, type IconName } from '@/ui';

const ROUTES = ['index', 'rates', 'activity', 'profile'] as const;
const ICONS: Record<(typeof ROUTES)[number], IconName> = { index: 'home', rates: 'repeat', activity: 'list', profile: 'user' };
export const TAB_BAR_HEIGHT = 64;

/** Five destinations; Scan sits in the middle as a raised obsidian disc with a lime icon. */
function TabBar() {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const current = ROUTES.find((r) => r !== 'index' && pathname.startsWith(`/${r}`)) ?? 'index';
  const item = (name: (typeof ROUTES)[number]) => {
    const focused = current === name;
    const label = t(`tabs.${name === 'index' ? 'home' : name}`);
    return (
      <Tap key={name} testID={`tab-${name}`} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label}
        onPress={() => { if (!focused) router.navigate(name === 'index' ? '/(tabs)' : `/(tabs)/${name}`); }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingTop: 9, minHeight: TAB_BAR_HEIGHT }}>
        <Icon name={ICONS[name]} size={22} color={focused ? 'text' : 'textFaint'} />
        <Text variant="caption" weight={focused ? 'bold' : 'semibold'} color={focused ? 'text' : 'textFaint'} style={{ fontSize: 11 }} numberOfLines={1}>{label}</Text>
      </Tap>
    );
  };
  return (
    <View style={{ backgroundColor: theme.color.surface, borderTopWidth: 1, borderTopColor: theme.color.border, paddingBottom: insets.bottom }}>
      <View style={{ flexDirection: 'row', width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}>
        {ROUTES.slice(0, 2).map(item)}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Tap testID="tab-scan" accessibilityRole="button" accessibilityLabel={t('home.scanToPay')} hapticOnPress={false}
            onPress={() => { haptic.light(); router.push('/scanner'); }}
            style={{ width: 68, height: 68, borderRadius: 34, marginTop: -26, backgroundColor: theme.dark ? theme.color.lime : '#101319', alignItems: 'center', justifyContent: 'center', borderWidth: 5, borderColor: theme.color.bg, shadowColor: '#101319', shadowOpacity: theme.dark ? 0 : 0.28, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6 }}>
            <Icon name="maximize" size={27} color={theme.dark ? 'onLime' : 'lime'} />
          </Tap>
          <Text variant="caption" weight="bold" style={{ fontSize: 11, marginTop: 1 }}>{t('tabs.scan')}</Text>
        </View>
        {ROUTES.slice(2).map(item)}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const status = useSession((s) => s.status);
  if (status !== 'signedIn') return <Redirect href="/welcome" />;
  return (
    <Tabs screenOptions={{ headerShown: false, animation: 'shift' }} tabBar={() => <TabBar />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="rates" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
