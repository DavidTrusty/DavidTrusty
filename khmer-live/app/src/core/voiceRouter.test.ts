import { describe, expect, it } from 'vitest';
import type { NetCause } from './netCause';
import { normaliseOrder, VoiceRouter, type VoiceOutcome, type VoiceProviderId } from './voiceRouter';

/** The shared vectors (docs/voice-router-vectors.json): Android's VoiceRouter.kt passes the same file. */
interface Step {
  at: number;
  speak: Record<string, 'ok' | { cause: NetCause; untilMs?: number }>;
  expect: { spoke: VoiceProviderId | null; switched?: boolean; states?: Record<string, string> };
}
interface Case { name: string; order: string[]; allowed?: string[]; steps: Step[] }
interface Vectors { defaults: { restMs: number; minLimitMs: number; maxWaitMs: number }; cases: Case[] }

const FS = 'node:fs';
const vectors = async (): Promise<Vectors> => {
  const fs = (await import(/* @vite-ignore */ FS)) as { readFileSync: (u: URL, e: string) => string };
  return JSON.parse(fs.readFileSync(new URL('../../../docs/voice-router-vectors.json', import.meta.url), 'utf8')) as Vectors;
};

describe('voice router: shared vectors', () => {
  it('passes every case of docs/voice-router-vectors.json', async () => {
    const v = await vectors();
    expect(v.cases.length).toBeGreaterThanOrEqual(8);
    for (const c of v.cases) {
      const r = new VoiceRouter(c.order, c.allowed ?? null, v.defaults);
      c.steps.forEach((s, i) => {
        const tried: string[] = [];
        const out = r.speakSync(s.at, (id) => {
          tried.push(id);
          const a = s.speak[id];
          if (a === undefined) throw new Error(`${c.name} step ${i}: ${id} was asked but the vector has no answer for it`);
          return a as VoiceOutcome;
        });
        const where = `${c.name} — step ${i}`;
        expect(out.spoke, where).toBe(s.expect.spoke);
        if (s.expect.switched !== undefined) expect(out.switched, where).toBe(s.expect.switched);
        for (const [id, st] of Object.entries(s.expect.states ?? {})) expect(r.state(id as VoiceProviderId, s.at).kind, `${where}: ${id}`).toBe(st);
        expect(new Set(tried).size, `${where}: a provider was tried twice`).toBe(tried.length);
      });
    }
  });
});

describe('voice router: order and reasons', () => {
  it('keeps the device voice last unless the user put it first', () => {
    expect(normaliseOrder(['azure', 'device', 'gemini'])).toEqual(['azure', 'gemini', 'device']);
    expect(normaliseOrder(['device', 'gemini'], true)).toEqual(['device', 'gemini', 'azure']);
    expect(normaliseOrder(['gemini'], true)).toEqual(['gemini', 'azure', 'device']);
    expect(normaliseOrder(['azure', 'device'])).toEqual(['azure', 'device']);
    expect(normaliseOrder('nonsense')).toEqual(['azure', 'gemini', 'device']);
    expect(normaliseOrder(['x', 'azure', 'azure'], true)).toEqual(['azure', 'gemini', 'device']);
  });

  it('names the reason of a switch, and "back" when the better voice recovered', () => {
    const r = new VoiceRouter(['azure', 'gemini', 'device']);
    r.speakSync(0, () => 'ok');
    r.speakSync(10, (id) => (id === 'azure' ? { cause: 'quota', untilMs: 5000 } : 'ok'));
    expect(r.why('azure', 'gemini', 10)).toBe('quota');
    expect(r.why('gemini', 'azure', 6000)).toBe('back');
    r.report('gemini', { cause: 'config' }, 20);
    expect(r.why('gemini', 'device', 20)).toBe('setup');
    r.report('gemini', { cause: 'unreachable' }, 20);
    expect(r.why('gemini', 'device', 20)).toBe('outage');
    expect(r.switches).toBe(1);
  });

  it('an exhausted provider with no known reset is looked at again after 15 minutes, never sooner', () => {
    const r = new VoiceRouter(['azure', 'device']);
    r.report('azure', { cause: 'quota' }, 0);
    expect(r.state('azure', 899_999).kind).toBe('exhausted');
    expect(r.state('azure', 900_000).kind).toBe('ready');
  });
});
