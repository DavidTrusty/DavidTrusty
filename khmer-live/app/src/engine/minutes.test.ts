import { afterEach, describe, expect, it, vi } from 'vitest';
import { newDoc } from '../docs/library';
import type { SavedDoc, TranscriptLine } from '../docs/model';
import { generateMinutes, lineText, parts } from './minutes';
import { Api, ApiError } from './phpProviders';

const api = new Api(() => 'https://example.com/khmerlive', async () => 'tok');
afterEach(() => vi.unstubAllGlobals());
const line = (i: number, text = 'ប្រយោគ ' + i): TranscriptLine => ({ at: 1_800_000_000_000 + i * 60_000, speaker: '', src: 'sentence ' + i, srcLang: 'en', text, tgtLang: 'km' });
const empty = { summary: '', objectives: [], keyPoints: [], statements: [], decisions: [], agreements: [], actions: [], unresolved: [], followUps: [], recommendations: [] };
const doc = (n: number, confidential = false): SavedDoc => ({ ...newDoc('meeting', 'Budget meeting', confidential), location: 'Room 2', participants: ['A', 'B'], lines: Array.from({ length: n }, (_, i) => line(i, 'ក'.repeat(400) + i)) });

describe('meeting minutes client', () => {
  it('a transcript line carries time, the speaker only if typed, and marks unclear or untranslated speech', () => {
    expect(lineText({ ...line(0), speaker: 'លោក ក' })).toMatch(/^\[\d\d:\d\d\] លោក ក: ប្រយោគ 0$/);
    expect(lineText(line(1))).toMatch(/^\[\d\d:\d\d\] ប្រយោគ 1$/);
    expect(lineText({ ...line(2), text: '' })).toContain('(sentence 2)');
    expect(lineText({ ...line(3), uncertain: true })).toContain('មិនច្បាស់');
  });

  it('cuts long meetings into parts at line boundaries without losing a line', () => {
    const lines = Array.from({ length: 60 }, (_, i) => line(i, 'ក'.repeat(400) + i));
    const p = parts(lines);
    expect(p.length).toBeGreaterThan(2);
    expect(p.every((x) => x.length <= 9000)).toBe(true);
    expect(p.join('\n').split('\n').length).toBe(60);
  });

  it('short meeting: one request; sends the confidential flag, spend mode and meeting details', async () => {
    const calls: any[] = [];
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => { calls.push(JSON.parse(init.body as string)); return new Response(JSON.stringify({ minutes: { ...empty, summary: 'សង្ខេប', decisions: ['អនុម័តថវិកា'] }, provider: 'approved-llm' })); });
    const m = await generateMinutes(api, doc(3, true), { spend: 'free', glossary: 'budget = ថវិកា' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ stage: 'notes', confidential: true, spend: 'free', glossary: 'budget = ថវិកា', meta: { title: 'Budget meeting', location: 'Room 2', participants: 'A, B' } });
    expect(m).toMatchObject({ summary: 'សង្ខេប', decisions: ['អនុម័តថវិកា'], provider: 'approved-llm' });
    expect(m.generatedAt).toBeGreaterThan(0);
  });

  it('long meeting: notes for every part, then one merge, with progress', async () => {
    const stages: string[] = [];
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => { const b = JSON.parse(init.body as string); stages.push(b.stage); return new Response(JSON.stringify({ minutes: { ...empty, summary: b.stage }, provider: 'p' })); });
    const progress: string[] = [];
    const m = await generateMinutes(api, doc(60), { spend: 'free', glossary: '', onProgress: (a, b) => progress.push(`${a}/${b}`) });
    const n = stages.filter((s) => s === 'notes').length;
    expect(n).toBeGreaterThan(2);
    expect(stages.filter((s) => s === 'merge')).toHaveLength(1);
    expect(stages.at(-1)).toBe('merge');
    expect(m.summary).toBe('merge');
    expect(progress.at(-1)).toBe(`${n + 1}/${n + 1}`);
  });

  it('a refusal (confidential with no approved provider, or allowance used up) reaches the screen as such', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"not_approved"}', { status: 403 }));
    await expect(generateMinutes(api, doc(2, true), { spend: 'free', glossary: '' })).rejects.toMatchObject({ code: 'not_approved' });
    vi.stubGlobal('fetch', async () => new Response('{"error":"free_exhausted","resetAt":1900000000}', { status: 402 }));
    const e = await generateMinutes(api, doc(2), { spend: 'free', glossary: '' }).catch((x) => x as ApiError);
    expect(e).toMatchObject({ code: 'free_exhausted', resetAt: 1900000000 });
  });

  it('an empty document is not sent anywhere', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await expect(generateMinutes(api, doc(0), { spend: 'free', glossary: '' })).rejects.toThrow('empty');
    expect(f).not.toHaveBeenCalled();
  });
});
