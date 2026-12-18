import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../engine/TranslatorClient';
import { formatElapsed, nativeStateView, noticeText, orbState } from './liveState';
import { strings } from '../i18n';

const snap = (p: Partial<Snapshot>): Snapshot => ({ phase: 'off', simulated: false, lang: '', route: null, lines: [], liveSrc: '', problem: null, notice: null, lagMs: 0, resetAt: null, online: true, pingMs: null, sessionUsd: 0, canReplay: false, providers: null, ...p } as Snapshot);

describe('orb state follows the real engine state (4.1)', () => {
  it('idle, listening, detecting, translating, speaking, generating', () => {
    expect(orbState(snap({}), 'idle')).toBe('idle');
    expect(orbState(snap({ phase: 'listening', lang: 'en' }), 'idle')).toBe('listening');
    expect(orbState(snap({ phase: 'listening', liveSrc: 'hel', lang: '' }), 'idle')).toBe('detecting');
    expect(orbState(snap({ phase: 'translating' }), 'idle')).toBe('translating');
    expect(orbState(snap({ phase: 'translating' }), 'speaking')).toBe('speaking');
    expect(orbState(snap({ phase: 'listening' }), 'generating')).toBe('generating');
  });
  it('a temporary limit is "waiting", a lost connection is "reconnecting", never "listening"', () => {
    expect(orbState(snap({ phase: 'listening', notice: 'rate_limited' }), 'idle')).toBe('waiting');
    expect(orbState(snap({ phase: 'listening', notice: 'offline' }), 'speaking')).toBe('reconnecting');
    expect(orbState(snap({ phase: 'reconnecting' }), 'idle')).toBe('reconnecting');
    expect(orbState(snap({ phase: 'connecting' }), 'idle')).toBe('reconnecting');
  });
  it('paused stays paused; a problem is shown as error; a notice after the session ended changes nothing', () => {
    expect(orbState(snap({ phase: 'paused', notice: 'rate_limited' }), 'idle')).toBe('paused');
    expect(orbState(snap({ phase: 'listening', problem: 'provider' }), 'speaking')).toBe('error');
    expect(orbState(snap({ phase: 'off', notice: 'offline' }), 'idle')).toBe('idle');
  });
});

describe('session time', () => {
  it('formats minutes and hours', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(754_000)).toBe('12:34');
    expect(formatElapsed(3_723_000)).toBe('1:02:03');
    expect(formatElapsed(-5)).toBe('00:00');
  });
});

describe('4.1.1: honest interruption states', () => {
  it('server unreachable, server trouble and provider trouble look like "reconnecting" (amber), never "listening"', () => {
    for (const notice of ['unreachable', 'server_trouble', 'provider_trouble'] as const) expect(orbState(snap({ phase: 'listening', notice }), 'idle')).toBe('reconnecting');
  });

  it('the Android service states: labels, calm banners that continue by themselves, orb; older APKs still work', () => {
    const t = strings.km;
    const now = 1_800_000_000_000;
    const v = (state?: string, extra: object = {}) => nativeStateView({ running: true, state, ...extra }, t, now);
    expect(v('unreachable')).toMatchObject({ label: t.nm_lblUnreachable, banner: t.nm_stUnreachable, orb: 'reconnecting' });
    expect(v('service')).toMatchObject({ label: t.nm_lblService, banner: t.nm_stService, orb: 'reconnecting' });
    expect(v('service', { waitUntil: now + 10 * 60_000 }).banner).toContain(t.n_continuesAt.split('{time}')[0]!);
    expect(v('offline')).toMatchObject({ label: 'គ្មានអ៊ីនធឺណិត', banner: t.nm_stOffline, orb: 'reconnecting' });
    expect(v('waiting', { until: now + 30_000 })).toMatchObject({ label: t.nm_lblWaiting, banner: t.nm_stWaiting, orb: 'waiting' });
    // an APK older than 3.6.1 sends no state at all: listening, no banner
    expect(v(undefined)).toMatchObject({ label: t.nm_listening, banner: null, orb: 'listening' });
    expect(nativeStateView(null, t, now)).toMatchObject({ label: t.nm_ready, banner: null, orb: 'idle' });
    expect(nativeStateView({ running: true, paused: true, state: 'service' }, t, now).banner).toBeNull();
    // the Khmer and English banners both say it continues by itself
    expect(strings.en.nm_stService).toMatch(/continuing by itself/);
    expect(strings.km.nm_stUnreachable).toMatch(/បន្តដោយខ្លួនឯង/);
  });

  it('a waiting notice shows the time it continues only when the server said so', () => {
    const now = 1_800_000_000_000;
    expect(noticeText({ notice: 'rate_limited', waitUntil: null }, strings.en, now)).toBe(strings.en.n_rate_limited);
    expect(noticeText({ notice: 'provider_trouble', waitUntil: now + 5 * 60_000 }, strings.en, now)).toMatch(/Continues at about \d\d:\d\d$/);
    expect(noticeText({ notice: 'unreachable', waitUntil: now + 5 * 60_000 }, strings.en, now)).toBe(strings.en.n_unreachable);
    expect(noticeText({ notice: null, waitUntil: null }, strings.en, now)).toBeNull();
  });
});
