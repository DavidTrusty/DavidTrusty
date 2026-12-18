/**
 * Contract between the web app and a native shell (the Khmer Live Android app hosts this same web
 * app in a WebView and adds what a browser cannot do). The full contract is in docs/NATIVE_BRIDGE.md;
 * the Android side lives in android/app/src/main/java/com/chandyhack/khmerlive/web/.
 *
 * Native → web: the native side injects `window.KhmerLiveNative` (synchronous methods returning
 * strings) and calls `window.__klNative.emit(event, json)` for events and results.
 * Every method is optional: the web app must keep working in a plain browser.
 */

import type { NativePermissions } from './permissions';
import type { MediaDiagnostics } from './mediaDiag';

/** 3.9: one line of the Android Live media transcript (memory only on the phone). khmer null = not translated (yet) or failed. */
export interface NativeLine { id: number; source: string; khmer: string | null; lang: string; at: number; failed: boolean }
/** 3.9: Live media output and floating-subtitle settings (stored by the Android app) */
export type LiveOutput = 'both' | 'voice' | 'subtitles';
export interface SubtitleOptions {
  output: LiveOutput; window: boolean; dual: boolean; size: 's' | 'm' | 'l' | 'xl';
  opacity: number; bg: 'dark' | 'light' | 'none'; layout: 'compact' | 'expanded'; visible: boolean;
}
export const DEFAULT_SUBTITLES: SubtitleOptions = { output: 'both', window: false, dual: false, size: 'm', opacity: 75, bg: 'dark', layout: 'compact', visible: true };

export interface NativeInfo { platform: 'android' | 'ios'; versionName: string; versionCode: number; sdk: number; bridge: number }
/**
 * What the Android Live media service is doing. 4.1.1 adds 'unreachable' (cannot reach the Khmer Live server) and
 * 'service' (the server or the free translation service is having trouble); older APKs never send them.
 * 'offline' is sent only after Android verified there is no validated network.
 */
export type NativeMediaState = 'idle' | 'starting' | 'listening' | 'translating' | 'paused' | 'call' | 'reconnecting' | 'offline' | 'waiting' | 'unreachable' | 'service';
export interface MediaStatus {
  running: boolean; paused: boolean; source: 'playback' | 'microphone'; lang: string; lastKhmer: string; error: string; bookmarks?: number;
  /** APK 3.6.1+: what the session is really doing; absent from older APKs */
  state?: NativeMediaState;
  /** while waiting: when it continues (ms since 1970), 0 = unknown */
  until?: number;
  /** APK 4.1.1+: with 'waiting' or 'service', when it continues (ms since 1970); absent/0 = unknown */
  waitUntil?: number;
  /** why the last session ended: user | screen_locked | projection_ended | quota | silence | offline | unauthorized | error … */
  endReason?: string;
}
export interface SharedItem { id: string; type: 'image' | 'audio' | 'text'; name: string; mime: string; size: number }
export interface UpdateInfo { current: number; available: number | null; versionName: string | null; notesKm: string; notesEn: string; state: 'idle' | 'checking' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'error'; progress: number; error: string }

export type NativeEvent =
  | { event: 'media'; data: MediaStatus }
  | { event: 'shared'; data: SharedItem }
  | { event: 'update'; data: UpdateInfo }
  | { event: 'auth'; data: { id: string; ok: boolean; error: string } }
  | { event: 'resume'; data: Record<string, never> }
  /** bridge 2 (3.3.2): the real Android permission state, after every dialog and on every return to the app */
  | { event: 'permissions'; data: NativePermissions }
  | { event: 'meeting'; data: { running: boolean; reason: '' | 'notification_stop' | 'start_failed' } }
  /** bridge 7 (3.8): the answer of ocrImage (on-device text recognition) */
  | { event: 'ocr'; data: NativeOcr }
  /** bridge 9 (4.2): the answer of previewVoice: which provider and voice really spoke, or why none could */
  | { event: 'voicePreview'; data: NativeVoicePreview };

/** bridge 9 (4.2): a Compare voices preview played by the Android app itself */
export interface NativeVoicePreview { id: string; ok: boolean; provider: string; voiceName: string; error?: { cause: string; untilMs?: number } }

/** bridge 7 (3.8): what Google ML Kit read on the phone. Boxes are [x0, y0, x1, y1] fractions 0…1 of the picture. */
export interface NativeOcr {
  id: string; ok: boolean; engine: 'mlkit'; script: string; ms: number; w: number; h: number; error: string;
  blocks: { text: string; lang: string; lines: number; box: [number, number, number, number] }[];
}

/** What `window.KhmerLiveNative` offers (bridge version 1). All arguments and results are strings. */
import type { DeviceStatus } from './runtime';
interface RawBridge {
  info(): string; // NativeInfo JSON
  /** after login: hand the device token and server address to the native side (for the background media service) */
  setSession(token: string, serverUrl: string, settingsJson: string): void;
  clearSession(): void;
  /** open the native live-media screen and start capture of other apps' audio (asks for Android's consent) */
  startMedia(optionsJson: string): void;
  stopMedia(): void;
  pauseMedia(): void;
  resumeMedia(): void;
  skipMedia(): void;
  replayMedia(): void;
  mediaStatus(): string; // MediaStatus JSON
  mediaBookmarks?(): string; // [{time, khmer, source, lang}] JSON; taking empties the list
  /** files shared into the app from other apps (screenshots, Telegram voice messages, text) */
  pendingShares(): string; // SharedItem[] JSON
  /** a shared file's content, base64, in chunks: readShare(id, offset, length) */
  readShare(id: string, offset: number, length: number): string;
  releaseShare(id: string): void;
  /** biometric / device credential prompt; the result arrives as event 'auth' with this id */
  authenticate(id: string, titleKm: string): void;
  canAuthenticate(): string; // 'yes' | 'no_hardware' | 'none_enrolled' | 'unavailable'
  /** bridge 7 (3.8): read the text in a JPEG/PNG data URL on the phone; the answer arrives as event 'ocr' with this id */
  ocrImage?(id: string, dataUrl: string, script: string): void;
  /** updates */
  checkUpdate(): void;
  startUpdate(): void;
  updateStatus(): string; // UpdateInfo JSON
  /** keep the meeting running in the background with a foreground notification while the web app records */
  startMeetingService(titleKm: string): void;
  stopMeetingService(): void;
  keepScreenOn(on: boolean): void;
  /** files: a WebView cannot download blob: URLs, share files or print — the native side does it */
  saveFile(name: string, mime: string, base64: string): string; // 'saved' | 'error'
  shareFile(name: string, mime: string, base64: string, textKm: string): string; // 'shared' | 'error'
  printHtml(html: string, jobName: string): void;
  /** bridge 2 (3.3.2) */
  permissions(): string; // NativePermissions JSON, read from Android at the moment of the call
  requestPermission(name: string): void; // 'microphone' | 'camera' | 'notifications'; answer arrives as event 'permissions'
  openAppSettings(page: string): void; // 'app' | 'overlay' | 'notifications'
  /** bridge 3 (3.4) */
  mediaDiagnostics(): string; // MediaDiagnostics JSON: providers, timings, voice, volume — never keys or text
  setMediaOptions(optionsJson: string): void; // e.g. {"voiceBoost":"strong"}; 3.7 also {register, glossary}; applies at once, starts nothing
  openMediaSettings(): void; // the native voice settings and previews
  /** bridge 8 (3.9): the Live media session transcript, memory only on the phone */
  mediaTranscript?(): string; // NativeLine[] JSON
  replayMediaLine?(id: number): void; // only while the session runs
  clearMediaTranscript?(): void;
  /** bridge 9 (4.2): play one Compare voices sample with the app's own voice path; answer = event 'voicePreview' */
  previewVoice?(json: string): void; // {id, provider, voice, text}
  stopVoicePreview?(): void;
  /** bridge 5 (3.5.2) */
  deviceStatus(): string; // DeviceStatus JSON: phone, Android version, capture support, consent, service, battery — never keys
}

type W = { KhmerLiveNative?: Partial<RawBridge>; __klNative?: { emit: (event: string, json: string) => void } };
const w = (typeof window !== 'undefined' ? window : {}) as W;
const listeners = new Set<(e: NativeEvent) => void>();

// the native side calls this; installed once
if (typeof window !== 'undefined' && !w.__klNative) {
  w.__klNative = {
    emit: (event, json) => {
      let data: unknown = {};
      try { data = JSON.parse(json); } catch { /* malformed */ }
      for (const fn of listeners) fn({ event, data } as NativeEvent);
    },
  };
}

const raw = (): Partial<RawBridge> | null => w.KhmerLiveNative ?? null;
const parse = <T>(s: string | undefined): T | null => { try { return s ? (JSON.parse(s) as T) : null; } catch { return null; } };

export const native = {
  /** true inside the Khmer Live Android app */
  get available(): boolean { return !!raw()?.info; },
  /** 3.5.2: the bridge exists AND answers this page (it refuses a page whose address is not the app's address) */
  get answers(): boolean { try { return !!raw()?.info?.(); } catch { return false; } },
  /** null in a browser and in an Android app older than 3.5.2 */
  deviceStatus: (): DeviceStatus | null => { try { return parse<DeviceStatus>(raw()?.deviceStatus?.()); } catch { return null; } },
  info: (): NativeInfo | null => parse<NativeInfo>(raw()?.info?.()),
  on(fn: (e: NativeEvent) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); },
  setSession: (token: string, serverUrl: string, settings: object) => raw()?.setSession?.(token, serverUrl, JSON.stringify(settings)),
  clearSession: () => raw()?.clearSession?.(),
  startMedia: (opts: object) => raw()?.startMedia?.(JSON.stringify(opts)),
  stopMedia: () => raw()?.stopMedia?.(),
  pauseMedia: () => raw()?.pauseMedia?.(),
  resumeMedia: () => raw()?.resumeMedia?.(),
  skipMedia: () => raw()?.skipMedia?.(),
  replayMedia: () => raw()?.replayMedia?.(),
  mediaStatus: (): MediaStatus | null => parse<MediaStatus>(raw()?.mediaStatus?.()),
  mediaBookmarks: (): { time: number; khmer: string; source: string; lang: string }[] => parse<{ time: number; khmer: string; source: string; lang: string }[]>(raw()?.mediaBookmarks?.()) ?? [],
  pendingShares: (): SharedItem[] => parse<SharedItem[]>(raw()?.pendingShares?.()) ?? [],
  /** Read a shared file completely as bytes. */
  async readShare(item: SharedItem): Promise<Uint8Array> {
    const out = new Uint8Array(item.size);
    const CHUNK = 512 * 1024;
    for (let off = 0; off < item.size; off += CHUNK) {
      const b64 = raw()?.readShare?.(item.id, off, Math.min(CHUNK, item.size - off)) ?? '';
      const bin = atob(b64);
      for (let i = 0; i < bin.length; i++) out[off + i] = bin.charCodeAt(i);
      await new Promise((r) => setTimeout(r, 0)); // keep the screen responsive
    }
    return out;
  },
  releaseShare: (id: string) => raw()?.releaseShare?.(id),
  canAuthenticate: (): string => raw()?.canAuthenticate?.() ?? 'unavailable',
  authenticate(titleKm: string): Promise<boolean> {
    const id = Math.random().toString(36).slice(2);
    return new Promise((resolve) => {
      const off = native.on((e) => { if (e.event === 'auth' && e.data.id === id) { off(); resolve(e.data.ok); } });
      raw()?.authenticate?.(id, titleKm);
    });
  },
  checkUpdate: () => raw()?.checkUpdate?.(),
  startUpdate: () => raw()?.startUpdate?.(),
  updateStatus: (): UpdateInfo | null => parse<UpdateInfo>(raw()?.updateStatus?.()),
  startMeetingService: (title: string) => raw()?.startMeetingService?.(title),
  stopMeetingService: () => raw()?.stopMeetingService?.(),
  keepScreenOn: (on: boolean) => raw()?.keepScreenOn?.(on),
  canSaveFiles: (): boolean => !!raw()?.saveFile,
  saveFile: (name: string, mime: string, bytes: Uint8Array | string): string => raw()?.saveFile?.(name, mime, toB64(bytes)) ?? 'error',
  shareFile: (name: string, mime: string, bytes: Uint8Array | string, text = ''): string => raw()?.shareFile?.(name, mime, toB64(bytes), text) ?? 'error',
  /** null in a browser and in an Android app older than 3.3.2 */
  permissions: (): NativePermissions | null => parse<NativePermissions>(raw()?.permissions?.()),
  requestPermission: (name: 'microphone' | 'camera' | 'notifications') => raw()?.requestPermission?.(name),
  canOpenSettings: (): boolean => !!raw()?.openAppSettings,
  openAppSettings: (page: 'app' | 'overlay' | 'notifications' | 'battery' = 'app') => raw()?.openAppSettings?.(page),
  /** null in a browser and in an Android app older than 3.4 */
  mediaDiagnostics: (): MediaDiagnostics | null => parse<MediaDiagnostics>(raw()?.mediaDiagnostics?.()),
  canMediaOptions: (): boolean => !!raw()?.setMediaOptions,
  /** 3.6: this Android app knows voice matching (bridge 6) */
  canVoiceMatch: (): boolean => { try { return (JSON.parse(raw()?.info?.() ?? '{}') as { bridge?: number }).bridge! >= 6; } catch { return false; } },
  /** 3.5: this Android app knows the two engines (bridge 4) */
  canEngine: (): boolean => { try { return (JSON.parse(raw()?.info?.() ?? '{}') as { bridge?: number }).bridge! >= 4; } catch { return false; } },
  setMediaOptions: (o: object) => raw()?.setMediaOptions?.(JSON.stringify(o)),
  openMediaSettings: () => raw()?.openMediaSettings?.(),
  /** 3.8: this Android app reads text on the phone (bridge 7, Google ML Kit) */
  canOcr: (): boolean => !!raw()?.ocrImage,
  /** On-device text recognition of one picture; null on timeout (12 s). Nothing leaves the phone. */
  ocr(dataUrl: string, script: string): Promise<NativeOcr | null> {
    const id = 'o' + Math.random().toString(36).slice(2, 12);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { off(); resolve(null); }, 12000);
      const off = native.on((e) => { if (e.event === 'ocr' && e.data.id === id) { clearTimeout(timer); off(); resolve(e.data); } });
      raw()?.ocrImage?.(id, dataUrl, script);
    });
  },
  /** 3.9: this Android app has output modes, floating subtitles and the session transcript (bridge 8) */
  canSubtitles: (): boolean => { try { return (JSON.parse(raw()?.info?.() ?? '{}') as { bridge?: number }).bridge! >= 8; } catch { return false; } },
  subtitleOptions: (): SubtitleOptions => ({ ...DEFAULT_SUBTITLES, ...(native.mediaDiagnostics()?.subtitles ?? {}) }),
  /** sends only the changed keys, under the names the Android bridge reads */
  setSubtitleOptions: (o: Partial<SubtitleOptions>) => {
    const map: Record<keyof SubtitleOptions, string> = { output: 'liveOutput', window: 'subWindow', dual: 'subDual', size: 'subSize', opacity: 'subOpacity', bg: 'subBg', layout: 'subLayout', visible: 'subVisible' };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) out[map[k as keyof SubtitleOptions]] = v;
    raw()?.setMediaOptions?.(JSON.stringify(out));
  },
  mediaTranscript: (): NativeLine[] => parse<NativeLine[]>(raw()?.mediaTranscript?.()) ?? [],
  replayMediaLine: (id: number) => raw()?.replayMediaLine?.(id),
  clearMediaTranscript: () => raw()?.clearMediaTranscript?.(),
  /** the bridge version of this Android app (0 in a browser) */
  bridgeVersion: (): number => { try { return Number((JSON.parse(raw()?.info?.() ?? '{}') as { bridge?: number }).bridge) || 0; } catch { return 0; } },
  /** 4.2: this Android app plays Compare voices previews itself (bridge 9) */
  canVoicePreview: (): boolean => native.bridgeVersion() >= 9 && !!raw()?.previewVoice,
  /** Play one sample through the app's own voice path; resolves with what really spoke (null after 30 s without an answer). */
  previewVoice(p: { provider: string; voice: string; text: string }): Promise<NativeVoicePreview | null> {
    const id = 'v' + Math.random().toString(36).slice(2, 12);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { off(); resolve(null); }, 30000);
      const off = native.on((e) => { if (e.event === 'voicePreview' && e.data.id === id) { clearTimeout(timer); off(); resolve(e.data); } });
      raw()?.previewVoice?.(JSON.stringify({ id, ...p }));
    });
  },
  stopVoicePreview: () => raw()?.stopVoicePreview?.(),
  canPrint: (): boolean => !!raw()?.printHtml,
  printHtml: (html: string, jobName: string) => raw()?.printHtml?.(html, jobName),
};

function toB64(bytes: Uint8Array | string): string {
  const u = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
