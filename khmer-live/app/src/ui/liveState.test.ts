import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../engine/TranslatorClient';
import { formatElapsed, orbState } from './liveState';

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
