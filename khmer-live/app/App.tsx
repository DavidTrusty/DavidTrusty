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
import { ThemeContext, darkTheme, lightTheme } from './src/theme';
import { useApp } from './src/useApp';

type Screen = 'home' | 'settings' | 'fullscreen' | 'transcript' | 'history';

export default function App() {
  const [fontsLoaded] = useFonts({ KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold });
  const app = useApp();
  const [screen, setScreen] = useState<Screen>('home');
  const theme = app.settings.theme === 'light' ? lightTheme : darkTheme;
  const i18n = useMemo(() => ({ t: strings[app.settings.ui], ui: app.settings.ui }), [app.settings.ui]);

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
                open={setScreen}
                dismissProblem={() => app.client.clearProblem()}
                setOutputHint={Platform.OS === 'web' ? app.setOutputHint : undefined}
              />
            )}
            {screen === 'settings' && (
              <Settings settings={app.settings} update={app.update} snap={app.snap} onClose={() => setScreen('home')} onOpenHistory={() => setScreen('history')} setInput={(id) => void app.client.setInput(id)} />
            )}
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
