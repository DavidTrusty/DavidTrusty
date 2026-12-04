import { native } from '../native/bridge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, View, type GestureResponderEvent, type HostInstance } from 'react-native';
import { newDoc } from '../docs/library';
import { langLabel, useT } from '../i18n';
import { RADIUS, useTheme } from '../theme';
import { Button, Glass, IconButton, ScreenHeader, ToggleRow, Txt } from '../ui/kit';
import { pickFile } from '../web';
import { STOP_CODES } from '../tools/audio';
import { scopedApi, visionTranslate, type VisionResult } from '../tools/client';
import { cropToPixels, fingerprint, LiveGate, zoomRect, type Rect } from '../tools/frame';
import { drawRegion, loadImage, sampleRgba, sizeOf, toJpeg, type Drawable } from '../tools/media';
import { useToolsT } from '../tools/strings';
import { DomHost, ErrorNote, ResultActions, uncertainPieces, type ToolProps } from '../tools/ui';

type Phase = 'intro' | 'live' | 'frozen' | 'empty';
type Pt = { x: number; y: number };
interface TrackCaps { zoom?: { min: number; max: number; step?: number }; torch?: boolean }

const isWeb = Platform.OS === 'web' && typeof document !== 'undefined';
const MAX_DIGITAL_ZOOM = 4;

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
  const [result, setResult] = useState<(VisionResult & { image: string }) | null>(null);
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
    setFrozen(drawRegion(video, r, 4096));
    setCrop(null); setResult(null); setError(null); setLive(false);
    stopCamera();
    setPhase('frozen');
  };

  const importBlob = async (blob: Blob) => {
    setError(null); setResult(null); setCrop(null); setLive(false);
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

  const runVision = async (src: Drawable, rect: Rect): Promise<boolean> => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true); setError(null);
    try {
      const image = toJpeg(drawRegion(src, rect, 1600), 0.85);
      const r = await visionTranslate(tapi, { image, register, glossary, spend, confidential }, ac.signal);
      if (!ac.signal.aborted) setResult({ ...r, image });
      return true;
    } catch (e) {
      if (!ac.signal.aborted) setError(e);
      return !STOP_CODES.concat('no_vision_provider', 'not_approved').includes((e as { code?: string }).code ?? '');
    } finally { if (!ac.signal.aborted) setBusy(false); }
  };

  const translateFrozen = () => {
    if (!frozen) return;
    const rect = crop ? cropToPixels(crop.a, crop.b, frozen.width, frozen.height) : { x: 0, y: 0, w: frozen.width, h: frozen.height };
    setCropping(false);
    void runVision(frozen, rect);
  };

  // ---- live mode: off by default; samples locally, sends only stable and new frames, capped per minute
  useEffect(() => {
    if (!live || phase !== 'live' || !video) return;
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
      void runVision(video, r).then((goOn) => { inFlight.current = false; if (!goOn) setLive(false); });
    }, 400);
    return () => clearInterval(i);
  }, [live, phase, video]); // eslint-disable-line react-hooks/exhaustive-deps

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
            <View {...livePinch} testID="cam-preview" style={{ width: '100%', aspectRatio: 3 / 4, maxHeight: 560, borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: th.hero.bg }}>
              <DomHost element={video} style={{ flex: 1 }} />
              {live && (
                <View style={{ position: 'absolute', left: 10, right: 10, bottom: 10, backgroundColor: th.hero.glass, borderRadius: RADIUS.sm, padding: 8 }}>
                  <Txt testID="live-count" size={13} color={th.hero.text}>
                    {liveState.status === 'capped' ? s.liveCapped : liveState.status === 'moving' ? s.liveWaiting : s.liveCount(liveState.count, gate.current.opts.maxPerMinute)}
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
              <ToggleRow testID="cam-live" label={s.liveMode} hint={s.liveHint} value={live} onChange={setLive} />
            </Glass>
          </View>
        )}

        {phase === 'frozen' && frozen && (
          <View style={{ gap: 12 }} onLayout={(e) => setHostW(e.nativeEvent.layout.width)}>
            <View ref={imgHost} {...cropDrag} testID="frozen-image"
              style={{ width: imgW || '100%', aspectRatio: aspect, alignSelf: 'center', borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: th.hero.bg }}>
              <DomHost element={frozen} style={{ flex: 1 }} />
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
            <Txt size={13} color={th.textFaint} center>{s.imagePrivacy}</Txt>
          </View>
        )}

        <View style={{ paddingHorizontal: 2 }}>
          <ToggleRow testID="tool-confidential" label={s.confidential} hint={s.confidentialHint} value={confidential} onChange={setConfidential} />
        </View>

        <ErrorNote s={s} error={error} testID="tool-error" />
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
                <Txt size={12} color={th.hero.textDim}>{s.noOverlay}</Txt>
              </>
            )}
            <ResultActions s={s} testID="vision" text={shareBody} speakText={result.translation} speakLang="km" speak={speak} stopSpeaking={stopSpeaking} onSave={library ? save : undefined} />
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
