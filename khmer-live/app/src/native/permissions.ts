/**
 * Permission facts (3.3.2). Before this, every failed microphone request was reported as
 * "allow the microphone in the phone settings", whatever the real reason, and nothing was checked
 * again when the user came back from Settings.
 *
 * Pure functions, unit-tested. The real Android state comes from the native bridge
 * (`native.permissions()`); a plain browser has no bridge and only the browser's own answer.
 */

export type PermState = 'granted' | 'not_asked' | 'denied' | 'blocked';

/** BridgeJson.permissions of the Android app (bridge 2). No tokens, keys or spoken text. */
export interface NativePermissions {
  bridge: number;
  microphone: PermState;
  camera: PermState;
  notifications: PermState | 'not_needed';
  overlay: boolean;
  micSwitchExists: boolean;
  micMuted: boolean;
  captureActive: boolean;
  mediaService: boolean;
  meetingService: boolean;
  webView: string;
  device: string;
  sdk: number;
  multiWindow: boolean;
  lastWebRequest: '' | 'granted' | 'asking' | 'refused_android' | 'refused_origin' | 'refused_unsupported';
}

/** Why getUserMedia failed. Only `denied` is about permission. */
export type MediaFailure = 'denied' | 'busy' | 'missing' | 'other';

export function classifyMediaError(e: unknown): MediaFailure {
  const name = (e as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'missing';
  return 'other';
}

export type MicProblem = 'mic_denied' | 'mic_blocked' | 'mic_system' | 'mic_busy' | 'mic_missing';

/**
 * The message for a microphone that could not be opened.
 * `nativeMic` is the REAL Android state when the app runs inside the Android shell, else null.
 *  - Android says granted but the page was refused → never "go to Settings": it is not a permission problem.
 *  - Android says blocked → only Settings helps: say exactly which permission.
 *  - otherwise an ordinary refusal: pressing Start again asks again.
 */
export function micProblem(failure: MediaFailure | null, nativeMic: PermState | null): MicProblem {
  if (failure === 'busy') return 'mic_busy';
  if (failure === 'missing') return 'mic_missing';
  if (nativeMic === 'granted') return 'mic_system';
  if (nativeMic === 'blocked') return 'mic_blocked';
  if (failure === 'other') return 'mic_system';
  return 'mic_denied';
}

export const isMicProblem = (p: string | null): p is MicProblem =>
  p === 'mic_denied' || p === 'mic_blocked' || p === 'mic_system' || p === 'mic_busy' || p === 'mic_missing';

/** Back from Settings (or after Android's dialog): continue by itself when the microphone is allowed now. */
export function shouldRetryAfterPermission(problem: string | null, nativeMic: PermState | null): boolean {
  return nativeMic === 'granted' && (problem === 'mic_denied' || problem === 'mic_blocked');
}

/** Result of the short microphone test in the guided setup. */
export type MicTest = 'ok' | 'silent' | 'denied' | 'blocked' | 'busy' | 'missing';

export function micTestResult(outcome: { peak: number } | { error: unknown }, nativeMic: PermState | null): MicTest {
  if ('peak' in outcome) return outcome.peak > 0.01 ? 'ok' : 'silent';
  const f = classifyMediaError(outcome.error);
  if (f === 'busy' || f === 'other') return 'busy';
  if (f === 'missing') return 'missing';
  if (nativeMic === 'granted') return 'busy'; // allowed in Android: this is not a permission problem
  return nativeMic === 'blocked' ? 'blocked' : 'denied';
}

/** The browser's own idea of a permission, where it offers one (WebView often does not). */
export async function webPermission(name: 'microphone' | 'camera'): Promise<string> {
  try {
    const q = (navigator as { permissions?: { query(d: { name: string }): Promise<{ state: string }> } }).permissions;
    if (!q) return 'unsupported';
    return (await q.query({ name })).state;
  } catch { return 'unsupported'; }
}

/** Lines for the copyable diagnostic report. Names and states only. */
export function permissionReportLines(a: {
  native: NativePermissions | null; bridge: boolean; webMic: string; webCam: string;
  lastMicFailure: MediaFailure | null; problem: string | null; backend: 'reachable' | 'unreachable' | 'unknown';
}): string[] {
  const n = a.native;
  const out = [
    `Native bridge: ${a.bridge ? `connected${n ? ` (version ${n.bridge})` : ' (old app: no permission report)'}` : 'not present (running in a browser)'}`,
  ];
  if (n) {
    out.push(
      `Android permission, microphone: ${n.microphone}`,
      `Android permission, camera: ${n.camera}`,
      `Android permission, notifications: ${n.notifications}`,
      `Display over other apps (floating controller, optional): ${n.overlay ? 'allowed' : 'not allowed'}`,
      `System-wide microphone switch: ${n.micSwitchExists ? 'exists on this phone; its position cannot be read by apps' : 'not on this phone'}${n.micMuted ? '; microphone is MUTED for all apps' : ''}`,
      `Media capture consent: ${n.captureActive ? 'active (capturing other apps’ sound)' : 'not active'}`,
      `Foreground service: media ${n.mediaService ? 'running' : 'not running'}, meeting ${n.meetingService ? 'running' : 'not running'}`,
      `Last answer to the page’s microphone/camera request: ${n.lastWebRequest || 'none yet'}`,
      `Device: ${n.device}, Android API ${n.sdk}${n.multiWindow ? ', split screen / pop-up window' : ''}`,
      `WebView: ${n.webView || 'unknown'}`,
    );
  }
  out.push(
    `WebView/browser permission, microphone: ${a.webMic}`,
    `WebView/browser permission, camera: ${a.webCam}`,
    `Last microphone failure in the page: ${a.lastMicFailure ?? 'none'}`,
    `Backend: ${a.backend}`,
    `Reason translation cannot start: ${a.problem ?? 'none'}`,
  );
  return out;
}
