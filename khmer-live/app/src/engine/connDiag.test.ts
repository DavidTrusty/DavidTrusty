import { describe, expect, it } from 'vitest';
import { connectionReport, connectionRows, safe, type ConnInput } from './connDiag';
import type { MediaDiagnostics } from '../native/mediaDiag';
import { strings } from '../i18n';

/** 4.1.1 Diagnostics → Connection and continuity. SIMULATED fixtures only (no device was used). */
const TOKEN = 'eyJjIjoiMTIzLTQ1Ni03ODkiLCJleHAiOjE4MDAwMDAwMDB9.abcDEF123456ghiJKL789mnoPQR';
const CODE = '123-456-789';
const TRANSCRIPT = 'Good evening, here is the news';
const KHMER = 'សួស្តី ពិភពលោក';
const NOW = Date.UTC(2026, 11, 18, 10, 0, 0);

const fixture = (android: Partial<MediaDiagnostics> | null): ConnInput => ({
  now: NOW, browserOnline: true,
  web: {
    lastPing: { at: NOW - 4000, ms: 182 }, sessionReachable: true, providers: { stt: 'whisper-http', translate: 'server', tts: 'azure' },
    lastTranslatedAt: NOW - 2000, lastError: { at: NOW - 60_000, cause: 'provider', status: 502, code: 'stt_failed' },
    probes: 3, interruptions: 2, recoveries: 2, sessionStartedAt: NOW - 3_600_000, lastSessionMs: 0,
  },
  log: [
    { at: NOW - 70_000, kind: 'down', cause: 'provider', status: 503, code: 'provider_unavailable' },
    { at: NOW - 40_000, kind: 'up', cause: 'provider', durMs: 30_000 },
  ],
  webVersion: '4.1.1', apk: { name: '4.1.1', code: 4110 }, bridge: 8,
  android: android as MediaDiagnostics | null,
});

const androidFull: Partial<MediaDiagnostics> & Record<string, unknown> = {
  interruptions: 4, recoveries: 3, sessionSeconds: 5400, endReason: '', lastEnd: 'user|1800000000000|3600',
  net: { type: 'wifi', validated: true, metered: false },
  backend: { reachable: true, pingMs: 140, checkedAt: NOW - 5000 },
  downCause: 'provider', lastTranslatedAt: NOW - 1000,
  lastError: { at: NOW - 9000, cause: 'provider', status: 503, code: 'provider_unavailable', provider: 'groq' },
  probes: 7, fgs: true, consent: 'granted',
  battery: { ignoringOptimizations: true, powerSave: false, backgroundRestricted: false, standbyBucket: 'active' },
  appVersion: '4.1.1', appCode: 4110,
  events: [
    { at: NOW - 9000, kind: 'interrupted', detail: `provider 503 token=${TOKEN}`, status: 503 },
    { at: NOW - 8000, kind: 'note', detail: `code ${CODE} ${KHMER} ${TRANSCRIPT}` },
    { at: NOW - 3000, kind: 'recovered', detail: 'provider', durMs: 6000 },
  ],
  // fields a report must never pick up even if an APK sent them
  lastKhmer: KHMER, transcript: TRANSCRIPT, token: TOKEN, accessCode: CODE,
};

describe('4.1.1 connection and continuity diagnostics', () => {
  it('the copyable report contains no key, token, access code, transcript or translated text', () => {
    const r = connectionReport(fixture(androidFull), strings.en);
    for (const secret of [TOKEN, TOKEN.slice(0, 12), CODE, TRANSCRIPT, 'evening', 'news', KHMER]) expect(r).not.toContain(secret);
    // …and still says what happened
    expect(r).toContain('provider · HTTP 502 · stt_failed');
    expect(r).toContain('wifi · validated yes · metered no');
    expect(r).toContain('reachable · 140 ms');
    expect(r).toContain('4.1.1 (4110) · bridge 8');
    expect(r).toContain('down provider HTTP 503 provider_unavailable');
    expect(r).toContain('recovered provider 0 min 6 s');
    expect(r).toContain('interrupted provider 503 … HTTP 503');
  });

  it('an older Android app (no 4.1.1 keys) and the website: rows only for what exists, nothing invented', () => {
    const web = connectionRows({ ...fixture(null), apk: null, bridge: null });
    expect(web.map((r) => r.id)).toEqual(['online', 'ping', 'session', 'providers', 'lastok', 'lasterr', 'reconn', 'duration', 'web']);
    const old = connectionRows(fixture({ interruptions: 1, recoveries: 1 } as MediaDiagnostics));
    expect(old.map((r) => r.id)).toEqual(['online', 'ping', 'session', 'providers', 'lastok', 'lasterr', 'reconn', 'duration', 'web', 'apk', 'acount']);
    expect(connectionRows(fixture({} as MediaDiagnostics)).some((r) => r.id === 'net')).toBe(false);
  });

  it('flags what needs attention: revoked capture, no validated network, background restricted, ping failed', () => {
    const rows = connectionRows({ ...fixture({ ...androidFull, consent: 'ended', net: { type: 'cellular', validated: false, metered: true }, battery: { ignoringOptimizations: false, powerSave: true, backgroundRestricted: true, standbyBucket: 'rare' } }), web: { ...fixture(null).web, lastPing: { at: NOW, ms: null } } });
    const warn = rows.filter((r) => r.warn).map((r) => r.id);
    expect(warn).toEqual(expect.arrayContaining(['consent', 'net', 'battery', 'ping']));
    expect(rows.find((r) => r.id === 'consent')!.value).toBe('ended by Android');
  });

  it('every label exists in Khmer and English', () => {
    for (const r of connectionRows(fixture(androidFull))) { expect(strings.km[r.label]).toBeTruthy(); expect(strings.en[r.label]).toBeTruthy(); }
  });

  it('safe() keeps short technical words only', () => {
    expect(safe(`Bearer ${TOKEN}`)).toBe('…');
    expect(safe(`key: sk-abc`)).toBe('…');
    expect(safe(KHMER)).toBe('…');
    expect(safe(TRANSCRIPT)).not.toMatch(/evening|news|Good/);
    expect(safe('provider HTTP 503 provider_unavailable after 12 s')).toBe('provider HTTP 503 provider_unavailable after 12 s');
    expect(safe(`network lost (wifi) ${CODE}`)).toBe('network lost wifi …');
  });
});

describe('4.1.1 Android OutageLog details', () => {
  it('keeps every fixed phrase the Android service writes', async () => {
    const { safe } = await import('./connDiag');
    for (const d of ['service trouble (HTTP 503 provider_unavailable)', 'no internet', 'server unreachable', 'free service limit', 'Gemini reconnecting',
      'Gemini Live -> Standard: quota', 'ended by Android at screen lock', 'low-power waiting for sound', 'sound again', 'network wifi validated', 'recovered', 'media', 'screen_locked']) {
      expect(safe(d), d).not.toContain('…');
    }
    expect(safe('token abc123secretvalue hello there')).toContain('…');
  });
});
