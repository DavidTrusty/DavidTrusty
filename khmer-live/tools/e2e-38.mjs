// Targeted end-to-end checks of 3.8 (camera translation, image translation, Translate Anywhere).
// AUTOMATED + SIMULATED: headless Chromium on the built PWA (php -S) with
//  - a FAKE camera: Chromium's fake capture device playing a still picture of a sign made by this script (y4m via ffmpeg);
//  - a FAKE Android bridge whose ocrImage() answers with FIXED blocks (no ML Kit runs here: Android code is not exercised);
//  - FAKE api/text.php (segments) and api/vision.php routes answered in this script (no AI provider is called; the
//    "translations" below are fixed test data such as "FAKE-KM EXIT", not translations).
// It proves the web logic only: overlays placed from boxes, cache (no repeated request), freeze without a request,
// fallback to the server's AI, script choice, playback buttons, and the shared-text path. It does NOT prove that
// ML Kit reads real signs, how accurate overlays are on a real phone, or anything about Khmer OCR.
//   node tools/build-pwa.mjs && node tools/e2e-38.mjs
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots', '3.8');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-38-'));
const id = (t) => `[data-testid="${t}"]`;

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? '  — ' + detail : ''}`);
}

async function startPhp() {
  const port = 21000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', site], { env: { ...process.env, KHMERLIVE_DATA: join(tmp, 'd'), KHMERLIVE_CONFIG: join(tmp, 'none.php') }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + '/api/ping.php')).ok) return { proc, url }; } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('php did not start');
}

// ---- the fake camera picture: a sign rendered by Chromium, turned into a y4m clip -----------------------------
async function makeFakeVideo(browser) {
  const p = await browser.newPage({ viewport: { width: 480, height: 640 } });
  await p.setContent(`<body style="margin:0;background:#ddd;font:bold 54px sans-serif">
    <div style="position:absolute;left:48px;top:64px;background:#1a7f37;color:#fff;padding:10px 24px">EXIT</div>
    <div style="position:absolute;left:48px;top:320px;color:#111">Pharmacy open</div></body>`);
  const png = join(tmp, 'sign.png');
  await p.screenshot({ path: png });
  await p.close();
  const y4m = join(tmp, 'sign.y4m');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-i', png, '-t', '2', '-r', '10', '-pix_fmt', 'yuv420p', y4m]);
  return { png, y4m };
}

/** The FAKE bridge (bridge 7). ocrImage answers like OcrResult.json on Android, with fixed blocks. */
function fakeBridge() {
  const st = (window.__kl38 = { ocr: [], mode: 'text', spoken: [], shares: {} });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; this.lang = ''; };
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => [{ lang: 'km-KH', name: 'fake km', voiceURI: 'fake-km', localService: true, default: true }, { lang: 'en-US', name: 'fake en', voiceURI: 'fake-en', localService: true, default: false }],
    speak(u) { st.spoken.push({ text: u.text, lang: u.lang }); setTimeout(() => u.onend?.({}), 10); }, cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {}, onvoiceschanged: null };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  const emit = (e, d) => window.__klNative.emit(e, JSON.stringify(d));
  window.KhmerLiveNative = {
    info: () => JSON.stringify({ platform: 'android', versionName: '4.1.0', versionCode: 41000, sdk: 34, bridge: 8 }),
    permissions: () => JSON.stringify({ bridge: 2, microphone: 'granted', camera: 'granted', notifications: 'granted', overlay: false, micSwitchExists: true, micMuted: false,
      captureActive: false, mediaService: false, meetingService: false, webView: 'test-webview 1', device: 'FAKE', sdk: 34, multiWindow: false, lastWebRequest: '' }),
    deviceStatus: () => JSON.stringify({ bridge: 8, originOk: true, manufacturer: 'FAKE', brand: 'FAKE', model: 'FAKE', family: 'other', release: '14', sdk: 34, versionName: '4.1.0', versionCode: 41000,
      webView: 'test', captureSupported: true, consent: 'none', captureActive: false, serviceRunning: false, batteryExempt: true, backgroundRestricted: false, notificationsOn: true, overlay: false, risks: [] }),
    ocrImage: (rid, dataUrl, script) => {
      st.ocr.push({ script, jpeg: dataUrl.startsWith('data:image/jpeg'), len: dataUrl.length });
      const base = { id: rid, engine: 'mlkit', script: script === 'auto' ? 'latin' : script, ms: 42, w: 480, h: 640 };
      setTimeout(() => {
        if (st.mode === 'model') return emit('ocr', { ...base, ok: false, blocks: [], error: 'model_unavailable' });
        if (st.mode === 'empty') return emit('ocr', { ...base, ok: true, blocks: [], error: '' });
        emit('ocr', { ...base, ok: true, error: '', blocks: [
          { text: 'EXIT', lang: 'en', lines: 1, box: [0.1, 0.1, 0.42, 0.21] },
          { text: 'Pharmacy  open', lang: 'en', lines: 1, box: [0.1, 0.5, 0.86, 0.6] },
        ] });
      }, 30);
    },
    pendingShares: () => '[]',
    readShare: (sid) => btoa(unescape(encodeURIComponent(st.shares[sid] ?? ''))),
    releaseShare: (sid) => { delete st.shares[sid]; },
    canAuthenticate: () => 'unavailable', updateStatus: () => '', setSession: () => {}, keepScreenOn: () => {}, openAppSettings: () => {}, requestPermission: () => {},
  };
}

const php = await startPhp();
const fakeVideo = await (async () => { const b = await chromium.launch(); try { return await makeFakeVideo(b); } finally { await b.close(); } })();
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${fakeVideo.y4m}`] });

/** FAKE server routes; returns the recorded request bodies. */
async function fakeServer(page) {
  const seen = { segments: [], vision: [], text: [] };
  await page.route('**/api/text.php', async (route) => {
    const b = JSON.parse(route.request().postData() || '{}');
    if (Array.isArray(b.segments)) {
      seen.segments.push(b);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ segments: b.segments.map((t) => `FAKE-KM ${t}`), srcLang: 'en', provider: 'fake-e2e' }) });
    }
    seen.text.push(b);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ translation: `FAKE[${b.tgtLang}] ${b.text}`, srcLang: 'en', provider: 'fake-e2e' }) });
  });
  await page.route('**/api/vision.php', async (route) => {
    const b = JSON.parse(route.request().postData() || '{}');
    seen.vision.push({ task: b.task, jpeg: String(b.image).startsWith('data:image/jpeg') });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      blocks: [{ text: 'ផ្លូវចេញ', lang: 'km', box: [0.12, 0.1, 0.4, 0.2], tr: 'FAKE-VISION ផ្លូវចេញ' }, { text: 'no box here', lang: 'en', tr: 'FAKE-VISION 2' }],
      translation: 'FAKE-VISION ផ្លូវចេញ\n\nFAKE-VISION 2', srcLang: 'km', uncertain: false, provider: 'fake-e2e' }) });
  });
  return seen;
}

async function openApp(page) {
  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
  await page.waitForSelector(id('hub-camera'));
}
const st = (page) => page.evaluate(() => ({ ocr: window.__kl38.ocr.length, last: window.__kl38.ocr.at(-1), spoken: window.__kl38.spoken.slice() }));
const setMode = (page, m) => page.evaluate((v) => { window.__kl38.mode = v; }, m);

try {
  // ---- 1. Android app (SIMULATED bridge 7): live camera read on the phone, overlays, cache, freeze ---------------
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['camera'] });
    await ctx.addInitScript(fakeBridge);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const seen = await fakeServer(page);
    await openApp(page);
    await page.click(id('hub-camera'));
    await page.click(id('cam-allow'));
    await page.waitForSelector(id('cam-preview'));
    const playing = await page.waitForFunction(() => { const v = document.querySelector('[data-testid="camera-video"]'); return v && v.videoWidth > 0; }, null, { timeout: 8000 }).then(() => true, () => false);
    check('FAKE camera: the preview plays the fake capture device', playing);
    check('script picker offers the ML Kit scripts and "Other languages (AI)"', !!(await page.$(id('ocr-script-auto'))) && !!(await page.$(id('ocr-script-chinese'))) && !!(await page.$(id('ocr-script-ai'))));
    check('nothing is read or sent before live mode is switched on', (await st(page)).ocr === 0 && seen.segments.length === 0 && seen.vision.length === 0);
    check('live hint says the text is read on the phone and no picture is sent', (await page.textContent(id('cam-live'))).includes('no picture is sent') || (await page.textContent(id('cam-live'))).includes('គ្មានរូប'));

    await page.click(id('cam-live'));
    const shown = await page.waitForSelector(id('ov-live-0'), { timeout: 10000 }).then(() => true, () => false);
    check('live: translated overlays appear over the text (SIMULATED reader + FAKE text.php)', shown);
    const ov = shown ? await page.textContent(id('ov-live-0')) : '';
    check('live: overlay text is the FAKE translation of the block', ov.includes('FAKE-KM'), ov);
    const s1 = await st(page);
    check('live: frames are read on the device as JPEG (ocrImage), never sent to vision.php', s1.ocr >= 2 && s1.last.jpeg && seen.vision.length === 0, `${s1.ocr} reads`);
    check('live: both texts go in ONE segments request, whitespace normalised', seen.segments.length === 1 && JSON.stringify(seen.segments[0].segments) === JSON.stringify(['EXIT', 'Pharmacy open']));
    check('live: the request carries Natural style, FREE spending, and no picture', seen.segments[0].register === 'everyday' && seen.segments[0].spend === 'free' && !('image' in seen.segments[0]));
    await page.waitForTimeout(3500);
    const s2 = await st(page);
    check('live: the same sign keeps being read for free but is NOT translated again (cache)', s2.ocr > s1.ocr + 1 && seen.segments.length === 1, `${s2.ocr - s1.ocr} more reads, ${seen.segments.length} request(s)`);
    const box = await page.$eval(id('ov-live-0'), (el) => { const r = el.getBoundingClientRect(); const p = el.parentElement.getBoundingClientRect(); return { l: (r.left - p.left) / p.width, t: (r.top - p.top) / p.height, w: r.width / p.width }; });
    check('live: overlay is placed from the box (≈10 % left, 10 % top, 32 % wide)', Math.abs(box.l - 0.1) < 0.02 && Math.abs(box.t - 0.1) < 0.02 && Math.abs(box.w - 0.32) < 0.02, JSON.stringify(box));
    await page.click(id('ov-original-live'));
    check('live: "show the original" puts the original text on the picture', (await page.textContent(id('ov-live-0'))).includes('EXIT') && !(await page.textContent(id('ov-live-0'))).includes('FAKE-KM'));
    await page.click(id('ov-original-live'));
    await page.screenshot({ path: join(shots, 'camera-live-overlay.png') });

    // freeze-frame
    const before = { seg: seen.segments.length, vis: seen.vision.length };
    await page.click(id('cam-capture'));
    await page.waitForSelector(id('frozen-image'));
    check('freeze: the overlays stay on the frozen picture', !!(await page.$(id('ov-frozen-0'))) && (await page.textContent(id('ov-frozen-0'))).includes('FAKE-KM'));
    check('freeze: no new request, and the note says so', seen.segments.length === before.seg && seen.vision.length === before.vis && !!(await page.$(id('ocr-note'))));
    check('freeze: the result card has the translation, playback of Khmer AND of the original', (await page.textContent(id('vision-translation'))).includes('FAKE-KM EXIT') && !!(await page.$(id('vision-speak'))) && !!(await page.$(id('vision-speak-original'))));
    check('freeze: status says "read on this phone, no picture sent"', /ML Kit|no picture|មិនបានផ្ញើរូប/.test(await page.textContent(id('ocr-status'))));
    await page.click(id('ov-frozen-0'));
    await page.waitForTimeout(400);
    await page.click(id('vision-speak-original'));
    await page.waitForTimeout(400);
    const spoken = (await st(page)).spoken;
    check('tapping an overlay speaks its Khmer translation; "Read the original" speaks the original (device voice stub)',
      spoken.some((x) => x.text.includes('FAKE-KM EXIT')) && spoken.some((x) => x.text.includes('EXIT') && !x.text.includes('FAKE')), JSON.stringify(spoken));
    await page.screenshot({ path: join(shots, 'camera-frozen-overlay.png'), fullPage: true });

    // translate the frozen picture: read again on the phone; everything is already cached → no request
    const r0 = (await st(page)).ocr;
    await page.click(id('tool-translate'));
    await page.waitForFunction(() => !document.querySelector('[data-testid="tool-translate"]')?.textContent?.match(/Translating|កំពុងបកប្រែ/), null, { timeout: 8000 }).catch(() => null);
    await page.waitForTimeout(500);
    check('Translate on the frozen picture: read on the phone again, answered from the cache (0 new requests)', (await st(page)).ocr === r0 + 1 && seen.segments.length === 1 && seen.vision.length === 0);
    check('the request counter shows 1 request and answers from memory', /1 translation request|សំណើបកប្រែ 1/.test(await page.textContent(id('ocr-requests'))), await page.textContent(id('ocr-requests')));

    // the phone reads nothing → the server's AI, with a notice
    await setMode(page, 'empty');
    await page.click(id('tool-translate'));
    await page.waitForSelector(id('ocr-note'));
    await page.waitForFunction(() => document.querySelector('[data-testid="vision-translation"]')?.textContent?.includes('FAKE-VISION'), null, { timeout: 8000 }).catch(() => null);
    check('no text read on the phone → falls back to vision.php once, and says so', seen.vision.length === 1 && /server|ម៉ាស៊ីនមេ/.test(await page.textContent(id('ocr-note'))));
    check('fallback: vision boxes become overlays; a block without a box stays in the card only', (await page.textContent(id('ov-frozen-0'))).includes('FAKE-VISION') && !(await page.$(id('ov-frozen-1'))));
    check('fallback: the overlays are labelled approximate', /estimate|ប៉ាន់ស្មាន/.test(await page.textContent(id('ocr-overlay-note'))));

    // "Other languages (AI)" goes straight to the server, no on-device read
    await setMode(page, 'text');
    await page.click(id('ocr-script-ai'));
    const r1 = (await st(page)).ocr;
    await page.click(id('tool-translate'));
    await page.waitForTimeout(800);
    check('"Other languages (AI)": straight to vision.php, nothing read on the phone', (await st(page)).ocr === r1 && seen.vision.length === 2);

    // a chosen script is passed to the reader and remembered
    await page.click(id('ocr-script-chinese'));
    await page.click(id('tool-translate'));
    await page.waitForTimeout(800);
    check('a chosen script is passed to the on-device reader', (await st(page)).last.script === 'chinese');
    check('the chosen script is remembered', (await page.evaluate(() => localStorage.getItem('kl.ocrScript'))) === 'chinese');

    // Google Play has not downloaded the model yet → notice, nothing sent
    await setMode(page, 'model');
    const v0 = seen.vision.length, sg0 = seen.segments.length;
    await page.click(id('tool-translate'));
    await page.waitForTimeout(800);
    check('model not downloaded yet: notice, and NOTHING is sent to the server', /Google Play/.test(await page.textContent(id('ocr-note'))) && seen.vision.length === v0 && seen.segments.length === sg0);
    await page.click(id('ocr-script-auto'));

    // crop: boxes read on a crop are moved back to the whole picture
    await setMode(page, 'text');
    await page.click(id('crop'));
    const fb = await page.$eval(id('frozen-image'), (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    await page.mouse.move(fb.x + fb.w * 0.5, fb.y + fb.h * 0.5);
    await page.mouse.down();
    await page.mouse.move(fb.x + fb.w * 0.99, fb.y + fb.h * 0.99, { steps: 6 });
    await page.mouse.up();
    await page.click(id('crop-done'));
    await page.click(id('tool-translate'));
    await page.waitForTimeout(800);
    const cb = await page.$eval(id('ov-frozen-0'), (el) => { const r = el.getBoundingClientRect(); const p = el.parentElement.getBoundingClientRect(); return { l: (r.left - p.left) / p.width, t: (r.top - p.top) / p.height }; });
    check('crop: an overlay read on the bottom-right quarter is placed in that quarter', cb.l > 0.5 && cb.t > 0.5, JSON.stringify(cb));
    check('no page errors in the Android camera flow', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 2. Android selected text / Share → Khmer Live (PROCESS_TEXT and the copied-text action arrive as 'shared') -
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    await ctx.addInitScript(fakeBridge);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const seen = await fakeServer(page);
    await openApp(page);
    await page.evaluate(() => {
      window.__kl38.shares.s1 = 'Where is the station?';
      window.__klNative.emit('shared', JSON.stringify({ id: 's1', type: 'text', name: 'text.txt', mime: 'text/plain', size: new TextEncoder().encode('Where is the station?').length }));
    });
    const opened = await page.waitForSelector(id('text-input'), { timeout: 6000 }).then(() => true, () => false);
    check('selected/copied text handed over by Android (SIMULATED "shared" event) opens Text translation', opened && (await page.inputValue(id('text-input'))) === 'Where is the station?');
    await page.waitForTimeout(1500);
    check('the handed-over text is translated with one ordinary text.php request', seen.text.length === 1 && seen.text[0].text === 'Where is the station?');
    check('no page errors in the shared-text path', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 3. Website without an on-device reader: the 3.7 path (server AI) stays, now with approximate overlays ----
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['camera'] });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const seen = await fakeServer(page);
    await openApp(page);
    await page.click(id('hub-camera'));
    await page.click(id('cam-allow'));
    await page.waitForSelector(id('cam-preview'));
    check('website: no script picker (no free on-device reader in this browser)', !(await page.$(id('ocr-script'))));
    await page.waitForFunction(() => document.querySelector('[data-testid="camera-video"]')?.videoWidth > 0, null, { timeout: 8000 }).catch(() => null);
    await page.click(id('cam-capture'));
    await page.click(id('tool-translate'));
    await page.waitForSelector(id('vision-result'));
    check('website: Translate sends ONE picture to vision.php (as before), no segments request', seen.vision.length === 1 && seen.vision[0].jpeg && seen.segments.length === 0);
    check('website: vision boxes are shown as overlays, labelled approximate', !!(await page.$(id('ov-frozen-0'))) && /estimate|ប៉ាន់ស្មាន/.test(await page.textContent(id('ocr-overlay-note'))));
    check('website: status says the server\'s AI read the picture', /server|ម៉ាស៊ីនមេ/.test(await page.textContent(id('ocr-status'))));
    await page.screenshot({ path: join(shots, 'camera-website-vision.png'), fullPage: true });
    check('no page errors on the website camera path', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  php.proc.kill();
}
writeFileSync(join(tmp, 'done'), '1');
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall 3.8 checks passed');
process.exit(failed ? 1 : 0);
