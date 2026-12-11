import { describe, expect, it } from 'vitest';
import { boundedContext, CONTEXT_CHARS, systemPrompt, userPrompt } from '../../app/src/core/prompt';
import { harness, until, wait } from './helpers.ts';

// 3.3: skip to live, delay reports, repeats, bounded context. Fake providers; no real service.
describe('Session 3.3 — queue control and intelligence', () => {
  it('skip_all drops the voice of everything waiting, keeps the subtitles, and later speech is spoken again', async () => {
    const h = harness({ ttsDelay: 200 });
    h.stt.cb!.onFinal('One sentence that is waiting.', 'en');
    h.stt.cb!.onFinal('Another sentence that is waiting.', 'en');
    await until(() => h.done().length >= 1 && h.ttsCalls.length >= 1);
    h.session.onMessage({ t: 'skip_all' });
    const skipped = h.json.filter((m) => m.t === 'skip' && m.reason === 'user').map((m) => (m as { id: number }).id);
    expect(skipped.length).toBeGreaterThan(0);
    await wait(260);
    // no audio for the skipped sentences after the skip
    expect(h.audio.filter((a) => skipped.includes(a.header.id)).length).toBe(0);
    // the text of the skipped sentences is still there
    expect(h.done().some((d) => skipped.includes(d.id) && d.text)).toBe(true);
    // new speech after the skip is translated and spoken normally
    h.stt.cb!.onFinal('Fresh speech after the skip.', 'en');
    await until(() => h.audio.some((a) => a.header.last && !skipped.includes(a.header.id)), 3000);
    h.session.close();
  });

  it('a translation still in flight when skipping is shown but not spoken', async () => {
    const h = harness({ translateDelay: 80 });
    h.stt.cb!.onFinal('This is being translated right now.', 'en');
    await until(() => h.translateCalls.length === 1);
    h.session.onMessage({ t: 'skip_all' });
    await until(() => h.done().length === 1);
    await wait(80);
    expect(h.done()[0]!.text).toContain('This is being translated');
    expect(h.ttsCalls.length).toBe(0);
    expect(h.json.some((m) => m.t === 'skip' && m.reason === 'user' && m.id === h.done()[0]!.id)).toBe(true);
    h.session.close();
  });

  it('reports the voice delay, and reports 0 after skipping', async () => {
    const h = harness({ ttsDelay: 400 });
    h.stt.cb!.onFinal('A fairly long sentence so that the estimated speaking time is clearly above zero seconds.', 'en');
    await until(() => h.json.some((m) => m.t === 'lag' && m.ms > 0), 3000);
    h.session.onMessage({ t: 'skip_all' });
    const lags = h.json.filter((m) => m.t === 'lag');
    expect(lags.at(-1)).toMatchObject({ ms: 0 });
    h.session.close();
  });

  it('does not translate a recogniser repeat twice, but keeps short intentional repeats', async () => {
    const h = harness();
    h.stt.cb!.onFinal('The meeting starts at nine tomorrow.', 'en');
    await until(() => h.done().length === 1);
    h.stt.cb!.onFinal('The meeting starts at nine tomorrow.', 'en');
    await wait(60);
    expect(h.translateCalls.length).toBe(1);
    h.stt.cb!.onFinal('No, no.', 'en');
    await until(() => h.done().length === 2);
    h.stt.cb!.onFinal('No, no.', 'en');
    await until(() => h.done().length === 3);
    h.session.close();
  });

  it('recording-based recognition: every recording is new speech, so identical text is still translated', async () => {
    const h = harness({ session: { wholeFinals: true } });
    h.stt.cb!.onFinal('The meeting starts at nine tomorrow.', 'en');
    await until(() => h.done().length === 1);
    h.stt.cb!.onFinal('The meeting starts at nine tomorrow.', 'en');
    await until(() => h.done().length === 2);
    h.session.close();
  });

  it('context sent with each request stays within the character budget', async () => {
    const h = harness();
    const long = 'word '.repeat(120).trim() + '.';
    for (let i = 0; i < 6; i++) { h.stt.cb!.onFinal(`${i} ${long}`, 'en'); await until(() => h.done().length === i + 1); }
    const ctx = h.translateCalls.at(-1)!.context;
    const size = ctx.reduce((n, c) => n + c.src.length + c.tgt.length, 0);
    expect(ctx.length).toBeGreaterThan(0);
    expect(size).toBeLessThanOrEqual(CONTEXT_CHARS + 50);
    h.session.close();
  });
});

describe('prompt 3.3', () => {
  it('boundedContext keeps the newest pairs and truncates a single huge one', () => {
    const pairs = Array.from({ length: 6 }, (_, i) => ({ src: `s${i} `.repeat(100), tgt: `t${i} `.repeat(100) }));
    const out = boundedContext(pairs);
    expect(out.at(-1)!.src).toBe(pairs[5]!.src);
    expect(out.reduce((n, c) => n + c.src.length + c.tgt.length, 0)).toBeLessThanOrEqual(CONTEXT_CHARS);
    const huge = boundedContext([{ src: 'x'.repeat(5000), tgt: 'y'.repeat(5000) }]);
    expect(huge).toHaveLength(1);
    expect(huge[0]!.src.length + huge[0]!.tgt.length).toBeLessThanOrEqual(CONTEXT_CHARS);
    expect(boundedContext([])).toEqual([]);
  });

  it('asks for meaning over word-for-word, accents, repeats and Khmer dates, and never for invention', () => {
    const sys = systemPrompt({ mode: 'tv', register: 'everyday', tgtLang: 'km', glossary: '' });
    expect(sys).toMatch(/never invent facts/);
    expect(sys).toMatch(/accents/);
    expect(sys).toMatch(/recogniser repeated/);
    expect(sys).toMatch(/ថ្ងៃទី/);
    expect(sys).toMatch(/Never summarise, never omit, never add/);
    const user = userPrompt({ text: 'Hi', srcLang: 'en', tgtLang: 'km', mode: 'tv', register: 'everyday', context: Array.from({ length: 6 }, () => ({ src: 'a'.repeat(900), tgt: 'b'.repeat(900) })), endOfPhrase: true, glossary: '' });
    expect(user.length).toBeLessThan(CONTEXT_CHARS + 300);
  });
});

describe('PHP prompt parity (3.3)', () => {
  it('kl_bounded_context in PHP keeps the same pairs as boundedContext in TypeScript', async () => {
    const { spawnSync } = await import('node:child_process');
    const { join } = await import('node:path');
    const php = spawnSync('php', ['-v']);
    if (php.status !== 0) return; // PHP not installed here: covered by the PHP backend tests elsewhere
    const pairs = Array.from({ length: 6 }, (_, i) => ({ src: `ស${i} `.repeat(60 + i * 20), tgt: `t${i} `.repeat(80) }));
    const file = join(__dirname, '../../server-php/api/_prompt.php');
    const r = spawnSync('php', ['-r', `require ${JSON.stringify(file)}; echo json_encode(kl_bounded_context(json_decode(stream_get_contents(STDIN), true)), JSON_UNESCAPED_UNICODE);`], { input: JSON.stringify(pairs), encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(boundedContext(pairs));
    const sys = spawnSync('php', ['-r', `require ${JSON.stringify(file)}; echo kl_system_prompt('tv','everyday','km','');`], { encoding: 'utf8' }).stdout;
    expect(sys).toBe(systemPrompt({ mode: 'tv', register: 'everyday', tgtLang: 'km', glossary: '' }));
  });

  it('3.7: every translation style gives the same prompt in TS and PHP; films never become formal by themselves', async () => {
    const { spawnSync } = await import('node:child_process');
    const { join } = await import('node:path');
    if (spawnSync('php', ['-v']).status !== 0) return;
    const file = join(__dirname, '../../server-php/api/_prompt.php');
    const cases: { mode: 'tv' | 'conversation' | 'meeting' | 'interpreter'; register: 'everyday' | 'formal' | 'casual' | 'literal'; tgtLang: string }[] = [];
    for (const mode of ['tv', 'conversation', 'meeting', 'interpreter'] as const) for (const register of ['everyday', 'formal', 'casual', 'literal'] as const) for (const tgtLang of ['km', 'fr']) cases.push({ mode, register, tgtLang });
    const code = `require ${JSON.stringify(file)}; foreach (json_decode(stream_get_contents(STDIN), true) as $c) echo kl_system_prompt($c['mode'], $c['register'], $c['tgtLang'], 'A = ក'), "\u{1E}";`;
    const out = spawnSync('php', ['-r', code], { input: JSON.stringify(cases), encoding: 'utf8' }).stdout.split('\u001e');
    cases.forEach((c, i) => expect(out[i], JSON.stringify(c)).toBe(systemPrompt({ ...c, glossary: 'A = ក' })));
    const tv = systemPrompt({ mode: 'tv', register: 'everyday', tgtLang: 'km', glossary: '' });
    expect(tv).not.toMatch(/Register: formal/); expect(tv).toMatch(/casual speech stays casual/);
    expect(systemPrompt({ mode: 'tv', register: 'casual', tgtLang: 'km', glossary: '' })).toMatch(/informal spoken Khmer/);
    expect(systemPrompt({ mode: 'tv', register: 'literal', tgtLang: 'km', glossary: '' })).toMatch(/literal translation/);
    expect(systemPrompt({ mode: 'meeting', register: 'everyday', tgtLang: 'km', glossary: '' })).toMatch(/Register: formal/); // meetings stay formal (unchanged)
    expect(tv).toMatch(/Idioms, proverbs, slang/); expect(tv).toMatch(/never convert units or currencies/);
  });
});
