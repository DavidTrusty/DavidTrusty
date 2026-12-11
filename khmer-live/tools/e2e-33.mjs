// Targeted end-to-end checks of Khmer Live 3.3 (Simple/Full mode, guided setup, live controls).
// AUTOMATED + SIMULATED: headless Chromium on the built PWA, no real phone. See docs/TESTING_REPORT.md.
//   node tools/build-pwa.mjs && node tools/e2e-33.mjs
// Simulated engines (no config.php): the translation and the voice are fake. Proves the interface and
// the queue controls, not real recognition, real voices, real latency or real headphones.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots', '3.3');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-33-'));
const id = (t) => `[data-testid="${t}"]`;
const KHMER = /[ក-៿]/;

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

const settings = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('khmerlive.settings.v1') || '{}'));
const withoutUi = (s) => { const { ui: _ui, ...rest } = s; return JSON.stringify(rest, Object.keys(rest).sort()); };

/** text elements whose content is cut off (wider or taller than their box), and brand-row overlaps */
async function layoutProblems(page) {
  return page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('[dir="auto"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !el.textContent.trim()) continue;
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) bad.push(`clipped: "${el.textContent.trim().slice(0, 40)}"`);
    }
    const box = (t) => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect();
    const row = ['app-name', 'ui-switch', 'hub-profile'].map(box).filter(Boolean);
    for (let i = 0; i < row.length; i++) {
      if (row[i].right > innerWidth + 0.5 || row[i].left < -0.5) bad.push(`off-screen: brand row item ${i}`);
      for (let j = i + 1; j < row.length; j++) if (row[i].right > row[j].left + 0.5) bad.push(`overlap: brand row items ${i}/${j}`);
    }
    const mic = box('voice-command'), pill = box('lang-detected'), target = box('lang-target');
    if (innerWidth >= 390 && pill && target && Math.abs(pill.top - target.top) > 2) bad.push('wrapped: language pills on two lines');
    if (mic && pill && !(pill.right <= mic.left || pill.bottom <= mic.top || pill.top >= mic.bottom)) bad.push('overlap: voice command / language pill');
    return bad;
  });
}


const php = await startPhp();
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const fresh = async (device = devices['Pixel 7']) => {
  const ctx = await browser.newContext({ ...device, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  return { ctx, page, errors };
};
// the simulated server still wants the access code once (as on a real install): 000000 with no config.php
async function signIn(page) {
  await page.click(id('nav-profile'));
  await page.click(id('profile-general'));
  await page.fill(id('access-code'), '000000');
  await page.click(id('connect'));
  await page.waitForFunction((sel) => /បានភ្ជាប់|Connected/.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 });
  await page.click(id('settings-close'));
  await page.click(id('nav-home'));
}
const visible = (page, t) => page.locator(id(t)).first().isVisible().catch(() => false);
try {
  // ---- 1. guided setup (3.3.1: no mode step) → the one unified home
  {
    const { ctx, page, errors } = await fresh();
    check('first start shows the guided setup with Khmer selected', !!(await page.waitForSelector(id('onboarding'), { timeout: 8000 }).catch(() => null)) && (await page.getAttribute(id('ob-ui-km'), 'aria-checked')) === 'true');
    check('setup has five steps', (await page.$$(`${id('ob-dots')} > div`)).length === 5);
    await page.click(id('ob-ui-en'));
    check('choosing English in setup switches the setup at once', (await page.textContent(id('ob-title'))) === 'Choose a language');
    await page.click(id('ob-ui-km'));
    await page.click(id('ob-next'));
    check('step 2 is the voice choice with a preview button (no mode step)', !!(await page.$(id('ob-voice-female'))) && !!(await page.$(id('ob-voice-listen'))) && !(await page.$('[data-testid^="ob-mode"]')));
    await page.click(id('ob-voice-male'));
    await page.click(id('ob-next'));
    await page.click(id('ob-mic-test'));
    const micResult = await page.waitForSelector(`${id('ob-mic-ok')},${id('ob-mic-no')}`, { timeout: 8000 }).catch(() => null);
    check('step 3: microphone permission and level test gives a clear answer (fake microphone)', !!micResult);
    await page.click(id('ob-next'));
    check('step 4: headphone check', !!(await page.$(id('ob-hp-listen'))));
    await page.click(id('ob-next'));
    for (const [w, h] of [[360, 780], [390, 844]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(300); const p = await layoutProblems(page); check(`setup (last step) at ${w} px: nothing clipped`, p.length === 0, p.join('; ')); }
    await page.click(id('ob-finish'));
    await page.waitForSelector(id('hub-meeting'), { timeout: 8000 });
    const st = await settings(page);
    check('setup ends on the unified home with the chosen voice saved and no mode setting', st.voice === 'male' && st.onboarded === true && !('uiMode' in st));
    check('home shows the orb, the Start button and all six translation sections', await visible(page, 'orb') && await visible(page, 'main-button')
      && (await Promise.all(['interpreter', 'conversation', 'media', 'meeting', 'camera', 'audio'].map((s) => visible(page, `hub-${s}`)))).every(Boolean));
    check('floating navigation has all four tabs', (await Promise.all(['home', 'activity', 'library', 'profile'].map((s) => visible(page, `nav-${s}`)))).every(Boolean));
    check('no Simple/Full switch on home', !(await page.$(id('simple-to-full'))) && !(await page.$(id('hub-to-simple'))) && !(await page.$(id('simple-home'))));
    check('no page errors in setup', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 2. a 3.3 Simple-mode user is migrated to the unified home; no mode switch anywhere; layout; Start on home
  {
    const { ctx, page, errors } = await fresh();
    await page.click(id('onboarding-start'));
    await page.waitForSelector(id('hub-meeting'));
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('khmerlive.settings.v1') || '{}');
      localStorage.setItem('khmerlive.settings.v1', JSON.stringify({ ...s, uiMode: 'simple', voice: 'male', partnerLang: 'zh', pauseOnUnplug: false, rate: 1.15 }));
    });
    await page.reload({ waitUntil: 'networkidle' });
    check('an old Simple-mode user opens the unified home after the update', !!(await page.waitForSelector(id('hub-meeting'), { timeout: 8000 }).catch(() => null)) && !(await page.$(id('simple-home'))) && await visible(page, 'nav-library'));
    await page.click(id('ui-en')); await page.click(id('ui-km')); // any change saves the migrated settings
    const mig = await settings(page);
    check('…with every other setting kept (voice, partner language, unplug switch, speed) and the old mode choice dropped', mig.voice === 'male' && mig.partnerLang === 'zh' && mig.pauseOnUnplug === false && mig.rate === 1.15 && mig.onboarded === true && !('uiMode' in mig));
    for (const ui of ['km', 'en']) {
      if (ui === 'en') await page.click(id('ui-en'));
      for (const [w, h] of [[360, 780], [390, 844]]) {
        await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
        const p = await layoutProblems(page);
        check(`home ${ui} at ${w} px: nothing clipped or overlapping`, p.length === 0, p.join('; '));
      }
      await page.screenshot({ path: join(shots, `home-${ui}.png`) });
    }
    check('the language switch is at the top right of home', await page.evaluate(() => { const r = document.querySelector('[data-testid="ui-switch"]').getBoundingClientRect(); return r.top < 120 && r.left > innerWidth / 3; }));
    await page.click(id('ui-km'));
    await page.click(id('nav-profile'));
    check('Profile has no Simple/Full switch', !(await page.$(id('profile-mode'))) && !(await page.$(id('mode-simple'))));
    await page.click(id('profile-general'));
    check('Settings has no Simple/Full switch', !(await page.$(id('mode-simple'))) && !(await page.$(id('mode-full'))));
    await page.click(id('settings-close'));
    await page.click(id('nav-home'));
    await signIn(page);
    await page.evaluate(() => { window.__noReload = true; });
    await page.click(id('main-button'));
    await page.waitForFunction(() => document.querySelector('[data-testid="main-button-label"]')?.textContent === 'បញ្ឈប់ការបកប្រែ', null, { timeout: 15000 });
    await page.waitForSelector(id('simulated-banner'), { timeout: 15000 }).catch(() => null);
    check('one tap on the home Start button translates right there (simulated)', await visible(page, 'simulated-banner'));
    await page.click(id('hub-media'));
    check('opening a section keeps the running translation', (await page.textContent(id('main-button-label'))) === 'បញ្ឈប់ការបកប្រែ' && (await page.evaluate(() => window.__noReload)) === true);
    await page.click(id('main-button'));
    check('no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 3. live media controls: delay, skip, voice speed/volume, unplug setting, diagnostics
  {
    const { ctx, page, errors } = await fresh();
    await page.click(id('onboarding-start'));
    await page.waitForSelector(id('hub-meeting'));
    await signIn(page);
    await page.click(id('hub-media'));
    check('media screen has voice speed and volume controls', await visible(page, 'speed-normal') && await visible(page, 'voice-controls') && await visible(page, 'voice-volume-value'));
    await page.click(id('speed-slow'));
    check('voice speed is saved (0.85)', (await settings(page)).rate === 0.85);
    await page.click(id('main-button'));
    await page.waitForSelector(id('delay-chip'), { timeout: 10000 });
    check('a delay indicator is shown while translating', await visible(page, 'delay-label'));
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="skip"]').length > 0, null, { timeout: 10000 });
    await page.click(id('skip'));
    const notice = await page.waitForSelector(id('notice'), { timeout: 3000 }).then((e) => e.textContent()).catch(() => '');
    check('Skip jumps to live and says so (subtitles stay)', /រំលង/.test(notice ?? '') && /[ក-៿]/.test(await page.textContent(id('subtitles'))));
    for (const [w, h] of [[360, 780], [390, 844]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); const p = await layoutProblems(page); check(`live media screen at ${w} px: nothing clipped`, p.length === 0, p.join('; ')); }
    await page.screenshot({ path: join(shots, 'media-live-km.png') });
    await page.click(id('main-button'));
    await page.goBack().catch(() => undefined);
    await page.goto(php.url + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector(id('home'));
    await page.click(id('nav-profile'));
    await page.click(id('profile-general'));
    check('Settings: "pause when headphones are unplugged" is on by default', (await page.getAttribute(`${id('pause-unplug')} input`, 'aria-checked').catch(() => null)) !== 'false' && (await settings(page)).pauseOnUnplug !== false);
    check('Settings: voice preview button', await visible(page, 'voice-preview'));
    await page.click(id('settings-close'));
    await page.click(id('nav-profile'));
    await page.click(id('profile-diagnostics'));
    check('Diagnostics shows live speed measurements and the queue delay', await visible(page, 'dg-live') && await visible(page, 'dg-lag'));
    const report = await page.textContent(id('dg-report'));
    check('the diagnostic report has live timings and contains no access code or key', /Live timings/.test(report) && !/000000|api[_-]?key|token/i.test(report));
    check('no page errors on the live screens', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 4. (3.3.2) permission chain with a SIMULATED Android bridge: blocked → exact message → allowed in
  //         Settings → the page learns it on return and continues by itself. Not a phone: the bridge and the
  //         microphone refusal are faked in the page; the real Android side is covered by the Robolectric tests.
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone'] });
    await ctx.addInitScript(() => {
      const st = (window.__android = { microphone: 'blocked', opened: [], asked: [], lastWeb: '' });
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (c) => {
        if (st.microphone === 'granted') { st.lastWeb = 'granted'; return real(c); }
        st.lastWeb = 'refused_android';
        return Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
      };
      window.KhmerLiveNative = {
        info: () => JSON.stringify({ platform: 'android', versionName: '3.3.2', versionCode: 30302, sdk: 35, bridge: 2 }),
        permissions: () => JSON.stringify({ bridge: 2, microphone: st.microphone, camera: 'not_asked', notifications: 'granted', overlay: false, micSwitchExists: true, micMuted: false,
          captureActive: false, mediaService: false, meetingService: false, webView: 'test-webview 1', device: 'samsung SM-F956B', sdk: 35, multiWindow: false, lastWebRequest: st.lastWeb }),
        openAppSettings: (page) => { st.opened.push(page); },
        requestPermission: (name) => { st.asked.push(name); },
        mediaStatus: () => JSON.stringify({ running: false, paused: false, source: 'playback', lang: '', lastKhmer: '', error: '' }),
        pendingShares: () => '[]', canAuthenticate: () => 'unavailable', updateStatus: () => '', setSession: () => {}, keepScreenOn: () => {},
      };
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(php.url + '/', { waitUntil: 'networkidle' });
    // guided setup: a blocked microphone names the permission, offers Android's settings and does not stop the setup
    await page.click(id('ob-next')); await page.click(id('ob-next'));
    await page.click(id('ob-mic-test'));
    const obText = await page.waitForSelector(id('ob-mic-no'), { timeout: 8000 }).then((e) => e.textContent()).catch(() => '');
    check('setup: a blocked microphone names the exact permission (មីក្រូហ្វូន) and offers Android settings', /មីក្រូហ្វូន/.test(obText) && await visible(page, 'ob-mic-settings'));
    await page.click(id('ob-mic-settings'));
    check('setup: the button opens this app’s Android settings page', (await page.evaluate(() => window.__android.opened.join())) === 'app');
    await page.click(id('ob-next')); await page.click(id('ob-next'));
    await page.click(id('ob-finish'));
    check('setup: a refused microphone does not block the app (home is reached)', !!(await page.waitForSelector(id('hub-meeting'), { timeout: 8000 }).catch(() => null)));
    await page.click(id('hub-text'));
    check('other features stay usable without the microphone (text translation opens)', !!(await page.waitForSelector(id('tool-back'), { timeout: 8000 }).catch(() => null)));
    await page.click(id('tool-back'));
    await signIn(page);
    await page.evaluate(() => { window.__noReload = true; });
    await page.click(id('main-button'));
    const problem = await page.waitForSelector(id('problem'), { timeout: 10000 }).then((e) => e.textContent()).catch(() => '');
    check('Start with the microphone blocked: the message names the permission and where to allow it', /មីក្រូហ្វូន/.test(problem) && /Android/.test(problem) && await visible(page, 'problem-android-settings'), problem);
    // the user allows it in Settings and comes back: Android reports the new state
    await page.evaluate(() => {
      window.__android.microphone = 'granted';
      window.__klNative.emit('permissions', window.KhmerLiveNative.permissions());
    });
    await page.waitForFunction(() => document.querySelector('[data-testid="main-button-label"]')?.textContent === 'បញ្ឈប់ការបកប្រែ', null, { timeout: 15000 }).catch(() => null);
    check('back from Settings: translation starts by itself, without a restart and without another tap',
      (await page.textContent(id('main-button-label'))) === 'បញ្ឈប់ការបកប្រែ' && !(await page.$(id('problem'))) && (await page.evaluate(() => window.__noReload)) === true);
    await page.click(id('main-button'));
    // Android says granted but the page is refused → not called a permission problem, no Settings button
    await page.evaluate(() => {
      const real = window.KhmerLiveNative.permissions;
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
      window.KhmerLiveNative.permissions = real;
    });
    await page.click(id('main-button'));
    const sys = await page.waitForSelector(id('problem'), { timeout: 10000 }).then((e) => e.textContent()).catch(() => '');
    check('Android granted but the microphone cannot be opened: no "go to Settings" loop', /មិនមែនជាបញ្ហាការអនុញ្ញាត/.test(sys) && !(await page.$(id('problem-android-settings'))), sys);
    // diagnostics
    await page.click(id('nav-profile'));
    await page.click(id('profile-diagnostics'));
    await page.waitForSelector(id('dg-perm'));
    check('Diagnostics shows bridge, Android microphone state, capture, service, server and the reason',
      (await page.textContent(id('dg-perm-bridge'))) === 'បានភ្ជាប់' && (await page.textContent(id('dg-perm-mic'))) === 'បានអនុញ្ញាត'
      && await visible(page, 'dg-perm-capture') && await visible(page, 'dg-perm-service') && await visible(page, 'dg-perm-webmic')
      && (await page.textContent(id('dg-perm-backend'))) === 'ភ្ជាប់បាន' && /មិនមែនជាបញ្ហាការអនុញ្ញាត/.test(await page.textContent(id('dg-perm-reason'))));
    await page.evaluate(() => { window.__android.microphone = 'blocked'; });
    await page.click(id('dg-perm-refresh'));
    await page.waitForFunction(() => /បិទ/.test(document.querySelector('[data-testid="dg-perm-mic"]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => null);
    check('Refresh permissions re-reads the real Android state', /បិទ/.test(await page.textContent(id('dg-perm-mic'))) && await visible(page, 'dg-perm-settings'));
    const rep = await page.textContent(id('dg-report'));
    check('the copyable report has the permission section and no access code, token or key',
      /Android permission, microphone: blocked/.test(rep) && /Native bridge: connected \(version 2\)/.test(rep) && /samsung SM-F956B/.test(rep) && /Reason translation cannot start: mic_system/.test(rep) && await visible(page, 'dg-perm-copy')
      && !/000000|api[_-]?key|Bearer/i.test(rep));
    for (const [w, h] of [[344, 882], [884, 1104]]) { // folded cover screen and unfolded inner screen of a Fold
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
      const pr = await layoutProblems(page);
      check(`Diagnostics permission panel at ${w}×${h} (fold sizes): nothing clipped`, pr.length === 0, pr.join('; '));
    }
    check('no page errors in the permission chain', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  // ---- 5. (3.3.3) Live Media inside the Android app = the device's INTERNAL sound through the native capture.
  //         SIMULATED bridge in headless Chromium: proves which path the Start button takes (native capture, source
  //         "playback", the page's microphone never opened). The real capture is Android code, not exercised here.
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone'] });
    await ctx.addInitScript(() => {
      const st = (window.__android = { gum: 0, started: [], sent: [], options: [], boost: 'normal', match: 'female', media: { running: false, paused: false, source: 'playback', lang: '', lastKhmer: '', error: '' } });
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (c) => { st.gum++; return real(c); };
      const push = () => window.__klNative.emit('media', JSON.stringify(st.media));
      window.KhmerLiveNative = {
        info: () => JSON.stringify({ platform: 'android', versionName: '3.7.0', versionCode: 30700, sdk: 34, bridge: 6 }),
        // bridge 5 (3.5.2): a SIMULATED Xiaomi with battery optimisation on and a refused consent dialog
        deviceStatus: () => JSON.stringify({ bridge: 6, originOk: true, manufacturer: 'Xiaomi', brand: 'Redmi', model: '23073RPBFG', family: 'xiaomi', release: '14', sdk: 34, versionName: '3.7.0', versionCode: 30700,
          webView: 'com.google.android.webview 131.0', captureSupported: true, consent: st.consent ?? 'denied', captureActive: false, serviceRunning: st.media.running, batteryExempt: false, backgroundRestricted: false,
          notificationsOn: true, overlay: false, risks: ['battery_optimised'] }),
        permissions: () => JSON.stringify({ bridge: 2, microphone: 'granted', camera: 'not_asked', notifications: 'granted', overlay: false, micSwitchExists: true, micMuted: false,
          captureActive: false, mediaService: false, meetingService: false, webView: 'test-webview 1', device: 'samsung SM-X710', sdk: 35, multiWindow: false, lastWebRequest: '' }),
        openAppSettings: (page) => { st.sent.push('settings:' + page); }, requestPermission: () => {},
        startMedia: (json) => { st.started.push(JSON.parse(json)); },
        stopMedia: () => { st.sent.push('stop'); st.media = { ...st.media, running: false, paused: false }; push(); },
        pauseMedia: () => { st.sent.push('pause'); st.media = { ...st.media, paused: true }; push(); },
        resumeMedia: () => { st.sent.push('resume'); st.media = { ...st.media, paused: false }; push(); },
        skipMedia: () => { st.sent.push('skip'); }, replayMedia: () => { st.sent.push('replay'); },
        mediaStatus: () => JSON.stringify(st.media),
        // bridge 3 (3.4): what the Android service measured. Fixed numbers here: this proves the display, not the speed.
        mediaDiagnostics: () => JSON.stringify({ bridge: 3, running: st.media.running, startedAt: 1, sttProvider: 'groq-whisper-turbo', translateProvider: 'gemini-flash-lite',
          voiceEngine: 'device', voiceName: 'com.google.android.tts / km-kh-x-khm-local', deviceTts: 'com.google.android.tts / km-kh-x-khm-local', deviceDirect: false,
          serverVoices: 'device', fallback: 'natural voice (Azure) not offered by the server', lastVoiceError: '', frameMs: 100, captureBufferMs: 1000, pace: 'balanced', pauseMs: 300,
          sentences: 9, samples: 9, segmentMs: 3400, sttMs: 620, sttProviderMs: 310, orderWaitMs: 4, translateMs: 900, translateFirstMs: 640, translateProviderMs: 700,
          voiceFirstAudioMs: 180, queueMs: 40, totalMs: 1750, totalWorstMs: 3100, lastTotalMs: 1600,
          volumePercent: 100, boost: st.boost, boostDb: { normal: 0, enhanced: 3, strong: 6, maximum: 9 }[st.boost], normDb: 4.2, limiterDb: 1.5, channel: 'media', route: 'speaker', mediaVolume: '15/15',
          // bridge 6 (3.6): voice matching as the Android service reports it. SIMULATED values: this proves the display only.
          voiceMatch: st.match, dubActive: st.match === 'auto' ? 'no — the voice in use (device) has only one Khmer voice: fixed voice. Smart Dubbing needs the natural Khmer voices (Azure)' : 'no — a fixed voice is chosen',
          dubVoice: 'female-sounding Khmer voice · the phone\'s own voice (one voice)', dubSpeaker: st.match === 'auto' ? 2 : null, dubHeld: false, dubF0: st.match === 'auto' ? 212 : 0, dubSpeakers: st.match === 'auto' ? 2 : null,
          dubConfidence: st.match === 'auto' ? 0.8 : null, dubReason: '', dubSwitches: st.match === 'auto' ? 1 : 0, dubEvents: '', dubAnalysisMs: st.match === 'auto' ? 3.1 : null, dubSamples: st.match === 'auto' ? 4 : 0 }),
        setMediaOptions: (json) => { const o = JSON.parse(json); st.options.push(o); if (o.voiceBoost) st.boost = o.voiceBoost; if (o.voiceMatch) st.match = o.voiceMatch; },
        openMediaSettings: () => { st.sent.push('settings'); },
        pendingShares: () => '[]', canAuthenticate: () => 'unavailable', updateStatus: () => '', setSession: () => {}, keepScreenOn: () => {},
      };
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(php.url + '/', { waitUntil: 'networkidle' });
    for (let i = 0; i < 4; i++) await page.click(id('ob-next'));
    await page.click(id('ob-finish'));
    await page.waitForSelector(id('hub-media'), { timeout: 10000 });
    await signIn(page);
    await page.click(id('hub-media'));
    await page.waitForSelector(id('native-media-screen'), { timeout: 8000 });
    check('Android app: Live media opens the internal-audio screen, with no microphone/file source choice',
      await visible(page, 'capture-source') && !(await page.$(id('native-media'))) && !(await page.$(id('source'))) && /មិនប្រើមីក្រូហ្វូន/.test(await page.textContent(id('capture-source'))));
    const before = await page.evaluate(() => window.__android.gum);
    await page.click(id('main-button'));
    await page.waitForTimeout(600);
    const a1 = await page.evaluate(() => ({ started: window.__android.started, gum: window.__android.gum }));
    check('the ONE Start button starts the native capture with source "playback"', a1.started.length === 1 && a1.started[0].source === 'playback', JSON.stringify(a1.started));
    check('Start does not open the page’s microphone and does not start the web (microphone) engine', a1.gum === before && !(await page.$(id('simulated-banner'))) && !(await page.$(id('problem'))));
    // the Android service reports: capturing, a detected language, a Khmer subtitle
    await page.evaluate(() => { const s = window.__android; s.media = { ...s.media, running: true, lang: 'en', lastKhmer: 'សួស្តី ពិភពលោក' }; window.__klNative.emit('media', JSON.stringify(s.media)); });
    await page.waitForSelector(id('home-subtitle'), { timeout: 5000 }).catch(() => null);
    check('status from the Android service: listening to internal sound, Khmer subtitle, Stop button',
      (await page.textContent(id('state-label'))) === 'កំពុងស្តាប់សំឡេងក្នុងឧបករណ៍' && (await page.textContent(id('home-subtitle'))) === 'សួស្តី ពិភពលោក' && (await page.textContent(id('main-button'))).includes('បញ្ឈប់'));
    check('3.4: the screen says which voice really speaks, and warns when it is the phone voice', /សំឡេងរបស់ទូរសព្ទ/.test(await page.textContent(id('nm-voice')).catch(() => '')));
    await page.click(id('nm-pause')); await page.waitForTimeout(200);
    const pausedLabel = await page.textContent(id('state-label'));
    await page.click(id('nm-pause')); await page.click(id('nm-skip')); await page.click(id('nm-replay'));
    check('Pause / Resume / Skip / Replay drive the Android service', pausedLabel !== 'កំពុងស្តាប់សំឡេងក្នុងឧបករណ៍' && (await page.evaluate(() => window.__android.sent.join())) === 'pause,resume,skip,replay');
    // 3.6.1: a free service's per-minute limit / no network: the screen says so (never "listening"), then goes back by itself
    await page.evaluate(() => { const s = window.__android; s.media = { ...s.media, state: 'waiting', until: Date.now() + 30000 }; window.__klNative.emit('media', JSON.stringify(s.media)); });
    await page.waitForSelector(id('nm-state'), { timeout: 5000 }).catch(() => null);
    const waitText = await page.textContent(id('nm-state')).catch(() => '');
    const waitLabel = await page.textContent(id('state-label'));
    await page.evaluate(() => { const s = window.__android; s.media = { ...s.media, state: 'offline' }; window.__klNative.emit('media', JSON.stringify(s.media)); });
    await page.waitForTimeout(150);
    const offText = await page.textContent(id('nm-state')).catch(() => '');
    await page.evaluate(() => { const s = window.__android; s.media = { ...s.media, state: 'listening', until: 0 }; window.__klNative.emit('media', JSON.stringify(s.media)); });
    await page.waitForTimeout(150);
    check('3.6.1: waiting for a free limit / no internet is shown as such, then clears when translation resumes',
      /ដែនកំណត់ក្នុងមួយនាទី/.test(waitText) && waitLabel === 'កំពុងរង់ចាំបន្តិច' && /គ្មានអ៊ីនធឺណិត/.test(offText)
      && (await page.$(id('nm-state'))) === null && (await page.textContent(id('state-label'))) === 'កំពុងស្តាប់សំឡេងក្នុងឧបករណ៍', `${waitText} | ${waitLabel} | ${offText}`);
    // an app that blocks capture: the service's own explanation is shown; nothing falls back to the microphone
    await page.evaluate(() => { const s = window.__android; s.media = { ...s.media, error: 'កម្មវិធីនោះមិនអនុញ្ញាតឱ្យចាប់យកសំឡេង' }; window.__klNative.emit('media', JSON.stringify(s.media)); });
    await page.waitForSelector(id('nm-error'), { timeout: 5000 }).catch(() => null);
    const a2 = await page.evaluate(() => ({ started: window.__android.started.length, gum: window.__android.gum }));
    check('a blocked source is explained and there is no silent fallback to the microphone', await visible(page, 'nm-error') && a2.gum === before && a2.started === 1);
    await page.click(id('main-button')); await page.waitForTimeout(200);
    check('Stop stops the Android service', (await page.evaluate(() => window.__android.sent.at(-1))) === 'stop' && (await page.textContent(id('main-button'))).includes('ចាប់ផ្តើម'));
    // 3.4: Khmer voice boost goes to the Android service at once; the voice settings open without starting anything
    await page.click(id('nm-boost-strong'));
    await page.click(id('nm-voice-settings'));
    const a3 = await page.evaluate(() => ({ options: window.__android.options, sent: window.__android.sent.at(-1), started: window.__android.started.length }));
    check('3.4: voice boost +6 dB is sent to the Android service; voice settings open without starting a capture',
      a3.options.filter((o) => !('register' in o)).length === 1 && a3.options.filter((o) => !('register' in o))[0].voiceBoost === 'strong' && a3.sent === 'settings' && a3.started === 1, JSON.stringify(a3));
    // 3.7: at start the page hands the Android service the translation style (Natural) and the dictionary, nothing else
    check('3.7: the style (Natural) and the personal dictionary are passed to the Android Live Media service at start',
      a3.options[0]?.register === 'everyday' && a3.options[0]?.glossary === '' && Object.keys(a3.options[0]).length === 2, JSON.stringify(a3.options[0]));
    // 3.6: voice matching on the native Live media screen goes to the Android service (bridge 6) and is one saved choice
    check('3.6: the native Live media screen has the four voice matching choices', await visible(page, 'nm-match-auto') && await visible(page, 'nm-match-original') && await visible(page, 'nm-match-male') && await visible(page, 'nm-match-female'));
    await page.locator(id('nm-match-auto')).scrollIntoViewIfNeeded();
    await page.click(id('nm-match-auto'));
    check('3.6: Automatic is sent to the Android service and saved', (await page.evaluate(() => window.__android.options.some((o) => o.voiceMatch === 'auto'))) && (await settings(page)).voiceMatch === 'auto');
    await page.screenshot({ path: join(shots, '..', '3.6', 'native-voice-match-km.png') }).catch(() => undefined);
    // 3.5.1: the boost is ONE app-wide saved setting; a choice made on the Android voice-settings screen is taken over
    check('3.5.1: the boost chosen on the Live media screen is the saved app-wide setting', (await settings(page)).voiceBoost === 'strong');
    await page.evaluate(() => { window.__android.boost = 'maximum'; window.__klNative.emit('resume', {}); });
    await page.waitForTimeout(300);
    check('3.5.1: a boost chosen on the Android settings screen is adopted by the app (one setting, not two)',
      (await settings(page)).voiceBoost === 'maximum' && (await page.getAttribute(id('nm-boost-maximum'), 'aria-checked').catch(() => null)) !== 'false');
    for (const [w, h] of [[800, 1280], [1280, 800], [640, 800]]) { // tablet portrait, landscape, split screen
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
      const pr = await layoutProblems(page);
      check(`Live media screen at ${w}×${h} (tablet / split screen): nothing clipped`, pr.length === 0, pr.join('; '));
    }
    // the microphone mode stays separate: the home Start (live interpreter) still uses the microphone engine
    await page.click(id('back'));
    await page.waitForSelector(id('hub-media'), { timeout: 8000 });
    await page.click(id('main-button'));
    await page.waitForFunction(() => window.__android.gum > 0, null, { timeout: 10000 }).catch(() => null);
    check('the separate microphone mode (Live interpreter on home) still works and does not start the capture', (await page.evaluate(() => window.__android.gum)) > before && (await page.evaluate(() => window.__android.started.length)) === 1);
    await page.click(id('main-button')).catch(() => {});
    // 3.4 Diagnostics: providers, voice, every stage of the delay, volume, boost, route — and the copyable report
    await page.click(id('nav-profile'));
    await page.click(id('profile-diagnostics'));
    await page.waitForSelector(id('dg-live'));
    const g = async (k) => (await page.textContent(id(`dg-live-${k}`)).catch(() => '')) ?? '';
    check('3.4 Diagnostics: real recognition, translation and voice provider, and the fallback reason',
      (await g('stt')) === 'groq-whisper-turbo' && (await g('translate')) === 'gemini-flash-lite' && /km-kh-x-khm-local/.test(await g('voice')) && /Azure/.test(await g('fallback')));
    check('3.4 Diagnostics: capture buffer, recognition, translation, first audio, queue and total delay',
      /100 ms/.test(await g('capture')) && /620 ms \(310 \+ 310\)/.test(await g('sttms')) && /900 ms/.test(await g('trms')) && (await g('voicems')) === '180 ms' && (await g('queue')) === '40 ms' && /1750 ms/.test(await g('total')));
    check('3.4 Diagnostics: voice volume, applied boost and output route', /100 %/.test(await g('volume')) && /\+9 dB/.test(await g('boost')) && /media/.test(await g('route')));
    // 3.5.2 Diagnostics: the device, the app and why native Live media is or is not available (SIMULATED Xiaomi)
    const d = async (k) => (await page.textContent(id(`dg-device-${k}`)).catch(() => '')) ?? '';
    check('3.5.2 Diagnostics: running as the Android app, maker and model, Android version, APK and website version, bridge',
      (await d('run')) === 'Android app (APK)' && (await d('device')) === 'Xiaomi 23073RPBFG (Redmi)' && (await d('android')) === 'Android 14 (API 34)' && (await d('apk')) === '3.7.0 (30700)' && (await d('web')) === '3.7.0' && (await d('bridge')) === 'available, version 6');
    check('3.5.2 Diagnostics: capture supported on a Xiaomi, consent refused, service, battery risk with the Xiaomi instructions',
      /supported \(Android 14, any maker\)/.test(await d('capture')) && /NOT allowed/.test(await d('consent')) && /not running|running/.test(await d('service')) && /battery optimisation ON/.test(await d('battery')) && (await d('reason')) === 'available'
      && /Autostart|Xiaomi/.test((await page.textContent(id('dg-device-advice'))) ?? ''));
    await page.click(id('dg-device-open-battery'));
    check('3.5.2: the battery button opens Android\'s battery settings page', (await page.evaluate(() => window.__android.sent.includes('settings:battery'))));
    const rep34 = await page.textContent(id('dg-report'));
    check('3.5.2 report: "Device and app" section', /Device and app\nRunning as: Android app \(APK\)/.test(rep34) && /Manufacturer and model: Xiaomi 23073RPBFG/.test(rep34) && /Native Live Media: available/.test(rep34));
    check('3.4 report: live media section present, no access code, token or key',
      /Live media \(measured by the Android app\)/.test(rep34) && /Voice provider: phone text-to-speech/.test(rep34) && /median 1750 ms/.test(rep34) && !/000000|api[_-]?key|Bearer/i.test(rep34));
    for (const [w, h] of [[344, 882], [800, 1280]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
      const pr = await layoutProblems(page);
      check(`3.4 Diagnostics live-media section at ${w}×${h}: nothing clipped`, pr.length === 0, pr.join('; '));
    }
    check('no page errors in Live media', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall 3.3.x checks passed');
process.exit(failed ? 1 : 0);
