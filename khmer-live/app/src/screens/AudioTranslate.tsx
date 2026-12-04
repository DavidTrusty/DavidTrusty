import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { normLang } from '../core/languages';
import { newDoc } from '../docs/library';
import { PhpTranslator } from '../engine/phpProviders';
import { langLabel, useT } from '../i18n';
import { RADIUS, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Button, Glass, IconButton, ScreenHeader, Segmented, ToggleRow, Txt } from '../ui/kit';
import { pickFile } from '../web';
import { clock, MAX_FILE_SEC, planChunks, transcribeSequential, type Chunk } from '../tools/audio';
import { scopedApi, summarizeText, transcribeWav } from '../tools/client';
import { DecodeError, decodeAudioFile } from '../tools/media';
import { useToolsT } from '../tools/strings';
import { ErrorNote, ResultActions, type ToolProps } from '../tools/ui';

interface Line { index: number; startSec: number; src: string; lang: string; km: string; state: 'translating' | 'done' | 'failed' | 'stt_failed' }
type Phase = 'pick' | 'decoding' | 'ready' | 'running' | 'done';
const SPEEDS = ['0.75', '1', '1.25', '1.5', '2'] as const;
const ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.webm';

/**
 * Voice message / audio file translation. The file is decoded on the phone, cut into ≤ 25 s parts
 * at quiet moments, each part is recognised (api/transcribe.php) and translated into Khmer
 * (api/translate.php) in order. The audio is never uploaded as a whole, never stored on the server
 * and never saved in the library — only the text, when the user presses Save.
 */
export function AudioTranslate(props: ToolProps) {
  const { api, spend, glossary, library, speak, stopSpeaking, onBack, initialFile } = props;
  const s = useToolsT();
  const { ui } = useT();
  const th = useTheme();
  const register = props.register ?? 'everyday';

  const [phase, setPhase] = useState<Phase>('pick');
  const [file, setFile] = useState<(Blob & { name?: string }) | null>(null);
  const [audio, setAudio] = useState<{ samples: Float32Array; duration: number; chunks: Chunk[] } | null>(null);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [cancelled, setCancelled] = useState(false);
  const [confidential, setConfidential] = useState(!!props.confidential);
  const [summary, setSummary] = useState<{ summary: string; keyPoints: string[] } | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>('1');
  const [now, setNow] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const ctx = useMemo(() => ({ spend, confidential }), [spend, confidential]);
  const tapi = useMemo(() => scopedApi(api, ctx), [api, ctx]);

  // ---- the player: an <audio> element on a temporary object URL (memory only)
  useEffect(() => {
    if (!file || typeof Audio === 'undefined') return;
    const url = URL.createObjectURL(file);
    const a = new Audio(url);
    a.preload = 'metadata';
    const onTime = () => setNow(a.currentTime);
    const onState = () => setPlaying(!a.paused);
    a.addEventListener('timeupdate', onTime); a.addEventListener('play', onState); a.addEventListener('pause', onState); a.addEventListener('ended', onState);
    player.current = a;
    return () => { a.pause(); a.removeAttribute('src'); a.load(); URL.revokeObjectURL(url); player.current = null; };
  }, [file]);
  useEffect(() => { if (player.current) player.current.playbackRate = Number(speed); }, [speed, file]);
  useEffect(() => () => { abortRef.current?.abort(); }, []);

  const load = async (f: Blob & { name?: string }) => {
    abortRef.current?.abort();
    setFile(f); setAudio(null); setLines([]); setSummary(null); setError(null); setProblem(''); setCancelled(false);
    setPhase('decoding');
    try {
      const d = await decodeAudioFile(f, MAX_FILE_SEC);
      setAudio({ ...d, chunks: planChunks(d.samples) });
      setPhase('ready');
    } catch (e) {
      const code = e instanceof DecodeError ? e.code : 'decode_failed';
      setProblem(code === 'too_long' ? s.tooLong : code === 'too_big' ? s.tooBig : s.decodeFailed);
      setPhase('pick');
    }
  };
  const choose = async () => { const f = await pickFile(ACCEPT); if (f) await load(f); };
  useEffect(() => { if (initialFile) void load(initialFile); }, [initialFile]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    if (!audio) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setPhase('running'); setLines([]); setError(null); setCancelled(false); setSummary(null);
    setProgress({ done: 0, total: audio.chunks.length });
    const translator = new PhpTranslator(tapi);
    const context: { src: string; tgt: string }[] = [];
    let queue = Promise.resolve();
    const patch = (index: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.index === index ? { ...l, ...p } : l)));
    try {
      await transcribeSequential(audio.samples, audio.chunks, (wav, prompt, lang, signal) => transcribeWav(api, ctx, wav, prompt, lang, signal), {
        signal: ac.signal,
        onPart: (r, done, total) => {
          setProgress({ done, total });
          if (r.silent) return;
          const lang = normLang(r.language);
          if (r.error || !r.text) {
            if (r.error) setLines((ls) => [...ls, { index: r.index, startSec: r.startSec, src: '', lang, km: '', state: 'stt_failed' }]);
            return;
          }
          setLines((ls) => [...ls, { index: r.index, startSec: r.startSec, src: r.text, lang, km: lang === 'km' ? r.text : '', state: lang === 'km' ? 'done' : 'translating' }]);
          if (lang === 'km') return; // already Khmer
          // translations run one after the other, in order, while the next part is being recognised
          queue = queue.then(async () => {
            if (ac.signal.aborted) return;
            let acc = '';
            try {
              const out = await translator.translate({ text: r.text, srcLang: lang, tgtLang: 'km', mode: 'meeting', register, context: context.slice(-2), endOfPhrase: true, glossary },
                (d) => { acc += d; patch(r.index, { km: acc }); }, ac.signal);
              context.push({ src: r.text, tgt: out.text });
              patch(r.index, { km: out.text, state: 'done' });
            } catch (e) {
              if (ac.signal.aborted) return;
              patch(r.index, { km: '', state: 'failed' }); // the original stays visible with a notice
              const code = (e as { code?: string }).code ?? '';
              if (['free_exhausted', 'limit_reached', 'not_approved', 'unauthorized'].includes(code)) { setError(e); ac.abort(); }
            }
          });
        },
      });
      await queue;
    } catch (e) {
      if (!ac.signal.aborted) setError(e);
      await queue.catch(() => undefined);
    }
    setPhase('done');
  };

  const cancel = () => { abortRef.current?.abort(); setCancelled(true); setPhase('done'); };

  const transcriptText = (withOriginal: boolean) => lines.filter((l) => l.src || l.km).map((l) => `[${clock(l.startSec)}] ${l.km || l.src}${withOriginal && l.km && l.km !== l.src ? `\n(${l.src})` : ''}`).join('\n\n');
  const khmerAll = lines.map((l) => l.km).filter(Boolean).join('\n');

  const summarize = async () => {
    setSummarizing(true); setError(null);
    try { setSummary(await summarizeText(api, ctx, transcriptText(true), glossary)); }
    catch (e) { setError(e); }
    finally { setSummarizing(false); }
  };

  const save = async () => {
    if (!library) return;
    const t0 = Date.now();
    const doc = newDoc('audio', (file?.name ?? '').replace(/\.[a-z0-9]+$/i, '').slice(0, 60) || s.titleAudio, confidential, t0);
    doc.endedAt = t0 + Math.round((audio?.duration ?? 0) * 1000);
    doc.srcLang = lines.find((l) => l.lang && l.lang !== 'und')?.lang ?? 'und';
    // `at` = start of the file (save time) + the part's offset, so offset = at - startedAt
    doc.lines = lines.filter((l) => l.src).map((l) => ({ at: t0 + Math.round(l.startSec * 1000), speaker: '', src: l.src, srcLang: l.lang, text: l.km, tgtLang: 'km', uncertain: l.state === 'failed' || undefined }));
    if (summary) doc.body = `${s.summaryLabel}\n${summary.summary}${summary.keyPoints.length ? `\n\n${s.keyPoints}\n- ${summary.keyPoints.join('\n- ')}` : ''}`;
    await library.put(doc);
  };

  const seek = (sec: number) => { const a = player.current; if (!a) return; a.currentTime = sec; void a.play().catch(() => undefined); };
  const togglePlay = () => { const a = player.current; if (!a) return; if (a.paused) void a.play().catch(() => undefined); else a.pause(); };
  const minutes = audio ? clock(audio.duration) : '';
  const running = phase === 'running';

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={s.titleAudio} onBack={() => { abortRef.current?.abort(); player.current?.pause(); onBack(); }} testID="tool-back" />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }}>
        <Glass style={{ padding: 16, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Button testID="audio-pick" icon="musical-notes-outline" label={s.pickAudio} disabled={running || phase === 'decoding'} onPress={() => void choose()} />
            {file?.name ? <Txt size={15} weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>{file.name}</Txt> : null}
          </View>
          <Txt size={13} color={th.textDim}>{s.audioFormats}</Txt>
          <Txt size={13} color={th.textFaint}>{s.audioPrivacy}</Txt>
        </Glass>

        {phase === 'decoding' && <View style={{ alignItems: 'center', gap: 8 }}><ActivityIndicator color={th.accentStrong} /><Txt color={th.textDim}>{s.decoding}</Txt></View>}
        {problem ? <Banner tone="warn" testID="audio-problem" text={problem} /> : null}

        {audio && (phase === 'ready' || phase === 'done' || running) && (
          <Glass style={{ padding: 16, gap: 12 }} testID="audio-plan">
            <Txt testID="audio-plan-text" size={15}>{s.plan(minutes, audio.chunks.length)}</Txt>
            <ToggleRow testID="tool-confidential" label={s.confidential} hint={s.confidentialHint} value={confidential} onChange={setConfidential} />
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              {running
                ? <Button testID="audio-cancel" kind="danger" icon="stop" label={s.cancel} onPress={cancel} />
                : <Button testID="audio-start" icon="language" label={s.start} onPress={() => void start()} />}
            </View>
            {running && (
              <View style={{ gap: 6 }}>
                <Txt testID="audio-progress" size={14} color={th.textDim}>{s.progress(Math.min(progress.done + 1, progress.total), progress.total)}</Txt>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: th.raised, overflow: 'hidden' }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: th.accent, width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} />
                </View>
              </View>
            )}
            {phase === 'done' && <Txt testID="audio-done" size={14} color={th.textDim}>{cancelled ? s.cancelled : s.done}</Txt>}
          </Glass>
        )}

        <ErrorNote s={s} error={error} testID="tool-error" />

        {file && audio && (
          <Glass style={{ padding: 14, gap: 10 }} testID="audio-player">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <IconButton testID="audio-play" compact icon={playing ? 'pause' : 'play'} label={playing ? s.pause : s.play} active={playing} onPress={togglePlay} />
              <Txt size={15} weight="medium">{`${clock(now)} / ${minutes}`}</Txt>
            </View>
            <Txt size={13} color={th.textDim}>{s.speed}</Txt>
            <Segmented testID="audio-speed" value={speed} onChange={setSpeed} options={SPEEDS.map((v) => ({ value: v, label: `${v}×` }))} />
          </Glass>
        )}

        {lines.length > 0 && (
          <Glass tone="hero" style={{ padding: 16, gap: 14 }} testID="audio-transcript">
            <Txt size={13} color={th.hero.textDim}>{s.tapToSeek}</Txt>
            {lines.map((l) => (
              <View key={l.index} style={{ gap: 4 }} testID={`audio-line-${l.index}`}>
                <Pressable onPress={() => { tap(); seek(l.startSec); }} accessibilityRole="button" testID={`audio-seek-${l.index}`}
                  style={{ alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, borderRadius: RADIUS.pill, backgroundColor: th.hero.raised }}>
                  <Txt size={13} weight="semibold" color={th.hero.accent}>{clock(l.startSec)}{l.lang && l.lang !== 'und' ? ` · ${langLabel(l.lang, ui)}` : ''}</Txt>
                </Pressable>
                {l.state === 'stt_failed'
                  ? <Txt size={15} color={th.warn}>{s.partFailed}</Txt>
                  : <>
                    {l.km ? <Txt size={19} color={th.hero.text} selectable>{l.km}</Txt> : null}
                    {l.state === 'translating' && !l.km ? <Txt size={15} color={th.hero.textDim}>{s.translating}</Txt> : null}
                    {l.state === 'failed' ? <Txt size={14} color={th.warn}>{s.translateFailed}</Txt> : null}
                    {l.src && l.src !== l.km ? <Txt size={14} color={th.hero.textDim} selectable>{l.src}</Txt> : null}
                  </>}
              </View>
            ))}
            {!running && (
              <>
                <ResultActions s={s} testID="audio" text={transcriptText(true)} speakText={khmerAll} speakLang="km" speak={speak} stopSpeaking={stopSpeaking} onSave={library ? save : undefined} />
                <Button tone="hero" kind="ghost" testID="audio-summarize" icon="sparkles-outline" label={s.summarize} disabled={summarizing || !lines.some((l) => l.src)} onPress={() => void summarize()} />
                {!library && <Txt size={13} color={th.hero.textDim}>{s.noLibrary}</Txt>}
              </>
            )}
            <Txt size={12} color={th.hero.textDim}>{s.machineNote}</Txt>
          </Glass>
        )}

        {summarizing && <ActivityIndicator color={th.accentStrong} />}
        {summary && (
          <Glass style={{ padding: 16, gap: 10 }} testID="audio-summary">
            <Txt size={13} weight="semibold" color={th.textDim}>{s.summaryLabel}</Txt>
            {summary.summary ? <Txt size={17} selectable>{summary.summary}</Txt> : null}
            {summary.keyPoints.length > 0 && (
              <View style={{ gap: 4 }}>
                <Txt size={14} weight="semibold">{s.keyPoints}</Txt>
                {summary.keyPoints.map((k, i) => <Txt key={i} size={16} selectable>{`• ${k}`}</Txt>)}
              </View>
            )}
          </Glass>
        )}
      </ScrollView>
    </View>
  );
}
