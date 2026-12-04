import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { langLabel, useT } from '../i18n';
import { native, type MediaStatus } from '../native/bridge';
import { BOOSTS, type Boost } from '../native/mediaDiag';
import { RADIUS, useTheme } from '../theme';
import { Banner, Button, Glass, ScreenHeader, Segmented, Txt } from '../ui/kit';
import { EnginePicker, type LiveEngine } from './EnginePicker';

/** The options handed to the Android capture service: Live Media is ALWAYS the device's own sound, never the microphone. */
export function nativeMediaOptions(base: object): object & { source: 'playback' } {
  return { ...base, source: 'playback' };
}

/**
 * Live Media inside the Android app (3.3.3). The one Start button starts the native capture of the
 * device's internal sound (MediaProjection + AudioPlaybackCapture). The web engine, which can only
 * listen through the microphone, is never used here, and there is no fallback to it.
 */
export function NativeMedia({ options, onBack, stopWeb }: {
  /** settings handed to the native service (voice, speed, language of the interface…) */
  options: object;
  onBack: () => void;
  /** a microphone session of the web engine still running is stopped before capture starts */
  stopWeb: () => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const [st, setSt] = useState<MediaStatus | null>(() => native.mediaStatus());
  useEffect(() => native.on((e) => {
    if (e.event === 'media') setSt(e.data);
    else if (e.event === 'resume') setSt(native.mediaStatus());
  }), []);

  // 3.4: which voice really speaks, and the boost of the Khmer voice (read from / written to the Android service)
  const [diag, setDiag] = useState(() => native.mediaDiagnostics());
  const [boost, setBoost] = useState<Boost>(() => (BOOSTS as readonly string[]).includes(native.mediaDiagnostics()?.boost ?? '') ? (native.mediaDiagnostics()!.boost as Boost) : 'normal');
  useEffect(() => { setDiag(native.mediaDiagnostics()); }, [st?.running, st?.lastKhmer, st?.error]);
  // 3.5: Standard (default) or Gemini Live; the Android service stores it and refuses to change it mid-session
  const [engine, setEngine] = useState<LiveEngine>(() => (native.mediaDiagnostics()?.engine === 'gemini' ? 'gemini' : 'standard'));
  const chooseEngine = (e: LiveEngine) => { setEngine(e); native.setMediaOptions({ engine: e }); };
  const chooseBoost = (b: Boost) => { setBoost(b); native.setMediaOptions({ voiceBoost: b }); };
  const running = !!st?.running;
  const paused = running && !!st?.paused;
  // a session of the native microphone source (older versions offered one) is not Live Media
  const wrongSource = running && st?.source === 'microphone';
  const start = () => { stopWeb(); if (wrongSource) native.stopMedia(); native.startMedia(nativeMediaOptions({ ...options, engine })); };
  const toggle = () => { if (running && !wrongSource) native.stopMedia(); else start(); };
  const state = !running ? t.nm_ready : paused ? t.paused : t.nm_listening;
  const lang = st?.lang && st.lang !== 'km' ? langLabel(st.lang, ui) : t.auto;

  return (
    <View testID="native-media-screen" style={{ flex: 1, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.f_media} onBack={onBack} testID="back" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 32, gap: 14 }}>
        <Glass radius={RADIUS.xl} style={{ padding: 18, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: running && !paused ? th.recording : th.textFaint }} />
            <Txt testID="state-label" size={17} weight="semibold" style={{ flex: 1 }}>{state}</Txt>
            <Txt testID="lang-detected" size={14} color={th.textDim}>{`${lang} → ${t.khmer}`}</Txt>
          </View>
          <View testID="capture-source" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="phone-portrait-outline" size={18} color={th.textDim} />
            <Txt size={14} color={th.textDim} style={{ flex: 1 }}>{t.nm_source}</Txt>
          </View>
          {running && !!st?.lastKhmer && <Txt testID="home-subtitle" size={24} weight="semibold" style={{ lineHeight: 38 }}>{st.lastKhmer}</Txt>}
          <Button testID="main-button" icon={running && !wrongSource ? 'stop' : 'play'} label={running && !wrongSource ? t.stop : t.start} onPress={toggle} />
          {running && !wrongSource && (
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 130 }}><Button testID="nm-pause" kind="ghost" icon={paused ? 'play' : 'pause'} label={paused ? t.resume : t.pause} onPress={() => (paused ? native.resumeMedia() : native.pauseMedia())} /></View>
              <View style={{ flex: 1, minWidth: 130 }}><Button testID="nm-skip" kind="ghost" icon="play-skip-forward" label={t.md_skip} onPress={() => native.skipMedia()} /></View>
              <View style={{ flex: 1, minWidth: 130 }}><Button testID="nm-replay" kind="ghost" icon="refresh" label={t.replay} onPress={() => native.replayMedia()} /></View>
            </View>
          )}
          {running && <Button testID="nm-open" kind="ghost" icon="options-outline" label={t.nm_open} onPress={() => native.startMedia(nativeMediaOptions(options))} />}
        </Glass>
        {native.canEngine() && (
          <Glass style={{ padding: 16, gap: 8 }}>
            <EnginePicker value={engine} onChange={chooseEngine} disabled={running}
              active={running && diag?.engineActive ? (diag.engineActive === 'gemini' ? `${t.eg_gemini} · ${diag.liveModel ?? ''}` : t.eg_standard) : null} />
            {running && !!diag?.engineFallback && <Txt testID="nm-engine-fallback" size={13} weight="semibold" color={th.warn}>{diag.engineFallback.startsWith('quota') || diag.engineFallback.includes('daily_cap') || diag.engineFallback.includes('cooling') ? t.n_engine_quota : t.n_engine_unavailable}</Txt>}
          </Glass>
        )}
        {native.canMediaOptions() && (
          <Glass style={{ padding: 16, gap: 10 }}>
            {running && !!diag && (
              <View style={{ gap: 2 }}>
                <Txt size={13} color={th.textDim}>{t.nm_voice}</Txt>
                <Txt testID="nm-voice" size={15} weight="semibold" color={diag.voiceEngine === 'azure' || diag.voiceEngine === 'gemini' ? th.text : th.danger}>
                  {diag.voiceEngine === 'gemini' ? `Gemini Live · ${diag.voiceName || diag.liveVoice || ''}` : diag.voiceEngine === 'azure' ? `${t.nm_voiceAzure} · ${diag.voiceName}` : diag.voiceEngine === 'device' ? t.nm_voiceDevice : t.nm_voiceNone}
                </Txt>
              </View>
            )}
            <Txt size={13} weight="semibold" color={th.textDim}>{t.nm_boost}</Txt>
            <Segmented<Boost> testID="nm-boost" value={boost} onChange={chooseBoost}
              options={[{ value: 'normal', label: t.nm_bNormal }, { value: 'enhanced', label: '+3 dB' }, { value: 'strong', label: '+6 dB' }, { value: 'maximum', label: '+9 dB' }]} />
            <Txt size={12} color={th.textFaint}>{t.nm_boostNote}</Txt>
            {!running && <Button testID="nm-voice-settings" kind="ghost" icon="options-outline" label={t.nm_voiceSettings} onPress={() => native.openMediaSettings()} />}
          </Glass>
        )}
        {!!st?.error && <Banner testID="nm-error" tone="error" text={st.error} />}
        {wrongSource && <Banner testID="nm-wrong-source" tone="warn" text={t.nm_wrongSource} />}
        <Txt testID="nm-how" size={15} color={th.textDim}>{t.nm_how}</Txt>
        <Txt testID="nm-perm" size={13} color={th.textFaint}>{t.nm_permNote}</Txt>
      </ScrollView>
    </View>
  );
}
