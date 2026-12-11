import { adviceKey } from '../native/runtime';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { langLabel, useT } from '../i18n';
import { native, type MediaStatus } from '../native/bridge';
import { type Boost } from '../native/mediaDiag';
import { VoiceBoostPicker } from './VoiceBoostPicker';
import { VoiceMatchPicker } from './VoiceMatchPicker';
import type { VoiceMatch } from '../core/speaker';
import { RADIUS, useTheme } from '../theme';
import { Orb, type OrbState } from '../ui/Orb';
import { Reveal } from '../ui/motion';
import { SessionTime } from './Home';
import { Banner, Button, Glass, ScreenHeader, Segmented, Txt } from '../ui/kit';
import { EnginePicker, type LiveEngine } from './EnginePicker';
import { SubtitleSettings } from './SubtitleSettings';
import { Transcript } from './Transcript';
import type { Line } from '../engine/TranslatorClient';
import type { NativeLine } from '../native/bridge';
import { fromNative } from '../native/transcript';

/** The options handed to the Android capture service: Live Media is ALWAYS the device's own sound, never the microphone. */
export function nativeMediaOptions(base: object): object & { source: 'playback' } {
  return { ...base, source: 'playback' };
}

/**
 * Live Media inside the Android app (3.3.3). The one Start button starts the native capture of the
 * device's internal sound (MediaProjection + AudioPlaybackCapture). The web engine, which can only
 * listen through the microphone, is never used here, and there is no fallback to it.
 */
export function NativeMedia({ options, onBack, stopWeb, boost, onBoost, match, onMatch, showSource = true, onSaveLines }: {
  /** 3.9: show the original words in the transcript; save chosen lines (encrypted library on this device) */
  showSource?: boolean; onSaveLines?: (lines: Line[]) => Promise<void>;
  /** 3.6: the voice-matching choice (saved setting); onMatch saves it and sends it to the Android service */
  match: VoiceMatch; onMatch: (m: VoiceMatch) => void;
  /** 3.5.1: the app-wide voice boost (saved setting); onBoost saves it and sends it to the Android service */
  boost: Boost; onBoost: (b: Boost) => void;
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
  useEffect(() => { setDiag(native.mediaDiagnostics()); }, [st?.running, st?.lastKhmer, st?.error]);
  // 3.5: Standard (default) or Gemini Live; the Android service stores it and refuses to change it mid-session
  const [engine, setEngine] = useState<LiveEngine>(() => (native.mediaDiagnostics()?.engine === 'gemini' ? 'gemini' : 'standard'));
  const chooseEngine = (e: LiveEngine) => { setEngine(e); native.setMediaOptions({ engine: e }); };
  // 3.5.2: the phone, the consent and what could stop the service; null in an app older than 3.5.2
  const [dev, setDev] = useState(() => native.deviceStatus());
  useEffect(() => { setDev(native.deviceStatus()); }, [st?.running, st?.error]);
  useEffect(() => native.on((e) => { if (e.event === 'resume') setDev(native.deviceStatus()); }), []);
  const blocked = !native.answers;
  const tooOld = dev?.captureSupported === false;
  const advice = adviceKey(dev);
  const running = !!st?.running;
  const paused = running && !!st?.paused;
  // a session of the native microphone source (older versions offered one) is not Live Media
  const wrongSource = running && st?.source === 'microphone';
  const start = () => { stopWeb(); if (wrongSource) native.stopMedia(); native.startMedia(nativeMediaOptions({ ...options, engine })); };
  const toggle = () => { if (running && !wrongSource) native.stopMedia(); else start(); };
  // 3.6.1: the label follows what the Android service really does (an older APK sends no state)
  const state = !running ? t.nm_ready : paused ? t.paused : st?.state === 'offline' ? t.nm_lblOffline : st?.state === 'waiting' ? t.nm_lblWaiting
    : st?.state === 'reconnecting' ? t.reconnecting : t.nm_listening;
  const lang = st?.lang && st.lang !== 'km' ? langLabel(st.lang, ui) : t.auto;
  // 4.1: the orb shows what the Android service reports (no level crosses the bridge, so no level is drawn)
  const orb: OrbState = !running ? 'idle' : paused ? 'paused' : st?.state === 'offline' || st?.state === 'reconnecting' ? 'reconnecting'
    : st?.state === 'waiting' ? 'waiting' : st?.state === 'translating' ? 'translating' : st?.state === 'starting' ? 'detecting' : st?.error ? 'error' : 'listening';

  // 3.9: the session transcript (memory only on the phone), read while the screen shows it
  const subs = native.canSubtitles();
  const [showT, setShowT] = useState(false);
  const [tLines, setTLines] = useState<NativeLine[]>([]);
  const [marked, setMarked] = useState<Set<number>>(() => new Set());
  useEffect(() => {
    if (!showT) return;
    const read = () => setTLines(native.mediaTranscript());
    read();
    const iv = setInterval(read, 1500);
    return () => clearInterval(iv);
  }, [showT]);
  if (showT) {
    const lines = fromNative(tLines, marked);
    return (
      <Transcript lines={lines} showSource={showSource} onClose={() => setShowT(false)} note={t.tr_nativeNote}
        replay={{ can: () => running && !paused, play: (id) => native.replayMediaLine(id) }}
        mark={(id) => setMarked((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
        onSaveMoments={onSaveLines} />
    );
  }

  return (
    <View testID="native-media-screen" style={{ flex: 1, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.f_media} onBack={onBack} testID="back" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 32, gap: 14 }}>
        {blocked && <Banner testID="nm-blocked" tone="error" text={t.rt_blocked} />}
        {tooOld && <Banner testID="nm-too-old" tone="error" text={t.rt_tooOld} />}
        {!running && dev?.consent === 'denied' && <Banner testID="nm-consent-denied" tone="warn" text={t.rt_consentDenied} />}
        {!running && dev?.consent === 'ended' && <Banner testID="nm-consent-ended" tone="info" text={t.rt_consentEnded} />}
        <Glass tone="hero" radius={RADIUS.xl} style={{ padding: 18, gap: 14, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Orb state={orb} size={running ? 96 : 116} testID="nm-orb" label={state} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: running && !paused ? th.recording : th.textFaint }} />
                <Txt testID="state-label" size={17} weight="semibold" style={{ flex: 1 }}>{state}</Txt>
                {running ? <SessionTime on={running} /> : null}
              </View>
              <Txt testID="lang-detected" size={14} color={th.textDim}>{`${lang} → ${t.khmer}`}</Txt>
            </View>
          </View>
          <View testID="capture-source" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="phone-portrait-outline" size={18} color={th.textDim} />
            <Txt size={14} color={th.textDim} style={{ flex: 1 }}>{t.nm_source}</Txt>
          </View>
          {running && !!st?.lastKhmer && <Reveal k={st.lastKhmer}><Txt testID="home-subtitle" size={24} weight="semibold" style={{ lineHeight: 38 }}>{st.lastKhmer}</Txt></Reveal>}
          <Button testID="main-button" icon={running && !wrongSource ? 'stop' : 'play'} label={running && !wrongSource ? t.stop : t.start} onPress={toggle} />
          {running && !wrongSource && (
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 130 }}><Button testID="nm-pause" kind="ghost" icon={paused ? 'play' : 'pause'} label={paused ? t.resume : t.pause} onPress={() => (paused ? native.resumeMedia() : native.pauseMedia())} /></View>
              <View style={{ flex: 1, minWidth: 130 }}><Button testID="nm-skip" kind="ghost" icon="play-skip-forward" label={t.md_skip} onPress={() => native.skipMedia()} /></View>
              <View style={{ flex: 1, minWidth: 130 }}><Button testID="nm-replay" kind="ghost" icon="refresh" label={t.replay} onPress={() => native.replayMedia()} /></View>
            </View>
          )}
          {subs && <Button testID="nm-transcript" kind="ghost" icon="document-text-outline" label={t.tr_open} onPress={() => setShowT(true)} />}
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
            {native.canVoiceMatch() && (
              <VoiceMatchPicker testID="nm-match" value={match} engine={engine} onChange={onMatch}
                deviceVoice={running && diag?.voiceEngine === 'device'}
                now={running && diag?.dubSpeaker != null && (diag.voiceMatch === 'auto' || diag.voiceMatch === 'original') ? { speaker: diag.dubSpeaker, gender: /^male/.test(diag.dubVoice ?? '') ? 'male' : 'female', matched: diag.dubSpeaker > 0 } : null} />
            )}
            {subs && <SubtitleSettings engine={engine} running={running} />}
            <VoiceBoostPicker testID="nm-boost" compact value={boost} onChange={onBoost} />
            <Txt size={12} color={th.textFaint}>{t.nm_boostNote}</Txt>
            {diag?.voiceEngine === 'device' && diag.deviceDirect && boost !== 'normal' && <Txt testID="nm-boost-limit" size={12} weight="semibold" color={th.warn}>{t.vb_notApplied}</Txt>}
            {!running && <Button testID="nm-voice-settings" kind="ghost" icon="options-outline" label={t.nm_voiceSettings} onPress={() => native.openMediaSettings()} />}
          </Glass>
        )}
        {running && (st?.state === 'offline' || st?.state === 'waiting' || st?.state === 'reconnecting') && (
          // 3.6.1: never "translating" while it is not; these states continue by themselves
          <Banner testID="nm-state" tone="warn" icon="time-outline" text={st.state === 'offline' ? t.nm_stOffline : st.state === 'waiting' ? t.nm_stWaiting : t.nm_stReconnecting} />
        )}
        {!!st?.error && <Banner testID="nm-error" tone="error" text={st.error} />}
        {wrongSource && <Banner testID="nm-wrong-source" tone="warn" text={t.nm_wrongSource} />}
        <Txt testID="nm-how" size={15} color={th.textDim}>{t.nm_how}</Txt>
        <Txt testID="nm-perm" size={13} color={th.textFaint}>{t.nm_permNote}</Txt>
        {advice !== '' && (
          <Banner testID="nm-background" tone="warn" icon="battery-half-outline" text={t.rt_advTitle}>
            <Txt testID="nm-background-how" size={14}>{t[advice]}</Txt>
            <Button testID="nm-battery" kind="ghost" icon="settings-outline" label={t.rt_battery} onPress={() => native.openAppSettings('battery')} />
          </Banner>
        )}
      </ScrollView>
    </View>
  );
}
