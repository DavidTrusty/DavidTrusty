import { native } from '../native/bridge';
import { Ionicons } from '@expo/vector-icons';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, ScrollView, TextInput, View, useWindowDimensions, type ViewStyle } from 'react-native';
import type { Snapshot, TranslatorClient } from '../engine/TranslatorClient';
import { langLabel, useT } from '../i18n';
import { PRISM, RADIUS, font, lh, useTheme } from '../theme';
import { pasteFromClipboard } from '../tools/clipboard';
import { tap } from '../ui/haptics';
import { Banner, Button, Glass, LangSwitch, Txt, glassStyle, bubbleFill, pressTransition, primaryFill, type IconName } from '../ui/kit';
import { Reveal, SPRING } from '../ui/motion';
import { useNavInset } from '../ui/Nav';
import { BrandMark, Orb, type OrbState } from '../ui/Orb';

export type Section =
  | 'interpreter' | 'conversation' | 'media' | 'meeting' | 'camera' | 'audio'
  | 'text' | 'travel' | 'history' | 'language' | 'library' | 'settings' | 'screenshot' | 'offline'
  // archived in 3.1 (FEATURES in src/features.ts): not shown on the home screen
  | 'assistant' | 'calendar' | 'briefing';

/** The voice state changes without a snapshot change (audio finishing): read it lightly while a session runs. */
export function useVoiceState(client: TranslatorClient, on: boolean): 'speaking' | 'generating' | 'idle' {
  const [voice, setVoice] = useState<'speaking' | 'generating' | 'idle'>('idle');
  useEffect(() => {
    if (!on) { setVoice('idle'); return; }
    const i = setInterval(() => setVoice(client.voiceState()), 300);
    return () => clearInterval(i);
  }, [on, client]);
  return voice;
}

export { orbState } from '../ui/liveState';
import { orbState } from '../ui/liveState';

export { useOnline } from '../offline/online';
import { useOnline } from '../offline/online';

type Feature = { id: Section; icon: IconName; label: string; sub?: string; hue?: 'blue' | 'aqua' | 'violet' };

/**
 * HOME — Prism Liquid Glass (4.1). Brand row (mark, name, connection, interface language, profile),
 * the heading, the interpreter stage (language pill, the liquid orb, the real state, the latest Khmer
 * line and ONE large Start button), the quick text box (type or paste → the text translator), then a
 * bento of translation sections — Live media first and largest, interpreter and conversation, then
 * camera, meeting and voice messages — and six secondary tiles. On wide screens the stage and the
 * quick text box / Live media tile sit side by side. Only translation features live here.
 */
export function Hub({ open, snap, client, onToggle, onLevel, unfinished, onContinue, onFinish, onVoiceCommand, onUi, onQuickText }: {
  open: (s: Section) => void;
  snap: Snapshot;
  client: TranslatorClient;
  onToggle: () => void;
  onLevel: (fn: (l: number) => void) => () => void;
  unfinished: string | null;
  onContinue: () => void;
  onFinish: () => void;
  onVoiceCommand?: () => void;
  /** interface language only: never the translation languages or voice */
  onUi?: (v: 'km' | 'en') => void;
  /** 4.1: the quick text box hands its text and languages to the text translator */
  onQuickText?: (text: string, src: string, tgt: string) => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const { width } = useWindowDimensions();
  const inset = useNavInset();
  const online = useOnline();
  const wide = width >= 900;
  const mid = width >= 600;
  const on = snap.phase !== 'off';
  const voice = useVoiceState(client, on);

  const state = orbState(snap, voice);
  const stateLabel: Record<OrbState, string> = {
    idle: t.ready, listening: t.listening, detecting: t.h_detecting, translating: t.translating, generating: t.h_generating,
    speaking: t.h_speaking, paused: t.paused, reconnecting: snap.phase === 'connecting' ? t.connecting : t.reconnecting, waiting: t.h_waiting, error: t.h_error,
  };
  const p = th.hero;
  const pr = th.prism;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t.h_greetingMorning : hour < 17 ? t.h_greetingDay : t.h_greetingEvening;
  const lastLine = [...snap.lines].reverse().find((l) => l.text);
  const out = snap.route?.output;
  const webS = (x: object) => (Platform.OS === 'web' ? (x as ViewStyle) : null);
  const output = useMemo(() => () => client.outputLevel(), [client]);

  const media: Feature = { id: 'media', icon: 'play', label: t.f_media, sub: t.hs_media };
  const pair: Feature[] = [
    { id: 'interpreter', icon: 'ear-outline', label: t.f_interpreter, sub: t.hs_interpreter, hue: 'blue' },
    { id: 'conversation', icon: 'chatbubbles-outline', label: t.f_conversation2, sub: t.hs_conversation, hue: 'aqua' },
  ];
  const compact: Feature[] = [
    { id: 'camera', icon: 'scan-outline', label: t.f_cameraImage, sub: t.hs_camera, hue: 'violet' },
    { id: 'meeting', icon: 'people-outline', label: t.f_meetingTr, sub: t.hs_meeting, hue: 'blue' },
    { id: 'audio', icon: 'mic-circle-outline', label: t.f_audioMsg, sub: t.hs_audio, hue: 'aqua' },
  ];
  const extra: Feature[] = [
    { id: 'travel', icon: 'airplane-outline', label: t.f_travel, hue: 'aqua' },
    { id: 'history', icon: 'time-outline', label: t.f_trHistory, hue: 'blue' },
    { id: 'language', icon: 'school-outline', label: t.f_language, hue: 'violet' },
    { id: 'library', icon: 'bookmark-outline', label: t.f_saved, hue: 'blue' },
    { id: 'offline', icon: online ? 'cloud-done-outline' : 'cloud-offline-outline', label: t.f_offline, hue: 'aqua' },
    { id: 'settings', icon: 'settings-outline', label: t.f_settings, hue: 'violet' },
  ];
  // `open` changes identity on every parent render: read it through a ref so the static tiles below can be
  // memoised and are not re-rendered by every engine update during a live session (4.1 performance fix)
  const openRef = useRef(open); openRef.current = open;
  const quickRef = useRef(onQuickText); quickRef.current = onQuickText;
  const press = useCallback((id: Section) => () => { tap(); openRef.current(id); }, []);
  const openText = useCallback(() => { tap(); openRef.current('text'); }, []);
  const submitQuick = useCallback((text: string, src: string, tgt: string) => quickRef.current?.(text, src, tgt), []);
  const iconColor = (hue: Feature['hue']) => (pr ? (hue === 'aqua' ? pr.iconAqua : hue === 'violet' ? pr.iconViolet : pr.iconBlue) : th.accentStrong);
  const bubble = (icon: IconName, d: number, hue: Feature['hue'] = 'blue') => (
    <View style={[{ width: d, height: d, borderRadius: d * 0.34, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accentSoft },
      webS({ backgroundImage: bubbleFill(th, hue), boxShadow: pr ? (th.dark ? 'inset 0 1px 0 rgba(255,255,255,0.10)' : 'inset 0 1px 0 rgba(255,255,255,0.9), 0 0 0 1px rgba(66,123,255,0.08)') : th.sheen ? (th.dark ? 'inset 0 1px 0 rgba(255,255,255,0.08)' : 'inset 0 1px 0 #FFFFFF, 0 0 0 1px rgba(0,0,0,0.06)') : undefined })]}>
      <Ionicons name={icon} size={d * 0.48} color={iconColor(hue)} />
    </View>
  );
  const card = (it: Feature, style: ViewStyle, children: ReactNode) => (
    <Pressable key={it.id} testID={`hub-${it.id}`} accessibilityRole="button" accessibilityLabel={it.sub ? `${it.label}. ${it.sub}` : it.label} onPress={press(it.id)}
      style={({ pressed }) => [glassStyle(th), { borderRadius: RADIUS.lg, opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.975 : 1 }] }, pressTransition, style]}>
      {children}
    </Pressable>
  );
  const heading = (text: string) => (
    <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.6, paddingHorizontal: 6, textTransform: 'uppercase' }}>{text}</Txt>
  );

  const stage = (
    <Glass tone="hero" radius={RADIUS.xl} testID="interpreter" style={[{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 18, alignItems: 'center', gap: 4, overflow: 'hidden' }, wide ? { flex: 1.1 } : null]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: onVoiceCommand ? 'flex-start' : 'center', flexWrap: 'wrap', minHeight: 44 }}>
          <View testID="lang-detected" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.raised, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 6 }}>
            <Ionicons name={snap.lang && snap.lang !== 'km' ? 'globe' : 'sparkles-outline'} size={16} color={pr ? pr.iconBlue : p.text} />
            <Txt size={15} weight="semibold" color={p.text} testID="lang-label" style={{ lineHeight: 22 }}>{snap.lang && snap.lang !== 'km' ? langLabel(snap.lang, ui) : t.auto}</Txt>
          </View>
          <Ionicons name="arrow-forward" size={16} color={p.textDim} />
          <View testID="lang-target" style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.accent, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 6 }, primaryFill(th)]}>
            <Txt size={15} weight="bold" color={p.accentText} style={{ lineHeight: 22 }}>{t.khmer}</Txt>
          </View>
          {out === 'bluetooth' || out === 'wired' ? (
            <View testID="route-chip" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8 }}>
              <Ionicons name="headset-outline" size={16} color={p.text} />
              <Txt size={12} color={p.textDim} numberOfLines={1}>{snap.route?.outputName || t.headphonesOn}</Txt>
            </View>
          ) : null}
        </View>
        {onVoiceCommand && (
          <Pressable testID="voice-command" accessibilityRole="button" accessibilityLabel={t.vc_button} onPress={() => { tap(); onVoiceCommand(); }}
            style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: p.raised, opacity: pressed ? 0.75 : 1 }]}>
            <Ionicons name="mic-outline" size={20} color={p.text} />
          </Pressable>
        )}
      </View>
      <Orb state={state} subscribe={onLevel} output={output} size={wide ? 250 : mid ? 230 : 210} onPress={onToggle} testID="orb" label={on ? t.stop : t.start} />
      <View accessibilityLiveRegion="polite" style={{ marginTop: -2, alignItems: 'center', flexDirection: 'row', gap: 8 }}>
        {pr && on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: state === 'error' ? th.danger : state === 'reconnecting' ? PRISM.amber : state === 'waiting' ? PRISM.violet : state === 'paused' ? th.textFaint : PRISM.aqua }} /> : null}
        <Txt testID="state-label" size={17} weight="semibold" color={state === 'error' ? th.danger : p.textDim}>{stateLabel[state]}</Txt>
      </View>
      {on && lastLine ? (
        <Reveal k={lastLine.id} style={{ alignSelf: 'stretch' }}>
          <Txt testID="home-subtitle" size={20} weight="semibold" color={p.text} center numberOfLines={3} style={{ paddingHorizontal: 6 }}>{lastLine.text}</Txt>
        </Reveal>
      ) : null}
      {snap.simulated && on && (
        <View testID="simulated-banner" style={{ backgroundColor: '#F2C46D', borderRadius: 12, paddingVertical: 3, paddingHorizontal: 12 }}>
          <Txt size={12} weight="semibold" color="#111317" center>{t.simulated}</Txt>
        </View>
      )}
      <Pressable
        testID="main-button"
        accessibilityRole="button"
        accessibilityLabel={on ? t.stop : t.start}
        onPress={onToggle}
        style={({ pressed }) => [{
          alignSelf: 'center', maxWidth: 460, width: '100%', minHeight: 64, marginTop: 10, borderRadius: RADIUS.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
          backgroundColor: on ? th.recording : p.accent, opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.975 : 1 }],
        }, on ? null : primaryFill(th, true), pressTransition, webS({ boxShadow: on ? '0 10px 26px rgba(214,58,58,0.30)' : pr ? undefined : th.sheen ? `0 12px 28px ${th.dark ? 'rgba(0,0,0,0.45)' : 'rgba(17,17,17,0.22)'}` : undefined })]}
      >
        <Ionicons name={on ? 'stop' : 'mic'} size={26} color={on ? '#FFFFFF' : p.accentText} />
        <Txt testID="main-button-label" size={19} weight="bold" color={on ? '#FFFFFF' : p.accentText}>{on ? t.stop : t.start}</Txt>
      </Pressable>
    </Glass>
  );

  // Live media: the most prominent section — a luminous glass tile with its own colour light
  const mediaTile = useMemo(() => card(media, { padding: 18, minHeight: wide ? 150 : 132, overflow: 'hidden', justifyContent: 'space-between', gap: 12 }, (
    <>
      {pr && <View pointerEvents="none" style={[{ position: 'absolute', top: -60, right: -40, width: 220, height: 220, borderRadius: 110 }, webS({ backgroundImage: `radial-gradient(circle, ${th.dark ? 'rgba(32,217,206,0.30)' : 'rgba(32,217,206,0.22)'} 0%, rgba(32,217,206,0) 70%)` })]} />}
      {pr && <View pointerEvents="none" style={[{ position: 'absolute', bottom: -80, left: -30, width: 240, height: 240, borderRadius: 120 }, webS({ backgroundImage: `radial-gradient(circle, ${th.dark ? 'rgba(147,112,255,0.28)' : 'rgba(147,112,255,0.18)'} 0%, rgba(147,112,255,0) 70%)` })]} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={[{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accent }, primaryFill(th, true), webS({ boxShadow: pr ? undefined : th.sheen ? `0 8px 18px ${th.dark ? 'rgba(0,0,0,0.4)' : 'rgba(17,17,17,0.20)'}` : undefined })]}>
          <Ionicons name="play" size={27} color={th.accentText} style={{ marginLeft: 3 }} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt size={19} weight="bold" style={{ lineHeight: 30 }}>{media.label}</Txt>
          <Txt size={14} color={th.textDim} style={{ lineHeight: 22 }} numberOfLines={2}>{media.sub}</Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* a still drawing of a sound wave (decoration only: no motion, no level) */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 26 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[8, 16, 11, 22, 14, 19, 9, 15, 7].map((h, i) => (
            <View key={i} style={[{ width: 4, height: h, borderRadius: 2, backgroundColor: th.accentStrong, opacity: 0.35 + (i % 3) * 0.15 }, webS(pr ? { backgroundImage: `linear-gradient(180deg, ${PRISM.aqua}, ${PRISM.blue})`, opacity: 0.55 + (i % 3) * 0.15 } : {})]} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: th.raised, borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 4 }}>
          <Txt size={14} weight="semibold" color={pr ? pr.iconBlue : th.text} style={{ lineHeight: 22 }}>{t.hs_mediaCta}</Txt>
          <Ionicons name="arrow-forward" size={16} color={pr ? pr.iconBlue : th.text} />
        </View>
      </View>
    </>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  )), [th, t, wide]);

  const pairRow = useMemo(() => (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      {pair.map((it) => card(it, { flex: 1, minHeight: 140, padding: 16, justifyContent: 'space-between', gap: 10 }, (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            {bubble(it.icon, 48, it.hue)}
            <Ionicons name="arrow-forward" size={18} color={th.textFaint} />
          </View>
          <View>
            <Txt size={17} weight="bold" style={{ lineHeight: 28 }}>{it.label}</Txt>
            <Txt size={13} color={th.textDim} style={{ lineHeight: 21 }} numberOfLines={2}>{it.sub}</Txt>
          </View>
        </>
      )))}
    </View>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [th, t]);

  // the sections below the stage: static during a session, so they are not re-rendered by engine updates
  const lower = useMemo(() => (
    <>
      {heading(t.h_main)}
      <View style={{ gap: 12 }}>
        {!wide && mediaTile}
        {!wide && pairRow}
        {/* three compact sections */}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {compact.map((it) => card(it, { flex: 1, minHeight: mid ? 96 : 128, paddingVertical: 14, paddingHorizontal: mid ? 14 : 8, alignItems: 'center', justifyContent: mid ? 'flex-start' : 'center', gap: mid ? 12 : 8, flexDirection: mid ? 'row' : 'column' }, (
            <>
              {bubble(it.icon, 46, it.hue)}
              <View style={{ flex: mid ? 1 : undefined, alignItems: mid ? 'flex-start' : 'center' }}>
                <Txt size={14} weight="semibold" center={!mid} style={{ lineHeight: 23 }}>{it.label}</Txt>
                {mid ? <Txt size={12} color={th.textDim} numberOfLines={2} style={{ lineHeight: 19 }}>{it.sub}</Txt> : null}
              </View>
            </>
          )))}
        </View>
      </View>

      {heading(t.h_more)}
      <View testID="hub-extra" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {extra.map((it) => (
          <Pressable key={it.id} testID={`hub-${it.id}`} accessibilityRole="button" accessibilityLabel={it.label} onPress={press(it.id)}
            style={({ pressed }) => [glassStyle(th), { flexBasis: wide ? '15%' : mid ? '30%' : '30%', flexGrow: 1, minHeight: 100, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 6, borderRadius: RADIUS.md + 4, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }, pressTransition]}>
            {bubble(it.icon, 42, it.hue)}
            <Txt size={13} weight="medium" center numberOfLines={2} style={{ lineHeight: 21 }}>{it.label}</Txt>
          </Pressable>
        ))}
      </View>
    </>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [th, t, wide, mid, online, mediaTile, pairRow]);

  return (
    <ScrollView testID="home" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: inset + 12, gap: 18, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
      {/* brand row: mark, name, discreet connection dot, interface-language switch, profile */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: width < 430 ? 8 : 10 }}>
        {width >= 380 && <BrandMark size={width < 430 ? 32 : 38} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={19} weight="bold" testID="app-name" numberOfLines={1} style={{ lineHeight: 25, letterSpacing: 0.2 }}>Khmer Live</Txt>
          <View testID="conn" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={[{ width: 7, height: 7, borderRadius: 4, backgroundColor: online ? (pr ? PRISM.aqua : th.success) : th.warn }, webS(pr && online ? { boxShadow: `0 0 8px ${PRISM.aqua}` } : {})]} />
            <Txt size={12} color={th.textDim} style={{ lineHeight: 18 }} numberOfLines={1}>{online ? t.h_online : t.h_offline}</Txt>
          </View>
        </View>
        {onUi && <LangSwitch value={ui} onChange={onUi} label={t.s_language} />}
        <Pressable testID="hub-profile" accessibilityRole="button" accessibilityLabel={t.nav_profile} onPress={press('settings')} style={({ pressed }) => [glassStyle(th), { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 }]}>
          <Ionicons name="person-outline" size={22} color={th.text} />
        </Pressable>
      </View>

      <View style={{ gap: 2, paddingHorizontal: 2 }}>
        <Txt size={15} color={th.textDim}>{greeting}</Txt>
        <Txt testID="home-heading" size={wide ? 34 : 28} weight="bold" style={{ letterSpacing: -0.3 }}>{t.h_heading}</Txt>
      </View>

      {unfinished && (
        <Banner testID="unfinished" tone="warn" text={`${t.unfinished}: ${unfinished}`}>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Button testID="unfinished-continue" label={t.continueMeeting} icon="play" onPress={onContinue} />
            <Button testID="unfinished-finish" kind="ghost" label={t.finishMeeting} icon="checkmark" onPress={onFinish} />
          </View>
        </Banner>
      )}

      {wide ? (
        <View style={{ flexDirection: 'row', gap: 18, alignItems: 'stretch' }}>
          {stage}
          <View style={{ flex: 1, gap: 14 }}>
            <QuickText onSubmit={submitQuick} onOpen={openText} />
            {mediaTile}
            {pairRow}
          </View>
        </View>
      ) : (
        <>
          {stage}
          <QuickText onSubmit={submitQuick} onOpen={openText} />
        </>
      )}

      {snap.problem && (
        <Banner testID="problem" tone="error" text={t[`p_${snap.problem}` as const]} />
      )}
      {snap.problem === 'mic_blocked' && native.canOpenSettings() && (
        <Button testID="problem-android-settings" kind="ghost" icon="settings-outline" label={t.pm_openAndroid} onPress={() => native.openAppSettings('app')} />
      )}

      {lower}
    </ScrollView>
  );
}

/**
 * 4.1 quick text box (the owner approved immediate text translation on the home screen): a language
 * pair with an animated swap, a text field, Paste (clipboard read only on that tap) and Translate. It
 * sends nothing itself: Translate opens the text translator with the text and languages, which then
 * follows all its usual rules (one request, cache, offline answers, styles).
 */
const QuickText = memo(function QuickText({ onSubmit, onOpen }: { onSubmit?: (text: string, src: string, tgt: string) => void; onOpen: () => void }) {
  const th = useTheme();
  const { t, ui } = useT();
  const pr = th.prism;
  const [text, setText] = useState('');
  const [src, setSrc] = useState('auto');
  const [tgt, setTgt] = useState('km');
  const [note, setNote] = useState('');
  const turn = useRef(new Animated.Value(0)).current;
  const swap = () => {
    tap();
    // automatic detection cannot be a target: auto → Khmer becomes Khmer → English
    const from = src === 'auto' ? (tgt === 'km' ? 'en' : 'km') : src;
    setSrc(tgt); setTgt(from === tgt ? (tgt === 'km' ? 'en' : 'km') : from);
    if (!th.reduceMotion) { turn.setValue(0); Animated.spring(turn, { toValue: 1, ...SPRING.snappy, useNativeDriver: Platform.OS !== 'web' }).start(); }
  };
  const go = () => { const x = text.trim(); if (!x) { onOpen(); return; } tap(); onSubmit?.(x, src, tgt); };
  const paste = async () => {
    setNote('');
    const r = await pasteFromClipboard();
    if (r.ok) setText(r.text.slice(0, 5000)); else setNote(r.reason === 'empty' ? t.qt_pasteEmpty : t.qt_pasteDenied);
  };
  const pill = (code: string, id: string) => (
    <Pressable testID={id} accessibilityRole="button" accessibilityLabel={code === 'auto' ? t.auto : langLabel(code, ui)} onPress={onOpen}
      style={({ pressed }) => [{ flex: 1, minHeight: 44, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, backgroundColor: th.raised, opacity: pressed ? 0.8 : 1 }]}>
      <Txt size={15} weight="semibold" numberOfLines={1} style={{ lineHeight: 22 }}>{code === 'auto' ? t.auto : langLabel(code, ui)}</Txt>
    </Pressable>
  );
  return (
    <Glass testID="quick-text" radius={RADIUS.lg} style={{ padding: 14, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="text-outline" size={18} color={pr ? pr.iconViolet : th.accentStrong} />
          <Txt size={15} weight="bold">{t.qt_title}</Txt>
        </View>
        <Pressable testID="hub-text" accessibilityRole="button" accessibilityLabel={t.qt_open} onPress={onOpen} hitSlop={8}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 8, opacity: pressed ? 0.7 : 1 })}>
          <Txt size={13} weight="semibold" color={pr ? pr.iconBlue : th.accentStrong}>{t.f_text}</Txt>
          <Ionicons name="open-outline" size={16} color={pr ? pr.iconBlue : th.accentStrong} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {pill(src, 'quick-src')}
        <Pressable testID="quick-text-swap" accessibilityRole="button" accessibilityLabel={t.qt_swap} onPress={swap}
          style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accent, opacity: pressed ? 0.85 : 1 }, primaryFill(th)]}>
          <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}>
            <Ionicons name="swap-horizontal" size={22} color={th.accentText} />
          </Animated.View>
        </Pressable>
        {pill(tgt, 'quick-tgt')}
      </View>
      <View style={[{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, borderRadius: RADIUS.md, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, backgroundColor: th.dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.75)', borderWidth: 1, borderColor: th.border }]}>
        <TextInput testID="quick-text-input" value={text} onChangeText={setText} placeholder={t.qt_placeholder} placeholderTextColor={th.textFaint} multiline maxLength={5000}
          accessibilityLabel={t.qt_title} onSubmitEditing={go} blurOnSubmit
          style={[{ flex: 1, minHeight: 44, maxHeight: 120, color: th.text, fontFamily: font.regular, fontSize: Math.round(17 * th.textScale), lineHeight: lh(Math.round(17 * th.textScale)), paddingVertical: 6 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]} />
        {!text ? (
          <Pressable testID="quick-text-paste" accessibilityRole="button" accessibilityLabel={t.qt_paste} onPress={() => void paste()}
            style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 12, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: th.raised, opacity: pressed ? 0.8 : 1 })}>
            <Txt size={14} weight="semibold" style={{ lineHeight: 22 }}>{t.qt_paste}</Txt>
          </Pressable>
        ) : (
          <Pressable testID="quick-text-go" accessibilityRole="button" accessibilityLabel={t.qt_go} onPress={go}
            style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accent, opacity: pressed ? 0.85 : 1 }, primaryFill(th, true)]}>
            <Ionicons name="arrow-forward" size={22} color={th.accentText} />
          </Pressable>
        )}
      </View>
      {note ? <Txt testID="quick-text-note" size={13} color={th.warn}>{note}</Txt> : null}
    </Glass>
  );
});
