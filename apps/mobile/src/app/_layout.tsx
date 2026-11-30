import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope';
import { NotoSansKhmer_400Regular, NotoSansKhmer_500Medium, NotoSansKhmer_600SemiBold, NotoSansKhmer_700Bold } from '@expo-google-fonts/noto-sans-khmer';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConnectionHelp } from '@/features/ConnectionHelp';
import { ENV_BANNER_HEIGHT, EnvBanner } from '@/features/EnvBanner';
import { LockScreen } from '@/features/LockScreen';
import { loadConfig, useConfig } from '@/features/config';
import '@/i18n';
import { setLanguage } from '@/i18n';
import { restoreSession, session, useSession } from '@/lib/api';
import { hydrateSettings, useSettings } from '@/lib/settings';
import { ThemeProvider, useTheme } from '@/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** Lock the app when it has been in the background longer than this. */
const LOCK_AFTER_MS = 60_000;

function Shell() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { config, reachable } = useConfig();
  const locked = useSession((s) => s.locked && s.status === 'signedIn');
  const bannerVisible = !!config && config.environment !== 'production';
  return (
    <View style={{ flex: 1, backgroundColor: theme.color.bg }}>
      <StatusBar style={theme.dark ? 'light' : 'dark'} />
      {/* Screens reserve room for the floating environment pill below the status bar. */}
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: insets.top + (bannerVisible ? ENV_BANNER_HEIGHT : 0) }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.color.bg }, animation: 'slide_from_right' }}>
          <Stack.Screen name="scanner" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="add-card" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pay/index" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="pay/result" options={{ gestureEnabled: false, animation: 'fade' }} />
        </Stack>
        {locked ? <LockScreen /> : null}
        {/* Nothing works without the server, and the environment must be known before any screen is trusted. */}
        {!config && reachable === false ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}><ConnectionHelp /></View> : null}
      </SafeAreaInsetsContext.Provider>
      <EnvBanner />
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold, NotoSansKhmer_400Regular, NotoSansKhmer_500Medium, NotoSansKhmer_600SemiBold, NotoSansKhmer_700Bold });
  const hydrated = useSettings((s) => s.hydrated);
  const language = useSettings((s) => s.language);
  const status = useSession((s) => s.status);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    void (async () => {
      await hydrateSettings();
      await Promise.all([loadConfig(), restoreSession()]);
    })();
  }, []);
  useEffect(() => setLanguage(language), [language]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') backgroundedAt.current = Date.now();
      if (state === 'active' && backgroundedAt.current) {
        if (Date.now() - backgroundedAt.current > LOCK_AFTER_MS && session.get().status === 'signedIn') session.set({ locked: true });
        backgroundedAt.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  const ready = (fontsLoaded || !!fontError) && hydrated && status !== 'loading';
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Shell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
