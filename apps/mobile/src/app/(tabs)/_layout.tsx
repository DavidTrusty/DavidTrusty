import { Redirect, Tabs, router } from 'expo-router';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { MAX_CONTENT_WIDTH, elevation, palette, useTheme } from '@/theme';
import { Icon, Tap, Text, type IconName } from '@/ui';

const ICONS: Record<string, IconName> = { index: 'home', activity: 'list', cards: 'credit-card', profile: 'user' };

/** Custom tab bar: four destinations around a raised, unmistakable Scan button. */
function TabBar({ state, navigation }: { state: { index: number; routes: { key: string; name: string }[] }; navigation: any }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const item = (route: { key: string; name: string }, index: number) => {
    const focused = state.index === index;
    const label = t(`tabs.${route.name === 'index' ? 'home' : route.name}`);
    return (
      <Tap key={route.key} testID={`tab-${route.name}`} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label}
        onPress={() => { const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true }); if (!focused && !e.defaultPrevented) navigation.navigate(route.name); }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingTop: 10, minHeight: 56 }}>
        <Icon name={ICONS[route.name] ?? 'circle'} size={22} color={focused ? 'accentText' : 'textFaint'} />
        <Text variant="caption" weight={focused ? 'semibold' : 'medium'} color={focused ? 'accentText' : 'textFaint'} style={{ fontSize: 11 }} numberOfLines={1}>{label}</Text>
      </Tap>
    );
  };
  const routes = state.routes;
  return (
    <View style={{ backgroundColor: theme.color.surface, borderTopWidth: 1, borderTopColor: theme.color.border, paddingBottom: insets.bottom }}>
      <View style={{ flexDirection: 'row', width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}>
        {routes.slice(0, 2).map((r, i) => item(r, i))}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Tap testID="tab-scan" accessibilityRole="button" accessibilityLabel={t('home.scanToPay')} hapticOnPress={false}
            onPress={() => { haptic.light(); router.push('/scanner'); }}
            style={[{ width: 64, height: 64, borderRadius: 32, marginTop: -22, backgroundColor: palette.blue500, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: theme.color.surface }, elevation(theme.dark)]}>
            <Icon name="maximize" size={26} color="onAccent" />
          </Tap>
          <Text variant="caption" weight="semibold" color="accentText" style={{ fontSize: 11, marginTop: 2 }}>{t('tabs.scan')}</Text>
        </View>
        {routes.slice(2).map((r, i) => item(r, i + 2))}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const status = useSession((s) => s.status);
  if (status !== 'signedIn') return <Redirect href="/welcome" />;
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...(props as any)} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="cards" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
