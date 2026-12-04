import { describe, expect, it } from 'vitest';
import { ApiError } from '../engine/phpProviders';
import { diagReport, runDiagnostics, type StepId } from './run';

const session = { v: 1, simulated: false, mode: 'free', modeCeiling: 'free', confidential: false, stt: 'azure', translate: 'server', tts: ['azure', 'device'], azure: { region: 'x', voiceFemale: 'a', voiceMale: 'b' }, spellNumbers: true, khmerRecognition: 'good' };

function fakeApi(over: Record<string, () => unknown> = {}) {
  const calls: string[] = [];
  const api = {
    ctx: { spend: 'free', confidential: false },
    json: async (path: string, _m: string, body?: { srcLang?: string }) => {
      calls.push(path + (body?.srcLang ? `:${body.srcLang}` : ''));
      const key = Object.keys(over).find((k) => path.startsWith(k));
      if (key) return over[key]!();
      if (path.startsWith('ping.php')) return { ok: true };
      if (path.startsWith('session.php')) return session;
      if (path === 'text.php') return { translation: `km-${body?.srcLang}`, srcLang: body?.srcLang, provider: 'gemini' };
      throw new Error('unexpected ' + path);
    },
  };
  return { api: api as never, calls };
}

describe('phone diagnostics (3.1)', () => {
  it('runs server, sign-in, engines and four real translations in order', async () => {
    let t = 0;
    const { api, calls } = fakeApi();
    const r = await runDiagnostics({ api, spend: 'free', glossary: '', now: () => (t += 10) });
    expect(r.steps.map((s) => s.id)).toEqual(['server', 'signin', 'recognition', 'voiceEngine', 'tr_en', 'tr_zh', 'tr_fr', 'tr_km_en']);
    expect(r.steps.every((s) => s.state === 'ok')).toBe(true);
    expect(calls).toEqual(['ping.php', 'session.php?mode=free&confidential=0&kind=conversation', 'text.php:en', 'text.php:zh', 'text.php:fr', 'text.php:km']);
    expect(r.steps.find((s) => s.id === 'tr_zh')!.detail).toBe('km-zh (gemini)');
  });

  it('server down: everything else is skipped, nothing else is called', async () => {
    const { api, calls } = fakeApi({ 'ping.php': () => { throw new TypeError('Failed to fetch'); } });
    const r = await runDiagnostics({ api, spend: 'free', glossary: '' });
    expect(r.steps[0]).toMatchObject({ id: 'server', state: 'problem', code: 'network' });
    expect(r.steps.slice(1).every((s) => s.state === 'skipped')).toBe(true);
    expect(calls).toEqual(['ping.php']);
  });

  it('flags missing Azure honestly: no Khmer recognition, no natural voice', async () => {
    const { api } = fakeApi({ 'session.php': () => ({ ...session, stt: 'whisper', tts: ['device'], khmerRecognition: 'weak' }) });
    const r = await runDiagnostics({ api, spend: 'free', glossary: '' });
    expect(r.steps.find((s) => s.id === 'recognition')).toMatchObject({ state: 'problem', code: 'no_khmer_recognition' });
    expect(r.steps.find((s) => s.id === 'voiceEngine')).toMatchObject({ state: 'problem', code: 'no_natural_voice' });
  });

  it('a simulated server is reported as a problem, and a refused translation keeps its code', async () => {
    const { api } = fakeApi({ 'session.php': () => ({ ...session, simulated: true, stt: 'demo' }), 'text.php': () => { throw new ApiError(429, JSON.stringify({ error: 'free_exhausted' })); } });
    const r = await runDiagnostics({ api, spend: 'free', glossary: '' });
    expect(r.steps.find((s) => s.id === 'recognition')).toMatchObject({ state: 'problem', code: 'simulated' });
    expect(r.steps.find((s) => s.id === 'tr_en')!.state).toBe('problem');
  });

  it('sign-in failure skips the engine and translation steps', async () => {
    const { api } = fakeApi({ 'session.php': () => { throw new ApiError(401, ''); } });
    const r = await runDiagnostics({ api, spend: 'free', glossary: '' });
    expect(r.steps.find((s) => s.id === 'signin')!.state).toBe('problem');
    expect(r.steps.filter((s) => s.state === 'skipped').length).toBe(6);
  });

  it('the report has no secrets and says what the tester heard', () => {
    const txt = diagReport({ app: '3.1.0', when: new Date(0), userAgent: 'UA', label: (id: StepId) => id, steps: [{ id: 'server', state: 'ok', ms: 80, detail: '' }],
      native: null, voiceHeard: 'no', voiceMs: 900, mic: { text: 'hello', language: 'en', ms: 1200 } });
    expect(txt).toContain('✓ server — 80 ms');
    expect(txt).toContain('heard by the tester: no');
    expect(txt).toContain('"hello" (en) in 1200 ms');
    expect(txt).not.toMatch(/token|code:/i);
  });
});

describe('diagReport 3.3', () => {
  it('adds live timings, queue delay, source and services — never text, keys or codes', () => {
    const r = diagReport({
      app: '3.3.0', when: new Date(0), userAgent: 'test', steps: [], label: (id) => id,
      live: { recognition: 900, translation: 700, voice: 400, total: 2100, n: 12, lagMs: 3400, input: 'Built-in mic', capture: 'Microphone' },
      providers: { stt: 'azure', translate: 'server', tts: ['azure', 'device'], khmerRecognition: 'good' },
    });
    expect(r).toContain('median of 12 sentences');
    expect(r).toContain('total to first Khmer sound 2100 ms');
    expect(r).toContain('Voice queue delay now: 3.4 s');
    expect(r).toContain('voice azure → device');
    expect(r).not.toMatch(/key|token|code\b/i);
  });
});
