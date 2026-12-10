import { describe, expect, it } from 'vitest';
import { continuityRows } from './engineDiag';
import { isTemporary, BRIEF_WAIT_MS } from '../core/session';
import type { MediaDiagnostics } from '../native/mediaDiag';

/** 3.6.1: which refusals are waited out, and what Diagnostics says about a long Android session. Simulated values only. */
describe('3.6.1 continuity', () => {
  it('a per-minute limit or a short cooldown is temporary; the daily allowance used up is not', () => {
    const now = 1_800_000_000_000;
    expect(isTemporary({ code: 'rate_limited' }, now)).toBe(true);
    expect(isTemporary({ code: 'free_exhausted', resetAt: now / 1000 + 40 }, now)).toBe(true);
    expect(isTemporary({ code: 'free_exhausted', resetAt: (now + BRIEF_WAIT_MS) / 1000 + 60 }, now)).toBe(false);
    expect(isTemporary({ code: 'free_exhausted', resetAt: 0 }, now)).toBe(false);
    expect(isTemporary({ code: 'free_exhausted', resetAt: 123 }, now)).toBe(false); // a reset long past is not a short wait
    expect(isTemporary({ code: 'not_approved', resetAt: now / 1000 + 10 }, now)).toBe(false);
  });

  it('Diagnostics shows the session length, the interruptions and why the last session ended', () => {
    const rows = continuityRows({ sessionSeconds: 7385, interruptions: 3, recoveries: 3, longestInterruptionMs: 95_000, interruptedNow: '',
      continuityLog: '10:00:00 interrupted: no network | 10:01:35 recovered after 1 min 35 s (no network)', endReason: '', lastEnd: 'screen_locked|1800000000000|3600' } as MediaDiagnostics);
    const v = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(v.length!.value).toBe('2 h 3 min');
    expect(v.interrupt!.value).toBe('3 (recovered 3; longest 95.0 s)');
    expect(v.events!.value).toContain('recovered after');
    expect(v.end!.value).toMatch(/^screen_locked after 1 h 0 min/); expect(v.end!.warn).toBe(true);
    expect(continuityRows({} as MediaDiagnostics)).toEqual([]); // an older APK: nothing invented
  });
});
