import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { loadVoices, voicesFor } from '../engine/deviceVoice';
import { copyText } from '../exporter';
import { useT } from '../i18n';
import { TOUCH, useTheme } from '../theme';
import { wakeLockSupported } from '../wakeLock';
import { Button, Label, Section, Segmented, ToggleRow, Txt } from '../ui/kit';

/**
 * Device test: for trying one phone + one pair of headphones and writing down what happened.
 * It records five seconds from the chosen microphone and plays them back, so the tester HEARS
 * whether the microphone picks up the television while the headphones are connected, and whether
 * the headphones stayed in good sound quality. It reports facts the browser exposes; it cannot and
 * does not decide that a device "works" — the person does, with the two questions at the end.
 */
interface Report { [k: string]: string | number | boolean | null }

export function DeviceTest({ onClose }: { onClose: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const web = Platform.OS === 'web';
  const [inputs, setInputs] = useState<{ id: string; label: string }[]>([]);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [inputId, setInputId] = useState('');
  const [processing, setProcessing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [level, setLevel] = useState(0);
  const [report, setReport] = useState<Report>({});
  const [answers, setAnswers] = useState<{ tv?: 'yes' | 'no'; sound?: 'yes' | 'no' }>({});
  const [copied, setCopied] = useState(false);
  const recorded = useRef<{ data: Float32Array; rate: number } | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  const ctx = () => {
    if (!ctxRef.current || ctxRef.current.state === 'closed') ctxRef.current = new AudioContext();
    void ctxRef.current.resume();
    return ctxRef.current;
  };

  const refresh = async () => {
    try {
      const d = await navigator.mediaDevices.enumerateDevices();
      setInputs(d.filter((x) => x.kind === 'audioinput' && x.deviceId).map((x) => ({ id: x.deviceId, label: x.label || '(no name until permission is given)' })));
      setOutputs(d.filter((x) => x.kind === 'audiooutput').map((x) => x.label || 'default'));
    } catch { /* unavailable */ }
  };

  useEffect(() => {
    if (!web) return;
    void refresh();
    void loadVoices().then((v) => {
      const km = voicesFor(v, 'km');
      const nav = navigator as Navigator & { standalone?: boolean; audioSession?: { type: string } };
      setReport((r) => ({
        ...r,
        userAgent: navigator.userAgent,
        installed: window.matchMedia?.('(display-mode: standalone)').matches || !!nav.standalone,
        wakeLock: wakeLockSupported(),
        audioSessionApi: !!nav.audioSession,
        setSinkId: 'setSinkId' in HTMLMediaElement.prototype,
        voicesTotal: v.length,
        khmerVoices: km.map((x) => `${x.name} (${x.lang}${x.localService ? ', on device' : ', network'})`).join('; ') || 'none',
      }));
    });
    return () => { void ctxRef.current?.close(); };
  }, [web]);

  const record = async () => {
    setBusy(true); setAnswers({});
    try {
      const c = ctx();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: processing, noiseSuppression: processing, autoGainControl: processing, ...(inputId ? { deviceId: { exact: inputId } } : {}) },
        video: false,
      });
      await refresh();
      const track = stream.getAudioTracks()[0]!;
      const set = track.getSettings();
      const src = c.createMediaStreamSource(stream);
      const node = c.createScriptProcessor(4096, 1, 1);
      const parts: Float32Array[] = [];
      let peak = 0, sum = 0, n = 0;
      node.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        parts.push(d.slice());
        let s = 0;
        for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]!); if (a > peak) peak = a; s += d[i]! * d[i]!; }
        sum += s; n += d.length;
        setLevel(Math.min(1, Math.sqrt(s / d.length) * 6));
      };
      const mute = c.createGain(); mute.gain.value = 0;
      src.connect(node); node.connect(mute); mute.connect(c.destination);
      await new Promise((r) => setTimeout(r, 5000));
      node.disconnect(); src.disconnect(); stream.getTracks().forEach((x) => x.stop());
      const data = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
      let off = 0;
      for (const p of parts) { data.set(p, off); off += p.length; }
      recorded.current = { data, rate: c.sampleRate };
      setLevel(0);
      setReport((r) => ({
        ...r,
        micRequested: inputId ? inputs.find((i) => i.id === inputId)?.label ?? inputId : 'default',
        micUsed: track.label || '(unnamed)',
        processingRequested: processing,
        echoCancellation: set.echoCancellation ?? null, noiseSuppression: set.noiseSuppression ?? null, autoGainControl: set.autoGainControl ?? null,
        micSampleRate: set.sampleRate ?? null, contextSampleRate: c.sampleRate,
        recordedSeconds: Math.round((data.length / c.sampleRate) * 10) / 10,
        peakLevel: Math.round(peak * 1000) / 1000, averageLevel: n ? Math.round(Math.sqrt(sum / n) * 1000) / 1000 : 0,
        error: null,
      }));
    } catch (e) {
      setReport((r) => ({ ...r, error: String((e as Error).name + ': ' + (e as Error).message) }));
    } finally { setBusy(false); }
  };

  const play = () => {
    const rec = recorded.current;
    if (!rec) return;
    const c = ctx();
    // raise quiet recordings so a distant television can be judged by ear
    let peak = 0.01;
    for (let i = 0; i < rec.data.length; i++) peak = Math.max(peak, Math.abs(rec.data[i]!));
    const buf = c.createBuffer(1, rec.data.length, rec.rate);
    const out = buf.getChannelData(0);
    const g = Math.min(20, 0.8 / peak);
    for (let i = 0; i < out.length; i++) out[i] = rec.data[i]! * g;
    const s = c.createBufferSource(); s.buffer = buf; s.connect(c.destination); s.start();
  };

  const tone = () => {
    const c = ctx();
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 440; g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, c.currentTime + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 1.2);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 1.25);
  };

  const speak = () => {
    void loadVoices().then((v) => {
      const km = voicesFor(v, 'km')[0];
      const u = new SpeechSynthesisUtterance('សួស្តី នេះជាការសាកល្បងសំឡេងខ្មែរ។');
      if (km) { u.voice = km; u.lang = km.lang; } else u.lang = 'km-KH';
      u.onend = () => setReport((r) => ({ ...r, deviceVoiceSpoke: !!km }));
      u.onerror = (e) => setReport((r) => ({ ...r, deviceVoiceError: e.error }));
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    });
  };

  const full: Report = { ...report, audioOutputsListed: outputs.join('; ') || 'none listed', microphonesListed: inputs.map((i) => i.label).join('; ') || 'none listed', micHeardTv: answers.tv ?? null, headphoneSoundClear: answers.sound ?? null };
  const text = 'Khmer Live device test\n' + Object.entries(full).map(([k, v]) => `${k}: ${v}`).join('\n');

  return (
    <View style={{ flex: 1, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 8 }}>
        <Pressable testID="devtest-close" accessibilityRole="button" accessibilityLabel={t.back} onPress={onClose} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={th.text} />
        </Pressable>
        <Txt size={26} weight="bold">{t.d_title}</Txt>
      </View>
      {!web ? <Txt center color={th.textFaint} style={{ marginTop: 40 }}>{t.d_webOnly}</Txt> : (
        <ScrollView testID="devtest" contentContainerStyle={{ padding: 18, gap: 22, paddingBottom: 48 }}>
          <Txt size={15} color={th.textDim}>{t.d_intro}</Txt>
          <Section title={t.d_mic}>
            {[{ id: '', label: t.d_micDefault }, ...inputs].map((d) => (
              <Pressable key={d.id || 'default'} testID={`devtest-mic-${d.id || 'default'}`} onPress={() => setInputId(d.id)} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Ionicons name={inputId === d.id ? 'radio-button-on' : 'radio-button-off'} size={24} color={inputId === d.id ? th.accentStrong : th.textFaint} />
                <Txt size={16} style={{ flex: 1 }} numberOfLines={2}>{d.label}</Txt>
              </Pressable>
            ))}
            <ToggleRow testID="devtest-processing" label={t.d_processing} value={processing} onChange={setProcessing} />
            <View style={{ height: 10, borderRadius: 5, backgroundColor: th.raised, overflow: 'hidden' }}>
              <View style={{ height: 10, width: `${Math.round(level * 100)}%`, backgroundColor: th.accent }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <Button testID="devtest-record" icon="mic" label={busy ? t.d_recording : t.d_record} onPress={() => void record()} disabled={busy} />
              <Button testID="devtest-play" kind="ghost" icon="play" label={t.d_play} onPress={play} disabled={busy || !report.recordedSeconds} />
            </View>
          </Section>
          <Section title={t.d_tone}>
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <Button testID="devtest-tone" kind="ghost" icon="musical-note" label={t.d_tone} onPress={tone} />
              <Button testID="devtest-voice" kind="ghost" icon="chatbubble-ellipses-outline" label={t.d_voice} onPress={speak} />
            </View>
          </Section>
          {!!report.recordedSeconds && (
            <Section title={t.d_result}>
              <Label>{t.d_heardTv}</Label>
              <Segmented testID="devtest-tv" value={answers.tv ?? ('' as 'yes')} onChange={(tv) => setAnswers((a) => ({ ...a, tv }))} options={[{ value: 'yes', label: t.d_yes }, { value: 'no', label: t.d_no }]} />
              <Label>{t.d_soundOk}</Label>
              <Segmented testID="devtest-sound" value={answers.sound ?? ('' as 'yes')} onChange={(sound) => setAnswers((a) => ({ ...a, sound }))} options={[{ value: 'yes', label: t.d_yes }, { value: 'no', label: t.d_no }]} />
            </Section>
          )}
          <Section title={t.d_device}>
            <Txt testID="devtest-report" size={12} color={th.textDim} selectable style={{ fontFamily: Platform.OS === 'web' ? 'monospace' : undefined, lineHeight: 18 }}>{text}</Txt>
            <Button testID="devtest-copy" kind="ghost" icon="copy-outline" label={copied ? t.copied : t.d_copy} onPress={() => { void copyText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); }} />
          </Section>
        </ScrollView>
      )}
    </View>
  );
}
