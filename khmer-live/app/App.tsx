import { KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold } from '@expo-google-fonts/kantumruy-pro';
import { Asset } from 'expo-asset';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, View, useColorScheme } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { canShareTab } from './src/audio/AudioIO';
import { canMiniPlayer, closeMiniPlayer, openMiniPlayer, updateMiniPlayer, type MiniState } from './src/miniPlayer';
import type { SpendMode } from './src/core/protocol';
import { newDoc } from './src/docs/library';
import { setPdfResourceLoader } from './src/docs';
import { loadPdfResources } from './src/docs/pdfAssets';
import { fetchDashboard } from './src/engine/dashboard';
import { I18nContext, strings } from './src/i18n';
import { Conversation } from './src/screens/Conversation';
import { DeviceTest } from './src/screens/DeviceTest';
import { DocView } from './src/screens/DocView';
import { Fullscreen } from './src/screens/Fullscreen';
import { Home } from './src/screens/Home';
import { Activity } from './src/screens/Activity';
import { SyncSettings } from './src/screens/SyncSettings';
import { SyncClient, deviceLabel, indexedDbSyncStore } from './src/sync';
import { Assistant } from './src/screens/Assistant';
import { Briefing as BriefingScreen } from './src/screens/Briefing';
import { Calendar } from './src/screens/Calendar';
import { LanguageAssistant } from './src/screens/LanguageAssistant';
import { Diagnostics } from './src/screens/Diagnostics';
import { NativeMedia } from './src/screens/NativeMedia';
import { FEATURES } from './src/features';
import { startReminders } from './src/calendar/reminders';
import { briefingConfidential, briefingText } from './src/intel/briefing';
import type { Briefing } from './src/intel/types';
import type { IntelProps } from './src/intel/props';
import { transcribeWav } from './src/tools/client';
import { listenOnce } from './src/voice/listenOnce';
import { AudioTranslate } from './src/screens/AudioTranslate';
import { CameraTranslate } from './src/screens/CameraTranslate';
import { ImageTranslate } from './src/screens/ImageTranslate';
import { TextTranslate } from './src/screens/TextTranslate';
import { OfflineLanguages } from './src/screens/OfflineLanguages';
import { Travel } from './src/screens/Travel';
import { createSpeaker } from './src/voice/speaker';
import { ErrorBoundary, LockScreen, Onboarding } from './src/screens/Gate';
import { Hub, type Section } from './src/screens/Hub';
import { Profile, type ProfilePage } from './src/screens/Profile';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { Meeting } from './src/screens/Meeting';
import { Settings } from './src/screens/Settings';
import { Transcript } from './src/screens/Transcript';
import { Usage } from './src/screens/Usage';
import { CompareVoices } from './src/screens/CompareVoices';
import { loadSpeechSdk } from './src/engine/sdkLoader';
import { PREVIEW, getToken, sessionSettings, setToken } from './src/store';
import { native, type SharedItem } from './src/native/bridge';
import { shouldLock } from './src/security/lock';
import { ThemeContext, themeFor, weakDevice } from './src/theme';
import { setHaptics } from './src/ui/haptics';
import type { Command } from './src/voice/commands';
import { VoiceCommand } from './src/voice/VoiceCommand';
import { Backdrop, EmptyState, ScreenHeader } from './src/ui/kit';
import { FloatingNav, useRailInset, type Tab } from './src/ui/Nav';
import { PageTransition } from './src/ui/motion';
import { useApp } from './src/useApp';
import { pickFile } from './src/web';

type Screen = 'tabs' | 'voices' | 'sync' | 'pending' | 'language' | 'assistant' | 'briefing' | 'calendar' | 'camera' | 'screenshot' | 'audio' | 'text' | 'travel' | 'conversation' | 'meeting' | 'media' | 'doc' | 'settings' | 'fullscreen' | 'transcript' | 'usage' | 'devicetest' | 'diagnostics' | 'offline';

export default function App() {
  const [ui, setUi] = useState<'km' | 'en'>('km');
  return <ErrorBoundary ui={ui}><Main onUi={setUi} /></ErrorBoundary>;
}

function Main({ onUi }: { onUi: (u: 'km' | 'en') => void }) {
  const [fontsLoaded] = useFonts({ KantumruyPro_400Regular, KantumruyPro_500Medium, KantumruyPro_600SemiBold, KantumruyPro_700Bold });
  const app = useApp();
  const [screen, setScreen] = useState<Screen>('tabs');
  const [back, setBack] = useState<Screen>('tabs');
  const [tab, setTab] = useState<Tab>('home');
  const [profilePage, setProfilePage] = useState<ProfilePage>('root');
  const [pending, setPending] = useState<Section | null>(null);
  const [locked, setLocked] = useState(true);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [shared, setShared] = useState<{ file?: Blob & { name?: string }; text?: string } | null>(null);
  const [quickLangs, setQuickLangs] = useState<{ src: string; tgt: string } | null>(null);
  const hiddenAt = useRef<number | null>(null);
  const systemDark = useColorScheme() === 'dark';
  const railInset = useRailInset();
  const [docId, setDocId] = useState<string | null>(null);
  const [autoMinutes, setAutoMinutes] = useState(false);
  const [unfinished, setUnfinished] = useState<{ id: string; title: string } | null>(null);
  const [source, setSource] = useState<'mic' | 'file' | 'tab' | 'system'>('mic');
  const [fileName, setFileName] = useState('');
  const [mediaVariant, setMediaVariant] = useState<'interpreter' | 'media'>('media');
  const [ceiling, setCeiling] = useState<SpendMode | null>(PREVIEW ? 'free' : null);
  const st = app.settings;
  const stRef = useRef(st); stRef.current = st;
  const speaker = useMemo(() => createSpeaker({ api: app.api, base: () => stRef.current.serverUrl, ctx: () => ({ spend: stRef.current.spend, confidential: false }), simulated: PREVIEW }), [app.api]);
  // the operating system's reduce-motion preference counts as much as the app's own setting
  const [osReduceMotion, setOsReduceMotion] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setOsReduceMotion).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setOsReduceMotion);
    return () => sub.remove();
  }, []);
  const effects = st.effects === 'lite' || (Platform.OS === 'web' && weakDevice(typeof navigator === 'undefined' ? undefined : navigator as { hardwareConcurrency?: number; deviceMemory?: number })) ? 'lite' : 'full';
  const theme = useMemo(() => themeFor(st.appearance, systemDark, { blur: !st.solidSurfaces, reduceMotion: st.reduceMotion || osReduceMotion, textScale: st.largeText ? 1.2 : 1, effects }), [st.appearance, systemDark, st.solidSurfaces, st.reduceMotion, osReduceMotion, st.largeText, effects]);
  useEffect(() => { setHaptics(st.haptics); }, [st.haptics]);
  useEffect(() => { onUi(st.ui); }, [st.ui, onUi]);
  // app lock: lock again after the chosen time in the background
  useEffect(() => {
    if (!app.loaded) return;
    if (!st.appLock) { setLocked(false); return; }
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') { if (shouldLock(st.appLock, hiddenAt.current, Date.now(), st.lockAfterMin)) setLocked(true); hiddenAt.current = null; }
      else if (hiddenAt.current === null) hiddenAt.current = Date.now();
    });
    return () => sub.remove();
  }, [app.loaded, st.appLock, st.lockAfterMin]);
  // Android app: give the native side the device token and settings (never a provider key), and
  // keep a running meeting alive with the screen off; Stop in the notification ends the meeting
  useEffect(() => {
    if (!native.available || !app.loaded) return;
    void getToken().then((tk) => { if (tk) native.setSession(tk, st.serverUrl || location.origin + new URL('.', location.href).pathname, { ...sessionSettings(st), uiLang: st.ui, pauseOnUnplug: st.pauseOnUnplug }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.loaded, st]);
  useEffect(() => {
    if (!native.available) return;
    if (app.recording?.kind === 'meeting') { native.startMeetingService(app.recording.title || i18n.t.hubMeeting); return () => native.stopMeetingService(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.recording?.id]);
  const stopRef = useRef<() => void>(() => undefined);
  useEffect(() => native.on((e) => { if (e.event === 'meeting' && !e.data.running && e.data.reason === 'notification_stop') stopRef.current(); }), []);
  // Android: files and text shared into the app (Share → Khmer Live) open the matching translator
  useEffect(() => {
    if (!native.available || !app.loaded) return;
    const take = async (item: SharedItem) => {
      try {
        const bytes = await native.readShare(item);
        if (item.type === 'text') { setShared({ text: new TextDecoder().decode(bytes) }); setQuickLangs(null); setScreen('text'); }
        else { const f = Object.assign(new Blob([bytes as BlobPart], { type: item.mime }), { name: item.name }); setShared({ file: f }); setScreen(item.type === 'image' ? 'screenshot' : 'audio'); }
      } finally { native.releaseShare(item.id); }
    };
    const first = native.pendingShares()[0];
    if (first) void take(first);
    return native.on((e) => { if (e.event === 'shared') void take(e.data); });
  }, [app.loaded]);
  // encrypted sync between the owner's devices: runs every minute only once a passphrase was set up
  const sync = useMemo(() => (app.library && !PREVIEW && Platform.OS === 'web'
    ? new SyncClient({ api: app.api, library: app.library, store: indexedDbSyncStore(), saveToken: (tk) => setToken(tk), deviceLabel })
    : null), [app.library, app.api]);
  useEffect(() => {
    if (!sync) return;
    void sync.init().then(() => sync.start());
    let last: number | null = null;
    const off = sync.onStatus((x) => { if (x.lastSyncAt !== last) { last = x.lastSyncAt; app.bumpLibrary(); } });
    return () => { off(); sync.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync]);
  // real PDF files: the shaper (vendor/harfbuzz.wasm) and the app's own Khmer fonts, loaded on first use
  useEffect(() => { if (Platform.OS === 'web') setPdfResourceLoader(() => loadPdfResources(new URL('.', location.href).pathname.replace(/\/$/, ''))); }, []);
  // calendar reminders: archived in 3.1 (FEATURES.calendar) — nothing runs in the background
  useEffect(() => { if (!app.library || !FEATURES.calendar) return; return startReminders(app.library, 'Khmer Live'); }, [app.library]);
  // recycle bin: delete for good after the chosen number of days
  useEffect(() => { if (app.library && st.binDays > 0) void app.library.purgeBin(st.binDays).then((n) => { if (n) app.bumpLibrary(); }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.library, st.binDays]);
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

  // 3.5: Gemini Live may only be used from the Live media section on a public source (never the interpreter's microphone)
  const mediaLive = screen === 'media' && mediaVariant === 'media' && (PREVIEW || source !== 'mic');
  useEffect(() => { app.setMediaLive(mediaLive); }, [app, mediaLive]);
  const miniState = (): MiniState => {
    const lastLine = [...app.client.snapshot.lines].reverse().find((l) => l.text);
    return {
    text: lastLine?.text ?? '', source: lastLine?.src ?? '', running: app.client.snapshot.phase !== 'off', paused: app.client.snapshot.phase === 'paused', dark: theme.dark,
    state: app.client.snapshot.phase === 'paused' ? i18n.t.paused : i18n.t.translating, labels: { pause: i18n.t.pause, resume: i18n.t.resume, stop: i18n.t.stop, smaller: i18n.t.pip_smaller, larger: i18n.t.pip_larger, original: i18n.t.pip_original },
    };
  };
  const openMini = () => { void openMiniPlayer({ pause: () => app.client.pause(), resume: () => app.client.resume(), stop: () => { if (app.client.snapshot.phase !== 'off') app.toggle(); } }, miniState()); };
  useEffect(() => { if (Platform.OS === 'web') { if (app.snap.phase === 'off') closeMiniPlayer(); else updateMiniPlayer(miniState()); } });
  if (!fontsLoaded || !app.loaded) return <View style={{ flex: 1, backgroundColor: theme.bg }} />;

  const home = () => { setScreen('tabs'); };
  const leave = () => { if (active && !app.recording) app.toggle(); home(); };
  const openDoc = (id: string) => { setDocId(id); setAutoMinutes(false); setBack(screen); setScreen('doc'); };
  // Start on the home screen = listen and translate any foreign speech into Khmer, right here
  const quickStart = () => {
    if (app.client.snapshot.phase === 'off' && (app.settings.mode !== 'tv' || source !== 'mic')) { app.update({ mode: 'tv' }); setSource('mic'); app.client.setSource({ kind: 'mic' }); }
    app.toggle();
  };
  const openSection = (s: Section) => {
    if (s === 'conversation') { app.update({ mode: 'conversation', direction: 'auto' }); setScreen('conversation'); }
    else if (s === 'meeting') { app.update({ mode: 'meeting' }); setScreen('meeting'); }
    else if (s === 'interpreter') { app.update({ mode: 'tv' }); setSource('mic'); app.client.setSource({ kind: 'mic' }); setMediaVariant('interpreter'); setScreen('media'); }
    else if (s === 'media') {
      app.update({ mode: 'tv' }); setMediaVariant('media'); setScreen('media');
      // 3.5, desktop Chrome / Edge: Live media starts on the whole computer's sound (the browser asks, every time)
      if (Platform.OS === 'web' && !PREVIEW && !native.available && canShareTab() && app.client.snapshot.phase === 'off' && source === 'mic') { setSource('system'); app.client.setSource({ kind: 'system' }); }
    }
    else if (s === 'offline') go('offline');
    else if (s === 'library') { setTab('library'); setScreen('tabs'); }
    else if (s === 'history') { setTab('activity'); setScreen('tabs'); }
    else if (s === 'settings') { setProfilePage('root'); setTab('profile'); setScreen('tabs'); }
    else if (s === 'language' || (s === 'assistant' && !FEATURES.meetingAssistant)) { speaker.stop(); setScreen('language'); }
    else if ((s === 'assistant') || (s === 'briefing' && FEATURES.briefings) || (s === 'calendar' && FEATURES.calendar)) { speaker.stop(); setScreen(s); }
    else if (s === 'briefing' || s === 'calendar') home();
    else if (s === 'camera' || s === 'screenshot' || s === 'audio' || s === 'text' || s === 'travel') { speaker.stop(); setShared(null); setQuickLangs(null); setScreen(s); }
    else { setPending(s); setScreen('pending'); }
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
    if (d && app.library) { setDocId(d.id); setAutoMinutes(app.settings.meetingKind === 'minutes'); setBack('tabs'); setTab('library'); setScreen('doc'); }
    else home();
  };
  stopRef.current = () => { if (app.recording?.kind === 'meeting') stopMeeting(); };
  const finishUnfinished = () => {
    if (!unfinished || !app.library) return;
    void app.library.get(unfinished.id).then(async (d) => {
      if (!d) return;
      await app.library!.put({ ...d, endedAt: d.lines.at(-1)?.at ?? d.startedAt });
      app.bumpLibrary();
      setDocId(d.id); setAutoMinutes(false); setBack('tabs'); setTab('library'); setScreen('doc');
    });
  };
  const chooseSource = (s: 'mic' | 'file' | 'tab' | 'system') => {
    if (s === 'file') {
      void pickFile('audio/*,video/*').then((f) => { if (!f) return; setSource('file'); setFileName(f.name); app.client.setSource({ kind: 'file', file: f }); });
      return;
    }
    setSource(s); setFileName('');
    app.client.setSource({ kind: s });
  };

  const lastDone = [...app.snap.lines].reverse().find((l) => l.done && l.text);
  const bookmarkLast = () => { if (lastDone) app.client.toggleBookmark(lastDone.id); };
  const saveMoments = async (lines: typeof app.snap.lines) => {
    if (!app.library) return;
    const doc = newDoc('moments', `${i18n.t.bm_title} ${new Date().toLocaleDateString()}`, app.settings.mode === 'meeting' && app.settings.confidential);
    await app.library.put({ ...doc, endedAt: Date.now(), lines: lines.map((l) => ({ at: l.at, speaker: '', src: l.src, srcLang: l.srcLang, text: l.text, tgtLang: l.tgtLang, bookmarked: true })) });
    app.bumpLibrary();
  };
  const runCommand = (c: Command) => {
    const on = app.client.snapshot.phase !== 'off';
    if (c === 'start') { if (!on) quickStart(); }
    else if (c === 'stop') { if (on) app.toggle(); }
    else if (c === 'pause') app.client.pause();
    else if (c === 'resume') app.client.resume();
    else if (c === 'slower') app.update({ rate: Math.max(0.7, Math.round((app.settings.rate - 0.1) * 10) / 10) });
    else if (c === 'faster') app.update({ rate: Math.min(1.5, Math.round((app.settings.rate + 0.1) * 10) / 10) });
    else if (c === 'replay') app.client.replay();
    else if (c === 'go_home') { setTab('home'); home(); }
    else if (c === 'open_documents') openSection('library');
    else openSection(c.slice(5) as Section);
  };
  const exportBriefing = async (b: Briefing) => {
    if (!app.library) return;
    const all = await app.library.list();
    const doc = { ...newDoc('report', b.title, briefingConfidential(b, all)), endedAt: Date.now(), body: briefingText(b, st.ui) };
    await app.library.put(doc);
    app.bumpLibrary(); openDoc(doc.id);
  };
  const intel: IntelProps = {
    api: app.api, spend: st.spend, glossary: st.glossary, library: app.library,
    speak: (x, l) => speaker.speak(x, l, { rate: st.rate }), stopSpeaking: () => speaker.stop(),
    listen: PREVIEW ? undefined : async () => {
      const wav = await listenOnce({ maxMs: 15_000, silenceMs: 1200 });
      if (!wav) return '';
      return (await transcribeWav(app.api, { spend: st.spend, confidential: false }, wav, '', 'auto')).text;
    },
    openDoc: (id) => openDoc(id), onExport: (b) => void exportBriefing(b), onBack: () => { speaker.stop(); home(); },
  };
  const navLabels = { home: i18n.t.nav_home, activity: i18n.t.nav_activity, library: i18n.t.nav_library, profile: i18n.t.nav_profile };
  const onTab = (x: Tab) => { if (x === tab && x === 'profile') setProfilePage('root'); setTab(x); setScreen('tabs'); };
  const showNav = screen === 'tabs' && !(locked && st.appLock) && st.onboarded;

  let body: React.ReactNode;
  if (st.appLock && locked) body = <LockScreen credential={st.lockCredential} onUnlocked={() => setLocked(false)} />;
  else if (!st.onboarded) body = <Onboarding settings={st} update={app.update} speaker={speaker} onDone={(start) => { app.update({ onboarded: true }); if (start) quickStart(); }} />;
  else if (screen === 'tabs') {
    body = tab === 'home' ? (
      <Hub open={openSection} snap={app.snap} client={app.client} onToggle={quickStart} onLevel={app.onLevel} unfinished={unfinished?.title ?? null}
        onContinue={() => unfinished && startMeeting('', '', [], unfinished.id)} onFinish={finishUnfinished} onVoiceCommand={() => setVoiceOpen(true)} onUi={(ui) => app.update({ ui })}
        onQuickText={(text, src, tgt) => { speaker.stop(); setShared({ text }); setQuickLangs({ src, tgt }); setScreen('text'); }} />
    ) : tab === 'activity' ? (
      <Activity library={app.library} version={app.libVersion} snap={app.snap} onOpen={openDoc} onOpenLive={() => setScreen(app.settings.mode === 'meeting' ? 'meeting' : app.settings.mode === 'conversation' ? 'conversation' : 'media')} onUsage={() => go('usage')} />
    ) : tab === 'library' ? (
      <LibraryScreen library={app.library} version={app.libVersion} onBack={() => setTab("home")} onOpen={openDoc} onChanged={app.bumpLibrary} />
    ) : (
      <Profile settings={st} update={app.update} library={app.library} onLibraryChanged={app.bumpLibrary} page={profilePage} setPage={setProfilePage}
        openGeneral={() => go('settings')} openSync={app.library && !PREVIEW ? () => go('sync') : undefined} openUsage={() => go('usage')} openDeviceTest={() => go('devicetest')} openDiagnostics={() => go('diagnostics')} openOffline={() => go('offline')} />
    );
  } else body = (
    <>
      {screen === 'pending' && (
        <View style={{ flex: 1 }}>
          <ScreenHeader title={pending ? (i18n.t as unknown as Record<string, string>)[`f_${pending}`] ?? '' : ''} onBack={home} />
          <EmptyState testID="pending" icon="construct-outline" text={i18n.t.a_none} />
        </View>
      )}
      {(screen === 'camera' || screen === 'screenshot' || screen === 'audio' || screen === 'text') && (() => {
        const tp = { api: app.api, spend: st.spend, glossary: st.glossary, library: app.library, speak: (x: string, l: string) => speaker.speak(x, l, { rate: st.rate }), stopSpeaking: () => speaker.stop(), onBack: () => { speaker.stop(); home(); }, register: st.register, initialFile: shared?.file, initialText: shared?.text, initialSrc: quickLangs?.src, initialTgt: quickLangs?.tgt, historyEnabled: st.historyEnabled, simulated: PREVIEW, onOffline: () => go('offline') };
        return screen === 'camera' ? <CameraTranslate {...tp} /> : screen === 'screenshot' ? <ImageTranslate {...tp} /> : screen === 'audio' ? <AudioTranslate {...tp} /> : <TextTranslate {...tp} />;
      })()}
      {screen === 'sync' && app.library && <SyncSettings api={app.api} library={app.library} client={sync ?? undefined} saveToken={(tk) => setToken(tk)} onBack={() => setScreen('tabs')} />}
      {screen === 'language' && (
        <LanguageAssistant api={app.api} spend={st.spend} glossary={st.glossary} simulated={PREVIEW} speak={(x, l) => speaker.speak(x, l, { rate: st.rate })}
          stopSpeaking={() => speaker.stop()} onBack={() => { speaker.stop(); home(); }} lastTranslated={lastDone ? { src: lastDone.src, text: lastDone.text } : null} />
      )}
      {/* archived in 3.1 — only reachable when re-enabled in src/features.ts */}
      {screen === 'assistant' && FEATURES.meetingAssistant && <Assistant {...intel} />}
      {screen === 'briefing' && FEATURES.briefings && <BriefingScreen {...intel} />}
      {screen === 'calendar' && FEATURES.calendar && <Calendar {...intel} />}
      {screen === 'travel' && (
        <Travel api={app.api} library={app.library} spend={st.spend} glossary={st.glossary} speaker={speaker} simulated={PREVIEW}
          partnerLang={st.partnerLang} setPartnerLang={(l) => app.update({ partnerLang: l })} onBack={() => { speaker.stop(); home(); }} />
      )}
      {screen === 'conversation' && (
        <Conversation snap={app.snap} settings={app.settings} update={app.update} onToggle={app.toggle} onPause={() => app.client.pause()} onResume={() => app.client.resume()}
          onLevel={app.onLevel} onBack={leave} dismissProblem={() => app.client.clearProblem()} openUsage={() => go('usage')}
          replayLine={(id) => { app.client.replayLine(id); }} canReplayLine={(id) => app.client.recentAudio().some((a) => a.id === id)} client={app.client} />
      )}
      {screen === 'meeting' && (
        <Meeting snap={app.snap} settings={app.settings} update={app.update} doc={app.recording?.kind === 'meeting' ? app.recording : null}
          onStart={(m) => startMeeting(m.title, m.location, m.participants)} onStop={stopMeeting} onPause={() => app.client.pause()} onResume={() => app.client.resume()}
          onLevel={app.onLevel} onBack={home} onNotes={(notes) => app.patchRecording({ notes })} dismissProblem={() => app.client.clearProblem()} openUsage={() => go('usage')} />
      )}
      {/* Android app: Live Media = the device's internal sound through the native capture; the web engine (microphone) is never used for it */}
      {screen === 'media' && mediaVariant === 'media' && native.available && (
        <NativeMedia boost={st.voiceBoost} onBoost={(voiceBoost) => app.update({ voiceBoost })} match={st.voiceMatch} onMatch={(voiceMatch) => app.update({ voiceMatch })} options={{ ...sessionSettings(st), uiLang: st.ui, pauseOnUnplug: st.pauseOnUnplug }} showSource={st.showSource} onSaveLines={saveMoments} onBack={leave} stopWeb={() => { if (app.client.snapshot.phase !== 'off') app.toggle(); }} />
      )}
      {screen === 'media' && !(mediaVariant === 'media' && native.available) && (
        <Home snap={app.snap} settings={app.settings} update={app.update} onToggle={app.toggle} onPause={() => app.client.pause()} onResume={() => app.client.resume()}
          onReplay={() => app.client.replay()} onSkip={() => app.client.skipAhead()} onBookmark={bookmarkLast} lastBookmarked={!!lastDone?.bookmarked} onLevel={app.onLevel} open={go} dismissProblem={() => app.client.clearProblem()}
          setOutputHint={Platform.OS === 'web' ? app.setOutputHint : undefined} onBack={leave}
          source={source} onSource={Platform.OS === 'web' && !PREVIEW ? chooseSource : undefined} canTab={canShareTab()} fileName={fileName}
          engine={st.liveEngine} onEngine={Platform.OS === 'web' ? (liveEngine) => app.update({ liveEngine }) : undefined}
          capture={app.client.captureInfo()} onMini={canMiniPlayer() && mediaVariant === 'media' ? openMini : undefined}
          variant={mediaVariant} client={app.client}
          />
      )}
      {screen === 'doc' && docId && app.library && (
        <DocView library={app.library} id={docId} api={app.api} spend={app.settings.spend} glossary={app.settings.glossary} header={app.settings.docHeader} fontUrl={fontUrl}
          autoMinutes={autoMinutes} onBack={() => setScreen(back === 'doc' ? 'tabs' : back)} onChanged={app.bumpLibrary} speaker={speaker} />
      )}
      {screen === 'settings' && (
        <Settings settings={app.settings} update={app.update} snap={app.snap} onClose={home} onOpenHistory={() => { setTab('library'); home(); }} onOpenUsage={() => go('usage')} onOpenDeviceTest={() => go('devicetest')} setInput={(id) => void app.client.setInput(id)} ceiling={ceiling}
          onPreviewVoice={() => { speaker.stop(); void speaker.speak(i18n.t.ob2_voiceSample, 'km', { gender: st.voice, rate: st.rate }).catch(() => undefined); }}
          onOpenCompare={() => { speaker.stop(); go('voices'); }} />
      )}
      {screen === 'voices' && (
        <CompareVoices api={app.api} settings={app.settings} update={app.update} simulated={PREVIEW} loadSdk={() => loadSpeechSdk(st.serverUrl)} onBack={() => setScreen('settings')} />
      )}
      {screen === 'usage' && <Usage api={app.api} mode={app.settings.spend} stats={app.client.stats()} onClose={() => setScreen(back === 'usage' ? 'tabs' : back)} />}
      {screen === 'devicetest' && <DeviceTest onClose={home} />}
      {screen === 'offline' && <OfflineLanguages library={app.library} historyEnabled={st.historyEnabled} onBack={() => setScreen(back === 'text' ? 'text' : 'tabs')} />}
      {screen === 'diagnostics' && (
        <Diagnostics api={app.api} spend={st.spend} glossary={st.glossary} speaker={speaker} simulated={PREVIEW} problem={app.snap.problem} lastMicFailure={app.client.lastMicFailure} volume={st.volume}
          route={app.snap.route ? `${app.snap.route.output}${app.snap.route.outputName ? ` (${app.snap.route.outputName})` : ''}` : ''} onBack={home}
          live={{ stats: app.client.stats(), lagMs: app.snap.lagMs, input: app.snap.route ? (app.snap.route.inputs.find((d) => d.id === app.snap.route!.inputId)?.name || (app.snap.route.inputs.length ? app.snap.route.inputs[0]!.name : '—')) : '—',
            capture: native.available && native.mediaStatus()?.running ? i18n.t.dg_captureMedia : i18n.t.dg_captureMic }} />
      )}
      {screen === 'fullscreen' && <Fullscreen snap={app.snap} settings={app.settings} onClose={() => setScreen(back === 'fullscreen' ? 'media' : back)} onToggle={app.toggle} />}
      {screen === 'transcript' && <Transcript lines={app.snap.lines} showSource={app.settings.showSource} client={app.client} onSaveMoments={saveMoments} onClose={() => setScreen(back === 'transcript' ? 'media' : back)} />}
    </>
  );

  return (
    <SafeAreaProvider>
      <ThemeContext.Provider value={theme}>
        <I18nContext.Provider value={i18n}>
          <StatusBar style={theme.dark ? 'light' : 'dark'} />
          <Backdrop>
            <SafeAreaView style={{ flex: 1 }}>
              <View style={{ flex: 1, overflow: 'hidden', paddingLeft: showNav ? railInset : 0 }}>
                <PageTransition k={screen === 'tabs' ? `tab-${tab}` : screen}>{body}</PageTransition>
              </View>
            </SafeAreaView>
            {showNav && <FloatingNav tab={tab} onTab={onTab} labels={navLabels} />}
            <VoiceCommand visible={voiceOpen} onClose={() => setVoiceOpen(false)} onCommand={runCommand} api={app.api} spend={st.spend} confidential={st.mode === 'meeting' && st.confidential} simulated={PREVIEW} />
          </Backdrop>
        </I18nContext.Provider>
      </ThemeContext.Provider>
    </SafeAreaProvider>
  );
}
