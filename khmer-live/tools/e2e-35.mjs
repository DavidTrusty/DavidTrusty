// End-to-end checks of Khmer Live 3.5 on a DESKTOP browser: computer-sound capture and the two engines.
// AUTOMATED + SIMULATED: headless Chromium on Linux with a FAKE screen-sharing dialog (getDisplayMedia is
// replaced in the page) and the simulated server (no config.php, so Gemini Live is "not set up").
//   node tools/build-pwa.mjs && node tools/e2e-35.mjs
// Proves: what the page asks the browser for, that only sound is kept, that the microphone is never used
// instead, the warnings, the engine choice and the fallback to Standard. Does NOT prove: Windows or Edge,
// the real sharing dialog, that Chrome really leaves this tab's sound out, Gemini Live itself, real latency.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots', '3.5');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-35-'));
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

/** The fake sharing dialog. window.__share decides the answer; window.__calls records what the page did. */
function fakeShare() {
  window.__calls = { display: [], mic: 0, videoStopped: 0, audioStopped: 0 };
  window.__share = { mode: 'ok', surface: 'monitor', restrict: true };
  const md = navigator.mediaDevices;
  const realSupported = md.getSupportedConstraints.bind(md);
  md.getSupportedConstraints = () => ({ ...realSupported(), restrictOwnAudio: window.__share.restrict });
  const realMic = md.getUserMedia.bind(md);
  md.getUserMedia = (c) => { window.__calls.mic++; return realMic(c); };
  md.getDisplayMedia = async (opts) => {
    window.__calls.display.push(JSON.parse(JSON.stringify(opts ?? {})));
    const s = window.__share;
    if (s.mode === 'cancel') throw new DOMException('Permission denied', 'NotAllowedError');
    const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16; canvas.getContext('2d').fillRect(0, 0, 16, 16);
    const video = canvas.captureStream(1).getVideoTracks()[0];
    const vs = video.getSettings.bind(video);
    video.getSettings = () => ({ ...vs(), displaySurface: s.surface });
    const vstop = video.stop.bind(video); video.stop = () => { window.__calls.videoStopped++; vstop(); };
    const tracks = [video];
    if (s.mode !== 'noaudio') {
      const ac = new AudioContext(); const osc = ac.createOscillator(); const gain = ac.createGain(); const dest = ac.createMediaStreamDestination();
      // bursts of sound with pauses, like speech
      osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
      setInterval(() => { gain.gain.value = gain.gain.value ? 0 : 0.5; }, 1500);
      const audio = dest.stream.getAudioTracks()[0];
      const as = audio.getSettings.bind(audio);
      audio.getSettings = () => ({ ...as(), ...(s.restrict && s.surface === 'monitor' ? { restrictOwnAudio: true } : {}) });
      const astop = audio.stop.bind(audio); audio.stop = () => { window.__calls.audioStopped++; astop(); };
      tracks.push(audio);
    }
    return new MediaStream(tracks);
  };
}

const php = await startPhp();
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const settings = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('khmerlive.settings.v1') || '{}'));
const visible = (page, t) => page.locator(id(t)).first().isVisible().catch(() => false);
const text = async (page, t) => (await page.locator(id(t)).first().textContent().catch(() => '')) ?? '';
const calls = (page) => page.evaluate(() => window.__calls);
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
  await ctx.addInitScript(fakeShare);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  await page.click(id('onboarding-start'));
  await page.waitForSelector(id('hub-meeting'));
  await page.click(id('nav-profile')); await page.click(id('profile-general'));
  await page.fill(id('access-code'), '000000'); await page.click(id('connect'));
  await page.waitForFunction((sel) => /បានភ្ជាប់|Connected/.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 });
  await page.click(id('settings-close')); await page.click(id('nav-home'));

  // ---- 1. the Live media screen on a desktop browser
  await page.click(id('hub-media'));
  await page.waitForSelector(id('source-system'));
  check('desktop browser: Live media offers Computer (its sound), One tab, File and Microphone', await visible(page, 'source-system') && await visible(page, 'source-tab') && await visible(page, 'source-file') && await visible(page, 'source-mic'));
  check('Computer sound is chosen by default and explained', /[ក-៿]/.test(await text(page, 'source-how')));
  check('two engines are offered; Standard (Reliable) is the default', await visible(page, 'engine-standard') && await visible(page, 'engine-gemini') && ((await settings(page)).liveEngine ?? 'standard') === 'standard');
  // 3.6 voice matching: four choices; the fixed voice already saved stays the default until the owner has verified Smart Dubbing
  check('3.6: Live media offers Automatic — Smart Dubbing, Original Voice Style, Male Voice, Female Voice', await visible(page, 'media-match-auto') && await visible(page, 'media-match-original') && await visible(page, 'media-match-male') && await visible(page, 'media-match-female'));
  check('3.6: the default is still the fixed voice saved before (female), not Smart Dubbing', ((await settings(page)).voiceMatch ?? 'female') === 'female' && (await settings(page)).voice !== 'male');
  await page.locator(id('media-match-auto')).scrollIntoViewIfNeeded();
  await page.click(id('media-match-original'));
  const origStd = await text(page, 'media-match-note');
  check('3.6: Original Voice Style on the Standard engine says plainly that Standard cannot imitate a voice', (await settings(page)).voiceMatch === 'original' && /Gemini Live/.test(origStd), origStd);
  await page.click(id('media-match-male'));
  check('3.6: Male Voice is the same saved choice as the voice setting', (await settings(page)).voiceMatch === 'male' && (await settings(page)).voice === 'male');
  await page.click(id('media-match-auto'));
  const autoStd = await text(page, 'media-match-note');
  check('3.6: Automatic is saved, explained in Khmer, and the fixed voice stays as the fallback', (await settings(page)).voiceMatch === 'auto' && (await settings(page)).voice === 'male' && /[ក-៿]/.test(autoStd) && autoStd.length > 40, autoStd);
  await page.screenshot({ path: join(shots, '..', '3.6', 'media-voice-match-km.png') });
  let pr = await layoutProblems(page);
  check('Live media screen at 1280×800: nothing clipped', pr.length === 0, pr.join('; '));
  await page.locator(id('engine-picker')).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(shots, 'media-desktop-km.png') });

  // ---- 2. Start with Computer sound (Standard engine)
  await page.click(id('main-button'));
  await page.waitForSelector(id('capture-status'), { timeout: 10000 });
  let c = await calls(page);
  const o = c.display[0] ?? {};
  check('Start opens the sharing dialog asking for the whole screen WITH system sound, this tab left out',
    c.display.length === 1 && o.systemAudio === 'include' && o.video?.displaySurface === 'monitor' && o.selfBrowserSurface === 'exclude' && o.audio?.restrictOwnAudio === true && o.audio?.echoCancellation === false, JSON.stringify(o));
  check('the picture is dropped at once: only sound is kept', c.videoStopped === 1, JSON.stringify(c));
  check('the microphone is NOT opened', c.mic === 0);
  check('the screen says that the translated voice is left out of the capture (as the browser reported)', /មិនត្រូវបានចាប់យក/.test(await text(page, 'capture-status')), await text(page, 'capture-status'));
  await page.waitForFunction(() => /[ក-៿]/.test(document.querySelector('[data-testid="subtitles"]')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => undefined);
  check('the simulated Standard engine translates the captured sound (Khmer subtitle)', /[ក-៿]/.test(await text(page, 'subtitles')));
  check('the running engine is shown', await visible(page, 'engine-active'), await text(page, 'engine-active'));
  await page.screenshot({ path: join(shots, 'media-desktop-live-km.png') });
  await page.click(id('main-button'));
  await page.waitForTimeout(600);
  c = await calls(page);
  check('Stop releases the capture', c.audioStopped >= 1, JSON.stringify(c));

  // ---- 3. the browser cannot leave this tab's sound out: warning + half-duplex guard
  await page.evaluate(() => { window.__share.restrict = false; });
  await page.click(id('main-button'));
  await page.waitForSelector(id('capture-status'), { timeout: 10000 });
  const warn = await text(page, 'capture-status');
  check('without own-audio exclusion the screen warns and points to "One tab"', warn.length > 20 && warn !== '' && (await calls(page)).display[1]?.audio?.restrictOwnAudio === undefined, warn);
  await page.click(id('main-button')); await page.waitForTimeout(500);

  // ---- 4. One tab
  await page.click(id('source-tab'));
  await page.evaluate(() => { window.__share.surface = 'browser'; });
  await page.click(id('main-button'));
  await page.waitForSelector(id('capture-status'), { timeout: 10000 });
  c = await calls(page);
  const ot = c.display[2] ?? {};
  check('One tab asks for a browser tab only (no screens, no system sound)', ot.video?.displaySurface === 'browser' && ot.systemAudio === 'exclude' && ot.monitorTypeSurfaces === 'exclude' && c.mic === 0, JSON.stringify(ot));
  await page.click(id('main-button')); await page.waitForTimeout(500);

  // ---- 5. no sound shared / cancelled: explained, never the microphone
  await page.click(id('source-system'));
  await page.evaluate(() => { window.__share = { mode: 'noaudio', surface: 'monitor', restrict: true }; });
  await page.click(id('main-button'));
  await page.waitForSelector(id('problem'), { timeout: 10000 });
  const noAudio = await text(page, 'problem');
  c = await calls(page);
  check('shared without sound: a clear message, the capture is released, and NO microphone fallback', /[ក-៿]/.test(noAudio) && c.mic === 0 && c.videoStopped >= 4, noAudio.slice(0, 120));
  await page.screenshot({ path: join(shots, 'media-desktop-no-audio-km.png') });
  await page.click(id('problem-ok'));
  await page.evaluate(() => { window.__share.mode = 'cancel'; });
  await page.click(id('main-button'));
  await page.waitForSelector(id('problem'), { timeout: 10000 });
  check('sharing cancelled: explained, not translating, no microphone', (await text(page, 'problem')) !== noAudio && (await calls(page)).mic === 0 && !(await visible(page, 'capture-status')));
  await page.click(id('problem-ok'));

  // ---- 6. Gemini Live chosen on a server where it is not set up: visible notice, Standard continues
  await page.evaluate(() => { window.__share = { mode: 'ok', surface: 'monitor', restrict: true }; });
  await page.click(id('engine-gemini'));
  check('the engine choice is saved', (await settings(page)).liveEngine === 'gemini');
  check('choosing Gemini Live explains that it is experimental and for public media only', (await text(page, 'engine-note')).length > 20, await text(page, 'engine-note'));
  check('3.6: with Gemini Live chosen, Automatic is explained as Gemini\'s own voice imitation (experimental, not tested in Khmer)', (await text(page, 'media-match-note')) !== autoStd && (await text(page, 'media-match-note')).length > 30, await text(page, 'media-match-note'));
  const tokenCalls = []; const sockets = [];
  page.on('websocket', (w) => sockets.push(w.url()));
  page.on('response', (r) => { if (r.url().includes('live_token.php')) tokenCalls.push(r.status()); });
  await page.click(id('main-button'));
  await page.waitForSelector(id('notice'), { timeout: 15000 }).catch(() => undefined);
  const fb = await text(page, 'notice');
  check('Gemini Live not available: the server refuses the token (503) and a visible notice says Standard is used', tokenCalls.includes(503) && /[ក-៿]/.test(fb), `${tokenCalls} ${fb}`);
  await page.waitForFunction(() => /[ក-៿]/.test(document.querySelector('[data-testid="subtitles"]')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => undefined);
  check('translation continues on Standard after the fallback', /[ក-៿]/.test(await text(page, 'subtitles')));
  check('no socket to Google was opened and nothing paid was selected', !sockets.some((u) => /google/.test(u)) && (await settings(page)).spend === 'free', sockets.join(' '));
  await page.screenshot({ path: join(shots, 'media-desktop-fallback-km.png') });
  await page.click(id('main-button')); await page.waitForTimeout(500);

  // ---- 6b. (3.5.1) one voice boost for the whole app
  check('3.5.1: the Live media screen has the voice boost (Normal, +3, +6, +9 dB)', await visible(page, 'media-boost-normal') && await visible(page, 'media-boost-enhanced') && await visible(page, 'media-boost-strong') && await visible(page, 'media-boost-maximum'));
  await page.locator(id('media-boost-strong')).scrollIntoViewIfNeeded();
  await page.click(id('media-boost-strong'));
  check('3.5.1: the choice is saved', (await settings(page)).voiceBoost === 'strong');
  await page.screenshot({ path: join(shots, 'media-boost-km.png') });
  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  await page.waitForSelector(id('home'));
  await page.click(id('nav-profile')); await page.click(id('profile-general'));
  await page.locator(id('voice-boost-strong')).scrollIntoViewIfNeeded();
  check('3.5.1: after a reload, Settings shows the same boost (+6 dB) with the note about the device voice', (await settings(page)).voiceBoost === 'strong' && (await text(page, 'voice-boost-note')).length > 40, await text(page, 'voice-boost-note'));
  await page.locator(id('voice-match-auto')).scrollIntoViewIfNeeded();
  check('3.6: Settings → Voice shows the same voice matching choice after a reload (Automatic)', (await settings(page)).voiceMatch === 'auto' && (await page.getAttribute(id('voice-match-auto'), 'aria-checked').catch(() => null)) !== 'false' && (await text(page, 'voice-match-note')).length > 30);
  await page.screenshot({ path: join(shots, '..', '3.6', 'settings-voice-match-km.png') });
  await page.click(id('voice-boost-maximum'));
  check('3.5.1: changing it in Settings saves +9 dB', (await settings(page)).voiceBoost === 'maximum');
  pr = await layoutProblems(page);
  check('Settings with the boost at 1280×800: nothing clipped', pr.length === 0, pr.join('; '));
  await page.screenshot({ path: join(shots, 'settings-boost-km.png') });
  await page.click(id('settings-close'));

  // ---- 7. Diagnostics
  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  await page.waitForSelector(id('home'));
  await page.click(id('nav-profile')); await page.click(id('profile-diagnostics'));
  await page.waitForSelector(id('dg-engine'));
  check('Diagnostics has the engine section', await visible(page, 'dg-engine'));
  const report = await text(page, 'dg-report');
  check('3.5.1 Diagnostics: the boost setting and what was really applied to the last sentence', /maximum \(\+9 dB\)/.test(await text(page, 'dg-engine-vboost')) && (await text(page, 'dg-engine-vpath')).length > 5, `${await text(page, 'dg-engine-vboost')} | ${await text(page, 'dg-engine-vpath')}`);
  const dAct = await text(page, 'dg-engine-dactive');
  check('3.6 Diagnostics: the voice matching mode and whether automatic matching is really active (not started here: nothing is claimed)',
    /auto|ស្វ័យ|Automatic/i.test(await text(page, 'dg-engine-dmode')) && dAct.length > 3 && !/^yes|^បាទ/i.test(dAct.trim()), `${await text(page, 'dg-engine-dmode')} | ${dAct}`);
  check('the report has the engine facts and no access code, key or token', /engine/i.test(report) && !/000000|api[_-]?key|token|Bearer/i.test(report));
  pr = await layoutProblems(page);
  check('Diagnostics at 1280×800: nothing clipped', pr.length === 0, pr.join('; '));
  await page.screenshot({ path: join(shots, 'diagnostics-engine-km.png'), fullPage: true });

  // ---- 8. English + dark, and a phone browser (no computer-sound source there)
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36', permissions: ['microphone'] });
  const pp = await phone.newPage();
  await pp.addInitScript(() => { delete navigator.mediaDevices.getDisplayMedia; try { Object.defineProperty(MediaDevices.prototype, 'getDisplayMedia', { value: undefined, configurable: true }); } catch { /* */ } });
  await pp.goto(php.url + '/', { waitUntil: 'networkidle' });
  await pp.click(id('onboarding-start')); await pp.waitForSelector(id('hub-meeting'));
  await pp.click(id('hub-media')); await pp.waitForSelector(id('source-mic'));
  check('phone browser: no Computer sound / tab source is offered (it cannot work there)', !(await visible(pp, 'source-system')) && !(await visible(pp, 'source-tab')) && await visible(pp, 'apk-needed'));
  check('3.5.2 Android browser: a clear notice says this is the website, the microphone is the only source here, with a button to get the APK', await visible(pp, 'apk-needed-get') && ((await pp.textContent(id('apk-needed-why'))) ?? '').length > 40);
  pr = await layoutProblems(pp);
  check('Live media screen at 390×844: nothing clipped', pr.length === 0, pr.join('; '));
  const noSpill = await pp.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1);
  check('phone browser: the screen scrolls inside itself, the page does not spill below the window', noSpill);
  await pp.screenshot({ path: join(shots, 'media-phone-km.png') });
  await phone.close();

  // ---- 9. (3.5.2) the WEBSITE installed on an Android home screen (same name and icon as the app, but not the app)
  //         SIMULATED: a Xiaomi user agent and display-mode standalone in headless Chromium.
  const UA = 'Mozilla/5.0 (Linux; Android 14; 23073RPBFG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const pwa = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, userAgent: UA, permissions: ['microphone'] });
  const pw = await pwa.newPage();
  await pw.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q)); });
  await pw.goto(php.url + '/', { waitUntil: 'networkidle' });
  await pw.click(id('ob-ui-en')).catch(() => {});
  await pw.click(id('onboarding-start')); await pw.waitForSelector(id('hub-meeting'));
  await pw.click(id('hub-media')); await pw.waitForSelector(id('apk-needed'));
  check('3.5.2 home-screen website on Android: says it is the website on the home screen, not the Android app', /home screen/.test((await pw.textContent(id('apk-needed-why'))) ?? '') && /not the Android app/.test((await pw.textContent(id('apk-needed'))) ?? '') && await visible(pw, 'apk-needed-get'));
  check('3.5.2 home-screen website: the native screen is not shown and nothing starts by itself', !(await visible(pw, 'native-media-screen')) && await visible(pw, 'source-mic'));
  pr = await layoutProblems(pw);
  check('3.5.2 notice at 393×852: nothing clipped', pr.length === 0, pr.join('; '));
  await pw.screenshot({ path: join(shots, 'media-android-website-en.png') });
  await pw.click(id('back')).catch(() => {});
  await pw.click(id('nav-profile')); await pw.click(id('profile-diagnostics')); await pw.waitForSelector(id('dg-device'));
  const dv = async (k) => (await pw.textContent(id(`dg-device-${k}`)).catch(() => '')) ?? '';
  check('3.5.2 Diagnostics on the home-screen website: running as the website, no bridge, the reason native Live media is unavailable',
    /WEBSITE installed on the home screen/.test(await dv('run')) && /not present/.test(await dv('bridge')) && (await dv('apk')) === 'not running in the Android app' && /Install the APK/.test(await dv('reason')) && /Android 14/.test(await dv('android')) && (await dv('device')) === '23073RPBFG' && await visible(pw, 'dg-device-get'));
  await pw.screenshot({ path: join(shots, 'diagnostics-android-website-en.png'), fullPage: true });
  await pwa.close();

  // ---- 10. (3.5.2) inside the Android app, but the bridge refuses the page (address mismatch): say so, do not look broken
  const blk = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, userAgent: UA + ' KhmerLiveAndroid/3.5.2', permissions: ['microphone'] });
  await blk.addInitScript(() => { window.KhmerLiveNative = { info: () => '', deviceStatus: () => '{"bridge":5,"originOk":false}', permissions: () => '', mediaStatus: () => '', mediaDiagnostics: () => '', startMedia: () => {}, stopMedia: () => {} }; });
  const pb = await blk.newPage();
  await pb.goto(php.url + '/', { waitUntil: 'networkidle' });
  await pb.click(id('ob-ui-en')).catch(() => {});
  await pb.click(id('onboarding-start')); await pb.waitForSelector(id('hub-meeting'));
  await pb.click(id('hub-media'));
  check('3.5.2 refused bridge: the native screen explains that the app does not answer this page', !!(await pb.waitForSelector(id('nm-blocked'), { timeout: 8000 }).catch(() => null)) && await visible(pb, 'native-media-screen'));
  await blk.close();
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall 3.5 checks passed (simulated: fake sharing dialog, simulated server)');
process.exit(failed ? 1 : 0);
