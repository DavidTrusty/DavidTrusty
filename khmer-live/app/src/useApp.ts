import { isVoiceMatch } from './core/speaker';
import { dub } from './engine/dubDiag';
import { isBoost, voiceOut } from './audio/loudness';
import { native } from './native/bridge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Library, memoryVault, newDoc } from './docs/library';
import type { SavedDoc } from './docs/model';
import type { Line } from './engine/TranslatorClient';
import { createAudioIO } from './audio/AudioIO';
import { TranslatorClient, type Snapshot } from './engine/TranslatorClient';
import { wsLink } from './engine/link';
import { localLink, previewLink } from './engine/localLink';
import { engineLink } from './engine/engineLink';
import { geminiLink } from './engine/geminiLink';
import type { LinkFactory } from './engine/link';
import { Api } from './engine/phpProviders';
import { isConfidential } from './core/protocol';
import { loadSpeechSdk } from './engine/sdkLoader';
import { strings } from './i18n';
import { keepScreenOn } from './wakeLock';
import { BACKEND, PREVIEW, DEFAULT_APP_SETTINGS, autoLogin, clearToken, getToken, setToken, loadSettings, saveSettings, sessionSettings, voiceManagerOptions, type AppSettings } from './store';

/** Wires settings, the audio device and the streaming client together for the screens. */
export function useApp() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const ref = useRef(settings);
  ref.current = settings;

  /** 3.5: true only while the Live media section is open on a public source (never the interpreter, a meeting or a conversation) */
  const mediaLive = useRef(false);
  const client = useMemo(
    () => {
      const standard: LinkFactory = PREVIEW ? previewLink()
        : BACKEND === 'php'
        ? localLink({
          base: () => ref.current.serverUrl, getToken, loadSdk: () => loadSpeechSdk(ref.current.serverUrl), pace: () => ref.current.pace, onRenewToken: setToken,
          voicePrefs: () => ({ order: ref.current.voiceOrder, geminiMale: ref.current.geminiMale, geminiFemale: ref.current.geminiFemale }),
        })
        : wsLink(() => ref.current.serverUrl);
      return new TranslatorClient({
        audio: createAudioIO({ synthetic: PREVIEW }),
        // Gemini Live exists only with the PHP backend; elsewhere (the preview) it reports "not available" and Standard continues
        link: engineLink({
          standard,
          gemini: (onStop) => BACKEND === 'php' && !PREVIEW
            ? geminiLink({ base: () => ref.current.serverUrl, getToken, onStop, match: () => ref.current.voiceMatch })
            : (h) => { const l = standard(h); setTimeout(() => onStop('unavailable', 0, 'preview'), 0); return l; },
          want: () => (mediaLive.current && ref.current.liveEngine === 'gemini' ? 'gemini' : 'standard'),
        }),
        getToken,
        clearToken,
        texts: { title: 'Khmer Live', text: strings.km.notifText },
        nativeMic: () => native.permissions()?.microphone ?? null,
      });
    },
    [],
  );
  const [snap, setSnap] = useState<Snapshot>(client.snapshot);

  useEffect(() => client.subscribe(setSnap), [client]);
  // 3.3.2: Android tells the page when a permission changed (dialog answered, back from Settings, window focus)
  useEffect(() => native.on((e) => { if (e.event === 'permissions') client.retryAfterPermission(e.data.microphone); }), [client]);
  // 3.5.1: back from the Android voice-settings screen: take over a boost chosen there
  useEffect(() => native.on((e) => {
    if (e.event !== 'resume') return;
    const nb = native.mediaDiagnostics()?.boost;
    if (isBoost(nb) && nb !== ref.current.voiceBoost) { const next = { ...ref.current, voiceBoost: nb }; ref.current = next; voiceOut.boost = nb; setSettings(next); void saveSettings(next); }
    const nm = native.mediaDiagnostics()?.voiceMatch;
    if (isVoiceMatch(nm) && nm !== ref.current.voiceMatch) { const next = { ...ref.current, voiceMatch: nm, voice: nm === 'male' || nm === 'female' ? nm : ref.current.voice }; ref.current = next; dub.mode = nm; setSettings(next); void saveSettings(next); }
  }), []);
  useEffect(() => {
    void loadSettings().then(async (loadedSettings) => {
      let s = loadedSettings;
      // 3.5.1: in the Android app the Live Media service holds the same boost (it may have been chosen there in 3.4
      // or on its own settings screen): its value is adopted, so there is one setting, not two.
      const nb = native.available ? native.mediaDiagnostics()?.boost : undefined;
      if (isBoost(nb) && nb !== s.voiceBoost) { s = { ...s, voiceBoost: nb }; void saveSettings(s); }
      // 3.6: the Android service keeps the same voice-matching choice (it can be changed on its own screen)
      const nm = native.available ? native.mediaDiagnostics()?.voiceMatch : undefined;
      if (isVoiceMatch(nm) && nm !== s.voiceMatch) { s = { ...s, voiceMatch: nm, voice: nm === 'male' || nm === 'female' ? nm : s.voice }; void saveSettings(s); }
      // 3.7: the Android Live Media service translates with the same style and personal dictionary (the service
      // sends only the terms used in each sentence; the list stays on the phone)
      if (native.available) native.setMediaOptions({ register: s.register, glossary: s.glossary });
      // 4.2: the Android voice manager (bridge 9) follows the same order and presets; older apps have none
      if (native.available && native.bridgeVersion() >= 9) native.setMediaOptions(voiceManagerOptions(s));
      dub.mode = s.voiceMatch;
      voiceOut.boost = s.voiceBoost; voiceOut.volume = Math.max(0, Math.min(1.5, s.volume));
      setSettings(s);
      await autoLogin(s.serverUrl);
      setLoaded(true);
    });
    return () => { void client.stop(); };
  }, [client]);

  // ---- saved documents ---------------------------------------------------------------------------
  const [library, setLibrary] = useState<Library | null>(null);
  const [libVersion, setLibVersion] = useState(0);
  const [recording, setRecording] = useState<SavedDoc | null>(null);
  const recRef = useRef<SavedDoc | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const libRef = useRef<Library | null>(null);
  useEffect(() => {
    Library.open()
      // the interface preview may run where the browser gives no storage: keep its documents in memory
      .catch((e) => (PREVIEW ? Library.open(memoryVault()) : Promise.reject(e)))
      .then((l) => { libRef.current = l; setLibrary(l); })
      .catch(() => setLibrary(null));
  }, []);

  const persist = useCallback((now = false) => {
    const write = () => { const d = recRef.current; if (d && libRef.current) void libRef.current.put(d).then(() => setLibVersion((v) => v + 1)); };
    clearTimeout(saveTimer.current);
    if (now) write(); else saveTimer.current = setTimeout(write, 800); // every new sentence reaches storage within a second
  }, []);

  /** Start writing what is heard into a saved document (a meeting always; other modes only if history is on). */
  const beginRecording = useCallback((doc: SavedDoc) => { recRef.current = doc; setRecording(doc); persist(true); }, [persist]);
  const endRecording = useCallback((): SavedDoc | null => {
    const d = recRef.current;
    if (!d) return null;
    const done = { ...d, endedAt: Date.now() };
    recRef.current = done; persist(true);
    recRef.current = null; setRecording(null);
    return done;
  }, [persist]);
  const patchRecording = useCallback((patch: Partial<SavedDoc>) => {
    if (!recRef.current) return;
    recRef.current = { ...recRef.current, ...patch }; setRecording(recRef.current); persist();
  }, [persist]);

  useEffect(() => {
    client.onLineDone((l: Line) => {
      const d = recRef.current;
      if (!d) return;
      const line = { at: l.at, speaker: '', src: l.src, srcLang: l.srcLang, text: l.text, tgtLang: l.tgtLang };
      recRef.current = { ...d, lines: [...d.lines, line] };
      setRecording(recRef.current);
      persist();
    });
  }, [client, persist]);

  const api = useMemo(() => new Api(() => ref.current.serverUrl, getToken), []);

  // keep the screen on while translating
  const active = snap.phase !== 'off';
  useEffect(() => {
    if (active && settings.keepAwake) return keepScreenOn();
  }, [active, settings.keepAwake]);

  const update = useCallback(
    (patch: Partial<AppSettings>) => {
      const next = { ...ref.current, ...patch };
      // 3.6: "Male" / "Female" of voice matching and the saved voice are one choice, whichever control was used
      if (patch.voiceMatch === 'male' || patch.voiceMatch === 'female') next.voice = patch.voiceMatch;
      else if (patch.voice !== undefined && patch.voiceMatch === undefined && (next.voiceMatch === 'male' || next.voiceMatch === 'female')) next.voiceMatch = patch.voice;
      dub.mode = next.voiceMatch;
      if ((patch.voiceMatch !== undefined || patch.voice !== undefined) && native.available) native.setMediaOptions({ voiceMatch: next.voiceMatch, voice: next.voice });
      ref.current = next;
      setSettings(next);
      void saveSettings(next);
      client.updateSettings(sessionSettings(next));
      if (patch.volume !== undefined) { client.setVolume(next.volume); voiceOut.volume = Math.max(0, Math.min(1.5, next.volume)); }
      // 3.5.1: one boost for every mode; the Android Live Media service keeps its own copy of the same choice
      if (patch.voiceBoost !== undefined) { voiceOut.boost = next.voiceBoost; if (native.available) native.setMediaOptions({ voiceBoost: next.voiceBoost }); }
      if (patch.pauseOnUnplug !== undefined) client.setPauseOnUnplug(next.pauseOnUnplug);
      if ((patch.voiceOrder !== undefined || patch.geminiMale !== undefined || patch.geminiFemale !== undefined) && native.available && native.bridgeVersion() >= 9) native.setMediaOptions(voiceManagerOptions(next));
      if ((patch.register !== undefined || patch.glossary !== undefined) && native.available) native.setMediaOptions({ register: next.register, glossary: next.glossary });
    },
    [client],
  );

  const toggle = useCallback(() => {
    if (client.snapshot.phase === 'off') {
      // conversations and media are kept only if the user switched history on; never when confidential
      const st = ref.current;
      if (st.historyEnabled && !recRef.current && st.mode !== 'meeting') {
        const d = new Date();
        const p2 = (n: number) => String(n).padStart(2, '0');
        const name = st.mode === 'conversation' ? strings[st.ui].hubConversation : strings[st.ui].hubMedia;
        beginRecording(newDoc(st.mode === 'conversation' ? 'conversation' : 'media', `${name} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`, false));
      }
      client.setVolume(ref.current.volume);
      client.setPauseOnUnplug(ref.current.pauseOnUnplug);
      if (ref.current.outputHint !== 'auto') client.setOutputHint(ref.current.outputHint);
      void client.start(sessionSettings(ref.current));
    } else {
      void client.stop();
      if (recRef.current && recRef.current.kind !== 'meeting') { const d = endRecording(); if (d && !d.lines.length) void libRef.current?.remove(d.id).then(() => setLibVersion((v) => v + 1)); }
    }
  }, [client, beginRecording, endRecording]);

  const setOutputHint = useCallback(
    (outputHint: 'bluetooth' | 'speaker') => { update({ outputHint }); client.setOutputHint(outputHint); },
    [client, update],
  );

  const onLevel = useCallback((fn: (l: number) => void) => client.onLevel(fn), [client]);

  const setMediaLive = useCallback((on: boolean) => { mediaLive.current = on; }, []);

  return { settings, update, snap, client, setMediaLive, toggle, onLevel, loaded, setOutputHint, api, library, libVersion, bumpLibrary: () => setLibVersion((v) => v + 1), recording, beginRecording, endRecording, patchRecording };
}
