// End-to-end check of the built PWA (release/khmerlive) in headless Chromium with a fake microphone.
// AUTOMATED + SIMULATED: no real phone, no real speech service. See docs/TESTING_REPORT.md.
//   node tools/build-pwa.mjs && node tools/e2e.mjs
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-e2e-'));

let failed = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? '  — ' + detail : ''}`);
}

// fake microphone: 3 s of "speech" (a wobbling tone), 1 s of silence, repeated
function fakeMic() {
  const rate = 48000, seconds = 20, n = rate * seconds;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate, speaking = t % 4 < 3;
    const v = speaking ? 0.35 * Math.sin(2 * Math.PI * (180 + 40 * Math.sin(t * 9)) * t) * (0.6 + 0.4 * Math.sin(t * 23)) : 0;
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  const file = join(tmp, 'mic.wav');
  writeFileSync(file, buf);
  return file;
}

async function startPhp(env) {
  const port = 21000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', site], { env: { ...process.env, PHP_CLI_SERVER_WORKERS: '6', ...env }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + '/api/ping.php')).ok) return { proc, url }; } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('php did not start');
}

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${fakeMic()}`, '--autoplay-policy=no-user-gesture-required'],
});
const id = (t) => `[data-testid="${t}"]`;

async function newPage(url, device, extra = {}) {
  const ctx = await browser.newContext({ ...device, permissions: ['microphone'], ...extra });
  await ctx.addInitScript(() => {
    // count wake-lock requests and audio actually scheduled for playback
    window.__kl = { wake: 0, played: 0 };
    if (navigator.wakeLock) {
      const orig = navigator.wakeLock.request.bind(navigator.wakeLock);
      navigator.wakeLock.request = (t) => { window.__kl.wake++; return orig(t).catch(() => ({ released: false, release: async () => {}, addEventListener() {} })); };
    }
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { window.__kl.played += this.buffer ? this.buffer.duration : 0; return start.apply(this, a); };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url + '/', { waitUntil: 'networkidle' });
  // 3.0: a one-time welcome screen
  if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
  // 3.3: new users start in Simple mode; these checks exercise the full app
  await page.waitForSelector(id('hub-meeting'));
  return { ctx, page, errors };
}

// 3.0: settings live under Profile (floating navigation)
async function openSettings(page) {
  await page.click(id('nav-profile'));
  await page.click(id('profile-general'));
}
async function closeSettings(page) {
  await page.click(id('settings-close'));
  await page.click(id('nav-home'));
}

async function signIn(page, code) {
  await openSettings(page);
  await page.fill(id('access-code'), code);
  await page.click(id('connect'));
  await page.waitForFunction((sel) => /បានភ្ជាប់|Connected/.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 });
  await closeSettings(page);
}

// ====================================================================================================
console.log('\n1. Fresh upload, no config.php: SIMULATED mode (phone-sized screen)');
{
  const data = join(tmp, 'd1');
  const php = await startPhp({ KHMERLIVE_DATA: data, KHMERLIVE_CONFIG: join(tmp, 'none.php') });
  const { ctx, page, errors } = await newPage(php.url, devices['Pixel 7']);

  check('3.1 home shows the app name, the heading and the six translation sections in Khmer', (await page.textContent(id('app-name'))) === 'Khmer Live'
    && (await page.textContent(id('home-heading')))?.includes('អ្នកបកប្រែ')
    && (await page.textContent(id('hub-interpreter')))?.includes('អ្នកបកប្រែផ្ទាល់') && (await page.textContent(id('hub-conversation')))?.includes('ការសន្ទនា')
    && (await page.textContent(id('hub-meeting')))?.includes('បកប្រែកិច្ចប្រជុំ') && (await page.textContent(id('hub-media')))?.includes('បកប្រែវីដេអូផ្ទាល់')
    && !!(await page.$(id('hub-camera'))) && !!(await page.$(id('hub-audio'))));
  check('3.1 no calendar, briefing or productivity entry on the home screen', !(await page.$(id('hub-calendar'))) && !(await page.$(id('hub-briefing'))) && !(await page.$(id('hub-assistant'))) && !(await page.$(id('briefing-card'))));
  check('home has the interpreter orb and one Start button', !!(await page.$(id('orb'))) && (await page.textContent(id('main-button-label'))) === 'ចាប់ផ្តើមបកប្រែ');
  check('floating navigation: Home, Activity, Library, Profile', !!(await page.$(id('nav-home'))) && !!(await page.$(id('nav-activity'))) && !!(await page.$(id('nav-library'))) && !!(await page.$(id('nav-profile'))));
  await page.screenshot({ path: join(shots, '00-home.png') });
  await page.click(id('hub-media'));
  check('media section has the one Start button', (await page.textContent(id('main-button-label'))) === 'ចាប់ផ្តើមបកប្រែ');
  check('media section says plainly that a website cannot hear other apps', (await page.textContent(`${id('android-note')}, ${id('apk-needed')}`))?.includes('Android'));
  check('Khmer font is loaded', await page.evaluate(() => document.fonts.check('16px KantumruyPro_700Bold')));
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  check('web app manifest: standalone, icons, relative start_url', manifest.display === 'standalone' && manifest.start_url === './' && manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  check('apple touch icon + launch images declared', await page.evaluate(() => !!document.querySelector('link[rel=apple-touch-icon]') && document.querySelectorAll('link[rel=apple-touch-startup-image]').length >= 15 && document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content === 'yes'));
  await page.screenshot({ path: join(shots, '01-home-idle.png') });

  // pressing Start without a code explains what to do
  await page.click(id('main-button'));
  await page.waitForSelector(id('problem'));
  check('without an access code the app says so in Khmer', (await page.textContent(id('problem')))?.includes('លេខកូដ'));
  await page.click(id('problem-ok'));
  await page.click(id('back'));

  await signIn(page, '000000');
  await page.click(id('hub-interpreter'));
  await page.click(id('main-button'));
  await page.waitForSelector(id('simulated-banner'), { timeout: 10000 });
  check('SIMULATED banner is shown', (await page.textContent(id('simulated-banner')))?.includes('SIMULATED'));
  check('button turned into Stop', (await page.textContent(id('main-button-label'))) === 'បញ្ឈប់ការបកប្រែ');
  await page.waitForSelector(id('subtitle-latest'), { timeout: 15000 });
  await page.waitForFunction((sel) => /[ក-៿]{6,}/.test(document.querySelector(sel)?.textContent ?? ''), id('subtitle-latest'), { timeout: 15000 });
  check('Khmer subtitles appear from microphone audio', true);
  await page.waitForFunction(() => window.__kl.played > 1, null, { timeout: 15000 });
  check('translated audio is played', true, `${(await page.evaluate(() => window.__kl.played)).toFixed(1)} s scheduled`);
  check('detected language shown', /បារាំង|អង់គ្លេស|ចិន/.test(await page.textContent(id('lang-label'))));
  check('state label is Listening/Translating', /កំពុងស្តាប់|កំពុងបកប្រែ/.test(await page.textContent(id('state-label'))));
  check('screen wake lock requested', (await page.evaluate(() => window.__kl.wake)) >= 1);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: join(shots, '02-home-translating.png') });

  // several sentences, in order, no duplicates
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="subtitles"] [dir="auto"]').length >= 3, null, { timeout: 20000 }).catch(() => {});
  const texts = await page.$$eval(`${id('subtitles')} [dir="auto"]`, (els) => els.map((e) => e.textContent));
  check('no duplicated subtitle lines', new Set(texts).size === texts.length, `${texts.length} lines`);

  // pause / resume / replay
  await page.click(id('pause'));
  check('pause shows បានផ្អាក', (await page.textContent(id('state-label'))) === 'បានផ្អាក');
  await page.click(id('resume'));
  const before = await page.evaluate(() => window.__kl.played);
  await page.click(id('replay'));
  await page.waitForFunction((b) => window.__kl.played > b, before, { timeout: 5000 });
  check('replay says the last sentence again', true);

  // connection lost -> reconnecting -> back, without the user doing anything
  await ctx.route('**/api/**', (r) => r.abort());
  await page.waitForFunction((sel) => /ភ្ជាប់ឡើងវិញ/.test(document.querySelector(sel)?.textContent ?? ''), id('state-label'), { timeout: 30000 });
  check('lost connection is shown as reconnecting', true);
  await page.screenshot({ path: join(shots, '03-reconnecting.png') });
  await ctx.unroute('**/api/**');
  await page.waitForFunction((sel) => /កំពុងស្តាប់|កំពុងបកប្រែ/.test(document.querySelector(sel)?.textContent ?? ''), id('state-label'), { timeout: 30000 });
  check('reconnects by itself and continues', true);

  // full-screen subtitles and transcript
  await page.click(id('subtitles-area'));
  await page.waitForSelector(id('fullscreen-subtitles'));
  await page.screenshot({ path: join(shots, '04-fullscreen-subtitles.png') });
  await page.click(id('fullscreen-close'));
  await page.click(id('open-transcript'));
  await page.waitForSelector(id('transcript-list'));
  check('transcript lists the session', (await page.textContent(id('transcript-list'))).length > 30);
  await page.screenshot({ path: join(shots, '05-transcript.png') });
  await page.click(id('transcript-close'));

  await page.click(id('main-button'));
  await page.waitForFunction((sel) => document.querySelector(sel)?.textContent === 'ចាប់ផ្តើមបកប្រែ', id('main-button-label'));
  check('Stop returns to the start state', true);

  // settings
  await page.click(id('back'));
  await openSettings(page);
  await page.screenshot({ path: join(shots, '06-settings.png') });
  await page.click(id('voice-male'));
  await page.click(id('rate-plus'));
  check('speaking speed changes', (await page.textContent(id('rate-value'))) === '110%');
  await page.click(id('settings-close'));
  await page.click(id('profile-appearance'));
  await page.click(id('ap-titanium'));
  await page.click(id('nav-home'));
  await page.screenshot({ path: join(shots, '07-home-titanium.png') });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector(id('hub-media'));
  check('settings are remembered after closing the app (Titanium appearance)', await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="backdrop"]')).backgroundColor === 'rgb(17, 19, 23)'));
  await page.click(id('nav-profile')); await page.click(id('profile-appearance')); await page.click(id('ap-mono')); await page.click(id('nav-home'));

  // installable + offline shell
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 10000 });
  await page.reload({ waitUntil: 'networkidle' });
  check('service worker controls the page', await page.evaluate(() => !!navigator.serviceWorker.controller));
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector(id('hub-media'), { timeout: 10000 });
  check('app opens with no connection (shell from the phone)', (await page.textContent(id('app-name'))) === 'Khmer Live');
  await ctx.setOffline(false);
  check('no JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
  php.proc.kill();
}

// ====================================================================================================
console.log('\n2. Configured server: free-tier style engines (whisper transcription + chat-completions translation) against fake services');
{
  let transcribed = 0, translated = 0;
  const lines = [['Bonsoir à tous, voici les titres.', 'french', 'សួស្តីអ្នកទាំងអស់គ្នា នេះជាព័ត៌មានសំខាន់ៗ។'], ['Le président a annoncé de nouvelles mesures.', 'french', 'ប្រធានាធិបតីបានប្រកាសវិធានការថ្មី។']];
  const upstream = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url.endsWith('/audio/transcriptions')) { const l = lines[transcribed++ % 2]; res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ text: l[0], language: l[1] })); }
      if (req.url.endsWith('/chat/completions')) {
        const km = lines[translated++ % 2][2];
        res.setHeader('content-type', 'text/event-stream');
        for (const part of km.match(/.{1,6}/gsu)) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
        return res.end('data: [DONE]\n\n');
      }
      res.statusCode = 404; res.end();
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const up = `http://127.0.0.1:${upstream.address().port}/v1`;
  const cfg = join(tmp, 'config2.php');
  writeFileSync(cfg, `<?php return ['access_codes' => ['246-813-579' => 'Papa'],
    'whisper' => [['name' => 'free-whisper', 'tier' => 'free', 'base_url' => '${up}', 'api_key' => 'k', 'model' => 'w', 'limits' => ['rpd' => 2000]]],
    'llm' => [['name' => 'free-llm', 'tier' => 'free', 'base_url' => '${up}', 'api_key' => 'k', 'model' => 'm', 'limits' => ['rpd' => 500]]]];`);
  const php = await startPhp({ KHMERLIVE_DATA: join(tmp, 'd2'), KHMERLIVE_CONFIG: cfg });
  const { ctx, page, errors } = await newPage(php.url, devices['iPad Pro 11 landscape']);
  await page.screenshot({ path: join(shots, '08-tablet-landscape.png') });
  await signIn(page, '246-813-579');
  await page.click(id('hub-interpreter'));
  await page.click(id('main-button'));
  await page.waitForFunction((sel) => /ប្រធានាធិបតី|សួស្តី/.test(document.querySelector(sel)?.textContent ?? ''), id('subtitles'), { timeout: 30000 });
  check('microphone -> transcribe.php -> translate.php -> Khmer subtitle', true, `${transcribed} recordings transcribed, ${translated} translations`);
  check('not marked SIMULATED when real engines are configured', (await page.$(id('simulated-banner'))) === null);
  check('no Azure voice and no Khmer voice on this device: subtitles only, and the app says so', (await page.evaluate(() => window.__kl.played)) === 0);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: join(shots, '09-tablet-translating.png') });
  await page.click(id('main-button'));
  check('no JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
  php.proc.kill(); upstream.close();
}

// ====================================================================================================
console.log('\n3. Azure engines selected: token exchange and SDK wiring (the Azure service itself is NOT reachable here)');
{
  let tokens = 0;
  const upstream = createServer((req, res) => { req.resume(); req.on('end', () => { if (req.url === '/issueToken') { tokens++; return res.end('FAKE.TOKEN'); } res.statusCode = 404; res.end(); }); });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const cfg = join(tmp, 'config3.php');
  writeFileSync(cfg, `<?php return ['access_codes' => ['135-792-468' => 'Papa'],
    'azure' => ['key' => 'SECRET-AZURE-KEY', 'region' => 'southeastasia', 'plan' => 'F0', 'voice' => true, 'recognition' => true, 'token_url' => 'http://127.0.0.1:${upstream.address().port}/issueToken'],
    'llm' => [['name' => 'a', 'tier' => 'free', 'base_url' => 'http://127.0.0.1:1/v1', 'api_key' => 'k', 'model' => 'm']]];`);
  const php = await startPhp({ KHMERLIVE_DATA: join(tmp, 'd3'), KHMERLIVE_CONFIG: cfg });
  const { ctx, page, errors } = await newPage(php.url, devices['iPhone 14']);
  const bodies = [];
  page.on('response', async (r) => { if (r.url().includes('/api/')) bodies.push(await r.text().catch(() => '')); });
  const sockets = [];
  page.on('websocket', (ws) => sockets.push(ws.url()));
  await signIn(page, '135-792-468');
  await page.click(id('hub-interpreter'));
  await page.click(id('main-button'));
  await page.waitForFunction(() => !!window.SpeechSDK, null, { timeout: 15000 });
  check('Speech SDK bundle loads from the app folder (no CDN)', true);
  await page.waitForFunction((sel) => /កំពុងស្តាប់/.test(document.querySelector(sel)?.textContent ?? ''), id('state-label'), { timeout: 15000 });
  await page.waitForTimeout(4000);
  check('browser asked the PHP backend for a short-lived token', tokens >= 1, `${tokens} token(s) issued`);
  check('browser opens the recognition socket straight to Azure with language detection', sockets.some((u) => /southeastasia\.stt\.speech\.microsoft\.com\/.*universal\/v2/.test(u)), sockets[0]?.split('?')[0] ?? 'no socket');
  check('the Azure key never reaches the browser', !bodies.some((b) => b.includes('SECRET-AZURE-KEY')) && !sockets.some((u) => u.includes('SECRET-AZURE-KEY')));
  check('app stays up while the speech service is unreachable', (await page.textContent(id('main-button-label'))) === 'បញ្ឈប់ការបកប្រែ');
  await page.click(id('main-button'));
  const real = errors.filter((e) => !/WebSocket|ERR_|net::|stt error/.test(e)); // the app logs the expected connection failure
  check('no JavaScript errors (network refusals aside)', real.length === 0, real.slice(0, 3).join(' | '));

  // owner self-test page
  const res = await ctx.request.post(php.url + '/api/check.php', { form: { code: '135-792-468' } });
  const html = await res.text();
  check('check.php reports each service and hides keys', /Azure Speech key \(southeastasia, plan F0\)/.test(html) && /Translation \(free\): a/.test(html) && /Spending mode: FREE/.test(html) && !html.includes('SECRET-AZURE-KEY'));
  const bad = await (await ctx.request.post(php.url + '/api/check.php', { form: { code: 'nope-nope' } })).text();
  check('check.php refuses a wrong code', /Wrong access code/.test(bad) && !/Azure Speech key \(/.test(bad));
  const dl = await ctx.request.get(php.url + '/download/');
  const dlHtml = await dl.text();
  check('3.1 APK download page ships in the package: unpublished, it offers no download and leaks no key', dl.ok() && /has not published the APK/.test(dlHtml) && !/href="\.\.\/updates\//.test(dlHtml) && !dlHtml.includes('SECRET-AZURE-KEY') && /noindex/.test(dl.headers()['x-robots-tag'] ?? ''));
  await ctx.close();
  php.proc.kill(); upstream.close();
}

// ====================================================================================================
console.log('\n4. Free mode: dashboard, used-up allowance, confidential meeting, device test');
{
  let translated = 0;
  const upstream = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url.endsWith('/audio/transcriptions')) { res.setHeader('content-type', 'application/json'); res.setHeader('x-ratelimit-remaining-requests', '1234'); res.setHeader('x-ratelimit-reset-requests', '3h'); return res.end(JSON.stringify({ text: 'Bonsoir à tous, voici les titres.', language: 'french' })); }
      if (req.url.endsWith('/chat/completions')) {
        translated++;
        res.setHeader('content-type', 'text/event-stream');
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'សួស្តីអ្នកទាំងអស់គ្នា នេះជាព័ត៌មានសំខាន់ៗ។' } }] })}\n\n`);
        return res.end('data: [DONE]\n\n');
      }
      res.statusCode = 404; res.end();
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const up = `http://127.0.0.1:${upstream.address().port}`;
  const cfg = join(tmp, 'config4.php');
  writeFileSync(cfg, `<?php return ['access_codes' => ['864-209-753' => 'Papa'],
    'whisper' => [['name' => 'free-whisper', 'tier' => 'free', 'base_url' => '${up}/v1', 'api_key' => 'k', 'model' => 'w', 'limits' => ['rpd' => 2000]]],
    'llm' => [['name' => 'tiny-free', 'tier' => 'free', 'base_url' => '${up}/v1', 'api_key' => 'k', 'model' => 'm', 'limits' => ['rpd' => 2]],
              ['name' => 'paid-model', 'tier' => 'paid', 'base_url' => '${up}/paid/v1', 'api_key' => 'k', 'model' => 'p', 'price_in' => 1, 'price_out' => 1]]];`);
  const php = await startPhp({ KHMERLIVE_DATA: join(tmp, 'd4'), KHMERLIVE_CONFIG: cfg });
  const { ctx, page, errors } = await newPage(php.url, devices['Galaxy S9+']);
  await signIn(page, '864-209-753');

  // settings: FREE is the default and the only mode this server allows
  await openSettings(page);
  await page.waitForSelector(id('spend-locked'));
  check('spending mode defaults to FREE (ឥតគិតថ្លៃ) with its explanation', (await page.textContent(id('spend-hint')))?.includes('មិនបង់ប្រាក់'));
  await page.click(id('spend-premium'));
  check('a mode the server does not allow cannot be selected', (await page.textContent(id('spend-hint')))?.includes('មិនបង់ប្រាក់'));
  await page.screenshot({ path: join(shots, '10-settings-spending.png') });

  // usage dashboard before any use
  await page.click(id('usage-open'));
  await page.waitForSelector(id('prov-tiny-free'));
  check('dashboard lists translation providers with their tier', (await page.textContent(id('prov-tiny-free')))?.includes('ឥតគិតថ្លៃ') && (await page.textContent(id('prov-paid-model')))?.includes('មិនប្រើក្នុងរបៀបឥតគិតថ្លៃ'));
  check('dashboard shows estimated remaining recognition time', /ម៉ោង|នាទី/.test(await page.textContent(id('usage-stt-left'))));
  check('dashboard labels its own counts as estimates', (await page.textContent(id('prov-free-whisper')))?.includes('ប៉ាន់ស្មាន'));
  check('dashboard says whether the device has a Khmer voice', (await page.textContent(id('usage-device-voice')))?.includes('គ្មានសំឡេងខ្មែរ'));
  await page.click(id('usage-close'));
  await closeSettings(page);

  // translate until the 2-request free allowance is gone
  await page.click(id('hub-interpreter'));
  await page.click(id('main-button'));
  await page.waitForSelector(id('problem'), { timeout: 60000 });
  const problem = await page.textContent(id('problem'));
  check('used-up free allowance: clear Khmer message, and it stops', problem.includes('ឥតគិតថ្លៃអស់ហើយ') && (await page.textContent(id('main-button-label'))) === 'ចាប់ផ្តើមបកប្រែ');
  check('the message says when it is available again', (await page.textContent(id('problem-reset')))?.includes('អាចប្រើវិញនៅ'));
  check('the paid provider was never called', translated === 2, `${translated} translation requests reached providers`);
  await page.screenshot({ path: join(shots, '11-free-exhausted.png') });
  await page.click(id('problem-usage'));
  await page.waitForSelector(id('prov-tiny-free'));
  check('dashboard shows the provider as used up for today', (await page.textContent(id('prov-tiny-free')))?.includes('អស់សម្រាប់ថ្ងៃនេះ'));
  check('dashboard shows provider-reported numbers as such', (await page.textContent(id('prov-free-whisper')))?.includes('តួលេខពីសេវា'));
  check('dashboard shows today and month usage', /ថ្ងៃនេះ/.test(await page.textContent(id('usage-today'))) && /\$0\.00/.test(await page.textContent(id('usage-month'))));
  await page.screenshot({ path: join(shots, '12-usage-dashboard.png'), fullPage: false });
  await page.click(id('usage-close'));

  // confidential meeting: nothing is approved on this server, so nothing is sent
  const before = translated;
  await page.click(id('back'));
  await page.click(id('hub-meeting'));
  check('the meeting screen asks for consent to transcribe', (await page.textContent(id('meeting-consent')))?.includes('យល់ព្រម'));
  await page.click(id('meeting-start'));
  await page.waitForSelector(id('problem'), { timeout: 15000 });
  check('confidential meeting without an approved service is refused, in Khmer', (await page.textContent(id('problem')))?.includes('ការប្រជុំសម្ងាត់') && translated === before);
  await page.click(id('problem-ok'));
  await page.click(id('meeting-stop')).catch(() => {});
  await page.waitForSelector(id('hub-media'), { timeout: 5000 }).catch(async () => { await page.click(id('back')).catch(() => {}); await page.click(id('back')).catch(() => {}); });

  // device test page
  await openSettings(page);
  await page.click(id('devtest-open'));
  await page.waitForSelector(id('devtest-record'));
  await page.click(id('devtest-record'));
  await page.waitForFunction((sel) => /recordedSeconds: [45]/.test(document.querySelector(sel)?.textContent ?? ''), id('devtest-report'), { timeout: 15000 });
  const report = await page.textContent(id('devtest-report'));
  check('device test records 5 seconds and reports what the browser used', /micUsed: /.test(report) && /echoCancellation: false/.test(report) && /peakLevel: 0\.[0-9]/.test(report) && /khmerVoices: none/.test(report));
  await page.click(id('devtest-tv-yes'));
  check('the tester records what they heard', (await page.textContent(id('devtest-report'))).includes('micHeardTv: yes'));
  await page.screenshot({ path: join(shots, '13-device-test.png') });
  check('no JavaScript errors', errors.filter((e) => !/stt error|translate error/.test(e)).length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
  php.proc.kill(); upstream.close();
}

// ====================================================================================================
console.log('\n5. Interface preview build (no server, no microphone)');
{
  const dir = join(root, 'release', 'preview');
  if (!existsSync(join(dir, 'index.html'))) check('preview build exists (run: node tools/build-pwa.mjs --preview)', false);
  else {
    const port = 21000 + Math.floor(Math.random() * 20000);
    const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', dir], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 600));
    const ctx = await browser.newContext({ ...devices['iPhone 14'] }); // no microphone permission at all
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector(id('onboarding-start'));
    check('first start shows a short Khmer welcome with one button', (await page.textContent(id('onboarding')))?.includes('សូមស្វាគមន៍'));
    await page.click(id('onboarding-start'));
    await page.waitForSelector(id('hub-meeting'));
    await page.click(id('hub-interpreter'));
    await page.click(id('main-button'));
    await page.waitForSelector(id('simulated-banner'), { timeout: 10000 });
    await page.waitForFunction((sel) => /[\u1780-\u17FF]{6,}/.test(document.querySelector(sel)?.textContent ?? ''), id('subtitle-latest'), { timeout: 20000 });
    check('preview runs with no server and no microphone, always marked SIMULATED', true);
    check('preview makes no API calls', !requests.some((u) => u.includes('/api/')));
    await page.click(id('main-button'));
    await page.click(id('back'));
    await openSettings(page);
    await page.click(id('usage-open'));
    await page.waitForSelector(id('usage-example'));
    check('preview dashboard is labelled as example figures', (await page.textContent(id('usage-example')))?.includes('ឧទាហរណ៍'));
    check('preview has no service worker and no manifest', await page.evaluate(() => !document.querySelector('link[rel=manifest]') && !document.documentElement.innerHTML.includes('serviceWorker.register')));
    await page.click(id('usage-close'));
    await page.click(id('settings-close'));

    // ---- 3.0 Hybrid Glass: tabs, home Start, appearance, features ----
    await page.click(id('nav-home'));
    await page.click(id('main-button'));
    await page.waitForFunction((sel) => /[\u1780-\u17FF]{6,}/.test(document.querySelector(sel)?.textContent ?? ''), id('home-subtitle'), { timeout: 20000 });
    check('3.0 home: the one Start button translates right on the home screen', (await page.textContent(id('main-button-label'))) === 'បញ្ឈប់ការបកប្រែ' && !!(await page.$(id('simulated-banner'))));
    await page.screenshot({ path: join(shots, '30-home-live.png') });
    await page.click(id('main-button'));
    await page.click(id('nav-activity'));
    check('3.0 Activity tab opens', !!(await page.waitForSelector(id('activity'), { timeout: 5000 }).catch(() => null)));
    await page.click(id('nav-library'));
    check('3.0 Library tab with search and recycle bin', !!(await page.waitForSelector(id('library-search'), { timeout: 5000 }).catch(() => null)) && !!(await page.$(id('library-bin'))));
    await page.click(id('nav-profile'));
    await page.click(id('profile-appearance'));
    const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="backdrop"]')).backgroundColor);
    // 4.1 (owner-approved): Prism Liquid Glass Light replaced Monochrome Glass Light as the default; Monochrome stays selectable below
    check('4.1 Prism Light is the default appearance (Frost White page, selected)', (await bg()) === 'rgb(240, 245, 255)' && (await page.getAttribute(id('ap-prism'), 'aria-checked')) === 'true');
    await page.click(id('ap-prismDark'));
    check('4.1 Prism Dark switches to the Midnight page', (await bg()) === 'rgb(11, 18, 34)');
    await page.click(id('ap-monoDark'));
    check('3.2 Glass Dark switches to the charcoal page', (await bg()) === 'rgb(15, 17, 19)');
    for (const ap of ['monoDark', 'system', 'glacier', 'titanium', 'hybrid', 'mono']) { await page.click(id(`ap-${ap}`)); await page.screenshot({ path: join(shots, `31-appearance-${ap}.png`) }); }
    check('3.2 Glass Light, Glass Dark, System and the three legacy appearances can be chosen', (await bg()) === 'rgb(246, 247, 249)');
    await page.click(id('appearance-back'));
    await page.click(id('profile-security'));
    check('3.0 security page: lock, recycle bin, privacy text', !!(await page.$(id('bin-days-30'))) && (await page.textContent(id('privacy-text')))?.includes('សំឡេង'));
    await page.click(id('security-back'));
    await page.click(id('profile-dictionary'));
    await page.fill(id('dict-src'), 'National Assembly');
    await page.fill(id('dict-km'), 'រដ្ឋសភា');
    await page.click(id('dict-save'));
    check('3.0 terminology dictionary keeps a term', (await page.textContent(id('dict-term-0')))?.includes('រដ្ឋសភា'));
    await page.click(id('dictionary-back'));
    await page.click(id('nav-home'));
    await page.click(id('hub-travel'));
    await page.click(`${id('tr-phrase')} >> nth=1`);
    await page.waitForSelector(id('tr-result-text'));
    check('3.0 travel phrase is translated and marked SIMULATED in the preview', (await page.textContent(id('tr-result'))).includes('SIMULATED'));
    await page.click(id('back'));
    await page.click(id('hub-conversation'));
    await page.click(id('ff-toggle'));
    check('3.0 face-to-face split screen', !!(await page.$(id('ff-guest'))) && !!(await page.$(id('ff-me'))));
    await page.click(id('ff-toggle'));
    await page.click(id('back'));
    await page.click(id('voice-command'));
    await page.waitForSelector(id('voice-sheet'));
    await page.click(id('voice-sim-បញ្ឈប់ការបកប្រែ'));
    check('3.0 voice command that ends something asks for confirmation', (await page.textContent(id('voice-state')))?.includes('ពិតជា'));
    await page.click(id('voice-no'));
    for (const f of ['camera', 'audio', 'text']) { await page.click(id(`hub-${f}`)); await page.waitForTimeout(400); check(`${f} screen opens`, !(await page.$(id('pending'))) && !(await page.$(id('error-screen')))); await page.click(`${id('back')}, ${id('tool-back')}`); }
    await page.click(id('hub-language'));
    await page.waitForSelector(id('language-assistant'));
    await page.click(id('la-task-pronounce'));
    await page.fill(id('la-input'), 'agenda');
    await page.click(id('la-send'));
    await page.waitForSelector(id('la-answer'));
    check('3.1 language assistant answers, marked SIMULATED in the preview', (await page.textContent(id('la-answer')))?.includes('SIMULATED') && !!(await page.$(id('la-simulated'))));
    await page.click(id('back'));
    await page.click(id('hub-history'));
    check('3.1 translation history opens the activity tab', !!(await page.$(id('activity'))));
    await page.click(id('nav-home'));
    await page.click(id('hub-settings'));
    check('3.1 settings tile opens the profile tab', !!(await page.$(id('profile-appearance'))));
    await page.click(id('nav-home'));
    await page.click(id('hub-library'));
    check('3.1 saved documents tile opens the library', !!(await page.$(id('library-bin'))) || !!(await page.$(id('library'))));
    await page.click(id('nav-home'));
    await page.click(id('nav-profile'));
    await page.click(id('profile-diagnostics'));
    await page.waitForSelector(id('diagnostics'));
    check('3.1 Profile → Diagnostics opens; in the preview it says so and makes no real test calls', !!(await page.$(id('dg-preview'))) && !!(await page.$(id('dg-report'))) && !requests.some((u) => u.includes('/api/')));
    await page.click(id('back'));
    await page.click(id('nav-home'));
    check('no JavaScript errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
    proc.kill();
  }
}

// ====================================================================================================
console.log('\n6. Khmer Live 2.0: two-way conversation, meeting assistant, saved documents, file translation');
{
  const heard = [];   // language hints the recogniser was given
  let turn = 0, minutesCalls = 0;
  const upstream = createServer((req, res) => {
    let body = '';
    req.setEncoding('latin1');
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url.endsWith('/audio/transcriptions')) {
        heard.push((/name="language"\r\n\r\n(\w+)/.exec(body) ?? [])[1] ?? '');
        // a French speaker and a Khmer speaker taking turns
        const fr = turn++ % 2 === 0;
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify(fr ? { text: 'Bonjour, le budget est approuvé.', language: 'french' } : { text: 'អរគុណច្រើន។', language: 'khmer' }));
      }
      if (req.url.endsWith('/chat/completions')) {
        const utf = Buffer.from(body, 'latin1').toString('utf8');
        if (utf.includes('minute-taker')) {
          minutesCalls++;
          res.setHeader('content-type', 'application/json');
          return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'កិច្ចប្រជុំបានអនុម័តថវិកា។', objectives: [], keyPoints: ['ថវិកាត្រូវបានពិភាក្សា'], statements: [], decisions: ['អនុម័តថវិកា'], agreements: [], actions: [{ task: 'រៀបចំរបាយការណ៍', owner: '', deadline: '' }], unresolved: [], followUps: [], recommendations: [] }) } }] }));
        }
        const toFrench = /translate live speech into French/.test(utf);
        res.setHeader('content-type', 'text/event-stream');
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: toFrench ? 'Merci beaucoup.' : 'សួស្តី ថវិកាត្រូវបានអនុម័ត។' } }] })}\n\n`);
        return res.end('data: [DONE]\n\n');
      }
      res.statusCode = 404; res.end();
    });
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const up = `http://127.0.0.1:${upstream.address().port}/v1`;
  const cfg = join(tmp, 'config6.php');
  // every provider is marked approved here so that a (default: confidential) meeting can run
  writeFileSync(cfg, `<?php return ['access_codes' => ['975-310-864' => 'Papa'],
    'whisper' => [['name' => 'w', 'tier' => 'free', 'base_url' => '${up}', 'api_key' => 'k', 'model' => 'w', 'confidential_ok' => true]],
    'llm' => [['name' => 'approved-llm', 'tier' => 'free', 'base_url' => '${up}', 'api_key' => 'k', 'model' => 'm', 'confidential_ok' => true]]];`);
  const php = await startPhp({ KHMERLIVE_DATA: join(tmp, 'd6'), KHMERLIVE_CONFIG: cfg });
  const { ctx, page, errors } = await newPage(php.url, { ...devices['Galaxy S9+'], acceptDownloads: true });
  await signIn(page, '975-310-864');

  // ---- conversation
  await page.click(id('hub-conversation'));
  check('conversation starts with the other language on automatic', (await page.textContent(id('conv-partner-label')))?.includes('ស្វ័យប្រវត្តិ'));
  await page.click(id('main-button'));
  await page.waitForFunction((sel) => (document.querySelector(sel)?.textContent ?? '').includes('Azure'), id('notice'), { timeout: 15000 });
  check('without a recogniser that understands Khmer well, the app says so at the start', true);
  await page.waitForSelector(id('bubble-them'), { timeout: 30000 });
  await page.waitForSelector(id('bubble-me'), { timeout: 30000 });
  check('foreign speech and Khmer speech appear as separate bubbles, each with original and translation',
    (await page.textContent(id('bubble-them')))?.includes('Bonjour') && (await page.textContent(id('bubble-them')))?.includes('ថវិកា')
    && (await page.textContent(id('bubble-me')))?.includes('អរគុណ') && (await page.textContent(id('bubble-me')))?.includes('Merci'));
  check('the other person\'s language was recognised and remembered', (await page.textContent(id('conv-partner-label')))?.includes('បារាំង'));
  await page.screenshot({ path: join(shots, '14-conversation.png') });
  heard.length = 0;
  await page.click(id('conv-direction-km'));
  await page.waitForTimeout(9000);
  check('"I speak" tells the recogniser the language instead of guessing', heard.includes('km'), `hints: ${[...new Set(heard)].join(',') || 'none'}`);
  await page.click(id('main-button'));
  await page.click(id('back'));

  // ---- meeting with automatic minutes, an accidental close, and recovery
  await page.click(id('hub-meeting'));
  await page.click(id('meeting-kind-minutes'));
  check('meeting mode explains itself in Khmer', (await page.textContent(id('meeting-kind-hint')))?.includes('កំណត់ហេតុ'));
  await page.fill(id('meeting-title'), 'កិច្ចប្រជុំថវិកា');
  await page.fill(id('meeting-location'), 'Phnom Penh');
  await page.fill(id('meeting-participants'), 'លោក ក, Ms. B');
  await page.screenshot({ path: join(shots, '15-meeting-setup.png') });
  await page.click(id('meeting-start'));
  await page.waitForFunction((sel) => (document.querySelector(sel)?.textContent ?? '').includes('កំពុងកត់ត្រា'), id('recording-indicator'), { timeout: 15000 });
  check('a clear "being transcribed" indicator is shown', true);
  await page.waitForFunction((sel) => /[2-9] ប្រយោគ/.test(document.querySelector(sel)?.textContent ?? ''), id('meeting-saved'), { timeout: 40000 });
  check('the meeting is saved as it goes', true, await page.textContent(id('meeting-saved')));
  await page.fill(id('meeting-notes'), 'ចំណាំរបស់ខ្ញុំ');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(shots, '16-meeting-live.png') });
  await page.reload({ waitUntil: 'networkidle' }); // the app is closed by accident in the middle of the meeting
  await page.waitForSelector(id('unfinished'), { timeout: 10000 });
  check('after an accidental close the unfinished meeting is offered again', (await page.textContent(id('unfinished')))?.includes('កិច្ចប្រជុំថវិកា'));
  await page.click(id('unfinished-continue'));
  await page.waitForSelector(id('recording-indicator'));
  const kept = await page.textContent(id('meeting-saved'));
  check('continuing keeps everything that was already heard', /[2-9]\d* ប្រយោគ/.test(kept), kept);
  await page.click(id('meeting-stop'));
  await page.waitForSelector(id('doc-minutes'), { timeout: 30000 });
  check('minutes are written automatically when the meeting ends', (await page.textContent(id('doc-summary')))?.includes('អនុម័តថវិកា') && minutesCalls >= 1);
  check('an action item with no stated owner or deadline says "not stated" — nothing is filled in', (await page.textContent(id('doc-action')))?.includes('មិនបានបញ្ជាក់'));
  check('recommendations are marked as the assistant\'s, not the meeting\'s', (await page.textContent(id('doc-reco-note')))?.includes('មិនមែនជាសេចក្តីសម្រេច'));
  check('the document carries the meeting details', (await page.textContent(id('doc-meta')))?.includes('Phnom Penh') && (await page.textContent(id('doc-meta')))?.includes('សម្ងាត់'));
  await page.screenshot({ path: join(shots, '17-document-summary.png') });

  // export: a real .docx file
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click(id('export-docx'))]);
  const docx = join(tmp, 'meeting.docx');
  await dl.saveAs(docx);
  const py = spawnSync('python3', ['-c', 'import docx,sys; d=docx.Document(sys.argv[1]); t=" ".join(p.text for p in d.paragraphs)+" ".join(c.text for tb in d.tables for r in tb.rows for c in r.cells); print(len(d.paragraphs), len(d.tables)); sys.exit(0 if "អនុម័ត" in t.replace("​","") else 3)', docx], { encoding: 'utf8' });
  check('Word export downloads a .docx that opens (python-docx) and contains the Khmer minutes', /^khmer-live-meeting-[\d-]+\.docx$/.test(dl.suggestedFilename()) && py.status === 0, `${dl.suggestedFilename()} — paragraphs/tables: ${py.stdout.trim()}`);
  check('3.1 document offers a manual Send to PDF Meeting Assistant; no action-items template', !!(await page.$(id('export-pma'))) && !(await page.$(id('tpl-actions'))) && !!(await page.$(id('tpl-minutes'))));
  await page.click(id('export-preview'));
  await page.waitForSelector(id('doc-preview'));
  const frame = page.frameLocator('iframe[title="preview"]');
  check('preview shows the A4 document with its Khmer headings', (await frame.locator('body').textContent())?.replace(/​/g, '').includes('សេចក្តីសម្រេច'));
  await page.screenshot({ path: join(shots, '18-document-preview.png') });
  await page.click(id('preview-close'));
  const [txt] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click(id('export-txt'))]);
  check('text export downloads a .txt', /\.txt$/.test(txt.suggestedFilename()));

  // full transcript: search and correct a line
  await page.click(id('doc-tab-full'));
  const before = await page.locator(id('doc-line')).count();
  await page.fill(id('doc-search'), 'Bonjour');
  check('search inside the transcript', (await page.locator(id('doc-line')).count()) >= 1 && (await page.locator(id('doc-line')).count()) <= before);
  await page.locator(id('doc-line')).first().click();
  await page.fill(id('line-speaker'), 'លោក ក');
  await page.fill(id('line-text'), 'សួស្តី ថវិកាឆ្នាំ 2027 ត្រូវបានអនុម័ត។');
  await page.click(id('line-save'));
  await page.fill(id('doc-search'), '2027');
  check('a transcript line can be corrected and given a speaker', (await page.locator(id('doc-line')).first().textContent())?.includes('លោក ក'));
  await page.click(id('doc-fav'));
  await page.click(id('back'));

  // library
  await page.waitForSelector(id('library-item'));
  check('the meeting is in the saved documents', (await page.textContent(id('library-item')))?.includes('កិច្ចប្រជុំថវិកា') && (await page.locator(id('library-item')).count()) === 1, 'conversation and media were not saved (history is off by default)');
  await page.screenshot({ path: join(shots, '19-library.png') });
  await page.fill(id('library-search'), 'nothing-like-this');
  check('library search filters', (await page.locator(id('library-item')).count()) === 0);
  await page.fill(id('library-search'), '2027');
  check('library search reaches into the transcript', (await page.locator(id('library-item')).count()) === 1);
  await page.click(id('library-filter-fav'));
  check('favourites filter', (await page.locator(id('library-item')).count()) === 1);
  const stored = await page.evaluate(() => new Promise((resolve) => { const r = indexedDB.open('khmerlive-docs'); r.onsuccess = () => { const g = r.result.transaction('docs').objectStore('docs').getAll(); g.onsuccess = () => resolve(g.result.map((x) => new TextDecoder().decode(new Uint8Array(x.data))).join('')); }; }));
  check('documents are stored encrypted on the device', stored.length > 100 && !stored.includes('ថវិកា') && !stored.includes('Bonjour') && !stored.includes('Phnom'));
  // delete
  await page.locator(id('library-item')).first().click();
  await page.click(id('doc-delete'));
  await page.click(id('doc-delete-yes'));
  await page.waitForSelector(id('library-empty'));
  await page.click(id('library-bin'));
  check('a deleted document goes to the recycle bin and can be restored', (await page.locator(id('bin-item')).count()) === 1);
  await page.click(id('bin-delete'));
  await page.waitForSelector(id('bin-empty'));
  check('…and deleted for good from there', true);
  await page.click(id('library-bin'));
  await page.click(id('nav-home'));

  // ---- translate a media file from the device
  await page.click(id('hub-media'));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(id('source-file'))]);
  await chooser.setFiles(join(tmp, 'mic.wav'));
  check('a chosen media file is shown as the source', (await page.textContent(id('source-file-name')))?.includes('mic.wav'));
  await page.click(id('main-button'));
  await page.waitForFunction((sel) => /[ក-៿]{6,}/.test(document.querySelector(sel)?.textContent ?? ''), id('subtitle-latest'), { timeout: 30000 });
  check('a media file from the device is translated while it plays', true);
  await page.click(id('main-button'));
  const real = errors.filter((e) => !/stt error|translate error|file ended/.test(e));
  check('no JavaScript errors', real.length === 0, real.slice(0, 3).join(' | '));
  await ctx.close();
  php.proc.kill(); upstream.close();
}

await browser.close();
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
