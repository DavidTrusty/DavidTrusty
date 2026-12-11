import { micTestResult, type MicTest } from '../native/permissions';
import { native } from '../native/bridge';
import { Ionicons } from '@expo/vector-icons';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, ScrollView, View } from 'react-native';
import { useT, strings } from '../i18n';
import { unlock } from '../security/lock';
import { RADIUS, prismTheme, useTheme } from '../theme';
import { Button, Glass, Txt, glassStyle, pressTransition, primaryFill, type IconName } from '../ui/kit';
import { AuroraBackdrop, Reveal, useShake } from '../ui/motion';
import type { AppSettings } from '../store';
import type { Speaker } from '../voice/speaker';

/** Lock screen: the device's own fingerprint / face / PIN check (see security/lock.ts). */
export function LockScreen({ credential, onUnlocked }: { credential: string; onUnlocked: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shakeX, shake] = useShake();
  const go = async () => {
    setBusy(true); setFailed(false);
    const ok = await unlock(credential, t.sec_locked);
    setBusy(false);
    if (ok) onUnlocked(); else { setFailed(true); shake(); }
  };
  return (
    <View testID="lock-screen" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 20 }}>
      <AuroraBackdrop />
      <Reveal style={{ alignItems: 'center', gap: 20 }}>
        <Animated.View style={[{ width: 96, height: 96, borderRadius: 32, backgroundColor: th.prism ? th.accent : th.hero.bg, alignItems: 'center', justifyContent: 'center' }, primaryFill(th, true), { transform: [{ translateX: shakeX }] }]}>
          <Ionicons name="lock-closed" size={44} color={th.prism ? th.accentText : th.hero.accent} />
        </Animated.View>
        <Txt size={22} weight="bold" center>{t.sec_locked}</Txt>
      </Reveal>
      {failed && <Reveal k={Date.now()}><Txt testID="unlock-failed" color={th.danger} center>{t.sec_unlockFailed}</Txt></Reveal>}
      <Button testID="unlock" icon="finger-print" label={t.sec_unlock} onPress={() => void go()} disabled={busy} />
    </View>
  );
}

/**
 * First-time setup (3.3): language → Simple or Full → Khmer voice (with a preview) → microphone
 * permission and a short level test → headphones → start. Short, skippable at every step, no
 * account and no keys. "Skip" keeps the recommended defaults (Khmer, Simple mode, female voice).
 */
export function Onboarding({ settings, update, speaker, onDone }: {
  settings: AppSettings;
  update: (p: Partial<AppSettings>) => void;
  speaker: Speaker;
  onDone: (startNow: boolean) => void;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const [step, setStep] = useState(0);
  const [voiceState, setVoiceState] = useState<'idle' | 'playing' | 'failed'>('idle');
  const [mic, setMic] = useState<'idle' | 'testing' | MicTest>('idle');
  const [level, setLevel] = useState(0);
  const steps = ['lang', 'voice', 'mic', 'headphones', 'ready'] as const;
  const id = steps[step]!;
  const last = step === steps.length - 1;

  const listen = async () => {
    setVoiceState('playing');
    try { await speaker.speak(t.ob2_voiceSample, 'km', { gender: settings.voice }); setVoiceState('idle'); }
    catch { setVoiceState('failed'); }
  };
  useEffect(() => native.on((e) => {
    if (e.event === 'permissions' && e.data.microphone === 'granted') setMic((m) => (m === 'blocked' || m === 'denied' ? 'idle' : m));
  }), []);
  const testMic = async () => {
    if (Platform.OS !== 'web' || !navigator.mediaDevices?.getUserMedia) { setMic('missing'); return; }
    setMic('testing'); setLevel(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      let peak = 0;
      const until = performance.now() + 3500;
      await new Promise<void>((done) => {
        const tick = () => {
          an.getFloatTimeDomainData(buf);
          let sum = 0; for (const v of buf) sum += v * v;
          const rms = Math.sqrt(sum / buf.length);
          peak = Math.max(peak, rms); setLevel(Math.min(1, rms * 12));
          if (performance.now() < until) requestAnimationFrame(tick); else done();
        };
        tick();
      });
      stream.getTracks().forEach((tr) => tr.stop()); // the microphone is released right away
      void ctx.close();
      setLevel(0);
      setMic(micTestResult({ peak }, null));
    } catch (e) { setMic(micTestResult({ error: e }, native.permissions()?.microphone ?? null)); }
  };

  const title: Record<typeof id, string> = { lang: t.ob2_lang, voice: t.ob2_voice, mic: t.ob2_mic, headphones: t.ob2_headphones, ready: t.ob2_ready };
  const icon: Record<typeof id, IconName> = { lang: 'language', voice: 'volume-high-outline', mic: 'mic-outline', headphones: 'headset-outline', ready: 'checkmark' };
  const choice = (testID: string, on: boolean, label: string, hint: string | null, onPress: () => void, badge?: string) => (
    <Pressable key={testID} testID={testID} accessibilityRole="radio" accessibilityState={{ checked: on, selected: on }} {...({ 'aria-checked': on } as object)} onPress={onPress}
      style={({ pressed }) => [glassStyle(th), { borderRadius: RADIUS.lg, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: on ? 2 : 1, borderColor: on ? th.accent : th.border, opacity: pressed ? 0.85 : 1 }]}>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={24} color={on ? th.accent : th.textFaint} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Txt size={19} weight="bold">{label}</Txt>
          {badge ? <View style={{ backgroundColor: th.accent, borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 2 }}><Txt size={12} weight="semibold" color={th.accentText}>{badge}</Txt></View> : null}
        </View>
        {hint ? <Txt size={15} color={th.textDim}>{hint}</Txt> : null}
      </View>
    </Pressable>
  );

  return (
    <View style={{ flex: 1 }}>
    <AuroraBackdrop />
    <ScrollView testID="onboarding" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 22, gap: 18, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View testID="ob-dots" style={{ flexDirection: 'row', gap: 6 }}>
          {steps.map((s2, i) => <View key={s2} style={[{ width: i === step ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i <= step ? th.accent : th.border }, i <= step ? primaryFill(th) : null, pressTransition, Platform.OS === 'web' ? ({ transition: 'width 240ms cubic-bezier(0.22, 1, 0.36, 1)' } as object) : null]} />)}
        </View>
        {!last && (
          <Pressable testID="onboarding-start" accessibilityRole="button" onPress={() => onDone(false)} style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' }}>
            <Txt size={15} weight="semibold" color={th.textDim}>{t.ob_skip}</Txt>
          </Pressable>
        )}
      </View>

      <Reveal k={step} style={{ alignItems: 'center', gap: 12 }}>
        <View style={[{ width: 76, height: 76, borderRadius: 38, backgroundColor: th.accent, alignItems: 'center', justifyContent: 'center' }, primaryFill(th, true)]}>
          <Ionicons name={icon[id]} size={38} color={th.accentText} />
        </View>
        {step === 0 && <Txt size={15} color={th.textDim} center>{t.ob_title}</Txt>}
        <Txt testID="ob-title" size={26} weight="bold" center>{title[id]}</Txt>
      </Reveal>

      {id === 'lang' && (
        <View style={{ gap: 10 }}>
          {choice('ob-ui-km', ui === 'km', 'ខ្មែរ', null, () => update({ ui: 'km' }))}
          {choice('ob-ui-en', ui === 'en', 'English', null, () => update({ ui: 'en' }))}
          <Txt size={14} color={th.textDim} center>{t.ob2_noKeys}</Txt>
        </View>
      )}
      {id === 'voice' && (
        <View style={{ gap: 10 }}>
          {choice('ob-voice-female', settings.voice === 'female', t.s_female, null, () => { update({ voice: 'female' }); setVoiceState('idle'); })}
          {choice('ob-voice-male', settings.voice === 'male', t.s_male, null, () => { update({ voice: 'male' }); setVoiceState('idle'); })}
          <Button testID="ob-voice-listen" kind="ghost" icon="play" label={t.ob2_listen} onPress={() => void listen()} disabled={voiceState === 'playing'} />
          {voiceState === 'failed' && <Txt testID="ob-voice-failed" size={15} color={th.warn} center>{t.ob2_voiceFail}</Txt>}
        </View>
      )}
      {id === 'mic' && (
        <View style={{ gap: 12 }}>
          <Txt size={16} color={th.textDim} center>{t.ob2_micAsk}</Txt>
          <View style={{ height: 10, borderRadius: 5, backgroundColor: th.raised, overflow: 'hidden' }}>
            <View style={{ width: `${Math.round(level * 100)}%`, height: 10, borderRadius: 5, backgroundColor: th.accent }} />
          </View>
          <Button testID="ob-mic-test" icon="mic" label={t.ob2_mic} onPress={() => void testMic()} disabled={mic === 'testing'} />
          {mic === 'ok' && <Txt testID="ob-mic-ok" size={16} weight="semibold" center>✓ {t.ob2_micOk}</Txt>}
          {mic !== 'idle' && mic !== 'testing' && mic !== 'ok' && (
            <Txt testID="ob-mic-no" size={15} color={th.warn} center>
              {mic === 'silent' ? t.ob2_micSilent : mic === 'denied' ? t.ob2_micDenied : mic === 'blocked' ? t.ob2_micBlocked : mic === 'busy' ? t.ob2_micBusy : t.p_mic_missing}
            </Txt>
          )}
          {mic === 'blocked' && native.canOpenSettings() && <Button testID="ob-mic-settings" kind="ghost" icon="settings-outline" label={t.pm_openAndroid} onPress={() => native.openAppSettings('app')} />}
          <Txt size={13} color={th.textDim} center>{t.ob_mic}</Txt>
        </View>
      )}
      {id === 'headphones' && (
        <View style={{ gap: 12 }}>
          <Txt size={16} color={th.textDim} center>{t.ob2_hpText}</Txt>
          <Button testID="ob-hp-listen" kind="ghost" icon="headset-outline" label={t.ob2_listen} onPress={() => void listen()} disabled={voiceState === 'playing'} />
          {voiceState === 'failed' && <Txt size={15} color={th.warn} center>{t.ob2_voiceFail}</Txt>}
        </View>
      )}
      {id === 'ready' && <Txt size={17} color={th.textDim} center>{t.ob2_readyText}</Txt>}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        {step > 0 && <View style={{ flex: 1 }}><Button testID="ob-back" kind="ghost" icon="arrow-back" label={t.ob2_back} onPress={() => { speaker.stop(); setStep(step - 1); }} /></View>}
        <View style={{ flex: step > 0 ? 1.3 : 1 }}>
          {last
            ? <Button testID="ob-start-now" icon="mic" label={t.start} onPress={() => onDone(true)} />
            : <Button testID="ob-next" icon="arrow-forward" label={t.ob2_next} onPress={() => { speaker.stop(); setStep(step + 1); }} />}
        </View>
      </View>
      {last && <Button testID="ob-finish" kind="ghost" label={t.ob2_finish} onPress={() => onDone(false)} />}
    </ScrollView>
    </View>
  );
}

/** If a screen crashes, show a calm Khmer message instead of a blank page. Documents are untouched. */
export class ErrorBoundary extends Component<{ children: ReactNode; ui: 'km' | 'en' }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  componentDidCatch(e: unknown) { console.error('Khmer Live screen error', e); }
  render() {
    if (!this.state.error) return this.props.children;
    const t = strings[this.props.ui];
    const th = prismTheme;
    return (
      <View testID="error-screen" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: th.bg }}>
        <Ionicons name="alert-circle-outline" size={56} color={th.accentStrong} />
        <Txt size={22} weight="bold" center color={th.text}>{t.err_title}</Txt>
        <Txt size={16} center color={th.textDim}>{t.err_text}</Txt>
        <Button testID="error-reload" icon="refresh" label={t.err_reload} onPress={() => { if (Platform.OS === 'web') location.reload(); else this.setState({ error: false }); }} />
      </View>
    );
  }
}
