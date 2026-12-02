import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAudioIO } from './audio/AudioIO';
import { TranslatorClient, type Snapshot } from './engine/TranslatorClient';
import { wsLink } from './engine/link';
import { localLink } from './engine/localLink';
import { loadSpeechSdk } from './engine/sdkLoader';
import { strings } from './i18n';
import { keepScreenOn } from './wakeLock';
import { BACKEND, DEFAULT_APP_SETTINGS, appendHistory, autoLogin, clearToken, getToken, loadSettings, saveSettings, sessionSettings, type AppSettings } from './store';

/** Wires settings, the audio device and the streaming client together for the screens. */
export function useApp() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const ref = useRef(settings);
  ref.current = settings;

  const client = useMemo(
    () =>
      new TranslatorClient({
        audio: createAudioIO(),
        link: BACKEND === 'php'
          ? localLink({ base: () => ref.current.serverUrl, getToken, loadSdk: () => loadSpeechSdk(ref.current.serverUrl) })
          : wsLink(() => ref.current.serverUrl),
        getToken,
        clearToken,
        texts: { title: 'Khmer Live', text: strings.km.notifText },
      }),
    [],
  );
  const [snap, setSnap] = useState<Snapshot>(client.snapshot);

  useEffect(() => client.subscribe(setSnap), [client]);
  useEffect(() => {
    void loadSettings().then(async (s) => {
      setSettings(s);
      await autoLogin(s.serverUrl);
      setLoaded(true);
    });
    return () => { void client.stop(); };
  }, [client]);

  // optional history: only finished sentences, only text, only when switched on
  useEffect(() => {
    client.onLineDone(settings.historyEnabled ? appendHistory : null);
  }, [client, settings.historyEnabled]);

  // keep the screen on while translating
  const active = snap.phase !== 'off';
  useEffect(() => {
    if (active && settings.keepAwake) return keepScreenOn();
  }, [active, settings.keepAwake]);

  const update = useCallback(
    (patch: Partial<AppSettings>) => {
      const next = { ...ref.current, ...patch };
      ref.current = next;
      setSettings(next);
      void saveSettings(next);
      client.updateSettings(sessionSettings(next));
      if (patch.volume !== undefined) client.setVolume(next.volume);
    },
    [client],
  );

  const toggle = useCallback(() => {
    if (client.snapshot.phase === 'off') {
      client.setVolume(ref.current.volume);
      if (ref.current.outputHint !== 'auto') client.setOutputHint(ref.current.outputHint);
      void client.start(sessionSettings(ref.current));
    } else void client.stop();
  }, [client]);

  const setOutputHint = useCallback(
    (outputHint: 'bluetooth' | 'speaker') => { update({ outputHint }); client.setOutputHint(outputHint); },
    [client, update],
  );

  const onLevel = useCallback((fn: (l: number) => void) => client.onLevel(fn), [client]);

  return { settings, update, snap, client, toggle, onLevel, loaded, setOutputHint };
}
