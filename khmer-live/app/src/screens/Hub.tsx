import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, View, useWindowDimensions, type ViewStyle } from 'react-native';
import type { Snapshot, TranslatorClient } from '../engine/TranslatorClient';
import { langLabel, useT } from '../i18n';
import { RADIUS, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Button, Glass, LangSwitch, Txt, glassStyle, bubbleFill, type IconName } from '../ui/kit';
import { useNavInset } from '../ui/Nav';
import { BrandMark, Orb, type OrbState } from '../ui/Orb';

export type Section =
  | 'interpreter' | 'conversation' | 'media' | 'meeting' | 'camera' | 'audio'
  | 'text' | 'travel' | 'history' | 'language' | 'library' | 'settings' | 'screenshot'
  // archived in 3.1 (FEATURES in src/features.ts): not shown on the home screen
  | 'assistant' | 'calendar' | 'briefing';

/** Map what the engine reports to what the orb shows. Nothing is shown that did not happen. */
export function orbState(snap: Snapshot, voice: 'speaking' | 'generating' | 'idle'): OrbState {
  if (snap.problem) return 'error';
  switch (snap.phase) {
    case 'off': return 'idle';
    case 'paused': return 'paused';
    case 'reconnecting': case 'connecting': return 'reconnecting';
    case 'translating': return voice === 'speaking' ? 'speaking' : 'translating';
    case 'listening':
      if (voice === 'speaking') return 'speaking';
      if (voice === 'generating') return 'generating';
      return snap.liveSrc && !snap.lang ? 'detecting' : 'listening';
  }
}

/** Online/offline from the browser (the WebView in the native apps). */
export function useOnline(): boolean {
  const [on, setOn] = useState(() => (Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}

type Feature = { id: Section; icon: IconName; label: string; sub?: string };

/**
 * HOME — Monochrome Glass (3.2). Minimal brand row with a discreet connection dot, the heading, the
 * interpreter stage (language pill, the pearl orb, the state, the latest Khmer line and ONE large
 * Start button), then the six translation sections in three proportions (two large, one wide,
 * three compact) and the six secondary features in a single glass tray. Only translation features
 * live here; office-productivity features belong to the owner's separate PDF Meeting Assistant.
 */
export function Hub({ open, snap, client, onToggle, onLevel, unfinished, onContinue, onFinish, onVoiceCommand, onUi, onSimple }: {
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
  onSimple?: () => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const { width } = useWindowDimensions();
  const inset = useNavInset();
  const online = useOnline();
  const wide = width >= 760;
  const [voice, setVoice] = useState<'speaking' | 'generating' | 'idle'>('idle');
  const on = snap.phase !== 'off';

  // the voice state changes without a snapshot change (audio finishing): poll lightly while active
  useEffect(() => {
    if (!on) { setVoice('idle'); return; }
    const i = setInterval(() => setVoice(client.voiceState()), 300);
    return () => clearInterval(i);
  }, [on, client]);

  const state = orbState(snap, voice);
  const stateLabel: Record<OrbState, string> = {
    idle: t.ready, listening: t.listening, detecting: t.h_detecting, translating: t.translating, generating: t.h_generating,
    speaking: t.h_speaking, paused: t.paused, reconnecting: snap.phase === 'connecting' ? t.connecting : t.reconnecting, error: t.h_error,
  };
  const p = th.hero;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t.h_greetingMorning : hour < 17 ? t.h_greetingDay : t.h_greetingEvening;
  const lastLine = [...snap.lines].reverse().find((l) => l.text);
  const out = snap.route?.output;
  const webS = (x: object) => (Platform.OS === 'web' ? (x as ViewStyle) : null);

  const large: Feature[] = [
    { id: 'interpreter', icon: 'ear-outline', label: t.f_interpreter, sub: t.hs_interpreter },
    { id: 'conversation', icon: 'chatbubbles-outline', label: t.f_conversation2, sub: t.hs_conversation },
  ];
  const media: Feature = { id: 'media', icon: 'play', label: t.f_media, sub: t.hs_media };
  const compact: Feature[] = [
    { id: 'meeting', icon: 'people-outline', label: t.f_meetingTr },
    { id: 'camera', icon: 'scan-outline', label: t.f_cameraImage },
    { id: 'audio', icon: 'mic-circle-outline', label: t.f_audioMsg },
  ];
  const extra: Feature[] = [
    { id: 'text', icon: 'text-outline', label: t.f_text },
    { id: 'travel', icon: 'airplane-outline', label: t.f_travel },
    { id: 'history', icon: 'time-outline', label: t.f_trHistory },
    { id: 'language', icon: 'school-outline', label: t.f_language },
    { id: 'library', icon: 'document-text-outline', label: t.f_saved },
    { id: 'settings', icon: 'settings-outline', label: t.f_settings },
  ];
  const press = (id: Section) => () => { tap(); open(id); };
  const bubble = (icon: IconName, key: string, d: number) => (
    <View style={[{ width: d, height: d, borderRadius: d / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accentSoft }, webS({ backgroundImage: bubbleFill(th), boxShadow: th.sheen ? (th.dark ? 'inset 0 1px 0 rgba(255,255,255,0.08)' : 'inset 0 1px 0 #FFFFFF, 0 0 0 1px rgba(0,0,0,0.06)') : undefined })]}>
      <Ionicons name={icon} size={d * 0.46} color={th.accentStrong} />
    </View>
  );
  const card = (it: Feature, style: ViewStyle, children: ReactNode) => (
    <Pressable key={it.id} testID={`hub-${it.id}`} accessibilityRole="button" accessibilityLabel={it.label} onPress={press(it.id)}
      style={({ pressed }) => [glassStyle(th), { borderRadius: RADIUS.lg, opacity: pressed ? 0.8 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] }, style]}>
      {children}
    </Pressable>
  );
  const heading = (text: string) => (
    <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.6, paddingHorizontal: 6, textTransform: 'uppercase' }}>{text}</Txt>
  );

  return (
    <ScrollView testID="home" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: inset + 12, gap: 18, maxWidth: 960, width: '100%', alignSelf: 'center' }}>
      {/* brand row: mark, name, discreet connection dot, interface-language switch, profile */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: width < 380 ? 8 : 10 }}>
        {width >= 380 && <BrandMark size={36} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={19} weight="bold" testID="app-name" numberOfLines={1} style={{ lineHeight: 25 }}>Khmer Live</Txt>
          <View testID="conn" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: online ? th.success : th.warn }} />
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
        <Txt testID="home-heading" size={wide ? 32 : 28} weight="bold" style={{ letterSpacing: -0.3 }}>{t.h_heading}</Txt>
      </View>

      {unfinished && (
        <Banner testID="unfinished" tone="warn" text={`${t.unfinished}: ${unfinished}`}>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Button testID="unfinished-continue" label={t.continueMeeting} icon="play" onPress={onContinue} />
            <Button testID="unfinished-finish" kind="ghost" label={t.finishMeeting} icon="checkmark" onPress={onFinish} />
          </View>
        </Banner>
      )}

      {/* the interpreter stage */}
      <Glass tone="hero" radius={RADIUS.xl} testID="interpreter" style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 18, alignItems: 'center', gap: 6, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: onVoiceCommand ? 'flex-start' : 'center', flexWrap: 'wrap', minHeight: 44 }}>
          <View testID="lang-detected" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.raised, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 6 }}>
            <Ionicons name={snap.lang && snap.lang !== 'km' ? 'globe' : 'sparkles-outline'} size={16} color={p.text} />
            <Txt size={15} weight="semibold" color={p.text} testID="lang-label" style={{ lineHeight: 22 }}>{snap.lang && snap.lang !== 'km' ? langLabel(snap.lang, ui) : t.auto}</Txt>
          </View>
          <Ionicons name="arrow-forward" size={16} color={p.textDim} />
          <View testID="lang-target" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.accent, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 6 }}>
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
        <Orb state={state} subscribe={onLevel} size={wide ? 250 : 220} onPress={onToggle} testID="orb" label={on ? t.stop : t.start} />
        <Txt testID="state-label" size={17} weight="semibold" color={state === 'error' ? th.danger : p.textDim} style={{ marginTop: -8 }}>{stateLabel[state]}</Txt>
        {on && lastLine ? (
          <Txt testID="home-subtitle" size={20} weight="semibold" color={p.text} center numberOfLines={3} style={{ paddingHorizontal: 6 }}>{lastLine.text}</Txt>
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
            alignSelf: 'center', maxWidth: 460, width: '100%', minHeight: 66, marginTop: 10, borderRadius: RADIUS.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
            backgroundColor: on ? th.recording : p.accent, opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.985 : 1 }],
          }, webS({ boxShadow: on ? '0 10px 26px rgba(214,58,58,0.30)' : th.sheen ? `0 12px 28px ${th.dark ? 'rgba(0,0,0,0.45)' : 'rgba(17,17,17,0.22)'}` : undefined })]}
        >
          <Ionicons name={on ? 'stop' : 'mic'} size={26} color={on ? '#FFFFFF' : p.accentText} />
          <Txt testID="main-button-label" size={19} weight="bold" color={on ? '#FFFFFF' : p.accentText}>{on ? t.stop : t.start}</Txt>
        </Pressable>
      </Glass>

      {snap.problem && (
        <Banner testID="problem" tone="error" text={t[`p_${snap.problem}` as const]} />
      )}

      {heading(t.h_main)}
      <View style={{ gap: 12 }}>
        {/* two large sections */}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {large.map((it) => card(it, { flex: 1, minHeight: 150, padding: 16, justifyContent: 'space-between', gap: 10 }, (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                {bubble(it.icon, it.id, 50)}
                <Ionicons name="arrow-forward" size={18} color={th.textFaint} />
              </View>
              <View>
                <Txt size={17} weight="bold" style={{ lineHeight: 28 }}>{it.label}</Txt>
                <Txt size={13} color={th.textDim} style={{ lineHeight: 21 }}>{it.sub}</Txt>
              </View>
            </>
          )))}
        </View>
        {/* live media: one wide card with a small sound-wave, the most used feature */}
        {card(media, { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, minHeight: 96 }, (
          <>
            <View style={[{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accent }, webS({ boxShadow: th.sheen ? `0 8px 18px ${th.dark ? 'rgba(0,0,0,0.4)' : 'rgba(17,17,17,0.20)'}` : undefined })]}>
              <Ionicons name="play" size={26} color={th.accentText} style={{ marginLeft: 3 }} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt size={17} weight="bold" style={{ lineHeight: 28 }}>{media.label}</Txt>
              <Txt size={13} color={th.textDim} style={{ lineHeight: 21 }} numberOfLines={2}>{media.sub}</Txt>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 34 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {[10, 22, 14, 30, 18, 26, 12].map((h, i) => (
                <View key={i} style={[{ width: 4, height: h, borderRadius: 2, backgroundColor: th.accentStrong, opacity: 0.25 + (i % 3) * 0.18 }]} />
              ))}
            </View>
          </>
        ))}
        {/* three compact sections */}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {compact.map((it) => card(it, { flex: 1, minHeight: 118, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', gap: 8 }, (
            <>
              {bubble(it.icon, it.id, 46)}
              <Txt size={14} weight="semibold" center style={{ lineHeight: 23 }}>{it.label}</Txt>
            </>
          )))}
        </View>
      </View>

      {heading(t.h_more)}
      <Glass testID="hub-extra" radius={RADIUS.lg} style={{ flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 10, paddingHorizontal: 6 }}>
        {extra.map((it) => (
          <Pressable key={it.id} testID={`hub-${it.id}`} accessibilityRole="button" accessibilityLabel={it.label} onPress={press(it.id)}
            style={({ pressed }) => ({ width: wide ? '16.66%' : '33.33%', minHeight: 96, alignItems: 'center', justifyContent: 'flex-start', gap: 6, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 18, opacity: pressed ? 0.7 : 1 })}>
            {bubble(it.icon, it.id, 44)}
            <Txt size={13} weight="medium" center style={{ lineHeight: 21 }}>{it.label}</Txt>
          </Pressable>
        ))}
      </Glass>
      {onSimple && (
        <Pressable testID="hub-to-simple" accessibilityRole="button" onPress={() => { tap(); onSimple(); }}
          style={({ pressed }) => ({ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 18, opacity: pressed ? 0.7 : 1 })}>
          <Ionicons name="contract-outline" size={20} color={th.textDim} />
          <Txt size={15} weight="semibold" color={th.textDim}>{t.m_toSimple}</Txt>
        </Pressable>
      )}
    </ScrollView>
  );
}
