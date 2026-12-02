import { KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold } from '@expo-google-fonts/kantumruy-pro';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { I18nContext, strings } from './src/i18n';
import { Fullscreen } from './src/screens/Fullscreen';
import { Home } from './src/screens/Home';
import { Settings } from './src/screens/Settings';
import { Transcript } from './src/screens/Transcript';
import { Usage } from './src/screens/Usage';
import { DeviceTest } from './src/screens/DeviceTest';
import { fetchDashboard } from './src/engine/dashboard';
import { PREVIEW } from './src/store';
import type { SpendMode } from './src/core/protocol';
import { ThemeContext, darkTheme, lightTheme } from './src/theme';
import { useApp } from './src/useApp';

type Screen = 'home' | 'settings' | 'fullscreen' | 'transcript' | 'history' | 'usage' | 'devicetest';

export default function App() {
  const [fontsLoaded] = useFonts({ KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold });
  const app = useApp();
  const [screen, setScreen] = useState<Screen>('home');
  const [back, setBack] = useState<Screen>('home');
  const [ceiling, setCeiling] = useState<SpendMode | null>(PREVIEW ? 'free' : null);
  const go = (s: Screen) => { setBack(screen); setScreen(s); };
  const theme = app.settings.theme === 'light' ? lightTheme : darkTheme;
  const i18n = useMemo(() => ({ t: strings[app.settings.ui], ui: app.settings.ui }), [app.settings.ui]);

  // what the server allows decides which spending modes can be chosen
  useEffect(() => {
    if (screen !== 'settings' || PREVIEW) return;
    fetchDashboard(app.api, 'free').then((d) => {
      setCeiling(d.modeCeiling);
      const rank = { free: 0, automatic: 1, premium: 2 } as const;
      if (rank[app.settings.spend] > rank[d.modeCeiling]) app.update({ spend: d.modeCeiling });
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  useEffect(() => { void SystemUI.setBackgroundColorAsync(theme.bg).catch(() => undefined); }, [theme.bg]);

  if (!fontsLoaded || !app.loaded) return <View style={{ flex: 1, backgroundColor: darkTheme.bg }} />;

  return (
    <SafeAreaProvider>
      <ThemeContext.Provider value={theme}>
        <I18nContext.Provider value={i18n}>
          <StatusBar style={theme.dark ? 'light' : 'dark'} />
          <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }}>
            {screen === 'home' && (
              <Home
                snap={app.snap}
                settings={app.settings}
                update={app.update}
                onToggle={app.toggle}
                onPause={() => app.client.pause()}
                onResume={() => app.client.resume()}
                onReplay={() => app.client.replay()}
                onLevel={app.onLevel}
                open={go}
                dismissProblem={() => app.client.clearProblem()}
                setOutputHint={Platform.OS === 'web' ? app.setOutputHint : undefined}
              />
            )}
            {screen === 'settings' && (
              <Settings settings={app.settings} update={app.update} snap={app.snap} onClose={() => setScreen('home')} onOpenHistory={() => setScreen('history')} onOpenUsage={() => go('usage')} onOpenDeviceTest={() => go('devicetest')} setInput={(id) => void app.client.setInput(id)} ceiling={ceiling} />
            )}
            {screen === 'usage' && <Usage api={app.api} mode={app.settings.spend} onClose={() => setScreen(back === 'settings' ? 'settings' : 'home')} />}
            {screen === 'devicetest' && <DeviceTest onClose={() => setScreen('settings')} />}
            {screen === 'fullscreen' && <Fullscreen snap={app.snap} settings={app.settings} onClose={() => setScreen('home')} onToggle={app.toggle} />}
            {(screen === 'transcript' || screen === 'history') && (
              <Transcript lines={app.snap.lines} historyEnabled={app.settings.historyEnabled} showSource={app.settings.showSource} initial={screen === 'history' ? 'saved' : 'session'} onClose={() => setScreen(screen === 'history' ? 'settings' : 'home')} />
            )}
          </SafeAreaView>
        </I18nContext.Provider>
      </ThemeContext.Provider>
    </SafeAreaProvider>
  );
}
