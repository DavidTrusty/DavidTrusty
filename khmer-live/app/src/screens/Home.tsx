import { native } from '../native/bridge';
import { Ionicons } from '@expo/vector-icons';
import { Linking, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { currentRuntime, isAndroidWebsite } from '../native/runtime';
import { LAG_BEHIND_MS, type Snapshot } from '../engine/TranslatorClient';
import { langLabel, useT } from '../i18n';
import type { Mode } from '../core/protocol';
import type { AppSettings } from '../store';
import { VoiceBoostPicker } from './VoiceBoostPicker';
import { VoiceMatchPicker } from './VoiceMatchPicker';
import { dubNow } from '../engine/dubDiag';
import { liveStats } from '../engine/liveStats';
import { Platform } from 'react-native';
import { RADIUS, TOUCH, useTheme } from '../theme';
import { Orb } from '../ui/Orb';
import { orbState, useVoiceState } from './Hub';
import { useEffect, useMemo, useState } from 'react';
import type { TranslatorClient } from '../engine/TranslatorClient';
import { primaryFill, pressTransition } from '../ui/kit';
import { glassStyle } from '../ui/kit';
import { BigButton } from '../ui/BigButton';
import { Banner, Button, Chip, IconButton, ScreenHeader, Segmented, Stepper, Txt, type IconName } from '../ui/kit';
import { Subtitles } from '../ui/Subtitles';
import { isConfidential } from '../core/protocol';
import { when } from './Usage';
import { Waveform } from '../ui/Waveform';
import type { CaptureInfo } from '../audio/types';
import { EnginePicker, engineName, type LiveEngine } from './EnginePicker';

export interface HomeProps {
  snap: Snapshot;
  settings: AppSettings;
  update: (p: Partial<AppSettings>) => void;
  onToggle: () => void;
  onPause: () => void;
  onResume: () => void;
  onReplay: () => void;
  /** jump to live: drop the voice of everything still waiting (subtitles stay) */
  onSkip?: () => void;
  /** bookmark the latest sentence as an important moment */
  onBookmark?: () => void;
  lastBookmarked?: boolean;
  onLevel: (fn: (l: number) => void) => () => void;
  open: (screen: 'settings' | 'fullscreen' | 'transcript' | 'usage') => void;
  dismissProblem: () => void;
  /** Browser only: lets the user say whether headphones are worn. */
  setOutputHint?: (kind: 'bluetooth' | 'speaker') => void;
  /** shown as one section of the app: a back button instead of the app header, no mode tabs */
  onBack?: () => void;
  /** browser: where the sound comes from */
  source?: MediaSource;
  onSource?: (s: MediaSource) => void;
  canTab?: boolean;
  /** 3.5, Live media: Standard or Gemini Live (absent = no choice on this screen) */
  engine?: LiveEngine;
  onEngine?: (e: LiveEngine) => void;
  /** 3.5: what the browser's sharing dialog really gave (null = nothing shared) */
  capture?: CaptureInfo | null;
  /** 3.5: open the small always-on-top window (desktop Chrome / Edge only) */
  onMini?: () => void;
  fileName?: string;
  /** 3.2: which home section opened this screen (the live interpreter, or live media translation) */
  variant?: 'interpreter' | 'media';
  /** 4.1: the engine, for the real voice state and the real level of the translated voice */
  client?: TranslatorClient;
}

export type MediaSource = 'mic' | 'file' | 'tab' | 'system';

export function Home(p: HomeProps) {
  const th = useTheme();
  const { t, ui } = useT();
  const { width, height } = useWindowDimensions();
  const wide = width >= 820 && width > height; // tablets in landscape: controls left, subtitles right
  const { snap, settings } = p;
  const on = snap.phase !== 'off';
  const compact = height < 720 && !wide;
  const narrow = width < 380;
  const variant = p.variant ?? 'media';
  const voice = useVoiceState(p.client ?? IDLE_CLIENT, on && !!p.client);
  const output = useMemo(() => (p.client ? () => p.client!.outputLevel() : undefined), [p.client]);

  const stateLabel =
    snap.phase === 'listening' ? t.listening
    : snap.phase === 'translating' ? t.translating
    : snap.phase === 'connecting' ? t.connecting
    : snap.phase === 'reconnecting' ? t.reconnecting
    : snap.phase === 'paused' ? t.paused
    : t.ready;

  const out = snap.route?.output ?? (settings.outputHint !== 'auto' ? settings.outputHint : undefined);
  const routeChip: { icon: IconName; label: string; tone: 'good' | 'warn' | 'neutral' } =
    out === 'bluetooth' ? { icon: 'headset', label: snap.route?.outputName ? `${t.headphonesOn} · ${snap.route.outputName}` : t.headphonesOn, tone: 'good' }
    : out === 'wired' ? { icon: 'headset', label: t.wiredOn, tone: 'good' }
    : out === 'speaker' ? { icon: 'volume-high', label: t.speakerOn, tone: 'warn' }
    : { icon: 'volume-medium', label: t.outputUnknown, tone: 'neutral' };

  const net: { icon: IconName; label: string; tone: 'good' | 'warn' | 'bad' } =
    !snap.online || snap.phase === 'reconnecting' ? { icon: 'cloud-offline', label: on ? t.reconnecting : t.netOff, tone: 'bad' }
    : snap.pingMs !== null && snap.pingMs > 700 ? { icon: 'cellular', label: t.netSlow, tone: 'warn' }
    : { icon: 'wifi', label: t.netGood, tone: 'good' };

  const source = settings.mode === 'conversation'
    ? `${t.khmer} ⇄ ${settings.partnerLang === 'auto' ? t.auto : langLabel(settings.partnerLang, ui)}`
    : `${snap.lang && snap.lang !== 'km' ? langLabel(snap.lang, ui) : t.auto} → ${t.khmer}`;

  // 3.5.2: the website on an Android phone is not the Android app; say so instead of quietly offering the microphone
  const rt = currentRuntime(native.available, native.answers);
  const androidSite = Platform.OS === 'web' && isAndroidWebsite(rt);
  const sources = p.onSource && !on ? (
    <View style={{ gap: 6 }}>
      <Segmented<MediaSource>
        testID="source"
        value={p.source ?? 'mic'}
        onChange={p.onSource}
        options={[...(p.canTab ? [{ value: 'system' as const, label: t.m_system, icon: 'desktop-outline' as const }, { value: 'tab' as const, label: t.m_tab, icon: 'browsers-outline' as const }] : []), { value: 'file', label: p.canTab ? t.m_fileShort : t.m_file, icon: 'film-outline' }, { value: 'mic', label: p.canTab ? t.m_micShort : t.m_mic, icon: 'mic-outline' }]}
      />
      {(p.source === 'system' || p.source === 'tab') && <Txt testID="source-how" size={12} color={th.textFaint} center>{p.source === 'system' ? t.m_systemHow : t.m_tabHow}</Txt>}
      {p.source === 'file' && p.fileName ? <Txt testID="source-file-name" size={13} color={th.textDim} center numberOfLines={1}>{p.fileName}</Txt> : null}
      {!androidSite && (p.source ?? 'mic') === 'mic' && <Txt testID="android-note" size={12} color={th.textFaint} center>{t.m_androidNote}</Txt>}
    </View>
  ) : null;
  // shown first on the screen, before the Start button, so the microphone interface is never a silent surprise
  const siteNotice = !p.onSource || !androidSite || variant !== 'media' ? null : on
    ? <Banner testID="apk-needed-running" tone="warn" icon="warning-outline" text={`${t.rt_siteTitle} · ${t.m_mic}`} />
    : (
      <Banner testID="apk-needed" tone="warn" icon="warning-outline" text={t.rt_siteTitle}>
        <Txt testID="apk-needed-why" size={14}>{rt.kind === 'android-site-installed' ? t.rt_siteInstalled : t.rt_siteBrowser}</Txt>
        <Txt size={14} color={th.textDim}>{t.rt_siteMic}</Txt>
        <Button testID="apk-needed-get" icon="download-outline" label={t.rt_siteGet} onPress={() => void Linking.openURL(new URL('download/', document.baseURI).toString())} />
        <Txt size={12} color={th.textDim}>{t.rt_siteHow}</Txt>
      </Banner>
    );

  const header = p.onBack ? (
    <View style={{ marginHorizontal: -18 }}>
      <ScreenHeader title={variant === 'interpreter' ? t.f_interpreter : t.f_media} onBack={p.onBack} />
    </View>
  ) : (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: narrow ? 6 : 10, flexShrink: 1 }}>
        <View style={{ width: narrow ? 34 : 40, height: narrow ? 34 : 40, borderRadius: 12, backgroundColor: th.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="language" size={24} color={th.accentText} />
        </View>
        <View>
          <Txt size={narrow ? 20 : 24} weight="bold" style={{ lineHeight: 30 }} testID="app-name" numberOfLines={1}>Khmer Live</Txt>
          {!compact && !narrow && <Txt size={13} color={th.textDim} style={{ lineHeight: 20 }}>{t.tagline}</Txt>}
        </View>
      </View>
      <Pressable testID="open-settings" accessibilityRole="button" accessibilityLabel={t.settings} onPress={() => p.open('settings')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TOUCH, paddingHorizontal: narrow ? 10 : 14, borderRadius: 16, backgroundColor: th.surface, borderWidth: 1, borderColor: th.border, opacity: pressed ? 0.7 : 1 })}>
        <Ionicons name="settings-outline" size={22} color={th.text} />
        <Txt size={16} weight="medium">{t.settings}</Txt>
      </Pressable>
    </View>
  );

  const status = (
    <View style={{ gap: 8 }}>
      <View testID="lang-card" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
        <View style={[glassStyle(th), { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: RADIUS.pill, paddingVertical: 7, paddingHorizontal: 16 }]}>
          <Ionicons name={snap.lang && snap.lang !== 'km' ? 'globe' : 'sparkles-outline'} size={18} color={th.text} />
          <Txt size={18} weight="semibold" testID="lang-label" style={{ lineHeight: 26 }}>{source}</Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Chip testID="route-chip" icon={routeChip.icon} label={routeChip.label} tone={on ? routeChip.tone : 'neutral'} onPress={p.setOutputHint ? () => p.setOutputHint!(out === 'bluetooth' || out === 'wired' ? 'speaker' : 'bluetooth') : undefined} />
        {on && <Chip testID="net-chip" icon={net.icon} label={net.label} tone={net.tone} />}
      </View>
      {isConfidential(settings) && (
        <View testID="confidential-banner" style={{ flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accentSoft, borderRadius: 12, paddingVertical: 4, paddingHorizontal: 12 }}>
          <Ionicons name="lock-closed" size={14} color={th.accentStrong} />
          <Txt size={13} weight="semibold" color={th.accentStrong}>{t.confidentialOn}</Txt>
        </View>
      )}
      {snap.simulated && on && (
        <View testID="simulated-banner" style={{ backgroundColor: th.warnSoft, borderRadius: 12, paddingVertical: 4, paddingHorizontal: 12 }}>
          <Txt size={13} weight="semibold" color={th.warn} center>{t.simulated}</Txt>
        </View>
      )}
    </View>
  );

  const subtitles = (
    <Pressable testID="subtitles-area" onPress={() => p.open('fullscreen')} accessibilityLabel={t.fullscreen} style={[glassStyle(th), { flex: 1, minHeight: 110, borderRadius: RADIUS.lg, paddingHorizontal: 18, paddingVertical: 8 }]}>
      <Subtitles
        testID="subtitles"
        lines={snap.lines}
        liveSrc={snap.liveSrc}
        scale={settings.textSize * (wide ? 1.25 : 1)}
        showSource={settings.showSource}
        emptyText={on ? (settings.mode === 'conversation' ? t.convHint : t.subtitlesListening) : t.subtitlesEmpty}
        big={wide}
      />
      <View style={{ position: 'absolute', right: 10, top: 10, opacity: 0.6 }}>
        <Ionicons name="expand" size={18} color={th.textFaint} />
      </View>
    </Pressable>
  );

  const notice = snap.notice ? noticeText(snap, t) : on && out === 'speaker' && settings.speak ? t.speakerHint : null;

  // how far the Khmer voice is behind the original speech (estimated by the engine, rounded to 0.5 s)
  const lagS = Math.round(snap.lagMs / 1000);
  const behind = on && settings.speak && snap.lagMs >= LAG_BEHIND_MS;
  const delay = on && settings.speak ? (
    <View style={{ gap: 8, alignItems: 'center' }}>
      <View testID="delay-chip" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 4, borderRadius: RADIUS.pill, backgroundColor: behind ? th.warnSoft : th.accentSoft }}>
        <Ionicons name={lagS >= 2 ? 'time-outline' : 'radio-outline'} size={15} color={behind ? th.warn : th.textDim} />
        <Txt testID="delay-label" size={14} weight="semibold" color={behind ? th.warn : th.textDim}>{lagS >= 2 ? `${t.md_behind} ${lagS} ${t.md_sec}` : t.md_live}</Txt>
      </View>
      {behind && p.onSkip ? (
        <View style={{ alignItems: 'center', gap: 6 }}>
          <Txt size={13} color={th.textDim} center>{t.md_behindHint}</Txt>
          <Button testID="catch-up" icon="play-skip-forward" label={t.md_catchUp} onPress={p.onSkip} />
        </View>
      ) : null}
    </View>
  ) : null;

  // media: the Khmer voice's speed and loudness, right where they are needed
  const voiceControls = variant === 'media' && settings.speak ? (
    <View testID="voice-controls" style={{ gap: 8 }}>
      <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.4, textTransform: 'uppercase' }}>{t.md_speed}</Txt>
      <Segmented<string> testID="speed" value={settings.rate <= 0.9 ? 'slow' : settings.rate >= 1.1 ? 'fast' : 'normal'}
        onChange={(v) => p.update({ rate: v === 'slow' ? 0.85 : v === 'fast' ? 1.15 : 1 })}
        options={[{ value: 'slow', label: t.md_slow }, { value: 'normal', label: t.md_normal }, { value: 'fast', label: t.md_fast }]} />
      <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.4, textTransform: 'uppercase' }}>{t.md_volume}</Txt>
      <Stepper testID="voice-volume" value={settings.volume} min={0.2} max={1.5} step={0.1} format={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => p.update({ volume })} />
      <VoiceBoostPicker testID="media-boost" compact value={settings.voiceBoost} onChange={(voiceBoost) => p.update({ voiceBoost })} />
      <VoiceMatchPicker testID="media-match" value={settings.voiceMatch} engine={on && liveStats.active ? liveStats.active : settings.liveEngine} onChange={(voiceMatch) => p.update({ voiceMatch })}
        deviceVoice={on && !!snap.providers?.tts && !/azure|gemini/i.test(snap.providers.tts)} now={on ? dubNow() : null} />
      {<Txt testID="mix-note" size={12} color={th.textFaint} center>{t.md_mixNote}</Txt>}
    </View>
  ) : null;

  const transport = on && (
    <View style={{ flexDirection: 'row', gap: narrow ? 4 : 10, justifyContent: 'center', flexWrap: 'wrap' }}>
      {snap.phase === 'paused'
        ? <IconButton testID="resume" icon="play" label={t.resume} onPress={p.onResume} active />
        : <IconButton testID="pause" icon="pause" label={t.pause} onPress={p.onPause} />}
      <IconButton testID="replay" icon="refresh" label={t.replay} onPress={p.onReplay} disabled={!snap.canReplay} />
      {p.onSkip && settings.speak && <IconButton testID="skip" icon="play-skip-forward-outline" label={t.md_skip} onPress={p.onSkip} />}
      {p.onBookmark && <IconButton testID="bookmark" icon={p.lastBookmarked ? 'bookmark' : 'bookmark-outline'} label={p.lastBookmarked ? t.bm_added : t.bm_add} onPress={p.onBookmark} active={p.lastBookmarked} disabled={!snap.lines.some((l) => l.done && l.text)} />}
      <IconButton testID="open-transcript" icon="document-text-outline" label={t.transcript} onPress={() => p.open('transcript')} />
    </View>
  );
  const pill = (
    <Pressable
      testID="main-button"
      accessibilityRole="button"
      accessibilityLabel={on ? t.stop : t.start}
      onPress={p.onToggle}
      style={({ pressed }) => [{ alignSelf: 'stretch', minHeight: 64, borderRadius: RADIUS.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: on ? th.recording : th.accent, opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.975 : 1 }] },
        Platform.OS === 'web' ? ({ boxShadow: on ? '0 10px 26px rgba(214,58,58,0.28)' : `0 12px 28px ${th.dark ? 'rgba(0,0,0,0.45)' : 'rgba(17,19,21,0.22)'}` } as object) : null, on ? null : primaryFill(th, true), pressTransition]}
    >
      <Ionicons name={on ? 'stop' : variant === 'media' ? 'play' : 'mic'} size={26} color={on ? '#FFFFFF' : th.accentText} />
      <Txt testID="main-button-label" size={19} weight="bold" color={on ? '#FFFFFF' : th.accentText}>{on ? t.stop : t.start}</Txt>
    </Pressable>
  );

  // LIVE INTERPRETER: the pearl orb follows the real microphone level and the real engine state
  const interpreterControls = (
    <View style={{ alignItems: 'center', gap: compact ? 2 : 6 }}>
       <Orb state={orbState(snap, voice)} subscribe={p.onLevel} output={output} size={wide ? 230 : on ? (compact ? 120 : 150) : compact ? 150 : 190} onPress={p.onToggle} testID="orb" label={on ? t.stop : t.start} />
      <Txt testID="state-label" size={18} weight="semibold" color={on ? th.text : th.textDim} style={{ marginTop: -6 }}>{stateLabel}</Txt>
      {notice ? <Txt testID="notice" size={13} color={th.warn} center>{notice}</Txt> : null}
      {delay}
      <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 4 }}>
        {pill}
        {transport}
      </View>
    </View>
  );

  // LIVE MEDIA: an audio-player panel — real level as sound waves, what is heard, and one play/stop
  const mediaControls = (
    <View testID="media-player" style={[glassStyle(th), { borderRadius: RADIUS.xl, padding: compact ? 12 : 16, gap: compact ? 6 : 10 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: on && snap.phase !== 'paused' ? th.recording : th.textFaint }} />
        <Txt testID="state-label" size={16} weight="semibold" color={on ? th.text : th.textDim} style={{ flex: 1 }} numberOfLines={1}>{stateLabel}</Txt>
        {on ? <SessionTime on={on} /> : null}
        <Ionicons name={settings.speak ? 'volume-high-outline' : 'volume-mute-outline'} size={20} color={th.textDim} />
      </View>
      <Waveform testID="waveform" subscribe={p.onLevel} output={output} mode={voice === 'speaking' ? 'speak' : 'listen'} active={on && snap.phase !== 'paused'} height={compact ? 40 : 56} />
      {notice ? <Txt testID="notice" size={13} color={th.warn} center>{notice}</Txt> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        <BigButton phase={snap.phase} onPress={p.onToggle} size={wide ? 132 : compact ? 84 : on ? 92 : 108} icon={variant === 'media' ? 'play' : 'mic'} />
      </View>
      {delay}
      {transport}
      {voiceControls}
    </View>
  );
  const controls = variant === 'interpreter' && p.onBack ? interpreterControls : mediaControls;

  // 3.5: the engine choice (before Start) / the engine really in use (while running), and what is captured
  const cap = on ? p.capture ?? null : null;
  const engineCard = variant === 'media' && p.onBack && p.onEngine && (on || p.source !== 'mic') ? (
    <View style={[glassStyle(th), { borderRadius: RADIUS.lg, padding: 12, gap: 8 }]}>
      <EnginePicker value={p.engine ?? 'standard'} onChange={p.onEngine} disabled={on} active={on ? engineName(snap.providers, t) : null} />
      {cap && (
        <Txt testID="capture-status" size={12} weight={cap.ownAudio === 'not_excluded' ? 'semibold' : 'regular'} color={cap.ownAudio === 'not_excluded' ? th.warn : th.textDim}>
          {cap.ownAudio === 'excluded' ? t.eg_capProtected : cap.ownAudio === 'not_captured' ? t.eg_capTab : t.n_echo_guard}
        </Txt>
      )}
      {on && p.onMini && <Button testID="mini-player" kind="ghost" icon="albums-outline" label={t.eg_mini} onPress={p.onMini} />}
    </View>
  ) : null;

  const modes = p.onBack ? (variant === 'interpreter' ? null : sources) : (
    <Segmented<Mode>
      testID="mode"
      value={settings.mode}
      onChange={(mode) => p.update({ mode })}
      options={[
        { value: 'tv', label: t.modeTv, icon: 'tv-outline' },
        { value: 'meeting', label: t.modeMeeting, icon: 'people-outline' },
        { value: 'conversation', label: t.modeConversation, icon: 'chatbubbles-outline' },
      ]}
    />
  );

  const problem = snap.problem ? (
    <View testID="problem" style={{ backgroundColor: th.dangerSoft, borderRadius: 18, padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Ionicons name="alert-circle" size={24} color={th.danger} style={{ marginTop: 3 }} />
        <View style={{ flex: 1 }}>
          <Txt size={16} weight="medium">{t[`p_${snap.problem}` as const]}</Txt>
          {snap.resetAt ? <Txt testID="problem-reset" size={15} weight="semibold" color={th.warn}>{t.availableAgain} {when(snap.resetAt)}</Txt> : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {(snap.problem === 'need_code' || snap.problem === 'no_server') && <Button testID="problem-settings" kind="ghost" icon="settings-outline" label={t.openSettings} onPress={() => { p.dismissProblem(); p.open('settings'); }} />}
        {snap.problem === 'mic_blocked' && native.canOpenSettings() && <Button testID="problem-android-settings" kind="ghost" icon="settings-outline" label={t.pm_openAndroid} onPress={() => native.openAppSettings('app')} />}
        {(snap.problem === 'free_exhausted' || snap.problem === 'limit') && <Button testID="problem-usage" kind="ghost" icon="speedometer-outline" label={t.viewUsage} onPress={() => { p.dismissProblem(); p.open('usage'); }} />}
        <Button testID="problem-ok" label={t.ok} onPress={p.dismissProblem} />
      </View>
    </View>
  ) : null;

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', gap: 20, padding: 20 }}>
        <ScrollView testID="side-column" style={{ width: 400, flexGrow: 0 }} contentContainerStyle={{ gap: 14, flexGrow: 1, justifyContent: 'space-between' }} showsVerticalScrollIndicator={false}>
          {header}
          {siteNotice}
          {status}
          {problem}
          {controls}
          {engineCard}
          {modes}
        </ScrollView>
        {subtitles}
      </View>
    );
  }
  return (
    <ScrollView testID="home-scroll" style={{ flex: 1, maxWidth: 640, width: '100%', alignSelf: 'center' }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12, gap: compact ? 8 : 12 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {header}
      {siteNotice}
      {status}
      {problem}
      {subtitles}
      {controls}
      {engineCard}
      {modes}
    </ScrollView>
  );
}

/** A stand-in used only when no engine is passed (older callers): never speaking. */
const IDLE_CLIENT = { voiceState: () => 'idle' as const } as unknown as TranslatorClient;

/** Elapsed time of the running session (mm:ss or h:mm:ss), ticking once a second only while it runs. */
/** The running session time as its own small component: its once-a-second update re-renders only this text. */
export function SessionTime({ on }: { on: boolean }) {
  const th = useTheme();
  const { t } = useT();
  const elapsed = useSessionTime(on);
  return <Txt testID="session-time" size={14} weight="medium" color={th.textDim} accessibilityLabel={`${t.sessionTime} ${elapsed}`} style={{ fontVariant: ['tabular-nums'] }}>{elapsed}</Txt>;
}

export function useSessionTime(on: boolean): string {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) { setStart(null); return; }
    setStart(Date.now()); setNow(Date.now());
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [on]);
  return formatElapsed(start === null ? 0 : now - start);
}

export { formatElapsed } from '../ui/liveState';
import { formatElapsed, noticeText } from '../ui/liveState';
