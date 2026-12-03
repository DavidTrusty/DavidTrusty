import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import type { Direction } from '../core/protocol';
import type { Snapshot } from '../engine/TranslatorClient';
import { PARTNER_LANGS, langLabel, useT } from '../i18n';
import type { AppSettings } from '../store';
import { TOUCH, useTheme } from '../theme';
import { IconButton, ScreenHeader, Segmented, Txt } from '../ui/kit';
import { Waveform } from '../ui/Waveform';
import { when } from './Usage';

/**
 * Two-way conversation, like an interpreter standing beside you. Nobody presses anything while
 * talking: Khmer is translated into the other person's language, anything else into Khmer.
 * The other person's words are on the left, the user's own on the right; each bubble shows what
 * was said (small) and its translation (large).
 */
export function Conversation({ snap, settings, update, onToggle, onPause, onResume, onLevel, onBack, dismissProblem, openUsage }: {
  snap: Snapshot; settings: AppSettings; update: (p: Partial<AppSettings>) => void; onToggle: () => void; onPause: () => void; onResume: () => void;
  onLevel: (fn: (l: number) => void) => () => void; onBack: () => void; dismissProblem: () => void; openUsage: () => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const [picking, setPicking] = useState(false);
  const on = snap.phase !== 'off';
  const narrow = useWindowDimensions().width < 400;
  useEffect(() => { ref.current?.scrollToEnd({ animated: true }); }, [snap.lines]);

  // the other person's language: chosen by hand, or the one last heard
  const heard = snap.lang && snap.lang !== 'km' ? snap.lang : [...snap.lines].reverse().find((l) => l.srcLang !== 'km')?.srcLang;
  const partner = settings.partnerLang !== 'auto' ? settings.partnerLang : heard;
  const partnerName = partner ? langLabel(partner, ui) : t.c_auto;
  const state = snap.phase === 'listening' ? t.listening : snap.phase === 'translating' ? t.translating : snap.phase === 'paused' ? t.paused : snap.phase === 'connecting' ? t.connecting : snap.phase === 'reconnecting' ? t.reconnecting : t.ready;
  const notice = snap.notice ? t[`n_${snap.notice}` as const] : null;

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={narrow ? '' : t.hubConversation} onBack={onBack} right={
        <Pressable testID="conv-partner" onPress={() => setPicking((v) => !v)} accessibilityRole="button" style={{ minHeight: TOUCH, paddingHorizontal: 14, borderRadius: 16, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="globe-outline" size={20} color={th.turquoise} />
          <Txt size={15} weight="semibold" testID="conv-partner-label">{t.khmer} ⇄ {partnerName}</Txt>
        </Pressable>
      } />
      {picking && (
        <View testID="conv-partner-list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 18, paddingBottom: 8 }}>
          {['auto', ...PARTNER_LANGS].map((c) => {
            const sel = settings.partnerLang === c;
            return (
              <Pressable key={c} testID={`conv-lang-${c}`} onPress={() => { update({ partnerLang: c }); setPicking(false); }} style={{ minHeight: 48, paddingHorizontal: 16, borderRadius: 24, justifyContent: 'center', backgroundColor: sel ? th.accent : th.raised }}>
                <Txt size={16} weight={sel ? 'semibold' : 'medium'} color={sel ? th.accentText : th.text}>{c === 'auto' ? t.c_auto : langLabel(c, ui)}</Txt>
              </Pressable>
            );
          })}
        </View>
      )}
      {snap.problem && (
        <View testID="problem" style={{ marginHorizontal: 18, backgroundColor: th.dangerSoft, borderRadius: 18, padding: 14, gap: 8 }}>
          <Txt size={16} weight="medium">{t[`p_${snap.problem}` as const]}</Txt>
          {snap.resetAt ? <Txt size={15} weight="semibold" color={th.warn}>{t.availableAgain} {when(snap.resetAt)}</Txt> : null}
          <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {(snap.problem === 'free_exhausted' || snap.problem === 'limit') && <Pressable onPress={() => { dismissProblem(); openUsage(); }}><Txt color={th.accent} weight="semibold">{t.viewUsage}</Txt></Pressable>}
            <Pressable testID="problem-ok" onPress={dismissProblem}><Txt color={th.accent} weight="semibold">{t.ok}</Txt></Pressable>
          </View>
        </View>
      )}
      <ScrollView ref={ref} testID="conv-bubbles" style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', padding: 18, gap: 12 }}>
        {!snap.lines.length && <Txt size={18} color={th.textFaint} center style={{ marginVertical: 40 }}>{t.c_empty}</Txt>}
        {snap.lines.map((l) => {
          const mine = l.srcLang === 'km'; // the Khmer speaker
          return (
            <View key={l.id} testID={mine ? 'bubble-me' : 'bubble-them'} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: mine ? th.accentSoft : th.surface, borderColor: mine ? th.accent : th.border, borderWidth: 1, borderRadius: 20, borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6, paddingHorizontal: 14, paddingVertical: 8, gap: 2 }}>
              <Txt size={12} weight="semibold" color={mine ? th.accent : th.turquoise}>{mine ? t.c_you : langLabel(l.srcLang, ui)}</Txt>
              <Txt size={14 * settings.textSize} color={th.textDim} selectable>{l.src}</Txt>
              <View style={{ height: 1, backgroundColor: th.border, marginVertical: 2 }} />
              {l.failed ? <Txt size={15} color={th.warn}>{t.failedLine}</Txt> : <Txt size={21 * settings.textSize} weight="semibold" selectable>{l.text}{!l.done ? ' …' : ''}</Txt>}
            </View>
          );
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: 18, paddingBottom: 12, gap: 8 }}>
        {notice ? <Txt testID="notice" size={13} color={th.warn} center>{notice}</Txt> : null}
        <Segmented<Direction>
          testID="conv-direction"
          value={settings.direction}
          onChange={(direction) => update({ direction })}
          options={narrow
            ? [{ value: 'km', label: t.c_me }, { value: 'auto', label: t.c_auto }, { value: 'partner', label: t.c_them }]
            : [{ value: 'km', label: t.c_me, icon: 'person' }, { value: 'auto', label: t.c_auto, icon: 'sync' }, { value: 'partner', label: t.c_them, icon: 'people' }]}
        />
        <Txt size={12} color={th.textFaint} center>{t.c_dirHint}</Txt>
        <Waveform testID="waveform" subscribe={onLevel} active={on && snap.phase !== 'paused'} height={30} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Txt testID="state-label" size={15} weight="semibold" color={on ? th.accent : th.textDim} style={{ flex: 1 }} numberOfLines={1}>{state}</Txt>
          {on && (snap.phase === 'paused'
            ? <IconButton testID="resume" icon="play" label={t.resume} onPress={onResume} active compact />
            : <IconButton testID="pause" icon="pause" label={t.pause} onPress={onPause} compact />)}
          <Pressable testID="main-button" accessibilityRole="button" accessibilityLabel={on ? t.stop : t.start} onPress={onToggle} style={({ pressed }) => ({ minHeight: 72, paddingHorizontal: narrow ? 16 : 22, borderRadius: 36, backgroundColor: on ? th.danger : th.accent, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.8 : 1 })}>
            <Ionicons name={on ? 'stop' : 'mic'} size={30} color={on ? '#FFFFFF' : th.accentText} />
            <Txt testID="main-button-label" size={18} weight="bold" color={on ? '#FFFFFF' : th.accentText}>{on ? t.stop : t.start}</Txt>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
