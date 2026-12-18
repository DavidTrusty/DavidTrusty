import { describe, expect, it } from 'vitest';
import { BRIEF_WAIT_MS, causeStops, classifyFailure, parseRetryAfter, retryAfterMs, type NetCause } from './netCause';
import { ApiError } from '../engine/phpProviders';
import { ProviderError } from './providers/types';
import { Session } from './session';
import { MockTranslator, MockTts } from './providers/mock';
import type { ServerMsg } from './protocol';
import type { SttCallbacks } from './providers/types';

/** 4.1.1: one honest answer to "why did it fail?", shared by the web engine and (mirrored) the Android app. */
const NOW = 1_800_000_000_000;
const api = (status: number, body: object | string, headers: Record<string, string> = {}) =>
  new ApiError(status, typeof body === 'string' ? body : JSON.stringify(body), { get: (n: string) => headers[n.toLowerCase()] ?? null });

describe('4.1.1 classifyFailure', () => {
  it('only the browser saying it is offline is "offline"; a failed fetch is "unreachable"', () => {
    expect(classifyFailure(new TypeError('Failed to fetch'), { browserOffline: true }, NOW)).toBe('offline');
    expect(classifyFailure(new TypeError('Failed to fetch'), { browserOffline: false }, NOW)).toBe('unreachable');
    const abort = new Error('The operation timed out'); abort.name = 'TimeoutError';
    expect(classifyFailure(abort, {}, NOW)).toBe('unreachable');
    const ab2 = new Error('aborted'); ab2.name = 'AbortError';
    expect(classifyFailure(ab2, {}, NOW)).toBe('unreachable');
    // even an HTTP error is "offline" when the browser says there is no network (it cannot be trusted then)
    expect(classifyFailure(api(500, 'x'), { browserOffline: true }, NOW)).toBe('offline');
  });

  it('sign-in, approval and configuration problems', () => {
    expect(classifyFailure(api(401, { error: 'unauthorized' }), {}, NOW)).toBe('auth');
    expect(classifyFailure(new ProviderError('x', 'unauthorized'), {}, NOW)).toBe('auth');
    expect(classifyFailure(api(403, { error: 'not_approved' }), {}, NOW)).toBe('not_approved');
    expect(classifyFailure(api(403, { error: 'https_required' }), {}, NOW)).toBe('config');
    // "no provider is configured" (503 without a retry time) is configuration; with one it is a provider outage
    expect(classifyFailure(api(503, { error: 'provider_unavailable', message: 'No provider is configured' }), {}, NOW)).toBe('config');
    expect(classifyFailure(api(503, { error: 'provider_unavailable', cause: 'provider_error', resetAt: NOW / 1000 + 30, retryAfter: 30 }, { 'retry-after': '30' }), {}, NOW)).toBe('provider');
  });

  it('limits: a per-minute limit or a short wait is rate_limit, the real daily allowance is quota', () => {
    expect(classifyFailure(api(429, { error: 'rate_limited', cause: 'rate_limit', retryAfter: 20 }), {}, NOW)).toBe('rate_limit');
    expect(classifyFailure(api(429, 'Too Many Requests'), {}, NOW)).toBe('rate_limit');
    expect(classifyFailure(api(402, { error: 'free_exhausted', resetAt: NOW / 1000 + 120 }), {}, NOW)).toBe('rate_limit');
    expect(classifyFailure(api(402, { error: 'free_exhausted', resetAt: NOW / 1000 + 6 * 3600 }), {}, NOW)).toBe('quota');
    expect(classifyFailure(api(402, { error: 'limit_reached' }), {}, NOW)).toBe('quota');
  });

  it('provider failures and server failures are told apart', () => {
    expect(classifyFailure(api(502, { error: 'stt_failed', cause: 'provider_error', message: 'HTTP 500' }), {}, NOW)).toBe('provider');
    expect(classifyFailure(api(502, { error: 'translate_failed' }), {}, NOW)).toBe('provider');
    expect(classifyFailure(api(504, { error: 'provider_error' }), {}, NOW)).toBe('provider');
    const trailer = Object.assign(new ProviderError('translate_failed', 'translate_failed'), { serverCause: 'provider_error' });
    expect(classifyFailure(trailer, {}, NOW)).toBe('provider');
    expect(classifyFailure(api(500, '<html>Internal Server Error</html>'), {}, NOW)).toBe('server');
    expect(classifyFailure(api(503, 'Service Unavailable'), {}, NOW)).toBe('server');
    expect(classifyFailure(api(200, '<html>login</html>', {}), {}, NOW)).toBe('server'); // not JSON
    expect(classifyFailure(new Error('translation was cut off'), {}, NOW)).toBe('server');
    expect(classifyFailure(new Error('bad trailer'), {}, NOW)).toBe('server');
  });

  it('only quota, auth, not_approved and config stop a session', () => {
    const all: NetCause[] = ['offline', 'unreachable', 'server', 'provider', 'rate_limit', 'quota', 'auth', 'not_approved', 'config'];
    expect(all.filter(causeStops)).toEqual(['quota', 'auth', 'not_approved', 'config']);
  });

  it('retryAfterMs reads retryAfter, the Retry-After header and resetAt, capped at 15 minutes', () => {
    expect(retryAfterMs(api(429, { error: 'rate_limited', retryAfter: 20 }), NOW)).toBe(20_000);
    expect(retryAfterMs(api(503, 'down', { 'retry-after': '7' }), NOW)).toBe(7000);
    expect(retryAfterMs({ resetAt: NOW / 1000 + 90 }, NOW)).toBe(90_000);
    expect(retryAfterMs({ resetAt: NOW / 1000 + 86_400 }, NOW)).toBe(BRIEF_WAIT_MS);
    expect(retryAfterMs(new TypeError('Failed to fetch'), NOW)).toBeNull();
    expect(parseRetryAfter('abc')).toBeUndefined();
    expect(parseRetryAfter(new Date(NOW + 30_000).toUTCString(), NOW)).toBe(30);
  });
});

describe('4.1.1 regression: the owner\'s false "No internet"', () => {
  it('a 6-second session whose recognition fails with HTTP 500/502/503/401/402/429 while online is never classified \'offline\'', async () => {
    const bodies: [number, object | string][] = [
      [500, '<html>500</html>'], [502, { error: 'stt_failed', cause: 'provider_error' }], [503, { error: 'provider_unavailable', cause: 'provider_error', retryAfter: 30 }],
      [401, { error: 'unauthorized' }], [402, { error: 'free_exhausted', resetAt: Math.floor(Date.now() / 1000) + 3600 * 5 }], [429, { error: 'rate_limited', retryAfter: 10 }],
    ];
    for (const [status, body] of bodies) {
      // the classifier itself, with the browser online
      expect(classifyFailure(api(status, body), { browserOffline: false })).not.toBe('offline');
      // …and a real Session: 6 s into a Live media session the recogniser fails with this answer
      const sent: ServerMsg[] = [];
      let cb: SttCallbacks | null = null;
      const session = new Session({ spellNumbers: false, maxSessionHours: 1, offline: () => false },
        { stt: { name: 'fake', open: (_l, c) => { cb = c; return { write: () => undefined, close: () => undefined }; } }, translate: new MockTranslator(1), tts: new MockTts(), simulated: true },
        { add: () => undefined, limitReached: () => null, sessionUsd: () => 0, dayUsd: () => 0, dayLimitUsd: () => 0, flush: () => undefined },
        { sendJson: (m) => sent.push(m), sendAudio: () => undefined, close: () => undefined }, '');
      session.start({ ...(await import('./protocol')).DEFAULT_SETTINGS, mode: 'tv' }, false);
      await new Promise((r) => setTimeout(r, 5));
      const err = api(status, body);
      const stop = (status === 401 || status === 402);
      (cb as SttCallbacks | null)!.onError(err, stop);
      const errors = sent.filter((m): m is Extract<ServerMsg, { t: 'error' }> => m.t === 'error');
      expect(errors.length).toBeGreaterThan(0);
      for (const e of errors) expect(e.message).not.toBe('offline');
      if (!stop) expect(errors[0]!.fatal).toBe(false); // 500 / 502 / 503 / 429 are waited out, never a stop
      session.close();
    }
  });
});
