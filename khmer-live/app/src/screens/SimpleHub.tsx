import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, View, useWindowDimensions, type ViewStyle } from 'react-native';
import type { Snapshot, TranslatorClient } from '../engine/TranslatorClient';
import { langLabel, useT } from '../i18n';
import { RADIUS, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, LangSwitch, Txt, glassStyle, type IconName } from '../ui/kit';
import { useNavInset } from '../ui/Nav';
import { Orb, type OrbState } from '../ui/Orb';
import { orbState, useOnline, type Section } from './Hub';

/**
 * SIMPLE MODE (3.3) — the everyday home for an older listener: status line, the orb (tap = translate
 * right here, with automatic language detection), the latest Khmer sentence in large type, and three
 * large actions. Everything else is one tap away in Full mode. No feature is removed; only hidden.
 */
export function SimpleHub({ open, snap, client, onToggle, onLevel, onUi, onFull }: {
  open: (s: Section) => void;
  snap: Snapshot;
  client: TranslatorClient;
  onToggle: () => void;
  onLevel: (fn: (l: number) => void) => () => void;
  onUi: (v: 'km' | 'en') => void;
  onFull: () => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const { width, height } = useWindowDimensions();
  const short = height < 780 && !(width >= 760);
  const inset = useNavInset();
  const online = useOnline();
  const wide = width >= 760;
  const [voice, setVoice] = useState<'speaking' | 'generating' | 'idle'>('idle');
  const on = snap.phase !== 'off';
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
  const lastLine = [...snap.lines].reverse().find((l) => l.text);
  const webS = (x: object) => (Platform.OS === 'web' ? (x as ViewStyle) : null);
  const micOn = on && snap.phase !== 'paused';
  const actions: { id: Section; icon: IconName; label: string; sub: string }[] = [
    { id: 'interpreter', icon: 'ear-outline', label: t.sh_interpreter, sub: t.hs_interpreter },
    { id: 'media', icon: 'play', label: t.sh_media, sub: t.hs_media },
    { id: 'conversation', icon: 'chatbubbles-outline', label: t.sh_conversation, sub: t.hs_conversation },
  ];

  return (
    <ScrollView testID="simple-home" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: inset + 12, gap: short ? 12 : 16, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
      {/* status line: connection + microphone, language switch, settings */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View testID="conn" style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: online ? th.success : th.warn }} />
            <Txt size={15} weight="semibold" numberOfLines={1} style={{ lineHeight: 22 }}>{online ? t.h_online : t.h_offline}</Txt>
          </View>
          <View testID="mic-status" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name={micOn ? 'mic' : 'mic-off-outline'} size={15} color={micOn ? th.recording : th.textDim} />
            <Txt size={14} color={th.textDim} numberOfLines={1} style={{ lineHeight: 20 }}>{micOn ? t.sh_micOn : t.sh_micOff}</Txt>
          </View>
        </View>
        <LangSwitch value={ui} onChange={onUi} label={t.s_language} />
        <Pressable testID="simple-settings" accessibilityRole="button" accessibilityLabel={t.settings} onPress={() => { tap(); open('settings'); }}
          style={({ pressed }) => [glassStyle(th), { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 }]}>
          <Ionicons name="settings-outline" size={23} color={th.text} />
        </Pressable>
      </View>

      {/* the stage: language, orb, state, latest Khmer sentence, one big button */}
      <View testID="interpreter" style={[glassStyle(th, 'hero'), { borderRadius: RADIUS.xl, paddingHorizontal: 16, paddingTop: short ? 12 : 18, paddingBottom: short ? 14 : 20, alignItems: 'center', gap: short ? 4 : 8, overflow: 'hidden' }]}>
        <View testID="lang-detected" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: p.raised, borderRadius: RADIUS.pill, paddingHorizontal: 16, paddingVertical: 7 }}>
          <Ionicons name={snap.lang && snap.lang !== 'km' ? 'globe' : 'sparkles-outline'} size={18} color={p.text} />
          <Txt size={17} weight="semibold" color={p.text} testID="lang-label" style={{ lineHeight: 24 }}>{snap.lang && snap.lang !== 'km' ? langLabel(snap.lang, ui) : t.auto}</Txt>
          <Ionicons name="arrow-forward" size={16} color={p.textDim} />
          <Txt size={17} weight="bold" color={p.text} style={{ lineHeight: 24 }}>{t.khmer}</Txt>
        </View>
        <Orb state={state} subscribe={onLevel} size={wide ? 280 : short ? 168 : Math.min(230, width - 120)} onPress={onToggle} testID="orb" label={on ? t.stop : t.start} />
        <Txt testID="state-label" size={21} weight="bold" color={state === 'error' ? th.danger : p.text} center style={{ marginTop: -6 }}>{stateLabel[state]}</Txt>
        {on && lastLine ? (
          <Txt testID="home-subtitle" size={24} weight="semibold" color={p.text} center numberOfLines={4} style={{ lineHeight: 40, paddingHorizontal: 4 }}>{lastLine.text}</Txt>
        ) : null}
        {snap.simulated && on && (
          <View testID="simulated-banner" style={{ backgroundColor: '#F2C46D', borderRadius: 12, paddingVertical: 3, paddingHorizontal: 12 }}>
            <Txt size={13} weight="semibold" color="#111317" center>{t.simulated}</Txt>
          </View>
        )}
        <Pressable testID="main-button" accessibilityRole="button" accessibilityLabel={on ? t.stop : t.start} onPress={onToggle}
          style={({ pressed }) => [{
            alignSelf: 'stretch', minHeight: short ? 64 : 74, marginTop: short ? 4 : 8, borderRadius: RADIUS.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
            backgroundColor: on ? th.recording : p.accent, opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.985 : 1 }],
          }, webS({ boxShadow: on ? '0 10px 26px rgba(214,58,58,0.30)' : `0 12px 28px ${th.dark ? 'rgba(0,0,0,0.45)' : 'rgba(17,17,17,0.22)'}` })]}>
          <Ionicons name={on ? 'stop' : 'mic'} size={30} color={on ? '#FFFFFF' : p.accentText} />
          <Txt testID="main-button-label" size={22} weight="bold" color={on ? '#FFFFFF' : p.accentText}>{on ? t.stop : t.start}</Txt>
        </Pressable>
      </View>

      {snap.problem && <Banner testID="problem" tone="error" text={t[`p_${snap.problem}` as const]} />}

      {/* three large actions, side by side so they are visible without scrolling */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {actions.map((a) => (
          <Pressable key={a.id} testID={`hub-${a.id}`} accessibilityRole="button" accessibilityLabel={`${a.label}. ${a.sub}`} onPress={() => { tap(); open(a.id); }}
            style={({ pressed }) => [glassStyle(th), { flex: 1, minWidth: 0, borderRadius: RADIUS.lg, minHeight: short ? 112 : 132, paddingHorizontal: 4, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', gap: 8, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.975 : 1 }] }]}>
            <View style={{ width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: a.id === 'media' ? th.accent : th.accentSoft }}>
              <Ionicons name={a.icon} size={27} color={a.id === 'media' ? th.accentText : th.accentStrong} style={a.id === 'media' ? { marginLeft: 3 } : undefined} />
            </View>
            <Txt size={wide ? 19 : 15} weight="bold" center numberOfLines={2} style={{ lineHeight: wide ? 30 : 24 }}>{a.label}</Txt>
          </Pressable>
        ))}
      </View>

      <Pressable testID="simple-to-full" accessibilityRole="button" onPress={() => { tap(); onFull(); }}
        style={({ pressed }) => ({ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 18, opacity: pressed ? 0.7 : 1 })}>
        <Ionicons name="apps-outline" size={20} color={th.textDim} />
        <Txt size={16} weight="semibold" color={th.textDim}>{t.m_toFull}</Txt>
      </Pressable>
    </ScrollView>
  );
}
