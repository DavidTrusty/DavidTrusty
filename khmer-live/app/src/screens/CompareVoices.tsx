import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import type { SpeechSdk } from '../core/providers/azure-auth';
import { normaliseOrder, type VoiceProviderId } from '../core/voiceRouter';
import type { Api } from '../engine/phpProviders';
import { useT } from '../i18n';
import { native } from '../native/bridge';
import type { AppSettings } from '../store';
import { TOUCH, useTheme } from '../theme';
import { Banner, Glass, IconButton, ScreenHeader, Section, Txt, pressTransition, primaryFill } from '../ui/kit';
import { voiceProviderName } from '../ui/liveState';
import { fromNative, geminiReason, loadOffer, moveProvider, playWebPreview, spokenText, unavailableText, voiceRows, type PreviewOutcome, type VoiceOffer, type VoiceRow } from '../voice/compare';
import { SAMPLE_CATEGORIES, samplesOf, VOICE_SAMPLES, type SampleCategory } from '../voice/samples';
import { playPcmLevelled, primeOutput } from '../voice/speaker';

/**
 * 4.2 Settings → Voice → Compare voices. The same Khmer sentences with every voice the server offers, so the user
 * hears which one is most comfortable and chooses: which Gemini voice speaks "male" and "female" sentences
 * (Google gives no gender: the user decides, rule 23) and the order of the voice providers.
 * Every play names the voice that really spoke; an unavailable voice says why and nothing else plays instead.
 */
export function CompareVoices({ api, settings, update, onBack, loadSdk, simulated }: {
  api: Api; settings: AppSettings; update: (p: Partial<AppSettings>) => void; onBack: () => void; loadSdk: () => Promise<SpeechSdk>; simulated: boolean;
}) {
  const th = useTheme();
  const { t } = useT();
  const [cat, setCat] = useState<SampleCategory>('everyday');
  const [sampleId, setSampleId] = useState(VOICE_SAMPLES[0]!.id);
  const [offer, setOffer] = useState<VoiceOffer | null>(null);
  const [results, setResults] = useState<Record<string, PreviewOutcome>>({});
  const [playing, setPlaying] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  // inside the Android app the app plays the voice itself (bridge 9); an older app cannot, so this page plays and says so
  const inApp = native.available;
  const appPreview = inApp && native.canVoicePreview();
  const sample = VOICE_SAMPLES.find((s) => s.id === sampleId) ?? VOICE_SAMPLES[0]!;

  useEffect(() => {
    if (simulated) { setOffer({ tts: ['azure', 'gemini', 'device'], azure: null, gemini: { available: true, reason: 'ok', voices: ['Kore', 'Charon', 'Aoede', 'Puck'] } }); return; }
    void loadOffer(api, settings.spend).then(setOffer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, simulated]);
  const stop = useCallback(() => { ctrl.current?.abort(); ctrl.current = null; if (appPreview) native.stopVoicePreview(); try { globalThis.speechSynthesis?.cancel(); } catch { /* none */ } setPlaying(null); }, [appPreview]);
  useEffect(() => stop, [stop]);

  const rows: VoiceRow[] = offer ? voiceRows(offer) : [];
  const play = async (row: VoiceRow) => {
    if (playing === row.id) { stop(); return; }
    stop();
    primeOutput(); // inside the tap: the browser allows the sound that follows
    const c = new AbortController(); ctrl.current = c;
    setPlaying(row.id);
    let r: PreviewOutcome;
    if (simulated) {
      await new Promise((res) => setTimeout(res, 600));
      r = { ok: true, provider: row.kind, voiceName: row.kind === 'gemini' ? row.voice : row.kind === 'azure' ? (row.voice === 'male' ? 'km-KH-PisethNeural' : 'km-KH-SreymomNeural') : '', by: 'simulated' };
    } else if (appPreview) {
      r = fromNative(await native.previewVoice({ provider: row.kind, voice: row.voice, text: sample.text }), row.kind);
    } else {
      r = await playWebPreview(row, sample.text, {
        api, loadSdk, offer: offer!, playPcm: playPcmLevelled,
        report: (chars, res) => { void api.json('usage.php', 'POST', { listenSeconds: 0, azureSttSeconds: 0, azureTtsChars: chars, ...(res ? { azureRes: res } : {}), voiceChars: { azure: chars, gemini: 0, local: 0, device: 0 } }).catch(() => undefined); },
      }, c.signal);
    }
    if (c.signal.aborted && ctrl.current !== c) return;
    setResults((m) => ({ ...m, [row.id]: r }));
    if (ctrl.current === c) { ctrl.current = null; setPlaying(null); }
  };

  const order = normaliseOrder(settings.voiceOrder, true).filter((id) => id !== 'local');
  const setOrder = (next: VoiceProviderId[]) => update({ voiceOrder: normaliseOrder(next, true) });
  const moved = (id: VoiceProviderId, dir: -1 | 1): VoiceProviderId[] | null => {
    // the phone's voice is the last resort unless it is put first on purpose: "up" moves it straight to the top
    const next = id === 'device' && dir === -1 && order[order.length - 1] === 'device' ? ['device' as const, ...order.filter((x) => x !== 'device')] : moveProvider(order, id, dir);
    const clean = normaliseOrder(next, true).filter((x) => x !== 'local');
    return clean.join() === order.join() ? null : clean;
  };

  const rowTitle = (r: VoiceRow): string =>
    r.kind === 'azure' ? (r.voice === 'male' ? t.cmp_azureMale : t.cmp_azureFemale) : r.kind === 'gemini' ? `Gemini · ${r.voice}` : t.cmp_device;
  const pill = (label: string, on: boolean, testID: string, onPress: () => void) => (
    <Pressable key={testID} testID={testID} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={({ pressed }) => [{ minHeight: TOUCH, paddingHorizontal: 16, borderRadius: TOUCH / 2, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: on ? 'transparent' : th.border, backgroundColor: on ? th.accent : th.raised, opacity: pressed ? 0.85 : 1 }, on ? primaryFill(th) : null, pressTransition]}>
      {on && <Ionicons name="checkmark" size={18} color={th.accentText} />}
      <Txt size={15} weight={on ? 'semibold' : 'medium'} color={on ? th.accentText : th.text}>{label}</Txt>
    </Pressable>
  );

  return (
    <View testID="cmp" style={{ flex: 1, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.cmp_title} onBack={() => { stop(); onBack(); }} testID="cmp-back" />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 20, paddingBottom: 48 }}>
        <Txt color={th.textDim}>{t.cmp_intro}</Txt>
        {simulated && <Banner testID="cmp-simulated" tone="warn" icon="flask-outline" text={t.cmp_simulated} />}
        {inApp && !appPreview && <Banner testID="cmp-old-app" tone="info" icon="information-circle-outline" text={t.cmp_oldApp} />}

        <Section title={t.cmp_sentence} testID="cmp-sentences">
          <View testID="cmp-cat" accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {SAMPLE_CATEGORIES.map((c) => pill(t[`cmp_cat_${c}` as const], c === cat, `cmp-cat-${c}`, () => { setCat(c); setSampleId(samplesOf(c)[0]!.id); }))}
          </View>
          <View style={{ gap: 8 }}>
            {samplesOf(cat).map((s) => {
              const on = s.id === sampleId;
              return (
                <Pressable key={s.id} testID={`cmp-sample-${s.id}`} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setSampleId(s.id)}
                  style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
                  <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={24} color={on ? th.accentStrong : th.textFaint} />
                  <Txt size={17} style={{ flex: 1 }}>{s.text}</Txt>
                </Pressable>
              );
            })}
          </View>
        </Section>

        <Section title={t.cmp_voices} testID="cmp-rows">
          {!offer && <Txt testID="cmp-loading" color={th.textFaint}>{t.cmp_loading}</Txt>}
          {offer?.error && <Banner testID="cmp-offer-error" tone="warn" icon="cloud-offline-outline" text={unavailableText(offer.error, t)} />}
          {rows.map((r) => {
            const res = results[r.id];
            const isPlaying = playing === r.id;
            const asMale = r.kind === 'gemini' && settings.geminiMale === r.voice;
            const asFemale = r.kind === 'gemini' && settings.geminiFemale === r.voice;
            return (
              <Glass key={r.id} testID={`cmp-row-${r.id}`} style={{ padding: 14, gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Pressable testID={`cmp-play-${r.id}`} accessibilityRole="button" accessibilityLabel={`${isPlaying ? t.cmp_stop : t.cmp_play} ${rowTitle(r)}`} onPress={() => void play(r)}
                    style={({ pressed }) => [{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accent, transform: [{ scale: pressed ? 0.95 : 1 }] }, primaryFill(th), pressTransition]}>
                    <Ionicons name={isPlaying ? 'stop' : 'play'} size={24} color={th.accentText} />
                  </Pressable>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt size={17} weight="semibold">{rowTitle(r)}</Txt>
                    {(asMale || asFemale) && <Txt testID={`cmp-uses-${r.id}`} size={13} color={th.accentStrong}>{[asMale ? t.cmp_isMale : '', asFemale ? t.cmp_isFemale : ''].filter(Boolean).join(' · ')}</Txt>}
                  </View>
                </View>
                {isPlaying && <Txt testID={`cmp-playing-${r.id}`} size={14} color={th.textDim}>{t.cmp_playing}</Txt>}
                {res && (res.ok
                  ? <Txt testID={`cmp-result-${r.id}`} size={14} weight="medium" color={th.text} selectable>{spokenText(res, t)}</Txt>
                  : <Txt testID={`cmp-result-${r.id}`} size={14} weight="medium" color={th.warn}>{t.cmp_unavailable}: {unavailableText(res.error, t)}{res.by === 'app' ? ` — ${t.cmp_byApp}` : ''}</Txt>)}
                {r.kind === 'gemini' && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {pill(t.cmp_useMale, asMale, `cmp-male-${r.voice}`, () => update({ geminiMale: asMale ? '' : r.voice }))}
                    {pill(t.cmp_useFemale, asFemale, `cmp-female-${r.voice}`, () => update({ geminiFemale: asFemale ? '' : r.voice }))}
                  </View>
                )}
              </Glass>
            );
          })}
          {offer && !offer.error && !offer.gemini?.available && (
            <Glass testID="cmp-gemini-none" style={{ padding: 14, gap: 4 }}>
              <Txt size={17} weight="semibold">Gemini</Txt>
              <Txt testID="cmp-gemini-why" size={14} color={th.warn}>{t.cmp_unavailable}: {geminiReason(offer.gemini, t)}</Txt>
            </Glass>
          )}
          <Txt testID="cmp-local" size={13} color={th.textFaint}>{t.cmp_localNone}</Txt>
          {offer?.gemini?.available && <Txt size={13} color={th.textFaint}>{t.cmp_geminiHint}</Txt>}
        </Section>

        <Section title={t.cmp_order} testID="cmp-order">
          <Txt size={14} color={th.textDim}>{t.cmp_orderHint}</Txt>
          {order.map((id, i) => {
            const up = moved(id, -1), down = moved(id, 1);
            return (
              <Glass key={id} testID={`cmp-order-${i}`} style={{ paddingVertical: 6, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Txt size={18} weight="bold" color={th.accentStrong} style={{ width: 24 }}>{i + 1}</Txt>
                <Txt testID={`cmp-order-name-${id}`} size={17} weight="semibold" style={{ flex: 1 }}>{id === 'device' ? t.cmp_device : `${voiceProviderName(id, t)}`}</Txt>
                <IconButton compact icon="arrow-up" label={t.cmp_up} testID={`cmp-up-${id}`} disabled={!up} onPress={() => { if (up) setOrder(up); }} />
                <IconButton compact icon="arrow-down" label={t.cmp_down} testID={`cmp-down-${id}`} disabled={!down} onPress={() => { if (down) setOrder(down); }} />
              </Glass>
            );
          })}
          <Pressable testID="cmp-order-reset" accessibilityRole="button" onPress={() => update({ voiceOrder: ['azure', 'gemini', 'device'] })} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
            <Txt size={15} weight="medium" color={th.accentStrong}>{t.cmp_orderReset}</Txt>
          </Pressable>
        </Section>
        {Platform.OS === 'web' && !inApp && <Txt size={12} color={th.textFaint}>{t.cmp_websiteNote}</Txt>}
      </ScrollView>
    </View>
  );
}
