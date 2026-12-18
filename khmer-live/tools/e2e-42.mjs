// Targeted end-to-end checks of 4.2 (Smart Voice Manager, website/app part).
// AUTOMATED + SIMULATED / FAKE: headless Chromium on the built PWA (php -S, no config.php → SIMULATED engines) with
//  - FAKE server answers injected by the browser (page.route) for session.php, voice.php, token.php and dashboard.php:
//    nothing here talks to Azure or Google, and no real Khmer voice is synthesised (the "audio" is a few bytes of PCM);
//  - a FAKE Android bridge 9 (and 8 for an older app): no Android code runs here; the app's own voice path is covered by
//    its JVM/Robolectric tests;
//  - a FAKE phone voice (speechSynthesis replaced) for the Live media switch scenario.
// It does NOT prove: how the voices sound, real allowances, real Azure/Google refusals, latency, or anything on a phone.
//   node tools/build-pwa.mjs && node tools/e2e-42.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const tmp = mkdtempSync(join(tmpdir(), 'kl-42-'));
// screenshots stay outside the repository (the approved documentation screenshots are not rewritten by this script)
const shots = join(tmp, 'shots');
mkdirSync(shots, { recursive: true });
const id = (t) => `[data-testid="${t}"]`;

let failed = 0, passed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++; else passed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? '  — ' + detail : ''}`);
}
async function startPhp() {
  const port = 21000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', site], { env: { ...process.env, PHP_CLI_SERVER_WORKERS: '4', KHMERLIVE_DATA: join(tmp, 'd'), KHMERLIVE_CONFIG: join(tmp, 'none.php') }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + '/api/ping.php')).ok) return { proc, url }; } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('php did not start');
}
const visible = (page, t) => page.locator(id(t)).first().isVisible().catch(() => false);
const text = async (page, t) => (await page.locator(id(t)).first().textContent().catch(() => '')) ?? '';
async function layoutProblems(page) {
  return page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('[dir="auto"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !el.textContent.trim()) continue;
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) bad.push(`clipped: "${el.textContent.trim().slice(0, 40)}"`);
      if (r.right > innerWidth + 0.5) bad.push(`off-screen: "${el.textContent.trim().slice(0, 40)}"`);
    }
    return bad;
  });
}
async function smallTargets(page) {
  return page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('[data-testid^="cmp-"][role="button"], [data-testid^="cmp-"][role="radio"]')) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.height < 55.5 || r.width < 55.5)) bad.push(`${el.dataset.testid} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return bad;
  });
}
async function onboard(page, url) {
  await page.goto(url + '/', { waitUntil: 'networkidle' });
  if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
  await page.waitForSelector(id('hub-media'), { timeout: 10000 });
}
async function signIn(page) {
  await page.click(id('nav-profile')); await page.click(id('profile-general'));
  await page.fill(id('access-code'), '000000'); await page.click(id('connect'));
  await page.waitForFunction((sel) => /បានភ្ជាប់|Connected/.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 });
}
async function openCompare(page) {
  await page.locator(id('voice-compare')).scrollIntoViewIfNeeded();
  await page.click(id('voice-compare'));
  await page.waitForSelector(id('cmp-row-device'), { timeout: 8000 });
}
const settingsOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('khmerlive.settings.v1') ?? '{}'));
const orderNames = (page) => page.evaluate(() => [0, 1, 2].map((i) => document.querySelector(`[data-testid="cmp-order-${i}"] [data-testid^="cmp-order-name-"]`)?.dataset.testid.replace('cmp-order-name-', '')));

// ---- FAKE server answers ------------------------------------------------------------------------------------
const AZ = { region: 'southeastasia', voiceFemale: 'km-KH-SreymomNeural', voiceMale: 'km-KH-PisethNeural' };
const session = (over = {}) => ({ v: '4.2.0-test', simulated: true, mode: 'free', modeCeiling: 'free', confidential: false, stt: 'demo', translate: 'demo', tts: ['azure', 'gemini', 'device'], azure: AZ,
  spellNumbers: true, geminiLive: { available: false, reason: 'off' }, khmerRecognition: 'simulated',
  geminiVoice: { available: true, reason: 'ok', models: ['fake-tts-1'], voices: ['Kore', 'Charon', 'Aoede'], voiceFemale: 'Kore', voiceMale: 'Kore', genderSet: false }, ...over });
const pcm = (ms = 300) => Buffer.alloc(Math.round(24 * ms) * 2, 0);
const audio = (route, voice) => route.fulfill({ status: 200, headers: { 'content-type': 'audio/L16; rate=24000; channels=1', 'x-kl-provider': 'fake-tts-1', 'x-kl-voice': voice }, body: pcm() });
const json = (route, status, body) => route.fulfill({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const resetAt = Math.floor(Date.now() / 1000) + 5 * 3600;

async function fakeVoiceServer(ctx, log) {
  await ctx.route('**/api/session.php*', (r) => json(r, 200, session()));
  await ctx.route('**/api/token.php', (r) => { log.token.push(JSON.parse(r.request().postData() || '{}')); return json(r, 503, { error: 'provider_unavailable', message: 'Azure is not set up' }); });
  await ctx.route('**/api/voice.php', (r) => {
    const b = JSON.parse(r.request().postData() || '{}'); log.voice.push(b);
    if (b.voice === 'Charon') return json(r, 402, { error: 'free_exhausted', resetAt });
    return audio(r, b.voice === 'female' || b.voice === 'male' ? 'Kore' : b.voice);
  });
}

const DASH = {
  now: Math.floor(Date.now() / 1000), mode: 'free', modeCeiling: 'free', simulated: false,
  recognition: { providers: [], azure: null, remainingMinutesToday: null },
  voice: {
    azure: { plan: 'F0', tier: 'free', usedChars: 420000, limitChars: 500000, remainingChars: 65000, remainingMinutes: 72, source: 'estimated', resetAt: resetAt + 86400 * 10, inMode: true }, device: true,
    azureResources: { allowances: 2, resources: [
      { id: 'az-primary', name: 'primary', region: 'southeastasia', plan: 'F0', tier: 'free', priority: 1, enabled: true, quotaGroup: 'allowance 1', state: 'ok', availableAt: null, usedChars: 420000, limitChars: 500000, remainingChars: 65000, refusedForQuota: false, source: 'estimated', resetAt: resetAt + 86400 * 10, lastOkAt: null, lastFailAt: null, sharedSuspect: false },
      { id: 'az-family', name: 'family', region: 'eastasia', plan: 'F0', tier: 'free', priority: 2, enabled: true, quotaGroup: 'allowance 2', state: 'exhausted', availableAt: resetAt + 86400 * 10, usedChars: 12000, limitChars: 500000, remainingChars: 0, refusedForQuota: true, source: 'reported', resetAt: resetAt + 86400 * 10, lastOkAt: null, lastFailAt: null, sharedSuspect: true },
    ] },
    gemini: { available: true, reason: 'ok', models: [{ name: 'fake-tts-1', tier: 'free', confidentialOk: false, state: 'ok', availableAt: null, requests: { used: 40, limit: null }, remainingRequests: null, remainingMinutes: null, source: 'unknown', resetAt, lastMs: 900 }], todayChars: 5200, todayRequests: 40, dailyCharsCap: null, limitsSource: 'unknown' },
    byProvider: { today: { azure: 30000, gemini: 5200, device: 300 }, month: { azure: 420000, gemini: 9000, device: 1200 } },
    switches: { today: 3, month: 11 },
    capacity: { charsPerHour: 17600, charsPerHourSource: 'assumed', listenedHoursThisMonth: 0.6, azureHoursLeft: 3.7, azureHoursPerDayLeft: 0.27, charsFor150Hours: 2640000, charsFor180Hours: 3168000, freeAzureChars: 1000000 },
  },
  translation: { providers: [], remainingMinutesToday: null },
  usage: { today: { listenMinutes: 30, recognitionRequests: 10, translationRequests: 10, voiceChars: 30000, paidUsd: 0 }, month: { listenMinutes: 300, azureRecognitionMinutes: 0, azureVoiceChars: 420000, paidUsd: 0 }, budget: { dailyUsd: 0, monthlyUsd: 0 } },
  resets: { dailyAt: resetAt, monthlyAt: resetAt + 86400 * 10 },
};

/** FAKE Android bridge (9 = the 4.2 app, 8 = 4.1.1). window.__a records what the page asked. */
function fakeAndroid(bridge) {
  const st = (window.__a = { options: [], previews: [], stops: 0 });
  window.KhmerLiveNative = {
    info: () => JSON.stringify({ platform: 'android', versionName: bridge >= 9 ? '4.2.0' : '4.1.1', versionCode: bridge >= 9 ? 42000 : 41001, sdk: 34, bridge }),
    deviceStatus: () => JSON.stringify({ bridge, originOk: true, manufacturer: 'FAKE', brand: 'FAKE', model: 'FAKE', family: 'other', release: '14', sdk: 34, versionName: '4.2.0', versionCode: 42000,
      webView: 'test', captureSupported: true, consent: 'granted', captureActive: false, serviceRunning: false, batteryExempt: true, backgroundRestricted: false, notificationsOn: true, overlay: false, risks: [] }),
    permissions: () => JSON.stringify({ bridge: 2, microphone: 'granted', camera: 'not_asked', notifications: 'granted', overlay: false, micSwitchExists: true, micMuted: false, captureActive: false, mediaService: false, meetingService: false, webView: 'test', device: 'FAKE', sdk: 34, multiWindow: false, lastWebRequest: '' }),
    mediaStatus: () => JSON.stringify({ running: false, paused: false, source: 'playback', lang: '', lastKhmer: '', error: '' }),
    mediaDiagnostics: () => JSON.stringify({ bridge, running: false, voiceEngine: '', voiceName: '', boost: 'normal', voiceMatch: 'female' }),
    setMediaOptions: (j) => { st.options.push(JSON.parse(j)); },
    openMediaSettings: () => {}, openAppSettings: () => {}, requestPermission: () => {},
    pendingShares: () => '[]', canAuthenticate: () => 'unavailable', updateStatus: () => '', setSession: () => {}, keepScreenOn: () => {},
    ...(bridge >= 9 ? {
      previewVoice: (j) => {
        const r = JSON.parse(j); st.previews.push(r);
        // the app answers with what REALLY spoke; Azure says its allowance is used up (FAKE)
        const ans = r.provider === 'azure' ? { id: r.id, ok: false, provider: 'azure', voiceName: '', error: { cause: 'quota', untilMs: Date.now() + 3 * 3600e3 } }
          : r.provider === 'gemini' ? { id: r.id, ok: true, provider: 'gemini', voiceName: r.voice }
          : { id: r.id, ok: true, provider: 'device', voiceName: 'FAKE Samsung Khmer' };
        setTimeout(() => window.__klNative.emit('voicePreview', JSON.stringify(ans)), 150);
      },
      stopVoicePreview: () => { st.stops++; },
    } : {}),
  };
}

/** FAKE phone voice with Khmer (headless Chromium has none): speaks nothing, ends after 250 ms. */
function fakePhoneVoice() {
  const voice = { name: 'FAKE Khmer phone voice', lang: 'km-KH', default: true, localService: true, voiceURI: 'fake-km' };
  window.__spoken = [];
  class Utt { constructor(text) { this.text = text; this.voice = null; this.lang = ''; this.rate = 1; this.volume = 1; this.onend = null; this.onerror = null; } }
  window.SpeechSynthesisUtterance = Utt;
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    speaking: false, pending: false, getVoices: () => [voice], addEventListener() {}, removeEventListener() {},
    speak(u) { window.__spoken.push(u.text.length); setTimeout(() => u.onend?.(), 250); }, cancel() {},
  } });
}

const php = await startPhp();
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
try {
  // ==== 1. Website (phone size): Compare voices with FAKE server answers ======================================
  console.log('\n1. Website, Compare voices (FAKE session/voice/token answers)');
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone'] });
    const log = { voice: [], token: [] };
    await fakeVoiceServer(ctx, log);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await onboard(page, php.url);
    await signIn(page);
    check('Settings → Voice offers "Compare voices"', await visible(page, 'voice-compare'));
    await openCompare(page);
    const rows = await page.$$eval('[data-testid^="cmp-row-"]', (els) => els.map((e) => e.dataset.testid.replace('cmp-row-', '')));
    check('rows: Azure male, Azure female, each Gemini preset the server offers, the phone voice', JSON.stringify(rows) === JSON.stringify(['azure-male', 'azure-female', 'gemini-Kore', 'gemini-Charon', 'gemini-Aoede', 'device']), rows.join(', '));
    check('Azure rows are named with their voices (Piseth / Sreymom)', /ពិសិដ្ឋ/.test(await text(page, 'cmp-row-azure-male')) && /ស្រីមុំ/.test(await text(page, 'cmp-row-azure-female')));
    check('no on-phone AI voice row (none installed); this is said', !(await visible(page, 'cmp-row-local')) && /មិនទាន់មាន/.test(await text(page, 'cmp-local')));
    const cats = [];
    for (const c of ['everyday', 'news', 'movie', 'formal']) {
      await page.click(id(`cmp-cat-${c}`));
      cats.push(await page.$$eval('[data-testid^="cmp-sample-"]', (els) => els.map((e) => e.dataset.testid.replace('cmp-sample-', ''))));
    }
    check('sample sentences grouped by kind: everyday, news, film, formal (2 each)', JSON.stringify(cats) === JSON.stringify([['everyday-1', 'everyday-2'], ['news-1', 'news-2'], ['movie-1', 'movie-2'], ['formal-1', 'formal-2']]));
    await page.click(id('cmp-cat-news')); await page.click(id('cmp-sample-news-2'));
    // a Gemini preset: the result names what REALLY spoke (X-KL-Voice) and that the website played it
    await page.click(id('cmp-play-gemini-Kore'));
    await page.waitForSelector(id('cmp-result-gemini-Kore'), { timeout: 8000 });
    const kore = await text(page, 'cmp-result-gemini-Kore');
    check('Gemini preview names the real provider and voice, played by the website', /Gemini · Kore/.test(kore) && /គេហទំព័រ/.test(kore), kore);
    check('the preview asked voice.php with kind "preview", that preset and the chosen sentence', log.voice.length === 1 && log.voice[0].kind === 'preview' && log.voice[0].voice === 'Kore' && /អាកាសធាតុ/.test(log.voice[0].text) && log.voice[0].confidential === false);
    // a used-up preset: says why and when, nothing else is played instead
    await page.click(id('cmp-play-gemini-Charon'));
    await page.waitForSelector(id('cmp-result-gemini-Charon'), { timeout: 8000 });
    const charon = await text(page, 'cmp-result-gemini-Charon');
    check('a used-up voice says so with the time it comes back', /មិនអាចប្រើបាន/.test(charon) && /អស់ រហូតដល់/.test(charon), charon);
    check('… and no other voice was played in its place', log.voice.length === 2 && log.voice[1].voice === 'Charon');
    // Azure not set up on this (FAKE) server
    await page.click(id('cmp-play-azure-male'));
    await page.waitForSelector(id('cmp-result-azure-male'), { timeout: 15000 });
    const az = await text(page, 'cmp-result-azure-male');
    check('Azure unavailable: "not set up on the server", no substitute voice', /មិនទាន់រៀបចំ/.test(az) && log.voice.length === 2, az);
    check('the Azure preview asked token.php only (no key in the page)', log.token.length >= 1 && log.token[0].purpose === 'tts');
    await page.click(id('cmp-play-device'));
    await page.waitForSelector(id('cmp-result-device'), { timeout: 8000 });
    check('the phone voice row says when the phone has no Khmer voice (headless browser)', /គ្មានសំឡេងខ្មែរ/.test(await text(page, 'cmp-result-device')));
    // choose presets (the user decides which is male / female)
    await page.click(id('cmp-male-Charon'));
    await page.click(id('cmp-female-Aoede'));
    let s = await settingsOf(page);
    check('choosing presets: saved as geminiMale / geminiFemale', s.geminiMale === 'Charon' && s.geminiFemale === 'Aoede', JSON.stringify({ m: s.geminiMale, f: s.geminiFemale }));
    check('the row says which voice it is used for', /សំឡេងប្រុស/.test(await text(page, 'cmp-uses-gemini-Charon')) && /សំឡេងស្រី/.test(await text(page, 'cmp-uses-gemini-Aoede')));
    check('no preset is labelled male or female by the app itself', !(await visible(page, 'cmp-uses-gemini-Kore')));
    await page.click(id('cmp-female-Aoede'));
    s = await settingsOf(page);
    check('tapping the chosen preset again goes back to the server owner\'s choice', s.geminiFemale === '');
    await page.click(id('cmp-female-Kore'));
    // provider order
    check('default order: Azure, Gemini, phone', JSON.stringify(await orderNames(page)) === '["azure","gemini","device"]');
    check('the first cannot go up, the phone (last) cannot go down', await page.locator(id('cmp-up-azure')).isDisabled() && await page.locator(id('cmp-down-device')).isDisabled());
    await page.click(id('cmp-up-gemini'));
    s = await settingsOf(page);
    check('Move up: Gemini first; saved as voiceOrder', JSON.stringify(await orderNames(page)) === '["gemini","azure","device"]' && JSON.stringify(s.voiceOrder) === '["gemini","azure","device"]');
    check('moving the voice just above the phone down would change nothing: not offered', await page.locator(id('cmp-down-azure')).isDisabled());
    await page.click(id('cmp-up-device'));
    check('the phone goes first only when the user moves it there on purpose', JSON.stringify(await orderNames(page)) === '["device","gemini","azure"]');
    await page.click(id('cmp-order-reset'));
    check('back to the usual order', JSON.stringify((await settingsOf(page)).voiceOrder) === '["azure","gemini","device"]');
    await page.click(id('cmp-up-gemini'));
    const small = await smallTargets(page);
    check('touch targets ≥ 56 px', small.length === 0, small.join('; '));
    let pr = await layoutProblems(page);
    check('Khmer: nothing clipped', pr.length === 0, pr.join('; '));
    await page.screenshot({ path: join(shots, 'compare-voices-km.png'), fullPage: true });
    // persists across a reload, other settings kept
    await page.reload({ waitUntil: 'networkidle' });
    s = await settingsOf(page);
    check('after a reload: order and presets kept, other settings untouched', JSON.stringify(s.voiceOrder) === '["gemini","azure","device"]' && s.geminiMale === 'Charon' && s.geminiFemale === 'Kore' && s.onboarded === true && s.ui === 'km');
    // English
    await page.click(id('nav-profile')); await page.click(id('profile-general'));
    await page.click(id('ui-en'));
    await openCompare(page);
    check('English: title, rows and order in English', /Compare voices/.test(await page.locator('body').innerText()) && /Azure — male voice \(Piseth\)/.test(await text(page, 'cmp-row-azure-male')) && /Voice order/.test(await text(page, 'cmp-order')));
    await page.click(id('cmp-play-gemini-Charon'));
    await page.waitForSelector(id('cmp-result-gemini-Charon'), { timeout: 8000 });
    check('English: the unavailable reason in English', /Not available: free allowance used up until/.test(await text(page, 'cmp-result-gemini-Charon')), await text(page, 'cmp-result-gemini-Charon'));
    pr = await layoutProblems(page);
    check('English: nothing clipped', pr.length === 0, pr.join('; '));
    await page.screenshot({ path: join(shots, 'compare-voices-en.png'), fullPage: true });
    await page.click(id('cmp-back'));
    check('Back returns to Settings', await visible(page, 'voice-compare'));
    check('no page errors (website)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ==== 2. Gemini not offered: the row says why =============================================================
  console.log('\n2. Website, Gemini not set up on the server (FAKE session answer)');
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    await ctx.route('**/api/session.php*', (r) => json(r, 200, session({ tts: ['azure', 'device'], geminiVoice: { available: false, reason: 'billing_unconfirmed' } })));
    const page = await ctx.newPage();
    await onboard(page, php.url);
    await signIn(page);
    await openCompare(page);
    check('no Gemini rows, and a line that says Gemini is not set up', (await page.locator('[data-testid^="cmp-row-gemini-"]').count()) === 0 && /មិនទាន់រៀបចំ/.test(await text(page, 'cmp-gemini-why')));
    await ctx.close();
  }

  // ==== 3. Android app 4.2 (SIMULATED bridge 9): previews by the app, settings passed to the app =============
  console.log('\n3. Android app, SIMULATED bridge 9');
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    await ctx.addInitScript(fakeAndroid, 9);
    await fakeVoiceServer(ctx, { voice: [], token: [] });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await onboard(page, php.url);
    await signIn(page);
    await openCompare(page);
    check('no "older app" note in the 4.2 app', !(await visible(page, 'cmp-old-app')));
    await page.click(id('cmp-play-gemini-Aoede'));
    await page.waitForSelector(id('cmp-result-gemini-Aoede'), { timeout: 8000 });
    const a = await page.evaluate(() => window.__a);
    check('previews go through the app (previewVoice {id, provider, voice, text})', a.previews.length === 1 && a.previews[0].provider === 'gemini' && a.previews[0].voice === 'Aoede' && /សួស្តី/.test(a.previews[0].text) && /^[A-Za-z0-9_-]{1,40}$/.test(a.previews[0].id));
    check('the result names what the app says really spoke, played by the app', /Gemini · Aoede/.test(await text(page, 'cmp-result-gemini-Aoede')) && /កម្មវិធី/.test(await text(page, 'cmp-result-gemini-Aoede')));
    await page.click(id('cmp-play-azure-female'));
    await page.waitForSelector(id('cmp-result-azure-female'), { timeout: 8000 });
    check('the app\'s refusal is shown with its reason (allowance used up until …)', /អស់ រហូតដល់/.test(await text(page, 'cmp-result-azure-female')));
    await page.click(id('cmp-play-device'));
    await page.waitForSelector(id('cmp-result-device'), { timeout: 8000 });
    check('the phone voice\'s own name is shown', /FAKE Samsung Khmer/.test(await text(page, 'cmp-result-device')));
    await page.click(id('cmp-male-Charon'));
    await page.click(id('cmp-up-gemini'));
    const opts = (await page.evaluate(() => window.__a.options)).filter((o) => 'voiceOrder' in o);
    const last = opts.at(-1) ?? {};
    check('setMediaOptions({voiceOrder, geminiFemale, geminiMale}) follows each change', opts.length >= 3 && JSON.stringify(last) === JSON.stringify({ voiceOrder: ['gemini', 'azure', 'device'], geminiFemale: '', geminiMale: 'Charon' }), JSON.stringify(last));
    await page.click(id('cmp-play-gemini-Kore'));
    await page.click(id('cmp-back'));
    check('leaving the screen stops the app\'s preview', (await page.evaluate(() => window.__a.stops)) >= 1);
    check('no page errors (bridge 9)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ==== 4. Older Android app (bridge 8): website previews, clearly labelled ================================
  console.log('\n4. Android app 4.1.1 (SIMULATED bridge 8)');
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    await ctx.addInitScript(fakeAndroid, 8);
    const log = { voice: [], token: [] };
    await fakeVoiceServer(ctx, log);
    const page = await ctx.newPage();
    await onboard(page, php.url);
    await signIn(page);
    await openCompare(page);
    check('older app: says the app\'s own voice needs 4.2', await visible(page, 'cmp-old-app') && /4\.2/.test(await text(page, 'cmp-old-app')));
    await page.click(id('cmp-play-gemini-Kore'));
    await page.waitForSelector(id('cmp-result-gemini-Kore'), { timeout: 8000 });
    check('… and the website plays the preview, labelled as the website\'s', /គេហទំព័រ/.test(await text(page, 'cmp-result-gemini-Kore')) && log.voice.length === 1 && (await page.evaluate(() => window.__a.previews.length)) === 0);
    await ctx.close();
  }

  // ==== 5. AI Usage → Smart voice manager (FAKE dashboard) =================================================
  console.log('\n5. AI Usage, voice section (FAKE dashboard.php answer)');
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    await ctx.route('**/api/dashboard.php*', (r) => json(r, 200, DASH));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await onboard(page, php.url);
    await signIn(page);
    await page.click(id('usage-open'));
    await page.waitForSelector(id('usage-vm'), { timeout: 8000 });
    await page.locator(id('usage-vm')).scrollIntoViewIfNeeded();
    check('active voice: none while nothing runs', /គ្មានការបកប្រែ/.test(await text(page, 'vu-active')));
    check('both Azure resources with region and plan', /primary/.test(await text(page, 'vu-res-az-primary')) && /southeastasia/.test(await text(page, 'vu-res-az-primary')) && /eastasia · F0/.test(await text(page, 'vu-res-az-family')));
    check('used / remaining labelled: this server\'s estimate vs the provider\'s own report', /ប៉ាន់ស្មាន/.test(await text(page, 'vu-res-az-primary-used-src')) && /តួលេខពីសេវា/.test(await text(page, 'vu-res-az-family-used-src')));
    check('"may share one allowance" warning when the server suspects it', await visible(page, 'vu-res-az-family-shared') && !(await visible(page, 'vu-res-az-primary-shared')));
    check('separate allowances counted', /2/.test(await text(page, 'vu-allowances')));
    check('Gemini voice: state, today\'s characters (measured), Google\'s limits unknown', /ប្រើបាន/.test(await text(page, 'vu-gemini-state')) && /5\.2 k|5200/.test(await text(page, 'vu-gemini-chars')) && /វាស់ពិត/.test(await text(page, 'vu-gemini-chars-src')) && /មិនដឹង|unknown/i.test(await text(page, 'vu-gemini-limits')));
    check('characters per provider, today and month', /30\.0 k/.test(await text(page, 'vu-chars-azure')) && /9000/.test(await text(page, 'vu-chars-gemini')));
    check('voice switches today / month', /3/.test(await text(page, 'vu-switches')) && /11/.test(await text(page, 'vu-switches')));
    check('local voice packs: none installed, see the voice quality report', /មិនទាន់មាន/.test(await text(page, 'vu-local')));
    check('capacity: chars per hour labelled assumed (not measured yet)', /សន្មត/.test(await text(page, 'vu-cap-perhour-src')));
    check('capacity: what 150 h / 180 h a month need vs the free Azure allowance', /2\.6 M/.test(await text(page, 'vu-cap-150')) && /3\.2 M/.test(await text(page, 'vu-cap-180')) && /2\.6/.test(await text(page, 'vu-cap-times')));
    check('capacity is "a calculation, not a promise"; no 5–6 hours a day promised', /មិនមែនការសន្យា/.test(await text(page, 'vu-cap-note')) && !/5–6|5-6/.test(await text(page, 'usage-vm')));
    await page.screenshot({ path: join(shots, 'usage-voice-km.png'), fullPage: true });
    await page.click(id('usage-close'));
    await page.click(id('ui-en'));
    await page.click(id('usage-open'));
    await page.waitForSelector(id('usage-vm'));
    check('English: voice section in English with the source labels', /Smart voice manager/.test(await text(page, 'usage-vm')) && /assumed/.test(await text(page, 'vu-cap-perhour-src')) && /May share one allowance/.test(await text(page, 'vu-res-az-family-shared')) && /not a promise/.test(await text(page, 'vu-cap-note')));
    const pr = await layoutProblems(page);
    check('English: nothing clipped', pr.length === 0, pr.join('; '));
    await page.screenshot({ path: join(shots, 'usage-voice-en.png'), fullPage: true });
    check('no page errors (usage)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ==== 6. Live session on the website: Gemini speaks, then its allowance ends → the phone voice, one notice ==
  console.log('\n6. Website live session (SIMULATED recognition/translation, FAKE Gemini voice, FAKE phone voice)');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
    await ctx.addInitScript(fakePhoneVoice);
    const log = { voice: [], usage: [] };
    let geminiOk = 2;
    await ctx.route('**/api/session.php*', (r) => json(r, 200, session({ tts: ['gemini', 'device'] })));
    await ctx.route('**/api/voice.php', (r) => {
      const b = JSON.parse(r.request().postData() || '{}'); log.voice.push(b);
      if (geminiOk-- > 0) return audio(r, 'Kore');
      return json(r, 402, { error: 'free_exhausted', resetAt });
    });
    await ctx.route('**/api/usage.php', (r) => { log.usage.push(JSON.parse(r.request().postData() || '{}')); return json(r, 200, { ok: true }); });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await onboard(page, php.url);
    await signIn(page);
    await page.click(id('settings-close')).catch(() => {});
    await page.click(id('nav-home')).catch(() => {});
    await page.click(id('hub-interpreter'));
    await page.click(id('main-button'));
    let note = '';
    for (let i = 0; i < 90 && !/Gemini/.test(note); i++) { await page.waitForTimeout(500); note = await text(page, 'notice'); }
    check('Gemini voice spoke first (voice.php, kind tv, the gender word when no preset is chosen)', log.voice.length >= 2 && log.voice[0].kind === 'tv' && ['female', 'male'].includes(log.voice[0].voice), JSON.stringify(log.voice[0] ?? {}));
    check('the switch is announced once, naming both voices and the reason', /Gemini/.test(note) && /ទូរសព្ទ/.test(note) && /អស់កូតា/.test(note), note);
    await page.waitForTimeout(3000);
    const spoken = await page.evaluate(() => window.__spoken.length);
    check('after the switch the phone voice speaks the following sentences', spoken >= 1, `${spoken} sentences`);
    check('Gemini is not asked again before its reset (no retry loop)', log.voice.length === 3, `${log.voice.length} requests`);
    await page.click(id('main-button'));
    await page.waitForTimeout(1500);
    const vc = log.usage.filter((u) => u.voiceChars);
    const sum = (k) => vc.reduce((n, u) => n + (u.voiceChars[k] ?? 0), 0);
    check('usage.php got voiceChars per provider and the switch count', sum('gemini') > 0 && sum('device') > 0 && log.usage.some((u) => u.voiceSwitches === 1), JSON.stringify({ gemini: sum('gemini'), device: sum('device'), switches: log.usage.map((u) => u.voiceSwitches ?? 0) }));
    check('nothing counted against Azure (Azure did not speak)', log.usage.every((u) => !u.azureTtsChars));
    // Diagnostics shows the voice manager (no text)
    await page.click(id('back')).catch(() => {});
    await page.click(id('nav-profile')); await page.click(id('profile-diagnostics'));
    await page.waitForSelector(id('dg-engine-vmorder'), { timeout: 8000 });
    const vm = await text(page, 'dg-engine-vmorder') + ' ' + await text(page, 'dg-engine-vmstates') + ' ' + await text(page, 'dg-engine-vmactive') + ' ' + await text(page, 'dg-engine-vmswitches');
    check('Diagnostics: order, states, active voice and switches of the voice manager', /gemini → device/.test(vm) && /gemini exhausted/.test(vm) && /device/.test(vm) && /gemini→device \(quota\)/.test(vm), vm);
    check('… with no translated text in it', !/[ក-៿]/.test(vm));
    check('no page errors (live session)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} catch (e) {
  failed++;
  console.log(' FAIL  unexpected error: ' + (e?.stack ?? e));
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(`\nscreenshots (not part of the repository): ${shots}`);
console.log(failed ? `\n${failed} check(s) FAILED, ${passed} passed` : `\nall ${passed} 4.2 checks passed`);
process.exit(failed ? 1 : 0);
