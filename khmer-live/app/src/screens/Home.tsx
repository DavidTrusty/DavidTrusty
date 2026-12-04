import { Ionicons } from '@expo/vector-icons';
import { Pressable, View, useWindowDimensions } from 'react-native';
import type { Snapshot } from '../engine/TranslatorClient';
import { langLabel, useT } from '../i18n';
import type { Mode } from '../core/protocol';
import type { AppSettings } from '../store';
import { TOUCH, useTheme } from '../theme';
import { BigButton } from '../ui/BigButton';
import { Button, Chip, IconButton, ScreenHeader, Segmented, Txt, type IconName } from '../ui/kit';
import { Subtitles } from '../ui/Subtitles';
import { isConfidential } from '../core/protocol';
import { when } from './Usage';
import { Waveform } from '../ui/Waveform';

export interface HomeProps {
  snap: Snapshot;
  settings: AppSettings;
  update: (p: Partial<AppSettings>) => void;
  onToggle: () => void;
  onPause: () => void;
  onResume: () => void;
  onReplay: () => void;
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
  source?: 'mic' | 'file' | 'tab';
  onSource?: (s: 'mic' | 'file' | 'tab') => void;
  canTab?: boolean;
  /** Android app: translate other apps' audio (YouTube, TikTok…) with the native capture */
  onNativeMedia?: () => void;
  fileName?: string;
}

export function Home(p: HomeProps) {
  const th = useTheme();
  const { t, ui } = useT();
  const { width, height } = useWindowDimensions();
  const wide = width >= 820 && width > height; // tablets in landscape: controls left, subtitles right
  const { snap, settings } = p;
  const on = snap.phase !== 'off';
  const compact = height < 720 && !wide;
  const narrow = width < 380;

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

  const sources = p.onSource && !on ? (
    <View style={{ gap: 6 }}>
      <Segmented<'mic' | 'file' | 'tab'>
        testID="source"
        value={p.source ?? 'mic'}
        onChange={p.onSource}
        options={[{ value: 'mic', label: t.m_mic, icon: 'mic-outline' }, { value: 'file', label: t.m_file, icon: 'film-outline' }, ...(p.canTab ? [{ value: 'tab' as const, label: t.m_tab, icon: 'browsers-outline' as const }] : [])]}
      />
      {p.source === 'file' && p.fileName ? <Txt testID="source-file-name" size={13} color={th.textDim} center numberOfLines={1}>{p.fileName}</Txt> : null}
      {p.onNativeMedia ? (
        <Button testID="native-media" icon="phone-portrait-outline" label={t.m_nativeMedia} onPress={p.onNativeMedia} />
      ) : (p.source ?? 'mic') === 'mic' && <Txt testID="android-note" size={12} color={th.textFaint} center>{t.m_androidNote}</Txt>}
    </View>
  ) : null;

  const header = p.onBack ? (
    <View style={{ marginHorizontal: -18 }}>
      <ScreenHeader title={t.hubMedia} onBack={p.onBack} />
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
      <View testID="lang-card" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, borderRadius: 18, paddingVertical: 8, paddingHorizontal: 14 }}>
        <Ionicons name="globe-outline" size={22} color={th.accentStrong} />
        <Txt size={20} weight="semibold" testID="lang-label">{source}</Txt>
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
    <Pressable testID="subtitles-area" onPress={() => p.open('fullscreen')} accessibilityLabel={t.fullscreen} style={{ flex: 1, minHeight: 110, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 8 }}>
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

  const notice = snap.notice ? t[`n_${snap.notice}` as const] : on && out === 'speaker' && settings.speak ? t.speakerHint : null;

  const controls = (
    <View style={{ alignItems: 'center', gap: compact || on ? 4 : 10 }}>
      <View style={{ alignSelf: 'stretch', alignItems: 'center', gap: 2 }}>
        <Waveform testID="waveform" subscribe={p.onLevel} active={on && snap.phase !== 'paused'} height={compact ? 36 : on ? 44 : 56} />
        <Txt testID="state-label" size={18} weight="semibold" color={on ? th.accentStrong : th.textDim}>{stateLabel}</Txt>
      </View>
      <BigButton phase={snap.phase} onPress={p.onToggle} size={wide ? 180 : on ? (compact ? 96 : 116) : compact ? 128 : 156} />
      {notice ? <Txt testID="notice" size={13} color={th.warn} center>{notice}</Txt> : null}
      {on && (
        <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center' }}>
          {snap.phase === 'paused'
            ? <IconButton testID="resume" icon="play" label={t.resume} onPress={p.onResume} active />
            : <IconButton testID="pause" icon="pause" label={t.pause} onPress={p.onPause} />}
          <IconButton testID="replay" icon="refresh" label={t.replay} onPress={p.onReplay} disabled={!snap.canReplay} />
          {p.onBookmark && <IconButton testID="bookmark" icon={p.lastBookmarked ? 'bookmark' : 'bookmark-outline'} label={p.lastBookmarked ? t.bm_added : t.bm_add} onPress={p.onBookmark} active={p.lastBookmarked} disabled={!snap.lines.some((l) => l.done && l.text)} />}
          <IconButton testID="open-transcript" icon="document-text-outline" label={t.transcript} onPress={() => p.open('transcript')} />
        </View>
      )}
    </View>
  );

  const modes = p.onBack ? sources : (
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
        {(snap.problem === 'free_exhausted' || snap.problem === 'limit') && <Button testID="problem-usage" kind="ghost" icon="speedometer-outline" label={t.viewUsage} onPress={() => { p.dismissProblem(); p.open('usage'); }} />}
        <Button testID="problem-ok" label={t.ok} onPress={p.dismissProblem} />
      </View>
    </View>
  ) : null;

  if (wide) {
    return (
      <View style={{ flex: 1, flexDirection: 'row', gap: 20, padding: 20 }}>
        <View style={{ width: 400, gap: 14, justifyContent: 'space-between' }}>
          {header}
          {status}
          {problem}
          {controls}
          {modes}
        </View>
        {subtitles}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12, gap: compact ? 8 : 12, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
      {header}
      {status}
      {problem}
      {subtitles}
      {controls}
      {modes}
    </View>
  );
}
