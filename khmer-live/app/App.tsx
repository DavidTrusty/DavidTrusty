import { KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold } from '@expo-google-fonts/kantumruy-pro';
import { Asset } from 'expo-asset';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { canShareTab } from './src/audio/AudioIO';
import type { SpendMode } from './src/core/protocol';
import { newDoc } from './src/docs/library';
import { fetchDashboard } from './src/engine/dashboard';
import { I18nContext, strings } from './src/i18n';
import { Conversation } from './src/screens/Conversation';
import { DeviceTest } from './src/screens/DeviceTest';
import { DocView } from './src/screens/DocView';
import { Fullscreen } from './src/screens/Fullscreen';
import { Home } from './src/screens/Home';
import { Hub, type Section } from './src/screens/Hub';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { Meeting } from './src/screens/Meeting';
import { Settings } from './src/screens/Settings';
import { Transcript } from './src/screens/Transcript';
import { Usage } from './src/screens/Usage';
import { PREVIEW } from './src/store';
import { ThemeContext, darkTheme, lightTheme } from './src/theme';
import { useApp } from './src/useApp';
import { pickFile } from './src/web';

type Screen = 'hub' | 'conversation' | 'meeting' | 'media' | 'library' | 'doc' | 'settings' | 'fullscreen' | 'transcript' | 'usage' | 'devicetest';

export default function App() {
  const [fontsLoaded] = useFonts({ KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold });
  const app = useApp();
  const [screen, setScreen] = useState<Screen>('hub');
  const [back, setBack] = useState<Screen>('hub');
  const [docId, setDocId] = useState<string | null>(null);
  const [autoMinutes, setAutoMinutes] = useState(false);
  const [unfinished, setUnfinished] = useState<{ id: string; title: string } | null>(null);
  const [source, setSource] = useState<'mic' | 'file' | 'tab'>('mic');
  const [fileName, setFileName] = useState('');
  const [ceiling, setCeiling] = useState<SpendMode | null>(PREVIEW ? 'free' : null);
  const theme = app.settings.theme === 'light' ? lightTheme : darkTheme;
  const i18n = useMemo(() => ({ t: strings[app.settings.ui], ui: app.settings.ui }), [app.settings.ui]);
  const go = (s: Screen) => { setBack(screen); setScreen(s); };
  const active = app.snap.phase !== 'off';
  // the Khmer font for printed documents is the one the app already carries
  const fontUrl = useMemo(() => {
    try { const uri = Asset.fromModule(KantumruyPro_400Regular).uri; return Platform.OS === 'web' ? new URL(uri, location.href).href : uri; } catch { return undefined; }
  }, []);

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

  // a meeting that was running when the app was closed: offer to continue or finish it
  useEffect(() => {
    if (!app.library || app.recording) return;
    void app.library.unfinished().then((d) => setUnfinished(d ? { id: d.id, title: d.title } : null));
  }, [app.library, app.libVersion, app.recording]);

  if (!fontsLoaded || !app.loaded) return <View style={{ flex: 1, backgroundColor: darkTheme.bg }} />;

  const leave = () => { if (active && !app.recording) app.toggle(); setScreen('hub'); };
  const openSection = (s: Section) => {
    if (s === 'conversation') { app.update({ mode: 'conversation', direction: 'auto' }); setScreen('conversation'); }
    else if (s === 'meeting') { app.update({ mode: 'meeting' }); setScreen('meeting'); }
    else if (s === 'media') { app.update({ mode: 'tv' }); setSource('mic'); app.client.setSource({ kind: 'mic' }); setScreen('media'); }
    else setScreen('library');
  };

  const startMeeting = (title: string, location: string, participants: string[], existingId?: string) => {
    const kind = app.settings.meetingKind;
    app.update({ mode: 'meeting', speak: kind === 'live', register: 'formal' });
    void (async () => {
      const existing = existingId ? await app.library?.get(existingId) : null;
      const doc = existing ?? { ...newDoc('meeting', title, app.settings.confidential), location, participants };
      app.beginRecording({ ...doc, endedAt: null });
      app.client.setSource({ kind: 'mic' });
      if (app.client.snapshot.phase === 'off') app.toggle();
      setScreen('meeting');
    })();
  };
  const stopMeeting = () => {
    if (app.client.snapshot.phase !== 'off') app.toggle();
    const d = app.endRecording();
    if (d && app.library) { setDocId(d.id); setAutoMinutes(app.settings.meetingKind === 'minutes'); setBack('library'); setScreen('doc'); }
    else setScreen('hub');
  };
  const finishUnfinished = () => {
    if (!unfinished || !app.library) return;
    void app.library.get(unfinished.id).then(async (d) => {
      if (!d) return;
      await app.library!.put({ ...d, endedAt: d.lines.at(-1)?.at ?? d.startedAt });
      app.bumpLibrary();
      setDocId(d.id); setAutoMinutes(false); setBack('library'); setScreen('doc');
    });
  };
  const chooseSource = (s: 'mic' | 'file' | 'tab') => {
    if (s === 'file') {
      void pickFile('audio/*,video/*').then((f) => { if (!f) return; setSource('file'); setFileName(f.name); app.client.setSource({ kind: 'file', file: f }); });
      return;
    }
    setSource(s); setFileName('');
    app.client.setSource({ kind: s });
  };

  return (
    <SafeAreaProvider>
      <ThemeContext.Provider value={theme}>
        <I18nContext.Provider value={i18n}>
          <StatusBar style={theme.dark ? 'light' : 'dark'} />
          <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }}>
            {screen === 'hub' && (
              <Hub open={openSection} onSettings={() => go('settings')} unfinished={unfinished?.title ?? null}
                onContinue={() => unfinished && startMeeting('', '', [], unfinished.id)} onFinish={finishUnfinished} />
            )}
            {screen === 'conversation' && (
              <Conversation snap={app.snap} settings={app.settings} update={app.update} onToggle={app.toggle} onPause={() => app.client.pause()} onResume={() => app.client.resume()}
                onLevel={app.onLevel} onBack={leave} dismissProblem={() => app.client.clearProblem()} openUsage={() => go('usage')} />
            )}
            {screen === 'meeting' && (
              <Meeting snap={app.snap} settings={app.settings} update={app.update} doc={app.recording?.kind === 'meeting' ? app.recording : null}
                onStart={(m) => startMeeting(m.title, m.location, m.participants)} onStop={stopMeeting} onPause={() => app.client.pause()} onResume={() => app.client.resume()}
                onLevel={app.onLevel} onBack={() => setScreen('hub')} onNotes={(notes) => app.patchRecording({ notes })} dismissProblem={() => app.client.clearProblem()} openUsage={() => go('usage')} />
            )}
            {screen === 'media' && (
              <Home snap={app.snap} settings={app.settings} update={app.update} onToggle={app.toggle} onPause={() => app.client.pause()} onResume={() => app.client.resume()}
                onReplay={() => app.client.replay()} onLevel={app.onLevel} open={go} dismissProblem={() => app.client.clearProblem()}
                setOutputHint={Platform.OS === 'web' ? app.setOutputHint : undefined} onBack={leave}
                source={source} onSource={Platform.OS === 'web' && !PREVIEW ? chooseSource : undefined} canTab={canShareTab()} fileName={fileName} />
            )}
            {screen === 'library' && <LibraryScreen library={app.library} version={app.libVersion} onBack={() => setScreen('hub')} onOpen={(id) => { setDocId(id); setAutoMinutes(false); setBack('library'); setScreen('doc'); }} />}
            {screen === 'doc' && docId && app.library && (
              <DocView library={app.library} id={docId} api={app.api} spend={app.settings.spend} glossary={app.settings.glossary} header={app.settings.docHeader} fontUrl={fontUrl}
                autoMinutes={autoMinutes} onBack={() => setScreen('library')} onChanged={app.bumpLibrary} />
            )}
            {screen === 'settings' && (
              <Settings settings={app.settings} update={app.update} snap={app.snap} onClose={() => setScreen('hub')} onOpenHistory={() => setScreen('library')} onOpenUsage={() => go('usage')} onOpenDeviceTest={() => go('devicetest')} setInput={(id) => void app.client.setInput(id)} ceiling={ceiling} />
            )}
            {screen === 'usage' && <Usage api={app.api} mode={app.settings.spend} stats={app.client.stats()} onClose={() => setScreen(back === 'usage' ? 'hub' : back)} />}
            {screen === 'devicetest' && <DeviceTest onClose={() => setScreen('settings')} />}
            {screen === 'fullscreen' && <Fullscreen snap={app.snap} settings={app.settings} onClose={() => setScreen(back === 'fullscreen' ? 'media' : back)} onToggle={app.toggle} />}
            {screen === 'transcript' && <Transcript lines={app.snap.lines} showSource={app.settings.showSource} onClose={() => setScreen(back === 'transcript' ? 'media' : back)} />}
          </SafeAreaView>
        </I18nContext.Provider>
      </ThemeContext.Provider>
    </SafeAreaProvider>
  );
}
