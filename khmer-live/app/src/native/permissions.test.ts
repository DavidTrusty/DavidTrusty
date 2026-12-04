import { describe, expect, it } from 'vitest';
import { TranslatorClient } from '../engine/TranslatorClient';
import { wsLink } from '../engine/link';
import type { AudioIO } from '../audio/types';
import { DEFAULT_SETTINGS } from '../core/protocol';
import { classifyMediaError, micProblem, micTestResult, permissionReportLines, shouldRetryAfterPermission, type MediaFailure, type NativePermissions, type PermState } from './permissions';
import { strings } from '../i18n';

const err = (name: string) => Object.assign(new Error('x'), { name });

describe('3.3.2 permission facts', () => {
  it('only a real refusal counts as "denied"', () => {
    expect(classifyMediaError(err('NotAllowedError'))).toBe('denied');
    expect(classifyMediaError(err('SecurityError'))).toBe('denied');
    expect(classifyMediaError(err('NotReadableError'))).toBe('busy');
    expect(classifyMediaError(err('AbortError'))).toBe('busy');
    expect(classifyMediaError(err('NotFoundError'))).toBe('missing');
    expect(classifyMediaError(err('OverconstrainedError'))).toBe('missing');
    expect(classifyMediaError(new Error('?'))).toBe('other');
  });

  it('never says "go to Settings" when Android has already granted the microphone', () => {
    expect(micProblem('denied', 'granted')).toBe('mic_system');
    expect(micProblem('other', 'granted')).toBe('mic_system');
    expect(micProblem('busy', 'granted')).toBe('mic_busy');
    for (const lang of ['km', 'en'] as const) {
      expect(strings[lang].p_mic_system).not.toMatch(/Permissions →|ការអនុញ្ញាត →/);
      expect(strings[lang].p_mic_blocked).toMatch(lang === 'en' ? /Microphone/ : /មីក្រូហ្វូន/); // names the exact permission
    }
  });

  it('distinguishes an ordinary refusal from one only Settings can change', () => {
    expect(micProblem('denied', 'denied')).toBe('mic_denied');
    expect(micProblem('denied', 'not_asked')).toBe('mic_denied');
    expect(micProblem('denied', 'blocked')).toBe('mic_blocked');
    expect(micProblem('denied', null)).toBe('mic_denied'); // plain browser
    expect(micProblem('missing', 'blocked')).toBe('mic_missing');
  });

  it('continues by itself only when the permission was the reason and is granted now', () => {
    expect(shouldRetryAfterPermission('mic_blocked', 'granted')).toBe(true);
    expect(shouldRetryAfterPermission('mic_denied', 'granted')).toBe(true);
    expect(shouldRetryAfterPermission('mic_blocked', 'blocked')).toBe(false);
    expect(shouldRetryAfterPermission('mic_busy', 'granted')).toBe(false);
    expect(shouldRetryAfterPermission('need_code', 'granted')).toBe(false);
    expect(shouldRetryAfterPermission(null, 'granted')).toBe(false);
  });

  it('the setup microphone test separates silence, refusal, blocked and busy', () => {
    expect(micTestResult({ peak: 0.2 }, null)).toBe('ok');
    expect(micTestResult({ peak: 0.001 }, 'granted')).toBe('silent'); // allowed but nothing heard: not a permission problem
    expect(micTestResult({ error: err('NotAllowedError') }, 'blocked')).toBe('blocked');
    expect(micTestResult({ error: err('NotAllowedError') }, 'denied')).toBe('denied');
    expect(micTestResult({ error: err('NotAllowedError') }, 'granted')).toBe('busy');
    expect(micTestResult({ error: err('NotReadableError') }, 'granted')).toBe('busy');
  });

  it('the report shows every state and nothing secret', () => {
    const native: NativePermissions = { bridge: 2, microphone: 'blocked', camera: 'not_asked', notifications: 'denied', overlay: false, micSwitchExists: true, micMuted: false,
      captureActive: false, mediaService: false, meetingService: false, webView: 'com.google.android.webview 140', device: 'samsung SM-F956B', sdk: 35, multiWindow: true, lastWebRequest: 'refused_android' };
    const text = permissionReportLines({ native, bridge: true, webMic: 'denied', webCam: 'unsupported', lastMicFailure: 'denied', problem: 'mic_blocked', backend: 'reachable' }).join('\n');
    for (const want of ['Native bridge: connected (version 2)', 'microphone: blocked', 'camera: not_asked', 'notifications: denied', 'System-wide microphone switch: exists', 'Media capture consent: not active',
      'Foreground service: media not running', 'refused_android', 'samsung SM-F956B', 'split screen', 'WebView/browser permission, microphone: denied', 'Backend: reachable', 'Reason translation cannot start: mic_blocked']) expect(text).toContain(want);
    expect(text).not.toMatch(/token|api[_-]?key|Bearer|password/i);
    const browser = permissionReportLines({ native: null, bridge: false, webMic: 'prompt', webCam: 'prompt', lastMicFailure: null, problem: null, backend: 'unknown' }).join('\n');
    expect(browser).toContain('not present (running in a browser)');
    expect(permissionReportLines({ native: null, bridge: true, webMic: '', webCam: '', lastMicFailure: null, problem: null, backend: 'unknown' })[0]).toContain('old app');
  });
});

describe('3.3.2 start flow with the real Android state', () => {
  class NoWS { readyState = 0; binaryType = ''; onopen = null; onmessage = null; onclose = null; onerror = null; send() {} close() {} }
  function setup(nativeMic: () => PermState | null) {
    const state = { allow: false, failure: 'denied' as MediaFailure, asks: 0, starts: 0 };
    const audio: AudioIO = {
      lastMicFailure: null,
      requestPermission: async () => { state.asks++; audio.lastMicFailure = state.allow ? null : state.failure; return state.allow; },
      start: async () => { state.starts++; }, stop: async () => {}, playPcm: () => {}, playEncoded: async () => {}, queuedMs: () => 0, flush: () => {}, setVolume: () => {},
      getRoute: async () => ({ output: 'speaker', outputName: '', inputs: [], inputId: '' }), setInput: async () => {},
    };
    const client = new TranslatorClient({ audio, link: wsLink(() => 'https://example.com/', NoWS as unknown as typeof WebSocket), getToken: async () => 'tok', clearToken: async () => {}, nativeMic });
    return { client, state, tick: () => new Promise((r) => setTimeout(r, 0)) };
  }

  it('blocked in Android → exact message; allowed in Settings → starts by itself on return, no restart and no second tap', async () => {
    let android: PermState = 'blocked';
    const { client, state, tick } = setup(() => android);
    await client.start({ ...DEFAULT_SETTINGS });
    expect(client.snapshot.problem).toBe('mic_blocked');
    // the user allows the microphone in Settings and returns: the native side emits "permissions"
    android = 'granted'; state.allow = true;
    client.retryAfterPermission('granted');
    await tick(); await tick();
    expect(client.snapshot.problem).toBeNull();
    expect(state.starts).toBe(1);
    expect(client.snapshot.phase).not.toBe('off');
    await client.stop();
  });

  it('a permission event without a change does not start anything or loop', async () => {
    const { client, state } = setup(() => 'blocked');
    await client.start({ ...DEFAULT_SETTINGS });
    const asks = state.asks;
    client.retryAfterPermission('blocked'); client.retryAfterPermission('denied'); client.retryAfterPermission(null);
    expect(state.asks).toBe(asks);
    expect(client.snapshot.problem).toBe('mic_blocked');
  });

  it('never started → a permission event starts nothing', async () => {
    const { client, state, tick } = setup(() => 'granted');
    client.retryAfterPermission('granted'); await tick();
    expect(state.asks).toBe(0);
  });

  it('Android granted but the page was refused → "not a permission problem", and no retry loop', async () => {
    const { client, state } = setup(() => 'granted');
    await client.start({ ...DEFAULT_SETTINGS });
    expect(client.snapshot.problem).toBe('mic_system');
    const asks = state.asks;
    client.retryAfterPermission('granted');
    expect(state.asks).toBe(asks); // cleared, not retried automatically
    expect(client.snapshot.problem).toBeNull();
  });

  it('a busy microphone is reported as busy, whatever the permission', async () => {
    const { client, state } = setup(() => 'granted');
    state.failure = 'busy';
    await client.start({ ...DEFAULT_SETTINGS });
    expect(client.snapshot.problem).toBe('mic_busy');
  });
});
