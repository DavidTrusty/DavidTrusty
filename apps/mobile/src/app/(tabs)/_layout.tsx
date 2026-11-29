import { Redirect, Tabs, router, usePathname } from 'expo-router';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { MAX_CONTENT_WIDTH, elevation, palette, useTheme } from '@/theme';
import { Icon, Tap, Text, type IconName } from '@/ui';

const ICONS: Record<string, IconName> = { index: 'home', activity: 'list', cards: 'credit-card', profile: 'user' };

const ROUTES = ['index', 'activity', 'cards', 'profile'] as const;

/** Custom tab bar: four destinations around a raised, unmistakable Scan button. */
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
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingTop: 10, minHeight: 56 }}>
        <Icon name={ICONS[name] ?? 'circle'} size={22} color={focused ? 'accentText' : 'textFaint'} />
        <Text variant="caption" weight={focused ? 'semibold' : 'medium'} color={focused ? 'accentText' : 'textFaint'} style={{ fontSize: 11 }} numberOfLines={1}>{label}</Text>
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
            style={[{ width: 64, height: 64, borderRadius: 32, marginTop: -22, backgroundColor: palette.blue500, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: theme.color.surface }, elevation(theme.dark)]}>
            <Icon name="maximize" size={26} color="onAccent" />
          </Tap>
          <Text variant="caption" weight="semibold" color="accentText" style={{ fontSize: 11, marginTop: 2 }}>{t('tabs.scan')}</Text>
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
    <Tabs screenOptions={{ headerShown: false }} tabBar={() => <TabBar />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="cards" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
