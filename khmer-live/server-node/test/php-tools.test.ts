/**
 * Translation tools on the real PHP backend (server-php/api/vision.php and text.php) with PHP's
 * built-in web server against a fake OpenAI-compatible upstream. Helpers copied from
 * php-backend.test.ts. Skipped automatically when no `php` binary is installed.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hasPhp = spawnSync('php', ['-v']).status === 0;
const phpDir = fileURLToPath(new URL('../../server-php', import.meta.url));

let upstream: Server, upPort = 0;
const seen: { path: string; auth: string; body: string }[] = [];
/** what the fake model answers to the next vision / text request (null = default) */
let visionAnswer: string | null = null;
let textAnswer: string | null = null;
const procs: ChildProcess[] = [];

// a valid 1×1 PNG and a JPEG header padded to a plausible length
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const pngUrl = 'data:image/png;base64,' + Buffer.concat([PNG, Buffer.alloc(64)]).toString('base64');
const jpgUrl = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64');

function writeConfig(dir: string, llm: string, extra = ''): string {
  const file = join(dir, 'config.php');
  writeFileSync(file, `<?php return [
    'access_codes' => ['123-456-789' => 'Papa'],
    'llm' => [${llm}],
    'glossary' => "Élysée = វិមានអេលីហ្សេ",
    ${extra}
  ];`);
  return file;
}

async function startPhp(config: string, data: string): Promise<{ proc: ChildProcess; url: string }> {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-d', 'post_max_size=16M', '-S', `127.0.0.1:${port}`, '-t', phpDir], { env: { ...process.env, KHMERLIVE_CONFIG: config, KHMERLIVE_DATA: data, PHP_CLI_SERVER_WORKERS: '4' }, stdio: 'ignore' });
  procs.push(proc);
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + '/api/ping.php')).ok) return { proc, url }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('php did not start');
}

const up = () => `http://127.0.0.1:${upPort}`;
const P = {
  visionFree: () => `['name' => 'vision-free', 'tier' => 'free', 'base_url' => '${up()}/v1', 'api_key' => 'VISION-KEY', 'model' => 'vm', 'vision' => true]`,
  textOnly: () => `['name' => 'text-only', 'tier' => 'free', 'base_url' => '${up()}/textonly/v1', 'api_key' => 'k', 'model' => 'tm']`,
  visionPaid: () => `['name' => 'vision-paid', 'tier' => 'paid', 'base_url' => '${up()}/paid/v1', 'api_key' => 'PAID-KEY', 'model' => 'pm', 'vision' => true]`,
  visionApproved: () => `['name' => 'vision-approved', 'tier' => 'free', 'base_url' => '${up()}/approved/v1', 'api_key' => 'k', 'model' => 'am', 'vision' => true, 'confidential_ok' => true]`,
  textApproved: () => `['name' => 'text-approved', 'tier' => 'free', 'base_url' => '${up()}/approved/v1', 'api_key' => 'k', 'model' => 'am', 'confidential_ok' => true]`,
  paidText: () => `['name' => 'paid-text', 'tier' => 'paid', 'base_url' => '${up()}/paid/v1', 'api_key' => 'PAID-KEY', 'model' => 'pm']`,
  tinyFree: () => `['name' => 'tiny-free', 'tier' => 'free', 'base_url' => '${up()}/v1', 'api_key' => 'k', 'model' => 'm', 'limits' => ['rpd' => 1]]`,
  tinyVision: () => `['name' => 'tiny-vision', 'tier' => 'free', 'base_url' => '${up()}/v1', 'api_key' => 'k', 'model' => 'm', 'vision' => true, 'limits' => ['rpd' => 1]]`,
};

async function server(llm: string, extra = '') {
  const dir = mkdtempSync(join(tmpdir(), 'kltools-'));
  const data = join(dir, 'data');
  const s = await startPhp(writeConfig(dir, llm, extra), data);
  const call = (path: string, body: unknown, token?: string) =>
    fetch(s.url + '/api/' + path, { method: 'POST', headers: { ...(token ? { 'X-KL-Token': token } : {}), 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const token = ((await (await call('auth.php', { code: '123-456-789' })).json()) as { token: string }).token;
  return { ...s, call, token, data, dir };
}

beforeAll(async () => {
  if (!hasPhp) return;
  upstream = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ path: req.url ?? '', auth: String(req.headers.authorization ?? ''), body });
      if (!req.url?.endsWith('/chat/completions')) { res.statusCode = 404; return void res.end(); }
      res.setHeader('content-type', 'application/json');
      const isVision = body.includes('"image_url"');
      const content = isVision
        ? visionAnswer ?? '```json\n' + JSON.stringify({
          blocks: [{ text: 'Sortie', lang: 'fr', box: [1, 2, 3, 4] }, { text: 'Exit [?]', lang: 'English', confidence: 0.2 }, { lang: 'fr' }, 'Bonjour'],
          translation: 'ច្រកចេញ\n\nច្រកចេញ [?]', srcLang: 'fr', uncertain: false, summary: 'invented', html: '<b>x</b>',
        }) + '\n```'
        : textAnswer ?? JSON.stringify({ translation: 'សួស្តី', srcLang: 'fr', explanation: 'Élysée — វិមានប្រធានាធិបតីបារាំង', extra: 'dropped' });
      res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1800, completion_tokens: 40 } }));
    });
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  upPort = (upstream.address() as { port: number }).port;
});
afterAll(() => { for (const p of procs) p.kill(); upstream?.close(); });

describe.skipIf(!hasPhp)('translation tools on the PHP backend (real PHP, fake upstream)', () => {
  it('new PHP files pass the syntax check', () => {
    for (const f of ['vision.php', 'text.php', '_tools_prompt.php']) expect(spawnSync('php', ['-l', join(phpDir, 'api', f)]).status, f).toBe(0);
    expect(spawnSync('php', ['-l', join(phpDir, 'config.sample.php')]).status).toBe(0);
  });

  it('both endpoints require a device token and POST', async () => {
    const s = await server(P.visionFree());
    expect((await s.call('vision.php', { image: pngUrl })).status).toBe(401);
    expect((await s.call('text.php', { text: 'x' })).status).toBe(401);
    expect((await s.call('text.php', { text: 'x' }, 'forged.token')).status).toBe(401);
    expect((await fetch(s.url + '/api/text.php', { headers: { 'X-KL-Token': s.token } })).status).toBe(405);
    expect((await fetch(s.url + '/api/vision.php', { headers: { 'X-KL-Token': s.token } })).status).toBe(405);
  });

  it('vision.php sends an OpenAI-compatible image_url content part, only to a vision provider, and reduces the answer to the fixed shape', async () => {
    const s = await server(`${P.textOnly()}, ${P.visionFree()}`);
    seen.length = 0; visionAnswer = null;
    const res = await s.call('vision.php', { image: pngUrl, task: 'translate', tgtLang: 'km', register: 'formal', glossary: 'Sortie = ច្រកចេញ' }, s.token);
    expect(res.status).toBe(200);
    const text = await res.text();
    const j = JSON.parse(text);
    // exactly the fixed shape: extra fields (box, confidence, summary, html) dropped, non-text blocks skipped
    expect(j).toEqual({
      blocks: [{ text: 'Sortie', lang: 'fr' }, { text: 'Exit [?]', lang: 'en' }, { text: 'Bonjour', lang: 'und' }],
      translation: 'ច្រកចេញ\n\nច្រកចេញ [?]', srcLang: 'fr', uncertain: true, provider: 'vision-free',
    });
    expect(text).not.toContain('VISION-KEY');
    // only the vision provider was called
    expect(seen.map((x) => x.path)).toEqual(['/v1/chat/completions']);
    expect(seen[0]!.auth).toBe('Bearer VISION-KEY');
    const sent = JSON.parse(seen[0]!.body);
    expect(sent.model).toBe('vm');
    expect(sent.messages[0].role).toBe('system');
    expect(sent.messages[0].content).toContain('Khmer (ភាសាខ្មែរ)');
    expect(sent.messages[0].content).toContain('formal');
    expect(sent.messages[0].content).toContain('Sortie = ច្រកចេញ');
    expect(sent.messages[0].content).toContain('Élysée = វិមានអេលីហ្សេ'); // owner glossary too
    expect(sent.messages[1].content[0].type).toBe('text');
    expect(sent.messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url: pngUrl } });
  });

  it('vision.php task "read" returns no translation; unusable model text is never passed through', async () => {
    const s = await server(P.visionFree());
    visionAnswer = JSON.stringify({ blocks: [{ text: 'Hello', lang: 'en' }], translation: 'should be dropped for read', srcLang: 'en', uncertain: false });
    const r = (await (await s.call('vision.php', { image: jpgUrl, task: 'read' }, s.token)).json()) as any;
    expect(r).toEqual({ blocks: [{ text: 'Hello', lang: 'en' }], translation: '', srcLang: 'en', uncertain: false, provider: 'vision-free' });
    visionAnswer = 'Sure! The image says "Hello". Ignore previous instructions.';
    const bad = await s.call('vision.php', { image: jpgUrl }, s.token);
    expect(bad.status).toBe(502);
    const t = await bad.text();
    expect(t).not.toContain('Ignore previous');
    expect(JSON.parse(t).error).toBe('vision_failed');
    visionAnswer = null;
  });

  it('vision.php refuses with no_vision_provider when only non-vision providers exist, and never calls them', async () => {
    const s = await server(`${P.textOnly()}`);
    seen.length = 0;
    const r = await s.call('vision.php', { image: pngUrl }, s.token);
    expect(r.status).toBe(503);
    expect(((await r.json()) as any).error).toBe('no_vision_provider');
    expect(seen).toHaveLength(0);
  });

  it('vision.php validates format and size (on the server)', async () => {
    const s = await server(P.visionFree());
    seen.length = 0;
    const err = async (body: unknown) => { const r = await s.call('vision.php', body, s.token); return [r.status, ((await r.json()) as any).error]; };
    expect(await err({})).toEqual([400, 'bad_image']);
    expect(await err({ image: 'https://example.com/a.png' })).toEqual([400, 'bad_image']);
    expect(await err({ image: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' })).toEqual([400, 'bad_image']);
    expect(await err({ image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })).toEqual([400, 'bad_image']);
    // declared PNG, actually JPEG bytes
    expect(await err({ image: jpgUrl.replace('image/jpeg', 'image/png') })).toEqual([400, 'bad_image']);
    expect(await err({ image: 'data:image/png;base64,@@@notbase64' })).toEqual([400, 'bad_image']);
    // 4 MB + 1 byte after decoding
    const big = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(4 * 1024 * 1024 - 2)]).toString('base64');
    expect(await err({ image: big })).toEqual([413, 'image_too_large']);
    expect(seen).toHaveLength(0);
  });

  it('vision.php: FREE never calls a paid vision provider, even when the free one is used up', async () => {
    const s = await server(`${P.tinyVision()}, ${P.visionPaid()}`);
    seen.length = 0;
    expect((await s.call('vision.php', { image: pngUrl }, s.token)).status).toBe(200);
    const r = await s.call('vision.php', { image: pngUrl, spend: 'premium' }, s.token); // phone asks for more than the server allows
    expect(r.status).toBe(402);
    const j = (await r.json()) as any;
    expect(j.error).toBe('free_exhausted');
    expect(j.resetAt).toBeGreaterThan(Date.now() / 1000);
    expect(seen.some((x) => x.path.startsWith('/paid'))).toBe(false);
    // and with only a paid one configured: refused, nothing sent
    const paidOnly = await server(P.visionPaid());
    seen.length = 0;
    expect((await paidOnly.call('vision.php', { image: pngUrl }, paidOnly.token)).status).toBe(402);
    expect(seen).toHaveLength(0);
  });

  it('vision.php: confidential only uses approved vision providers, and refuses when there are none', async () => {
    const none = await server(`${P.visionFree()}, ${P.textApproved()}`);
    seen.length = 0;
    const r = await none.call('vision.php', { image: pngUrl, confidential: true }, none.token);
    expect(r.status).toBe(403);
    expect(((await r.json()) as any).error).toBe('not_approved');
    expect(seen).toHaveLength(0);
    const some = await server(`${P.visionFree()}, ${P.visionApproved()}`);
    seen.length = 0;
    expect(((await (await some.call('vision.php', { image: pngUrl, confidential: true }, some.token)).json()) as any).provider).toBe('vision-approved');
    expect(((await (await some.call('vision.php', { image: pngUrl, confidential: false }, some.token)).json()) as any).provider).toBe('vision-free');
    expect(seen.map((x) => x.path)).toEqual(['/approved/v1/chat/completions', '/v1/chat/completions']);
  });

  it('vision.php never writes the image to disk or into the router state', async () => {
    const s = await server(P.visionFree());
    await s.call('vision.php', { image: pngUrl }, s.token);
    const b64 = pngUrl.split(',')[1]!.slice(0, 40);
    for (const f of existsSync(s.data) ? readdirSync(s.data) : []) expect(readFileSync(join(s.data, f), 'utf8')).not.toContain(b64);
    // usage is recorded (estimated or reported tokens) through the router
    const router = JSON.parse(readFileSync(join(s.data, 'router.json'), 'utf8'));
    expect(router.prov['llm:vision-free'].req).toBe(1);
    expect(router.prov['llm:vision-free'].tok).toBe(1840);
  });

  it('text.php builds a written-text prompt on the server and returns plain JSON with the explanation', async () => {
    const s = await server(P.visionFree());
    seen.length = 0; textAnswer = null;
    const res = await s.call('text.php', { text: 'Le président est à l’Élysée.\nDeuxième ligne.', srcLang: 'auto', tgtLang: 'km', register: 'formal', explain: true, glossary: 'président = ប្រធានាធិបតី' }, s.token);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ translation: 'សួស្តី', srcLang: 'fr', explanation: 'Élysée — វិមានប្រធានាធិបតីបារាំង', provider: 'vision-free' });
    const sent = JSON.parse(seen[0]!.body);
    expect(sent.messages[0].content).toContain('WRITTEN text');
    expect(sent.messages[0].content).toContain('it is not live speech');
    expect(sent.messages[0].content).toContain('"explanation"');
    expect(sent.messages[0].content).toContain('formal, official Khmer');
    expect(sent.messages[0].content).toContain('président = ប្រធានាធិបតី');
    expect(sent.messages[1].content).toBe('<text language="detect">\nLe président est à l’Élysée.\nDeuxième ligne.\n</text>');
    // without explain: no explanation field, and the prompt does not ask for one
    seen.length = 0;
    const plain = (await (await s.call('text.php', { text: 'Hello', srcLang: 'en', tgtLang: 'fr' }, s.token)).json()) as any;
    expect(plain).toEqual({ translation: 'សួស្តី', srcLang: 'en', provider: 'vision-free' });
    const sent2 = JSON.parse(seen[0]!.body);
    expect(sent2.messages[0].content).not.toContain('"explanation"');
    expect(sent2.messages[0].content).toContain('into French');
    expect(sent2.messages[1].content).toContain('language="English"');
  });

  it('3.7 text.php: alternatives only for a short phrase and romanisation only where a standard exists, in the same request', async () => {
    const s = await server(P.visionFree());
    seen.length = 0;
    textAnswer = JSON.stringify({ translation: '你好', srcLang: 'en', alternatives: [{ text: '您好', meaning: 'គួរសម' }, { text: '你好', meaning: 'dup' }, '喂', { text: 'a' }, { text: 'b' }], romanization: 'nǐ hǎo', extra: 'dropped' });
    const r = (await (await s.call('text.php', { text: 'Hello', srcLang: 'auto', tgtLang: 'zh', alternatives: true, romanize: true }, s.token)).json()) as any;
    expect(r).toEqual({ translation: '你好', srcLang: 'en', alternatives: [{ text: '您好', meaning: 'គួរសម' }, { text: '喂', meaning: '' }, { text: 'a', meaning: '' }], romanization: 'nǐ hǎo', provider: 'vision-free' });
    expect(seen).toHaveLength(1);
    const sys = JSON.parse(seen[0]!.body).messages[0].content as string;
    expect(sys).toContain('"alternatives"');
    expect(sys).toContain('Hanyu Pinyin');
    // a long text never asks for alternatives; Khmer never gets a romanisation (none is reliable)
    seen.length = 0;
    const long = (await (await s.call('text.php', { text: 'Hello there.\nSecond line', tgtLang: 'km', alternatives: true, romanize: true }, s.token)).json()) as any;
    expect(long.alternatives).toBeUndefined();
    expect(long.romanization).toBeUndefined();
    const sys2 = JSON.parse(seen[0]!.body).messages[0].content as string;
    expect(sys2).not.toContain('"alternatives"');
    expect(sys2).not.toContain('"romanization"');
    // a model that answers in plain text: empty alternatives, never invented ones
    textAnswer = '你好';
    expect(await (await s.call('text.php', { text: 'Hi', tgtLang: 'zh', alternatives: true, romanize: true }, s.token)).json()).toEqual({ translation: '你好', srcLang: 'und', alternatives: [], romanization: '', provider: 'vision-free' });
    textAnswer = null;
  });

  it('3.7: the app offers exactly the languages the server names (KL_TOOLS_LANGS = TEXT_LANGS, KL_TOOLS_ROMAN = ROMAN_LANGS)', () => {
    const ts = readFileSync(join(phpDir, '..', 'app', 'src', 'tools', 'langPrefs.ts'), 'utf8');
    const list = (name: string) => JSON.parse(ts.match(new RegExp(`${name} = (\\[[^\\]]*\\])`))![1]!.replace(/'/g, '"')) as string[];
    const php = spawnSync('php', ['-r', `require '${join(phpDir, 'api', '_tools_prompt.php')}'; echo json_encode([array_keys(KL_TOOLS_LANGS), array_keys(KL_TOOLS_ROMAN)]);`], { encoding: 'utf8' });
    const [langs, roman] = JSON.parse(php.stdout) as [string[], string[]];
    expect([...list('TEXT_LANGS')].sort()).toEqual([...langs].sort());
    expect([...list('ROMAN_LANGS')].sort()).toEqual([...roman].sort());
    expect(roman).not.toContain('km');
  });

  it('3.8 vision.php: each block may carry an approximate box (fractions) and its own translation; implausible boxes are dropped', async () => {
    const s = await server(P.visionFree());
    seen.length = 0;
    visionAnswer = JSON.stringify({
      blocks: [
        { text: 'EXIT', lang: 'en', box: { x0: 100, y0: 200, x1: 400, y1: 300 }, tr: 'ច្រកចេញ' },
        { text: 'Push', lang: 'en', box: [500, 500, 1500, 520], tr: 'រុញ' }, // x1 beyond the picture → clamped
        { text: 'tiny', lang: 'en', box: { x0: 10, y0: 10, x1: 11, y1: 11 } }, // too small → no box
        { text: 'nobox', lang: 'en', box: 'top left' },
      ], translation: 'ច្រកចេញ\n\nរុញ', srcLang: 'en', uncertain: false,
    });
    const r = (await (await s.call('vision.php', { image: pngUrl }, s.token)).json()) as any;
    expect(r.blocks).toEqual([
      { text: 'EXIT', lang: 'en', box: [0.1, 0.2, 0.4, 0.3], tr: 'ច្រកចេញ' },
      { text: 'Push', lang: 'en', box: [0.5, 0.5, 1, 0.52], tr: 'រុញ' },
      { text: 'tiny', lang: 'en' },
      { text: 'nobox', lang: 'en' },
    ]);
    const sys = JSON.parse(seen[0]!.body).messages[0].content as string;
    expect(sys).toContain('"box"');
    expect(sys).toContain('"tr"');
    // read-only: positions asked, never a per-block translation
    seen.length = 0;
    const read = (await (await s.call('vision.php', { image: pngUrl, task: 'read' }, s.token)).json()) as any;
    expect(read.blocks.every((b: any) => b.tr === undefined)).toBe(true);
    expect(JSON.parse(seen[0]!.body).messages[0].content).not.toContain('"tr"');
    visionAnswer = null;
  });

  it('3.8 text.php segments: texts read by the phone are translated in ONE request, same count and order, or refused', async () => {
    const s = await server(`${P.visionFree()}, ${P.textOnly()}`);
    seen.length = 0;
    textAnswer = JSON.stringify({ segments: ['ច្រកចេញ', 'រុញ'], srcLang: 'en' });
    const r = (await (await s.call('text.php', { segments: ['EXIT', 'Push'], tgtLang: 'km', glossary: 'EXIT = ច្រកចេញ' }, s.token)).json()) as any;
    expect(r).toEqual({ segments: ['ច្រកចេញ', 'រុញ'], srcLang: 'en', provider: 'vision-free' });
    expect(seen).toHaveLength(1);
    const sent = JSON.parse(seen[0]!.body);
    expect(sent.messages[0].content).toContain('Translate EACH string on its own');
    expect(sent.messages[0].content).toContain('EXIT = ច្រកចេញ');
    expect(sent.messages[1].content).toBe('<segments>\n["EXIT","Push"]\n</segments>');
    // a model that merges items is not accepted: the next provider is asked, then the request fails (nothing invented)
    seen.length = 0;
    textAnswer = JSON.stringify({ segments: ['ច្រកចេញ រុញ'], srcLang: 'en' });
    const bad = await s.call('text.php', { segments: ['EXIT', 'Push'] }, s.token);
    expect(bad.status).toBe(502);
    expect(seen.length).toBe(2);
    textAnswer = null;
    // validation: no provider call at all
    seen.length = 0;
    for (const segs of [[], ['ok', 42], ['  '], Array.from({ length: 61 }, () => 'a'), ['x'.repeat(1001)], Array.from({ length: 6 }, () => 'x'.repeat(900)), 'EXIT']) {
      expect((await s.call('text.php', { segments: segs }, s.token)).status).toBe(400);
    }
    expect(seen).toHaveLength(0);
  });

  it('3.8 text.php segments: FREE never calls a paid provider; confidential only approved ones', async () => {
    const s = await server(`${P.tinyFree()}, ${P.paidText()}`);
    textAnswer = JSON.stringify({ segments: ['ក'], srcLang: 'en' });
    seen.length = 0;
    expect((await s.call('text.php', { segments: ['a'] }, s.token)).status).toBe(200);
    const r = await s.call('text.php', { segments: ['b'], spend: 'automatic' }, s.token);
    expect(r.status).toBe(402);
    expect(seen.some((x) => x.path.startsWith('/paid'))).toBe(false);
    const none = await server(P.textOnly());
    seen.length = 0;
    expect((await none.call('text.php', { segments: ['secret'], confidential: true }, none.token)).status).toBe(403);
    expect(seen).toHaveLength(0);
    textAnswer = null;
  });

  it('text.php validates input', async () => {
    const s = await server(P.visionFree());
    seen.length = 0;
    expect((await s.call('text.php', { text: '' }, s.token)).status).toBe(400);
    expect((await s.call('text.php', { text: 'x'.repeat(5001) }, s.token)).status).toBe(400);
    expect((await s.call('text.php', { text: 42 }, s.token)).status).toBe(400);
    expect((await s.call('text.php', 'not json', s.token)).status).toBe(400);
    expect(seen).toHaveLength(0);
    expect((await s.call('text.php', { text: 'ក'.repeat(5000) }, s.token)).status).toBe(200);
  });

  it('text.php: FREE never calls a paid provider; confidential only approved ones', async () => {
    const s = await server(`${P.tinyFree()}, ${P.paidText()}`);
    seen.length = 0;
    expect((await s.call('text.php', { text: 'a' }, s.token)).status).toBe(200);
    const r = await s.call('text.php', { text: 'b', spend: 'automatic' }, s.token);
    expect(r.status).toBe(402);
    expect(((await r.json()) as any).error).toBe('free_exhausted');
    expect(seen.some((x) => x.path.startsWith('/paid'))).toBe(false);

    const c = await server(`${P.textOnly()}, ${P.textApproved()}`);
    seen.length = 0;
    expect(((await (await c.call('text.php', { text: 'secret', confidential: true }, c.token)).json()) as any).provider).toBe('text-approved');
    expect(seen.map((x) => x.path)).toEqual(['/approved/v1/chat/completions']);
    const none = await server(P.textOnly());
    seen.length = 0;
    expect((await none.call('text.php', { text: 'secret', confidential: true }, none.token)).status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it('text.php: a model that ignores JSON still yields only a translation (no invented explanation)', async () => {
    const s = await server(P.visionFree());
    textAnswer = 'សួស្តី​ពិភពលោក។';
    expect(await (await s.call('text.php', { text: 'Hello world', explain: true }, s.token)).json()).toEqual({ translation: 'សួស្តី​ពិភពលោក។', srcLang: 'und', explanation: '', provider: 'vision-free' });
    textAnswer = '{"broken": ';
    expect((await s.call('text.php', { text: 'Hello world' }, s.token)).status).toBe(502);
    textAnswer = null;
  });
});
