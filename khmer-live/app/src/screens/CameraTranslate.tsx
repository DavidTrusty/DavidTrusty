import { native } from '../native/bridge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, View, type GestureResponderEvent, type HostInstance } from 'react-native';
import { newDoc } from '../docs/library';
import { langLabel, useT } from '../i18n';
import { RADIUS, useTheme } from '../theme';
import { Button, Glass, IconButton, ScreenHeader, ToggleRow, Txt, primaryFill } from '../ui/kit';
import { pickFile } from '../web';
import { STOP_CODES } from '../tools/audio';
import { classifyFailure } from '../core/netCause';
import { scopedApi, visionTranslate, type VisionBlock, type VisionResult } from '../tools/client';
import { OCR_SCRIPTS, onDeviceEngine, readOnDevice, translateBlocks, type OcrEngine, type OcrScript, type SegmentStats } from '../tools/ocr';
import { containRect, LiveOcrPlan, overlayFont, SegmentCache, validBox, worthTranslating, type Box, type OcrBlock } from '../tools/overlay';
import { cropToPixels, fingerprint, LiveGate, zoomRect, type Rect } from '../tools/frame';
import { drawRegion, loadImage, sampleRgba, sizeOf, toJpeg, type Drawable } from '../tools/media';
import { useToolsT } from '../tools/strings';
import { DomHost, ErrorNote, ResultActions, uncertainPieces, type ToolProps } from '../tools/ui';

type Phase = 'intro' | 'live' | 'frozen' | 'empty';
/** What the result card shows: the answer plus where the text was read (3.8). */
type Shown = VisionResult & { image: string; engine: OcrEngine; ms: number; fallback?: boolean; fromLive?: boolean };
type Pt = { x: number; y: number };
interface TrackCaps { zoom?: { min: number; max: number; step?: number }; torch?: boolean }

const isWeb = Platform.OS === 'web' && typeof document !== 'undefined';
const MAX_DIGITAL_ZOOM = 4;
const SCRIPT_KEY = 'kl.ocrScript';
// script names are shown in their own writing, like a language picker
const SCRIPT_NATIVE: Partial<Record<OcrScript, string>> = { chinese: '中文', japanese: '日本語', korean: '한국어', devanagari: 'हिन्दी' };
const loadScript = (): OcrScript => {
  try { const v = globalThis.localStorage?.getItem(SCRIPT_KEY) as OcrScript | null; return v && OCR_SCRIPTS.includes(v) ? v : 'auto'; } catch { return 'auto'; }
};
const hasText = (blocks: OcrBlock[]) => blocks.some((b) => worthTranslating(b.text));
/** A box read on a cropped part, moved to the coordinates of the whole picture. */
const uncrop = (b: Box, r: Rect, W: number, H: number): Box =>
  [(r.x + b[0] * r.w) / W, (r.y + b[1] * r.h) / H, (r.x + b[2] * r.w) / W, (r.y + b[3] * r.h) / H].map((v) => Math.min(1, Math.max(0, v))) as Box;
const joinTr = (blocks: OcrBlock[]) => blocks.map((b) => b.tr ?? '').filter(Boolean).join('\n\n');

/**
 * Camera translation (mode "camera") and image / screenshot translation (mode "image").
 * Nothing is sent until the user presses Translate (or turns on live mode, which is off by default
 * and explained). The picture is downscaled to ≤ 1600 px JPEG before it leaves the phone, is not
 * stored by the server, and is kept in the library only if the user ticks "keep the photo".
 */
export function CameraTranslate(props: ToolProps & { mode?: 'camera' | 'image' }) {
  const { api, spend, glossary, library, speak, stopSpeaking, onBack, initialFile } = props;
  const mode = props.mode ?? 'camera';
  const s = useToolsT();
  const { ui } = useT();
  const th = useTheme();
  const register = props.register ?? 'everyday';

  const [phase, setPhase] = useState<Phase>(mode === 'camera' ? 'intro' : 'empty');
  const [camProblem, setCamProblem] = useState<string | null>(null);
  const [camBlocked, setCamBlocked] = useState(false);
  // back from Settings with the camera allowed: the stale message goes away at once
  useEffect(() => native.on((e) => { if (e.event === 'permissions' && e.data.camera === 'granted') { setCamBlocked(false); setCamProblem(null); } }), []);
  const [caps, setCaps] = useState<TrackCaps>({});
  const [torch, setTorch] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [frozen, setFrozen] = useState<HTMLCanvasElement | null>(null);
  const [cropping, setCropping] = useState(false);
  const [crop, setCrop] = useState<{ a: Pt; b: Pt } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Shown | null>(null);
  // 3.8: on-device reading, overlays, request accounting
  const device = useMemo(() => onDeviceEngine(), []);
  const [script, setScriptState] = useState<OcrScript>(loadScript);
  const setScript = (v: OcrScript) => { setScriptState(v); try { globalThis.localStorage?.setItem(SCRIPT_KEY, v); } catch { /* private mode */ } };
  const useDevice = !!device && script !== 'ai';
  const [liveBlocks, setLiveBlocks] = useState<OcrBlock[]>([]);
  const [liveSrc, setLiveSrc] = useState<{ w: number; h: number } | null>(null);
  const [previewSize, setPreviewSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [showOriginal, setShowOriginal] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [, setStatsTick] = useState(0);
  const cache = useRef(new SegmentCache());
  const plan = useRef(new LiveOcrPlan());
  const stats = useRef<SegmentStats>({ requests: 0, sentTexts: 0 });
  const [keepPhoto, setKeepPhoto] = useState(false);
  const [confidential, setConfidential] = useState(!!props.confidential);
  const [live, setLive] = useState(false);
  const [liveState, setLiveState] = useState<{ count: number; status: string }>({ count: 0, status: '' });
  const [hostW, setHostW] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const gate = useRef(new LiveGate());
  const inFlight = useRef(false);
  const imgHost = useRef<HostInstance>(null);
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const tapi = useMemo(() => scopedApi(api, { spend, confidential }), [api, spend, confidential]);

  const video = useMemo(() => {
    if (!isWeb) return null;
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.autoplay = true;
    v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
    v.style.cssText = 'width:100%;height:100%;object-fit:contain;transform-origin:center;display:block';
    v.setAttribute('data-testid', 'camera-video');
    return v;
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setTorch(false);
  }, []);
  useEffect(() => () => { stopCamera(); abortRef.current?.abort(); }, [stopCamera]);

  // the frozen picture is shown by its own canvas element
  useEffect(() => {
    if (frozen) frozen.style.cssText = 'width:100%;height:100%;display:block';
  }, [frozen]);

  const startCamera = async () => {
    setCamProblem(null);
    const md = isWeb ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia || !video) { setCamProblem(s.noCamera); return; }
    try {
      const stream = await md.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      streamRef.current = stream;
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      const track = stream.getVideoTracks()[0];
      const c = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & TrackCaps;
      setCaps({ zoom: c.zoom && typeof c.zoom.max === 'number' && c.zoom.max > (c.zoom.min ?? 1) ? { min: c.zoom.min ?? 1, max: c.zoom.max, step: c.zoom.step } : undefined, torch: c.torch === true });
      setZoom(1);
      setPhase('live');
    } catch (e) {
      const name = (e as Error).name;
      const blocked = native.permissions()?.camera === 'blocked';
      setCamBlocked(blocked);
      setCamProblem(name === 'NotAllowedError' || name === 'SecurityError' ? (native.available ? (blocked ? s.permBlockedApp : s.permDeniedApp) : s.permDenied) : s.noCamera);
    }
  };

  // zoom: the camera's own zoom when it has one, otherwise a CSS scale (and the same crop on capture)
  useEffect(() => {
    if (phase !== 'live' || !video) return;
    const track = streamRef.current?.getVideoTracks()[0];
    if (caps.zoom && track) {
      const z = Math.min(caps.zoom.max, Math.max(caps.zoom.min, zoom));
      void track.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }).catch(() => undefined);
      video.style.transform = '';
    } else video.style.transform = zoom > 1 ? `scale(${zoom})` : '';
  }, [zoom, phase, caps.zoom, video]);

  const zoomMax = caps.zoom ? caps.zoom.max : MAX_DIGITAL_ZOOM;
  const zoomMin = caps.zoom ? Math.max(1, caps.zoom.min) : 1;
  const setZoomClamped = (z: number) => setZoom(Math.round(Math.min(zoomMax, Math.max(zoomMin, z)) * 10) / 10);

  const toggleTorch = () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !caps.torch) return;
    const next = !torch;
    void track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] }).then(() => setTorch(next), () => setTorch(false));
  };

  /** What the user sees of the live picture, in video pixels (digital zoom crops the centre). */
  const visibleRect = (): Rect | null => {
    if (!video) return null;
    const { w, h } = sizeOf(video);
    if (!w || !h) return null;
    return caps.zoom ? { x: 0, y: 0, w, h } : zoomRect(w, h, zoom);
  };

  const capture = () => {
    const r = visibleRect();
    if (!video || !r) return;
    const still = drawRegion(video, r, 4096);
    setFrozen(still);
    setCrop(null); setError(null); setNote(null);
    // freeze-frame: what live mode already translated stays on the picture, with no new request
    // (the overlays were measured on exactly this visible rectangle)
    const kept = live ? liveBlocks.filter((b) => b.tr && b.box) : [];
    if (kept.length) {
      cache.current.fill('km', register, kept, true);
      setResult({ blocks: kept as VisionBlock[], translation: joinTr(kept), srcLang: kept.find((b) => b.lang !== 'und')?.lang ?? 'und',
        uncertain: /\[\?\]/.test(joinTr(kept)), provider: '', image: toJpeg(drawRegion(still, { x: 0, y: 0, w: still.width, h: still.height }, 1600), 0.85),
        engine: useDevice ? device! : 'vision', ms: 0, fromLive: true });
      setNote(s.frozenNote);
      setStatsTick((n) => n + 1);
    } else setResult(null);
    setLive(false); setLiveBlocks([]);
    stopCamera();
    setPhase('frozen');
  };

  const importBlob = async (blob: Blob) => {
    setError(null); setResult(null); setCrop(null); setLive(false); setNote(null); setLiveBlocks([]);
    try {
      const img = await loadImage(blob);
      const { w, h } = sizeOf(img);
      stopCamera();
      setFrozen(drawRegion(img, { x: 0, y: 0, w, h }, 4096));
      setPhase('frozen');
    } catch { setError({ code: 'bad_image' }); }
  };
  const importPhoto = async () => {
    const f = await pickFile('image/jpeg,image/png,image/webp,image/heic,image/*');
    if (f) await importBlob(f);
  };
  useEffect(() => { if (initialFile) void importBlob(initialFile); }, [initialFile]); // eslint-disable-line react-hooks/exhaustive-deps

  const isStop = (e: unknown) => STOP_CODES.concat('no_vision_provider', 'not_approved').includes((e as { code?: string }).code ?? '') && classifyFailure(e) !== 'provider';

  /** The server's AI reads and translates the picture (any language incl. Khmer); boxes are approximate. */
  const runVision = async (src: Drawable, rect: Rect, extra: Partial<Shown> = {}): Promise<{ goOn: boolean; result?: Shown }> => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true); setError(null);
    try {
      const image = toJpeg(drawRegion(src, rect, 1600), 0.85);
      const r = await visionTranslate(tapi, { image, register, glossary, spend, confidential }, ac.signal);
      const { w: W, h: H } = sizeOf(src);
      const blocks = r.blocks.map((b) => (b.box ? { ...b, box: uncrop(b.box, rect, W || rect.w, H || rect.h) } : b));
      const shown: Shown = { ...r, blocks, image, engine: 'vision', ms: 0, ...extra };
      if (!ac.signal.aborted) setResult(shown);
      return { goOn: true, result: shown };
    } catch (e) {
      if (!ac.signal.aborted) setError(e);
      return { goOn: !isStop(e) };
    } finally { if (!ac.signal.aborted) setBusy(false); }
  };

  /** 3.8: read on the device (free, nothing sent), then translate only the texts the cache does not know. */
  const runDevice = async (src: HTMLCanvasElement, rect: Rect) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true); setError(null); setNote(null);
    let fallback = false;
    try {
      const part = drawRegion(src, rect, 1600);
      const image = toJpeg(part, 0.85);
      const read = await readOnDevice(part, script, () => image);
      if (ac.signal.aborted) return;
      if (read.error === 'model_unavailable') { setNote(s.modelDownloading); return; }
      if (read.ok && hasText(read.blocks)) {
        cache.current.fill('km', register, read.blocks, true);
        const out = await translateBlocks(tapi, cache.current, read.blocks, { tgtLang: 'km', register, glossary, spend, confidential }, stats.current, ac.signal);
        if (ac.signal.aborted) return;
        const blocks = out.blocks.map((b) => ({ ...b, box: b.box ? uncrop(b.box, rect, src.width, src.height) : undefined }));
        const translation = joinTr(blocks);
        setResult({ blocks: blocks as VisionBlock[], translation, srcLang: out.srcLang, uncertain: /\[\?\]/.test(translation), provider: '', image, engine: read.engine, ms: read.ms });
        setStatsTick((n) => n + 1);
        return;
      }
      fallback = true;
    } catch (e) {
      if (!ac.signal.aborted) setError(e);
      return;
    } finally { if (!ac.signal.aborted && !fallback) setBusy(false); }
    // the phone saw no text (or could not read): the server's AI tries, and the user is told
    setNote(s.ocrFallback);
    await runVision(src, rect, { fallback: true });
  };

  const translateFrozen = () => {
    if (!frozen) return;
    const rect = crop ? cropToPixels(crop.a, crop.b, frozen.width, frozen.height) : { x: 0, y: 0, w: frozen.width, h: frozen.height };
    setCropping(false); setNote(null);
    if (useDevice) void runDevice(frozen, rect);
    else void runVision(frozen, rect);
  };

  // ---- live mode: off by default; samples locally, sends only stable and new frames, capped per minute
  // ---- live mode with an on-device reader (3.8): read every ~0.9 s on the phone for free; ask the server only
  // for NEW text, once the reading is stable, one request at a time, at most 8 a minute (LiveOcrPlan)
  useEffect(() => {
    if (!live || phase !== 'live' || !video || !useDevice) return;
    plan.current.reset();
    let stopped = false, reading = false;
    const ac = new AbortController();
    const tick = async () => {
      if (reading || stopped) return;
      const r = visibleRect();
      if (!r) return;
      reading = true;
      try {
        const read = await readOnDevice(drawRegion(video, r, 1280), script, (c) => toJpeg(c, 0.7));
        if (stopped) return;
        if (!read.ok) {
          if (read.error === 'model_unavailable') { setNote(s.modelDownloading); setLive(false); }
          return; // 'busy' / a failed frame: simply the next one
        }
        const now = Date.now();
        setLiveSrc({ w: r.w, h: r.h });
        setLiveBlocks(cache.current.fill('km', register, read.blocks));
        const missing = cache.current.missing('km', register, read.blocks);
        const step = plan.current.step(read.blocks, missing, now);
        setLiveState({ count: plan.current.sentInLastMinute(now), status: step });
        if (step !== 'translate') return;
        plan.current.inFlight = true;
        translateBlocks(tapi, cache.current, read.blocks, { tgtLang: 'km', register, glossary, spend, confidential }, stats.current, ac.signal)
          .then(() => { if (!stopped) { setLiveBlocks((cur) => cache.current.fill('km', register, cur)); setStatsTick((n) => n + 1); } })
          .catch((e) => { if (!stopped) { setError(e); if (isStop(e)) setLive(false); } })
          .finally(() => { plan.current.inFlight = false; });
      } finally { reading = false; }
    };
    const i = setInterval(() => void tick(), plan.current.opts.readEveryMs);
    return () => { stopped = true; clearInterval(i); ac.abort(); };
  }, [live, phase, video, useDevice, script, register, glossary, spend, confidential, tapi]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- live mode without an on-device reader: the 3.x picture gate (whole picture to the server's AI)
  useEffect(() => {
    if (!live || phase !== 'live' || !video || useDevice) return;
    gate.current.reset();
    const i = setInterval(() => {
      const now = Date.now();
      const sample = sampleRgba(video);
      if (!sample) return;
      const d = inFlight.current ? 'busy' : gate.current.offer(fingerprint(sample.data, sample.w, sample.h), now);
      setLiveState({ count: gate.current.sentInLastMinute(now), status: d });
      if (d !== 'send') return;
      const r = visibleRect();
      if (!r) return;
      inFlight.current = true;
      void runVision(video, r).then(({ goOn, result: res }) => {
        inFlight.current = false;
        if (!goOn) setLive(false);
        if (res) { setLiveSrc({ w: r.w, h: r.h }); setLiveBlocks(res.blocks.filter((b) => b.box && b.tr)); }
      });
    }, 400);
    return () => clearInterval(i);
  }, [live, phase, video, useDevice]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!live) { setLiveBlocks([]); setLiveState({ count: 0, status: '' }); } }, [live]);

  // ---- gestures: pinch to zoom on the live picture, drag a rectangle on the frozen one
  const touchesOf = (e: GestureResponderEvent) => (e.nativeEvent.touches ?? []) as unknown as { pageX: number; pageY: number }[];
  const dist = (t: { pageX: number; pageY: number }[]) => Math.hypot(t[0]!.pageX - t[1]!.pageX, t[0]!.pageY - t[1]!.pageY);
  const livePinch = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderGrant: (e: GestureResponderEvent) => { const t = touchesOf(e); pinch.current = t.length >= 2 ? { d: dist(t), z: zoom } : null; },
    onResponderMove: (e: GestureResponderEvent) => {
      const t = touchesOf(e);
      if (t.length < 2) return;
      if (!pinch.current) { pinch.current = { d: dist(t), z: zoom }; return; }
      setZoomClamped(pinch.current.z * (dist(t) / Math.max(1, pinch.current.d)));
    },
    onResponderRelease: () => { pinch.current = null; },
  };
  const point = (e: GestureResponderEvent): Pt | null => {
    const el = imgHost.current as unknown as HTMLElement | null;
    if (!el?.getBoundingClientRect) return null;
    const r = el.getBoundingClientRect();
    const ne = e.nativeEvent as unknown as { pageX: number; pageY: number };
    return { x: (ne.pageX - window.scrollX - r.left) / r.width, y: (ne.pageY - window.scrollY - r.top) / r.height };
  };
  const cropDrag = cropping ? {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => { const p = point(e); if (p) setCrop({ a: p, b: p }); },
    onResponderMove: (e: GestureResponderEvent) => { const p = point(e); if (p) setCrop((c) => (c ? { a: c.a, b: p } : { a: p, b: p })); },
  } : {};

  const save = async () => {
    if (!library || !result) return;
    const now = Date.now();
    const title = (result.translation || result.blocks[0]?.text || (mode === 'camera' ? s.titleCamera : s.titleImage)).split('\n')[0]!.slice(0, 60);
    const doc = newDoc('camera', title, confidential, now);
    doc.endedAt = now;
    doc.body = result.translation;
    doc.srcLang = result.srcLang;
    doc.lines = [{ at: now, speaker: '', src: result.blocks.map((b) => b.text).join('\n\n'), srcLang: result.srcLang, text: result.translation, tgtLang: 'km', uncertain: result.uncertain || undefined }];
    await library.put(doc);
    // the picture only when the user asked for it; encrypted like every document
    if (keepPhoto) await library.putRecord('photo:' + doc.id, result.image);
  };

  // ---- layout -----------------------------------------------------------------------------------
  const aspect = frozen ? frozen.width / Math.max(1, frozen.height) : 3 / 4;
  const imgW = hostW ? Math.min(hostW, 520 * aspect) : 0;
  // crop rectangle in 0..1 of the displayed picture
  const cropStyle = crop ? {
    left: `${Math.min(crop.a.x, crop.b.x) * 100}%`, top: `${Math.min(crop.a.y, crop.b.y) * 100}%`,
    width: `${Math.abs(crop.b.x - crop.a.x) * 100}%`, height: `${Math.abs(crop.b.y - crop.a.y) * 100}%`,
  } as const : null;
  const original = result ? result.blocks.map((b) => b.text).join('\n\n') : '';
  const resultBoxes = result ? result.blocks.filter((b) => validBox(b.box) && (b.tr || showOriginal)) : [];
  const imgH = imgW ? imgW / aspect : 0;
  const liveRect = liveSrc ? containRect(previewSize.w, previewSize.h, liveSrc.w, liveSrc.h) : null;
  const liveShown = liveBlocks.filter((b) => validBox(b.box) && (b.tr || showOriginal));
  const speakBlock = (b: OcrBlock, srcLang: string) => {
    const lang = b.lang && b.lang !== 'und' ? b.lang : srcLang;
    if (showOriginal || !b.tr) void speak(b.text, lang === 'und' ? 'en' : lang);
    else void speak(b.tr, 'km');
  };
  /** Translations drawn over the text they replace (white glass, black text: readable on any photo). */
  const overlays = (blocks: OcrBlock[], heightPx: number, prefix: string, srcLang: string) => blocks.map((b, i) => {
    const [x0, y0, x1, y1] = b.box!;
    const label = showOriginal || !b.tr ? b.text : b.tr;
    const f = overlayFont((y1 - y0) * (heightPx || 300), b.lines ?? 1);
    return (
      <Pressable key={i} testID={`${prefix}-${i}`} accessibilityRole="button" accessibilityLabel={label} onPress={() => speakBlock(b, srcLang)}
        style={[{ position: 'absolute', left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, minHeight: `${(y1 - y0) * 100}%`,
          backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 5, paddingHorizontal: 3, justifyContent: 'center' },
          th.prism ? { borderWidth: 1, borderColor: 'rgba(66,123,255,0.55)' } : null,
          th.prism && Platform.OS === 'web' ? ({ boxShadow: '0 2px 10px rgba(38,62,140,0.28)', animationKeyframes: [{ '0%': { opacity: 0 }, '100%': { opacity: 1 } }], animationDuration: th.reduceMotion ? '0ms' : '180ms', animationTimingFunction: 'ease-out' } as object) : null]}>
        <Txt size={f} color="#101827" style={{ lineHeight: Math.round(f * 1.35) }}>{label}</Txt>
      </Pressable>
    );
  });
  const scriptPicker = device ? (
    <Glass style={{ padding: 14, gap: 10 }} testID="ocr-script">
      <Txt size={14} weight="semibold" color={th.textDim}>{s.scriptLabel}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(device === 'mlkit' ? OCR_SCRIPTS : (['auto', 'ai'] as OcrScript[])).map((v) => {
          const on = v === script;
          const label = v === 'auto' ? s.scriptAuto : v === 'latin' ? s.scriptLatin : v === 'ai' ? s.scriptAi : SCRIPT_NATIVE[v]!;
          return (
            <Pressable key={v} testID={`ocr-script-${v}`} accessibilityRole="button" {...({ 'aria-pressed': on } as object)} onPress={() => setScript(v)}
              style={[{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: RADIUS.pill, borderWidth: 1,
                borderColor: on ? (th.prism ? 'transparent' : th.text) : th.border, backgroundColor: on ? (th.prism ? th.accent : th.text) : 'transparent' }, on ? primaryFill(th) : null]}>
              <Txt size={14} weight={on ? 'semibold' : 'medium'} color={on ? (th.prism ? th.accentText : th.bg) : th.text}>{label}</Txt>
            </Pressable>
          );
        })}
      </View>
      {script === 'ai' && <Txt size={13} color={th.textFaint}>{s.scriptAiHint}</Txt>}
    </Glass>
  ) : null;
  const statusLine = result ? (result.engine === 'mlkit' ? s.readOnPhone(result.ms) : result.engine === 'textdetector' ? s.readInBrowser : s.readByServer) : '';
  const shareBody = result ? [result.translation, original].filter(Boolean).join('\n\n———\n\n') : '';

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={mode === 'camera' ? s.titleCamera : s.titleImage} onBack={() => { stopCamera(); onBack(); }} testID="tool-back" />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }} scrollEnabled={!cropping}>
        {phase === 'intro' && (
          <Glass style={{ padding: 18, gap: 14 }} testID="cam-intro">
            <Txt size={19} weight="bold">{s.permTitle}</Txt>
            <Txt size={16} color={th.textDim}>{s.permBody}</Txt>
            {camProblem && <Txt testID="cam-problem" size={15} color={th.danger}>{camProblem}</Txt>}
            {camProblem && camBlocked && native.canOpenSettings() && <Button testID="cam-android-settings" kind="ghost" icon="settings-outline" label={s.openAndroidSettings} onPress={() => native.openAppSettings('app')} />}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <Button testID="cam-allow" icon="camera-outline" label={s.permAllow} onPress={() => void startCamera()} />
              <Button testID="cam-import" kind="ghost" icon="image-outline" label={s.importPhoto} onPress={() => void importPhoto()} />
            </View>
          </Glass>
        )}

        {phase === 'empty' && (
          <Glass style={{ padding: 18, gap: 14, alignItems: 'flex-start' }} testID="img-empty">
            <Txt size={16} color={th.textDim}>{s.imagePrivacy}</Txt>
            <Button testID="img-import" icon="image-outline" label={s.importPhoto} onPress={() => void importPhoto()} />
          </Glass>
        )}

        {phase === 'live' && (
          <View style={{ gap: 12 }}>
            <View {...livePinch} testID="cam-preview" onLayout={(e) => setPreviewSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} style={{ width: '100%', aspectRatio: 3 / 4, maxHeight: 560, borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: th.hero.bg }}>
              <DomHost element={video} style={{ flex: 1 }} />
              {/* 4.1: viewfinder corners and, while nothing is translated yet, a soft scanning line. Page
                  overlays only: the picture that is read comes from the video itself, so these never reach the reading. */}
              <Viewfinder scanning={live && liveShown.length === 0 && liveState.status !== 'capped' && liveState.status !== 'nothing'} />
              {live && liveRect && liveShown.length > 0 && (
                <View testID="ov-live" style={{ position: 'absolute', left: liveRect.x, top: liveRect.y, width: liveRect.w, height: liveRect.h }}>
                  {overlays(liveShown, liveRect.h, 'ov-live', 'und')}
                </View>
              )}
              {live && (
                <View style={{ position: 'absolute', left: 10, right: 10, bottom: 10, backgroundColor: th.hero.glass, borderRadius: RADIUS.sm, padding: 8 }}>
                  <Txt testID="live-count" size={13} color={th.hero.text}>
                    {liveState.status === 'capped' ? s.liveCapped
                      : liveState.status === 'moving' || liveState.status === 'unstable' ? s.liveWaiting
                      : liveState.status === 'nothing' ? s.liveNothing
                      : useDevice && !liveState.status ? s.liveReading
                      : s.liveCount(liveState.count, useDevice ? plan.current.opts.maxPerMinute : gate.current.opts.maxPerMinute)}
                  </Txt>
                </View>
              )}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-start' }}>
              <IconButton testID="cam-zoom-out" icon="remove" label={s.zoomOut} disabled={zoom <= zoomMin} onPress={() => setZoomClamped(zoom - 0.5)} />
              <IconButton testID="cam-capture" icon="camera" label={s.capture} active onPress={capture} />
              <IconButton testID="cam-zoom-in" icon="add" label={s.zoomIn} disabled={zoom >= zoomMax} onPress={() => setZoomClamped(zoom + 0.5)} />
              {caps.torch && <IconButton testID="cam-torch" icon={torch ? 'flashlight' : 'flashlight-outline'} label={torch ? s.torchOff : s.torchOn} active={torch} onPress={toggleTorch} />}
              <IconButton testID="cam-import-live" icon="image-outline" label={s.importPhoto} onPress={() => void importPhoto()} />
            </View>
            <Txt size={13} color={th.textFaint} center>{`${zoom.toFixed(1)}×`}</Txt>
            <Glass style={{ padding: 14, gap: 6 }}>
              <ToggleRow testID="cam-live" label={s.liveMode} hint={useDevice ? s.liveHintDevice : s.liveHint} value={live} onChange={setLive} />
              {live && <ToggleRow testID="ov-original-live" label={s.showOriginal} value={showOriginal} onChange={setShowOriginal} />}
            </Glass>
            {scriptPicker}
          </View>
        )}

        {phase === 'frozen' && frozen && (
          <View style={{ gap: 12 }} onLayout={(e) => setHostW(e.nativeEvent.layout.width)}>
            <View ref={imgHost} {...cropDrag} testID="frozen-image"
              style={{ width: imgW || '100%', aspectRatio: aspect, alignSelf: 'center', borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: th.hero.bg }}>
              <DomHost element={frozen} style={{ flex: 1 }} />
              {!cropping && resultBoxes.length > 0 && (
                <View testID="ov-frozen" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
                  {overlays(resultBoxes, imgH, 'ov-frozen', result!.srcLang)}
                </View>
              )}
              {cropStyle && (
                <View pointerEvents="none" testID="crop-rect" style={{ position: 'absolute', ...cropStyle, borderWidth: 3, borderColor: th.accent, backgroundColor: th.accentSoft, opacity: 0.55 }} />
              )}
            </View>
            {cropping && <Txt size={14} color={th.textDim} center>{s.cropHint}</Txt>}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
              <Button testID="tool-translate" icon="language" label={busy ? s.translating : s.translate} disabled={busy} onPress={translateFrozen} />
              {cropping
                ? <Button testID="crop-done" kind="ghost" icon="checkmark" label={s.cropDone} onPress={() => setCropping(false)} />
                : <Button testID="crop" kind="ghost" icon="crop-outline" label={s.crop} onPress={() => setCropping(true)} />}
              {crop && <Button testID="crop-reset" kind="ghost" icon="scan-outline" label={s.cropReset} onPress={() => setCrop(null)} />}
              {mode === 'camera'
                ? <Button testID="cam-retake" kind="ghost" icon="refresh" label={s.retake} onPress={() => { setFrozen(null); setResult(null); setCrop(null); void startCamera(); }} />
                : <Button testID="img-import-again" kind="ghost" icon="image-outline" label={s.importPhoto} onPress={() => void importPhoto()} />}
            </View>
            {result && result.blocks.some((b) => validBox(b.box)) && (
              <Glass style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
                <ToggleRow testID="ov-original" label={s.showOriginal} value={showOriginal} onChange={setShowOriginal} />
              </Glass>
            )}
            {scriptPicker}
            <Txt size={13} color={th.textFaint} center>{s.imagePrivacy}</Txt>
          </View>
        )}

        <View style={{ paddingHorizontal: 2 }}>
          <ToggleRow testID="tool-confidential" label={s.confidential} hint={s.confidentialHint} value={confidential} onChange={setConfidential} />
        </View>

        <ErrorNote s={s} error={error} testID="tool-error" />
        {note && <Txt testID="ocr-note" size={14} color={th.textDim}>{note}</Txt>}
        {busy && !result && <ActivityIndicator color={th.accentStrong} />}

        {result && (
          <Glass tone="hero" style={{ padding: 18, gap: 14 }} testID="vision-result">
            {result.blocks.length === 0 ? (
              <Txt testID="vision-notext" size={17} color={th.hero.text}>{s.noText}</Txt>
            ) : (
              <>
                <Txt size={13} weight="semibold" color={th.hero.textDim}>{s.detected(langLabel(result.srcLang, ui))}</Txt>
                <View style={{ gap: 6 }}>
                  <Txt size={13} weight="semibold" color={th.hero.textDim}>{s.translation}</Txt>
                  <Txt testID="vision-translation" size={20} color={th.hero.text} selectable>
                    {uncertainPieces(result.translation).map((p, i) => p.uncertain
                      ? <Txt key={i} size={20} weight="bold" color={th.warn}>{p.text}</Txt>
                      : p.text)}
                  </Txt>
                </View>
                <View style={{ gap: 6 }}>
                  <Txt size={13} weight="semibold" color={th.hero.textDim}>{s.original}</Txt>
                  {result.blocks.map((b, i) => (
                    <Txt key={i} testID={`vision-block-${i}`} size={15} color={th.hero.textDim} selectable>
                      {uncertainPieces(b.text).map((p, k) => p.uncertain ? <Txt key={k} size={15} weight="bold" color={th.warn}>{p.text}</Txt> : p.text)}
                    </Txt>
                  ))}
                </View>
                {result.uncertain && <Txt testID="vision-uncertain" size={14} color={th.warn}>{s.uncertainNote}</Txt>}
                <Txt testID="ocr-overlay-note" size={12} color={th.hero.textDim}>
                  {!result.blocks.some((b) => validBox(b.box)) ? s.noOverlay : result.engine === 'vision' ? `${s.overlayHint} ${s.approxOverlay}` : s.overlayHint}
                </Txt>
              </>
            )}
            <ResultActions s={s} testID="vision" text={shareBody} speakText={result.translation} speakLang="km" speak={speak} stopSpeaking={stopSpeaking} onSave={library ? save : undefined} />
            {result.blocks.length > 0 && (
              <Button tone="hero" kind="ghost" testID="vision-speak-original" icon="volume-medium-outline" label={s.speakOriginal}
                onPress={() => void speak(original, result.srcLang === 'und' ? 'en' : result.srcLang)} />
            )}
            <Txt testID="ocr-status" size={12} color={th.hero.textDim}>{statusLine}</Txt>
            {stats.current.requests + cache.current.hits > 0 && (
              <Txt testID="ocr-requests" size={12} color={th.hero.textDim}>{s.requestsUsed(stats.current.requests, cache.current.hits)}</Txt>
            )}
            {!library && <Txt size={13} color={th.hero.textDim}>{s.noLibrary}</Txt>}
            <Txt size={12} color={th.hero.textDim}>{s.machineNote}</Txt>
          </Glass>
        )}
        {result && library && (
          <Glass style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
            <ToggleRow testID="keep-photo" label={s.keepPhoto} hint={s.keepPhotoHint} value={keepPhoto} onChange={setKeepPhoto} />
          </Glass>
        )}
      </ScrollView>
    </View>
  );
}

/** Camera viewfinder: four corner brackets and an optional scanning line (CSS transform; still with reduced motion). */
function Viewfinder({ scanning }: { scanning: boolean }) {
  const th = useTheme();
  if (!th.prism) return null;
  const c = 'rgba(255,255,255,0.9)';
  const corner = (pos: object, key: string) => <View key={key} pointerEvents="none" style={[{ position: 'absolute', width: 34, height: 34, borderColor: c }, pos]} />;
  const move = scanning && Platform.OS === 'web' && !th.reduceMotion;
  return (
    <View pointerEvents="none" testID="cam-viewfinder" style={{ position: 'absolute', left: 14, right: 14, top: 14, bottom: 60 }}>
      {corner({ left: 0, top: 0, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 14 }, 'tl')}
      {corner({ right: 0, top: 0, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 14 }, 'tr')}
      {corner({ left: 0, bottom: 0, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 14 }, 'bl')}
      {corner({ right: 0, bottom: 0, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 14 }, 'br')}
      {scanning && (
        <View testID="cam-scan" style={[{ position: 'absolute', left: 8, right: 8, top: 0, height: 3, borderRadius: 2, backgroundColor: 'rgba(32,217,206,0.85)' },
          Platform.OS === 'web' ? ({ backgroundImage: 'linear-gradient(90deg, rgba(32,217,206,0) 0%, #20D9CE 30%, #427BFF 70%, rgba(66,123,255,0) 100%)', boxShadow: '0 0 14px rgba(32,217,206,0.8)' } as object) : null,
          move ? ({ animationKeyframes: [{ '0%': { transform: [{ translateY: 0 }], opacity: 0 }, '10%': { opacity: 1 }, '90%': { opacity: 1 }, '100%': { transform: [{ translateY: 380 }], opacity: 0 } }], animationDuration: '2400ms', animationIterationCount: 'infinite', animationTimingFunction: 'ease-in-out' } as object) : { top: '45%' }]} />
      )}
    </View>
  );
}
