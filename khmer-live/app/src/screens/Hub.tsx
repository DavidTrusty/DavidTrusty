import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import type { Snapshot, TranslatorClient } from '../engine/TranslatorClient';
import { langLabel, useT } from '../i18n';
import { RADIUS, TOUCH, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Button, Glass, Txt, glassStyle, type IconName } from '../ui/kit';
import { useNavInset } from '../ui/Nav';
import { Orb, type OrbState } from '../ui/Orb';

export type Section =
  | 'conversation' | 'meeting' | 'media' | 'library' | 'assistant' | 'camera'
  | 'calendar' | 'audio' | 'text' | 'screenshot' | 'travel' | 'briefing';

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

/**
 * HOME — Hybrid Glass. Brand, one sentence, the interpreter orb on the titanium panel with the one
 * big Start button (it listens and translates any foreign speech into Khmer, right here), and the
 * six main features. Everything else is one tap away under "More" (progressive disclosure).
 */
export function Hub({ open, snap, client, onToggle, onLevel, unfinished, onContinue, onFinish, onVoiceCommand, briefingCard }: {
  open: (s: Section) => void;
  snap: Snapshot;
  client: TranslatorClient;
  onToggle: () => void;
  onLevel: (fn: (l: number) => void) => () => void;
  unfinished: string | null;
  onContinue: () => void;
  onFinish: () => void;
  onVoiceCommand?: () => void;
  briefingCard?: React.ReactNode;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const { width } = useWindowDimensions();
  const inset = useNavInset();
  const wide = width >= 760;
  const [more, setMore] = useState(false);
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

  const main: { id: Section; icon: IconName; label: string }[] = [
    { id: 'conversation', icon: 'chatbubbles-outline', label: t.f_conversation },
    { id: 'media', icon: 'play-circle-outline', label: t.f_media },
    { id: 'meeting', icon: 'people-outline', label: t.f_meeting },
    { id: 'assistant', icon: 'sparkles-outline', label: t.f_assistant },
    { id: 'camera', icon: 'camera-outline', label: t.f_camera },
    { id: 'library', icon: 'document-text-outline', label: t.f_documents },
  ];
  const extra: { id: Section; icon: IconName; label: string }[] = [
    { id: 'calendar', icon: 'calendar-outline', label: t.f_calendar },
    { id: 'audio', icon: 'mic-circle-outline', label: t.f_audio },
    { id: 'text', icon: 'text-outline', label: t.f_text },
    { id: 'screenshot', icon: 'image-outline', label: t.f_screenshot },
    { id: 'travel', icon: 'airplane-outline', label: t.f_travel },
    { id: 'briefing', icon: 'newspaper-outline', label: t.f_briefing },
  ];
  const tile = (it: { id: Section; icon: IconName; label: string }, small = false) => (
    <Pressable
      key={it.id}
      testID={`hub-${it.id}`}
      accessibilityRole="button"
      accessibilityLabel={it.label}
      onPress={() => { tap(); open(it.id); }}
      style={({ pressed }) => [glassStyle(th), {
        width: small ? (wide ? '15.5%' : '31%') : wide ? '31.6%' : '31%', minHeight: small ? 92 : 112, borderRadius: RADIUS.lg,
        alignItems: 'center', justifyContent: 'center', gap: 6, padding: 10, opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.98 : 1 }],
      }]}
    >
      <View style={{ width: small ? 40 : 50, height: small ? 40 : 50, borderRadius: small ? 14 : 17, backgroundColor: th.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={it.icon} size={small ? 21 : 26} color={th.accentStrong} />
      </View>
      <Txt size={small ? 13 : 15} weight="semibold" center numberOfLines={2}>{it.label}</Txt>
    </Pressable>
  );

  return (
    <ScrollView testID="home" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: inset + 10, gap: 16, maxWidth: 960, width: '100%', alignSelf: 'center' }}>
      {/* brand */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: th.hero.bg, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: th.hero.border }}>
          <Ionicons name="language" size={22} color={th.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt size={22} weight="bold" testID="app-name" style={{ lineHeight: 28 }}>Khmer Live</Txt>
          <Txt size={13} color={th.textDim} style={{ lineHeight: 20 }}>{greeting}</Txt>
        </View>
        {onVoiceCommand && (
          <Pressable testID="voice-command" accessibilityRole="button" accessibilityLabel={t.vc_button} onPress={() => { tap(); onVoiceCommand(); }} style={[{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' }, glassStyle(th)]}>
            <Ionicons name="mic-outline" size={24} color={th.accentStrong} />
          </Pressable>
        )}
      </View>
      <Txt testID="home-heading" size={26} weight="bold" style={{ marginTop: -4 }}>{t.h_heading}</Txt>

      {unfinished && (
        <Banner testID="unfinished" tone="warn" text={`${t.unfinished}: ${unfinished}`}>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Button testID="unfinished-continue" label={t.continueMeeting} icon="play" onPress={onContinue} />
            <Button testID="unfinished-finish" kind="ghost" label={t.finishMeeting} icon="checkmark" onPress={onFinish} />
          </View>
        </Banner>
      )}

      {/* the interpreter panel */}
      <Glass tone="hero" radius={RADIUS.xl} testID="interpreter" style={{ padding: 18, alignItems: 'center', gap: 12, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch', justifyContent: 'center', flexWrap: 'wrap' }}>
          <View testID="lang-detected" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.raised, borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 4 }}>
            <Ionicons name="globe-outline" size={16} color={p.accent} />
            <Txt size={14} weight="semibold" color={p.text} testID="lang-label">{snap.lang && snap.lang !== 'km' ? langLabel(snap.lang, ui) : t.auto}</Txt>
          </View>
          <Ionicons name="arrow-forward" size={16} color={p.textDim} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: p.accent, borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 4 }}>
            <Txt size={14} weight="bold" color={p.accentText}>{t.khmer}</Txt>
          </View>
          {out === 'bluetooth' || out === 'wired' ? (
            <View testID="route-chip" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8 }}>
              <Ionicons name="headset-outline" size={16} color={p.accent} />
              <Txt size={12} color={p.textDim} numberOfLines={1}>{snap.route?.outputName || t.headphonesOn}</Txt>
            </View>
          ) : null}
        </View>
        <Orb state={state} subscribe={onLevel} size={wide ? 230 : 196} onPress={onToggle} testID="orb" label={on ? t.stop : t.start} />
        <Txt testID="state-label" size={17} weight="semibold" color={state === 'error' ? th.danger : p.accent}>{stateLabel[state]}</Txt>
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
          style={({ pressed }) => ({
            alignSelf: 'stretch', maxWidth: 440, width: '100%', minHeight: 64, borderRadius: RADIUS.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
            backgroundColor: on ? th.recording : p.accent, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.985 : 1 }],
          })}
        >
          <Ionicons name={on ? 'stop' : 'mic'} size={26} color={on ? '#FFFFFF' : p.accentText} />
          <Txt testID="main-button-label" size={19} weight="bold" color={on ? '#FFFFFF' : p.accentText}>{on ? t.stop : t.start}</Txt>
        </Pressable>
      </Glass>

      {snap.problem && (
        <Banner testID="problem" tone="error" text={t[`p_${snap.problem}` as const]} />
      )}

      {briefingCard}

      <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.4, paddingHorizontal: 4 }}>{t.h_main}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>{main.map((m) => tile(m))}</View>

      <Pressable testID="hub-more" accessibilityRole="button" onPress={() => { tap(); setMore((v) => !v); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 4 }}>
        <Txt size={14} weight="semibold" color={th.accentStrong}>{more ? t.h_less : t.h_more}</Txt>
        <Ionicons name={more ? 'chevron-up' : 'chevron-down'} size={16} color={th.accentStrong} />
      </Pressable>
      {more && <View testID="hub-extra" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>{extra.map((m) => tile(m, true))}</View>}
    </ScrollView>
  );
}
