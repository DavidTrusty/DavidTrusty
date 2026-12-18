import { noticeText } from '../ui/liveState';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import type { Direction } from '../core/protocol';
import type { Snapshot, TranslatorClient } from '../engine/TranslatorClient';
import { Orb } from '../ui/Orb';
import { Reveal } from '../ui/motion';
import { orbState, useVoiceState } from './Hub';
import { PARTNER_LANGS, langLabel, useT } from '../i18n';
import type { AppSettings } from '../store';
import { RADIUS, TOUCH, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { IconButton, ScreenHeader, Segmented, Txt, glassStyle, pressTransition, primaryFill } from '../ui/kit';
import { Waveform } from '../ui/Waveform';
import { when } from './Usage';

/**
 * Two-way conversation, like an interpreter standing beside you. Nobody presses anything while
 * talking: Khmer is translated into the other person's language, anything else into Khmer.
 * The other person's words are on the left, the user's own on the right; each bubble shows what
 * was said (small) and its translation (large).
 */
export function Conversation({ snap, settings, update, onToggle, onPause, onResume, onLevel, onBack, dismissProblem, openUsage, replayLine, canReplayLine, client }: {
  /** 4.1: the engine, for the orb's real voice state and level */
  client?: TranslatorClient;
  /** play one translated sentence again (kept in memory only) */
  replayLine?: (id: number) => void; canReplayLine?: (id: number) => boolean;
  snap: Snapshot; settings: AppSettings; update: (p: Partial<AppSettings>) => void; onToggle: () => void; onPause: () => void; onResume: () => void;
  onLevel: (fn: (l: number) => void) => () => void; onBack: () => void; dismissProblem: () => void; openUsage: () => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const [picking, setPicking] = useState(false);
  const on = snap.phase !== 'off';
  const voice = useVoiceState(client ?? ({ voiceState: () => 'idle' } as unknown as TranslatorClient), on && !!client);
  const output = useMemo(() => (client ? () => client.outputLevel() : undefined), [client]);
  const narrow = useWindowDimensions().width < 400;
  useEffect(() => { ref.current?.scrollToEnd({ animated: true }); }, [snap.lines]);

  // push-to-talk: the microphone only listens while the button is held; releasing it ends the
  // phrase at once (the engine's pause flushes it), so the translation starts without waiting
  const holding = useRef(false);
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ptt = settings.pushToTalk;
  useEffect(() => { if (ptt && snap.phase === 'listening' && !holding.current) onPause(); }, [ptt, snap.phase, onPause]);
  const pressIn = () => { if (releaseTimer.current) clearTimeout(releaseTimer.current); holding.current = true; onResume(); };
  const pressOut = () => { holding.current = false; releaseTimer.current = setTimeout(() => { if (!holding.current) onPause(); }, 600); };

  // the other person's language: chosen by hand, or the one last heard
  const heard = snap.lang && snap.lang !== 'km' ? snap.lang : [...snap.lines].reverse().find((l) => l.srcLang !== 'km')?.srcLang;
  const partner = settings.partnerLang !== 'auto' ? settings.partnerLang : heard;
  const partnerName = partner ? langLabel(partner, ui) : t.c_auto;
  const state = snap.phase === 'listening' ? t.listening : snap.phase === 'translating' ? t.translating : snap.phase === 'paused' ? t.paused : snap.phase === 'connecting' ? t.connecting : snap.phase === 'reconnecting' ? t.reconnecting : t.ready;
  const notice = snap.notice ? noticeText(snap, t) : null;

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={narrow ? '' : t.hubConversation} onBack={onBack} right={
        <Pressable testID="conv-partner" onPress={() => setPicking((v) => !v)} accessibilityRole="button" style={[glassStyle(th), { minHeight: TOUCH - 4, paddingHorizontal: 16, borderRadius: RADIUS.pill, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
          <Ionicons name="globe-outline" size={20} color={th.text} />
          <Txt size={15} weight="semibold" testID="conv-partner-label">{t.khmer} ⇄ {partnerName}</Txt>
        </Pressable>
      } />
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 18, paddingBottom: 8 }}>
        <Pressable testID="ff-toggle" accessibilityRole="switch" accessibilityState={{ checked: settings.faceToFace }} {...({ 'aria-checked': settings.faceToFace } as object)} onPress={() => update({ faceToFace: !settings.faceToFace })}
          style={[settings.faceToFace ? { backgroundColor: th.accent, borderColor: th.accent, borderWidth: 1 } : glassStyle(th), settings.faceToFace ? primaryFill(th) : null, { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46, paddingHorizontal: 14, borderRadius: RADIUS.pill }]}>
          <Ionicons name="swap-vertical" size={18} color={settings.faceToFace ? th.accentText : th.text} />
          <Txt size={14} weight="semibold" color={settings.faceToFace ? th.accentText : th.text}>{t.ff_toggle}</Txt>
        </Pressable>
        <Pressable testID="ptt-toggle" accessibilityRole="switch" accessibilityState={{ checked: ptt }} {...({ 'aria-checked': ptt } as object)} onPress={() => { const v = !ptt; update({ pushToTalk: v }); if (!v && snap.phase === 'paused') onResume(); }}
          style={[ptt ? { backgroundColor: th.accent, borderColor: th.accent, borderWidth: 1 } : glassStyle(th), ptt ? primaryFill(th) : null, { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46, paddingHorizontal: 14, borderRadius: RADIUS.pill }]}>
          <Ionicons name="hand-left-outline" size={18} color={ptt ? th.accentText : th.text} />
          <Txt size={14} weight="semibold" color={ptt ? th.accentText : th.text}>{t.ptt_toggle}</Txt>
        </Pressable>
      </View>
      {picking && (
        <View testID="conv-partner-list" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 18, paddingBottom: 8 }}>
          {['auto', ...PARTNER_LANGS].map((c) => {
            const sel = settings.partnerLang === c;
            return (
              <Pressable key={c} testID={`conv-lang-${c}`} onPress={() => { update({ partnerLang: c }); setPicking(false); }} style={[sel ? { backgroundColor: th.accent } : glassStyle(th), { minHeight: 48, paddingHorizontal: 18, borderRadius: 24, justifyContent: 'center' }]}>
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
            {(snap.problem === 'free_exhausted' || snap.problem === 'limit') && <Pressable onPress={() => { dismissProblem(); openUsage(); }}><Txt color={th.accentStrong} weight="semibold">{t.viewUsage}</Txt></Pressable>}
            <Pressable testID="problem-ok" onPress={dismissProblem}><Txt color={th.accentStrong} weight="semibold">{t.ok}</Txt></Pressable>
          </View>
        </View>
      )}
      {settings.faceToFace ? (
        <FaceToFace lines={snap.lines} size={settings.textSize} partnerName={partnerName} />
      ) : (
      <ScrollView ref={ref} testID="conv-bubbles" style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', padding: 18, gap: 12 }}>
        {!snap.lines.length && (
          <View style={{ alignItems: 'center', gap: 14, marginVertical: 30 }}>
            <View style={[glassStyle(th), { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' }]}>
              <Ionicons name="chatbubbles-outline" size={36} color={th.text} />
            </View>
            <Txt size={17} color={th.textDim} center style={{ maxWidth: 320 }}>{t.c_empty}</Txt>
          </View>
        )}
        {snap.lines.map((l) => {
          const mine = l.srcLang === 'km'; // the Khmer speaker
          return (
            <Reveal key={l.id} k={l.id} distance={10} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '92%' }}>
              {!mine && (
                <View style={[glassStyle(th), { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, th.prism ? { backgroundColor: th.prism.tintAqua, borderColor: th.prism.iconAqua } : null]}>
                  <Txt size={11} weight="bold" color={th.prism ? th.prism.iconAqua : undefined} style={{ lineHeight: 16 }}>{l.srcLang.slice(0, 2).toUpperCase()}</Txt>
                </View>
              )}
              <View testID={mine ? 'bubble-me' : 'bubble-them'} style={[mine ? { backgroundColor: th.accent } : glassStyle(th), mine ? primaryFill(th) : th.prism ? { borderLeftWidth: 3, borderLeftColor: th.prism.iconAqua } : null, { flexShrink: 1, borderRadius: 24, borderBottomRightRadius: mine ? 8 : 24, borderBottomLeftRadius: mine ? 24 : 8, paddingHorizontal: 16, paddingVertical: 10, gap: 2 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Txt size={12} weight="semibold" color={mine ? th.accentText : th.textDim} style={{ flex: 1, opacity: mine ? 0.75 : 1 }}>{mine ? t.c_you : langLabel(l.srcLang, ui)}</Txt>
                  {l.done && !l.failed && replayLine && canReplayLine?.(l.id) ? (
                    <Pressable testID="bubble-replay" accessibilityRole="button" accessibilityLabel={t.replay} hitSlop={10} onPress={() => { tap(); replayLine(l.id); }}>
                      <Ionicons name="volume-high-outline" size={17} color={mine ? th.accentText : th.textDim} style={{ opacity: 0.75 }} />
                    </Pressable>
                  ) : null}
                  {l.done && !l.failed && Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard ? (
                    <Pressable testID="bubble-copy" accessibilityRole="button" accessibilityLabel={t.copy} hitSlop={10} onPress={() => { tap(); void navigator.clipboard.writeText(l.text).catch(() => undefined); }}>
                      <Ionicons name="copy-outline" size={16} color={mine ? th.accentText : th.textDim} style={{ opacity: 0.7 }} />
                    </Pressable>
                  ) : null}
                </View>
                <Txt size={14 * settings.textSize} color={mine ? th.accentText : th.textDim} style={{ opacity: mine ? 0.72 : 1 }} selectable>{l.src}</Txt>
                {l.failed ? <Txt size={15} color={mine ? th.accentText : th.warn}>{t.failedLine}</Txt> : <Txt size={21 * settings.textSize} weight="semibold" color={mine ? th.accentText : th.text} selectable>{l.text}{!l.done ? ' …' : ''}</Txt>}
              </View>
            </Reveal>
          );
        })}
      </ScrollView>
      )}
      <View testID="conv-dock" style={[glassStyle(th), { marginHorizontal: 12, marginBottom: 10, borderRadius: RADIUS.xl, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, gap: 8 }]}>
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
        {ptt && on && (
          <Pressable testID="ptt-hold" accessibilityRole="button" accessibilityLabel={t.ptt_hold} onPressIn={pressIn} onPressOut={pressOut}
            style={({ pressed }) => ({ minHeight: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10, backgroundColor: pressed ? th.recording : th.accent })}>
            {({ pressed }) => (<>
              <Ionicons name="mic" size={28} color={pressed ? '#FFFFFF' : th.accentText} />
              <Txt size={18} weight="bold" color={pressed ? '#FFFFFF' : th.accentText}>{pressed ? t.listening : t.ptt_hold}</Txt>
            </>)}
          </Pressable>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Orb state={orbState(snap, voice)} subscribe={onLevel} output={output} size={narrow ? 60 : 72} testID="conv-orb" label={state} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt testID="state-label" size={15} weight="semibold" color={on ? th.text : th.textDim} numberOfLines={1} style={{ flexShrink: 1 }}>{state}</Txt>
            <Waveform testID="waveform" subscribe={onLevel} output={output} mode={voice === 'speaking' ? 'speak' : 'listen'} active={on && snap.phase !== 'paused'} height={30} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12 }}>
          {on && !ptt && (snap.phase === 'paused'
            ? <IconButton testID="resume" icon="play" label={t.resume} onPress={onResume} active compact />
            : <IconButton testID="pause" icon="pause" label={t.pause} onPress={onPause} compact />)}
          <Pressable testID="main-button" accessibilityRole="button" accessibilityLabel={on ? t.stop : t.start} onPress={onToggle} style={({ pressed }) => ({ flex: 1, minHeight: 64, paddingHorizontal: narrow ? 16 : 24, borderRadius: 32, backgroundColor: on ? th.recording : th.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.975 : 1 }], ...(on ? {} : primaryFill(th, true)), ...pressTransition })}>
            <Ionicons name={on ? 'stop' : 'mic'} size={30} color={on ? '#FFFFFF' : th.accentText} />
            <Txt testID="main-button-label" size={18} weight="bold" color={on ? '#FFFFFF' : th.accentText}>{on ? t.stop : t.start}</Txt>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/**
 * Face-to-face: the phone lies on the table between two people. The top half is turned upside
 * down for the guest and shows everything in their language; the bottom half shows Khmer.
 */
function FaceToFace({ lines, size, partnerName }: { lines: Snapshot['lines']; size: number; partnerName: string }) {
  const th = useTheme();
  const { t } = useT();
  const recent = lines.filter((l) => l.src || l.text).slice(-3);
  // guest side: Khmer speaker's translation, or the guest's own words
  const guest = recent.map((l) => ({ id: l.id, text: l.srcLang === 'km' ? (l.failed ? l.src : l.text) : l.src, own: l.srcLang !== 'km' }));
  const mine = recent.map((l) => ({ id: l.id, text: l.srcLang === 'km' ? l.src : (l.failed ? l.src : l.text), own: l.srcLang === 'km' }));
  const half = (items: typeof guest, label: string, flip: boolean, testID: string) => (
    <View testID={testID} style={[{ flex: 1, padding: 16, gap: 8, justifyContent: 'flex-end', transform: flip ? [{ rotate: '180deg' }] : undefined, borderRadius: 28, marginHorizontal: 12 }, glassStyle(th, flip ? 'hero' : 'page')]}>
      <Txt size={12} weight="semibold" color={flip ? th.hero.accent : th.accentStrong}>{label}</Txt>
      {items.map((it, i) => (
        <Txt key={it.id} size={(i === items.length - 1 ? 24 : 17) * size} weight={i === items.length - 1 ? 'semibold' : 'regular'} color={flip ? (it.own ? th.hero.textDim : th.hero.text) : (it.own ? th.textDim : th.text)} numberOfLines={4}>{it.text}</Txt>
      ))}
    </View>
  );
  return (
    <View testID="face-to-face" style={{ flex: 1, gap: 10, paddingVertical: 6 }}>
      {half(guest, `${t.ff_partnerSide} · ${partnerName}`, true, 'ff-guest')}
      {half(mine, t.khmer, false, 'ff-me')}
    </View>
  );
}
