// Targeted end-to-end checks of 3.9 (Live media output modes, floating subtitles, session transcript, mini window).
// AUTOMATED + SIMULATED: headless Chromium on the built PWA (php -S, no config.php → SIMULATED engines) with
//  - a FAKE Android bridge 8 (no Android code runs here: the floating window, the voice and the transcript memory are
//    Android's and are covered by its JVM/Robolectric tests; here only the page's side is proven);
//  - a FAKE screen-sharing dialog (desktop) and a FAKE Document Picture-in-Picture window (an iframe stands in for the
//    always-on-top window, which headless Chromium cannot show).
// It does NOT prove: subtitle readability over real apps, timing on a phone, Khmer line breaking on Android, or PiP on Windows.
//   node tools/build-pwa.mjs && node tools/e2e-39.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots', '3.9');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-39-'));
const id = (t) => `[data-testid="${t}"]`;

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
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
async function signIn(page) {
  await page.click(id('nav-profile')); await page.click(id('profile-general'));
  await page.fill(id('access-code'), '000000'); await page.click(id('connect'));
  await page.waitForFunction((sel) => /បានភ្ជាប់|Connected/.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 });
  await page.click(id('settings-close')); await page.click(id('nav-home'));
}

/** FAKE Android bridge 8. window.__a records what the page asked; bridge = 7 simulates an older app. */
function fakeAndroid(bridge) {
  const st = (window.__a = { options: [], sent: [], replayed: [], cleared: 0, overlay: false, engine: 'standard',
    subs: { output: 'both', window: false, dual: false, size: 'm', opacity: 75, bg: 'dark', layout: 'compact', visible: true },
    media: { running: false, paused: false, source: 'playback', lang: '', lastKhmer: '', error: '' } });
  const push = () => window.__klNative.emit('media', JSON.stringify(st.media));
  const lines = [
    { id: 1, source: 'Where were you last night?', khmer: 'FAKE-KM យប់មិញអ្នកនៅឯណា?', lang: 'en', at: Date.now() - 9000, failed: false },
    { id: 2, source: 'I waited at the station.', khmer: 'FAKE-KM ខ្ញុំរង់ចាំនៅស្ថានីយ។', lang: 'en', at: Date.now() - 6000, failed: false },
    { id: 3, source: '你好吗', khmer: null, lang: 'zh', at: Date.now() - 3000, failed: false },
    { id: 4, source: 'Tell me the truth.', khmer: 'FAKE-KM ប្រាប់ការពិតមកខ្ញុំ។', lang: 'en', at: Date.now() - 1000, failed: false },
  ];
  const keys = { liveOutput: 'output', subWindow: 'window', subDual: 'dual', subSize: 'size', subOpacity: 'opacity', subBg: 'bg', subLayout: 'layout', subVisible: 'visible' };
  window.KhmerLiveNative = {
    info: () => JSON.stringify({ platform: 'android', versionName: bridge >= 8 ? '4.1.0' : '3.8.0', versionCode: bridge >= 8 ? 41000 : 30800, sdk: 34, bridge }),
    deviceStatus: () => JSON.stringify({ bridge, originOk: true, manufacturer: 'FAKE', brand: 'FAKE', model: 'FAKE', family: 'other', release: '14', sdk: 34, versionName: '4.1.0', versionCode: 41000,
      webView: 'test', captureSupported: true, consent: 'granted', captureActive: st.media.running, serviceRunning: st.media.running, batteryExempt: true, backgroundRestricted: false, notificationsOn: true, overlay: st.overlay, risks: [] }),
    permissions: () => JSON.stringify({ bridge: 2, microphone: 'granted', camera: 'not_asked', notifications: 'granted', overlay: st.overlay, micSwitchExists: true, micMuted: false,
      captureActive: false, mediaService: st.media.running, meetingService: false, webView: 'test-webview 1', device: 'FAKE', sdk: 34, multiWindow: false, lastWebRequest: '' }),
    openAppSettings: (page) => { st.sent.push('settings:' + page); }, requestPermission: () => {},
    startMedia: (json) => { st.sent.push('start:' + JSON.parse(json).source); st.media = { ...st.media, running: true, lang: 'en', lastKhmer: lines[3].khmer }; push(); },
    stopMedia: () => { st.sent.push('stop'); st.media = { ...st.media, running: false }; push(); },
    pauseMedia: () => {}, resumeMedia: () => {}, skipMedia: () => {}, replayMedia: () => { st.sent.push('replay'); },
    mediaStatus: () => JSON.stringify(st.media),
    mediaDiagnostics: () => JSON.stringify({ bridge, running: st.media.running, startedAt: 1, sttProvider: 'fake', translateProvider: 'fake', voiceEngine: 'azure', voiceName: 'FAKE voice', deviceTts: '', deviceDirect: false,
      serverVoices: 'azure', fallback: '', lastVoiceError: '', frameMs: 100, captureBufferMs: 1000, pace: 'balanced', pauseMs: 400, sentences: 3, samples: 3, segmentMs: null, sttMs: null, sttProviderMs: null,
      orderWaitMs: null, translateMs: null, translateFirstMs: null, translateProviderMs: null, voiceFirstAudioMs: null, queueMs: null, totalMs: null, totalWorstMs: null, lastTotalMs: null,
      volumePercent: 100, boost: 'normal', boostDb: 0, normDb: 0, limiterDb: 0, channel: 'media', route: 'speaker', mediaVolume: '10/15', engine: st.engine, engineActive: st.media.running ? st.engine : '',
      voiceMatch: 'female', dubTurnCuts: 0, dubExpr: '', ...(bridge >= 8 ? { liveOutput: st.subs.output, subtitleWindowShown: false, geminiVoiceMuted: st.engine === 'gemini' && st.subs.output === 'subtitles', subtitles: st.subs } : {}) }),
    setMediaOptions: (json) => {
      const o = JSON.parse(json); st.options.push(o);
      if (o.engine) st.engine = o.engine;
      for (const [k, v] of Object.entries(o)) if (keys[k]) st.subs[keys[k]] = v;
    },
    openMediaSettings: () => {},
    ...(bridge >= 8 ? {
      mediaTranscript: () => JSON.stringify(lines),
      replayMediaLine: (n) => { st.replayed.push(n); },
      clearMediaTranscript: () => { st.cleared++; },
    } : {}),
    pendingShares: () => '[]', canAuthenticate: () => 'unavailable', updateStatus: () => '', setSession: () => {}, keepScreenOn: () => {},
  };
}

const php = await startPhp();
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
try {
  // ==== 1. Android app (SIMULATED bridge 8): output modes and floating subtitle settings ====================
  console.log('\n1. Android app, SIMULATED bridge 8: output and floating subtitles');
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(fakeAndroid, 8);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(php.url + '/', { waitUntil: 'networkidle' });
    if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
    else { for (let i = 0; i < 4; i++) await page.click(id('ob-next')).catch(() => {}); await page.click(id('ob-finish')).catch(() => {}); }
    await page.waitForSelector(id('hub-media'), { timeout: 10000 });
    await signIn(page);
    await page.click(id('hub-media'));
    await page.waitForSelector(id('native-media-screen'), { timeout: 8000 });
    const a = () => page.evaluate(() => window.__a);

    check('Live media (app) shows the output choice (voice and subtitles / voice only / subtitles only); default voice and subtitles', await visible(page, 'nm-subs')
      && await visible(page, 'nm-output-both') && await visible(page, 'nm-output-voice') && await visible(page, 'nm-output-subtitles') && (await a()).subs.output === 'both');
    await page.locator(id('nm-output-both')).scrollIntoViewIfNeeded();
    await page.click(id('nm-output-subtitles'));
    let s = await a();
    check('Subtitles only is sent to Android as liveOutput "subtitles"', s.options.some((o) => o.liveOutput === 'subtitles'), JSON.stringify(s.options));
    const noteStd = await text(page, 'nm-output-note');
    check('Subtitles only (Standard) says no Khmer voice is made, so no voice allowance is used', /[ក-៿]/.test(noteStd) && noteStd.length > 30, noteStd);
    await page.click(id('engine-gemini')).catch(() => {});
    await page.waitForTimeout(200);
    const noteGem = await text(page, 'nm-output-note');
    check('with Gemini Live, Subtitles only says the voice is only muted and no allowance is saved', noteGem !== noteStd && /Gemini Live/.test(noteGem), noteGem);
    await page.click(id('engine-standard')).catch(() => {});
    await page.click(id('nm-output-voice'));
    check('Voice only hides the floating-subtitle settings', !(await visible(page, 'nm-sub-window')) && (await a()).subs.output === 'voice');
    await page.click(id('nm-output-both'));
    check('floating subtitles are OFF until the user turns them on', await visible(page, 'nm-sub-window') && !(await visible(page, 'nm-sub-style')) && (await a()).subs.window === false);
    await page.click(id('nm-sub-window'));
    await page.waitForSelector(id('nm-sub-style'));
    s = await a();
    check('turning them on sends subWindow true and shows size, background, opacity, layout and original+Khmer', s.subs.window === true
      && await visible(page, 'nm-sub-size-m') && await visible(page, 'nm-sub-bg-dark') && await visible(page, 'nm-sub-opacity-75') && await visible(page, 'nm-sub-layout-compact') && await visible(page, 'nm-sub-dual'));
    check('without "display over other apps" it says so (Khmer) and offers Android\'s own settings page', /[ក-៿]/.test(await text(page, 'nm-sub-perm')) && await visible(page, 'nm-sub-perm-open'));
    await page.click(id('nm-sub-perm-open'));
    check('the button opens Android\'s overlay settings page (nothing is granted silently)', (await a()).sent.includes('settings:overlay'));
    await page.locator(id('nm-sub-size-m')).scrollIntoViewIfNeeded();
    await page.click(id('nm-sub-size-xl'));
    await page.click(id('nm-sub-bg-light'));
    await page.click(id('nm-sub-opacity-60'));
    await page.click(id('nm-sub-layout-expanded'));
    await page.click(id('nm-sub-dual'));
    s = await a();
    check('each choice reaches Android under its bridge name and is validated there', s.subs.size === 'xl' && s.subs.bg === 'light' && s.subs.opacity === 60 && s.subs.layout === 'expanded' && s.subs.dual === true,
      JSON.stringify(s.subs));
    await page.click(id('nm-sub-bg-none'));
    check('no background: the opacity choice is not offered (nothing to make transparent)', !(await visible(page, 'nm-sub-opacity-60')));
    await page.screenshot({ path: join(shots, 'app-subtitle-settings-km.png'), fullPage: true });
    let pr = await layoutProblems(page);
    check('Live media (app) with subtitle settings: nothing clipped on a phone', pr.length === 0, pr.join('; '));

    // ---- transcript
    check('session transcript is available from the Live media screen', await visible(page, 'nm-transcript'));
    await page.locator(id('main-button')).scrollIntoViewIfNeeded();
    await page.click(id('main-button'));
    await page.waitForTimeout(300);
    check('Start still starts the native capture with source "playback"', (await a()).sent.includes('start:playback'));
    await page.click(id('nm-sub-visible')).catch(() => {});
    check('while running, "hide subtitles for now" sends subVisible false (the setting itself stays on)', (await a()).subs.visible === false && (await a()).subs.window === true);
    await page.locator(id('nm-transcript')).scrollIntoViewIfNeeded();
    await page.click(id('nm-transcript'));
    await page.waitForSelector(id('transcript-list'));
    await page.waitForTimeout(300);
    const n = await page.locator(id('t-line')).count();
    check('transcript lists the translated lines (the untranslated one is left out)', n === 3, `${n} lines`);
    check('it says the text is in the phone\'s memory only, with no audio', /[ក-៿]/.test(await text(page, 't-note')));
    check('with "show original language" off (the default) only the Khmer is listed', !/Where were you last night\?/.test(await text(page, 'transcript-list')) && /យប់មិញ/.test(await text(page, 'transcript-list')));
    await page.fill(id('t-search'), 'STATION');
    await page.waitForTimeout(200);
    check('search finds a line by its original words, case-insensitive', (await page.locator(id('t-line')).count()) === 1 && /ស្ថានីយ/.test(await text(page, 'transcript-list')) && /1/.test(await text(page, 't-found')));
    await page.fill(id('t-search'), 'ការពិត');
    await page.waitForTimeout(200);
    check('search finds a line by its Khmer words', (await page.locator(id('t-line')).count()) === 1 && /ប្រាប់ការពិត/.test(await text(page, 'transcript-list')));
    await page.click(id('t-copy-line'));
    await page.waitForTimeout(300);
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    check('one line can be copied (the Khmer, as listed)', clip.includes('ប្រាប់ការពិតមកខ្ញុំ') && !clip.includes('Tell me the truth'), clip);
    await page.click(id('t-play'));
    check('a line can be heard again while the session runs (bridge replayMediaLine with its id)', JSON.stringify((await a()).replayed) === '[4]', JSON.stringify((await a()).replayed));
    await page.click(id('t-search-clear'));
    await page.locator(id('t-bookmark')).first().click();
    check('a chosen line enables "Save" (saved to the encrypted library on this device, by the user only)', await page.locator(id('t-moments')).isEnabled() && /\(1\)/.test(await text(page, 't-moments')));
    await page.screenshot({ path: join(shots, 'app-transcript-km.png') });
    pr = await layoutProblems(page);
    check('transcript: nothing clipped on a phone', pr.length === 0, pr.join('; '));
    await page.click(id('transcript-close'));
    await page.locator(id('main-button')).scrollIntoViewIfNeeded();
    await page.click(id('main-button')); // stop
    await page.waitForTimeout(200);
    await page.locator(id('nm-transcript')).scrollIntoViewIfNeeded();
    await page.click(id('nm-transcript'));
    await page.waitForSelector(id('transcript-list'));
    check('after Stop the transcript can still be read, but there is no replay (nothing to play it with)', (await page.locator(id('t-line')).count()) === 3 && (await page.locator(id('t-play')).count()) === 0);
    await page.click(id('transcript-close'));
    // English interface
    await page.click(id('back'));
    await page.click(id('ui-en'));
    await page.click(id('hub-media'));
    await page.waitForSelector(id('native-media-screen'));
    await page.locator(id('nm-output-both')).scrollIntoViewIfNeeded();
    check('English interface: output and subtitle settings in English', /Voice and subtitles/.test(await text(page, 'nm-subs')) && /Floating subtitles/.test(await text(page, 'nm-subs')));
    await page.screenshot({ path: join(shots, 'app-subtitle-settings-en.png'), fullPage: true });
    pr = await layoutProblems(page);
    check('English: nothing clipped', pr.length === 0, pr.join('; '));
    check('no page errors (Android, bridge 8)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ==== 2. Older Android app (bridge 7): nothing new is offered =========================================
  console.log('\n2. Android app 3.8 (SIMULATED bridge 7)');
  {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone'] });
    await ctx.addInitScript(fakeAndroid, 7);
    const page = await ctx.newPage();
    await page.goto(php.url + '/', { waitUntil: 'networkidle' });
    if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
    await page.waitForSelector(id('hub-media'), { timeout: 10000 });
    await page.click(id('hub-media'));
    await page.waitForSelector(id('native-media-screen'), { timeout: 8000 });
    check('an older app (bridge 7) gets no output/subtitle settings and no transcript button (it could not apply them)', !(await visible(page, 'nm-subs')) && !(await visible(page, 'nm-transcript')) && await visible(page, 'main-button'));
    await ctx.close();
  }

  // ==== 3. Desktop browser: transcript search/copy and the mini window (FAKE sharing, FAKE PiP) ===========
  console.log('\n3. Desktop browser (Windows-style), SIMULATED engines, FAKE sharing dialog, FAKE mini window');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone', 'clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(() => {
      const md = navigator.mediaDevices;
      md.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 16; canvas.getContext('2d').fillRect(0, 0, 16, 16);
        const video = canvas.captureStream(1).getVideoTracks()[0];
        const vs = video.getSettings.bind(video); video.getSettings = () => ({ ...vs(), displaySurface: 'monitor' });
        const ac = new AudioContext(); const osc = ac.createOscillator(); const gain = ac.createGain(); const dest = ac.createMediaStreamDestination();
        osc.frequency.value = 220; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
        setInterval(() => { gain.gain.value = gain.gain.value ? 0 : 0.5; }, 1500);
        const audio = dest.stream.getAudioTracks()[0];
        const as = audio.getSettings.bind(audio); audio.getSettings = () => ({ ...as(), restrictOwnAudio: true });
        return new MediaStream([video, audio]);
      };
      // FAKE Document Picture-in-Picture: an iframe in the page stands in for the always-on-top window
      // (Chromium has a native one on secure origins that cannot open a window headless: it is replaced)
      Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: {
        window: null,
        async requestWindow(o) {
          window.__pipOpts = o;
          const f = document.createElement('iframe'); f.id = '__pip'; f.style.cssText = `position:fixed;right:0;bottom:0;width:${o.width}px;height:${o.height}px;z-index:99999;border:1px solid #888`;
          document.body.appendChild(f);
          await new Promise((r) => setTimeout(r, 0));
          return f.contentWindow;
        },
      } });
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(php.url + '/', { waitUntil: 'networkidle' });
    await page.click(id('onboarding-start'));
    await page.waitForSelector(id('hub-meeting'));
    await signIn(page);
    await page.click(id('hub-media'));
    await page.waitForSelector(id('source-system'));
    await page.click(id('main-button'));
    await page.waitForSelector(id('subtitle-latest'), { timeout: 20000 });
    await page.waitForFunction((sel) => /[ក-៿]{4,}/.test(document.querySelector(sel)?.textContent ?? ''), id('subtitle-latest'), { timeout: 20000 });
    check('desktop Live media (computer sound, SIMULATED) produces Khmer subtitles', true);
    check('the mini window button is offered where the browser has Document Picture-in-Picture', await visible(page, 'mini-player'));
    await page.click(id('mini-player'));
    await page.waitForSelector('#__pip');
    const pip = page.frameLocator('#__pip');
    await page.waitForTimeout(1500);
    const kmLang = await pip.locator('#t').getAttribute('lang');
    const tText = await pip.locator('#t').textContent();
    check('mini window shows the latest Khmer line, marked lang="km" for Khmer line breaking', kmLang === 'km' && /[ក-៿]/.test(tText ?? ''), tText ?? '');
    check('original words are off by default in the mini window', !(await pip.locator('#src').isVisible()));
    await pip.locator('#o').click();
    await page.waitForTimeout(1200);
    check('the Original button shows the original words above the Khmer line', await pip.locator('#src').isVisible() && ((await pip.locator('#src').textContent()) ?? '').length > 0);
    const fs0 = await pip.locator('#w').evaluate((e) => e.style.fontSize);
    await pip.locator('#l').click();
    await page.waitForTimeout(300);
    const fs1 = await pip.locator('#w').evaluate((e) => e.style.fontSize);
    await pip.locator('#l').click();
    await page.waitForTimeout(300);
    const fs2 = await pip.locator('#w').evaluate((e) => e.style.fontSize);
    check('A+ makes the text larger and stops at the largest size', fs0 === '18px' && fs1 === '24px' && fs2 === '24px', `${fs0} → ${fs1} → ${fs2}`);
    check('the two choices are remembered in this browser only', await page.evaluate(() => localStorage.getItem('kl_pip_size') === 'l' && localStorage.getItem('kl_pip_dual') === '1'));
    await page.screenshot({ path: join(shots, 'desktop-mini-window-km.png') });
    // transcript of the web session: search and per-line copy
    await page.waitForTimeout(4000);
    await page.click(id('open-transcript'));
    await page.waitForSelector(id('transcript-list'));
    const all = await page.locator(id('t-line')).count();
    check('web transcript lists the session', all >= 1, `${all} lines`);
    await page.fill(id('t-search'), 'zzzz-no-such-words');
    await page.waitForTimeout(200);
    check('search with no match shows nothing and says 0 lines', (await page.locator(id('t-line')).count()) === 0 && /0/.test(await text(page, 't-found')));
    await page.click(id('t-search-clear'));
    await page.waitForTimeout(200);
    check('clearing the search shows every line again (the session is still running, so there may be more)', (await page.locator(id('t-line')).count()) >= all);
    await page.locator(id('t-copy-line')).first().click();
    await page.waitForTimeout(300);
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    check('web transcript: one line can be copied', /[ក-៿]/.test(clip), clip.slice(0, 60));
    await page.screenshot({ path: join(shots, 'desktop-transcript-search-km.png') });
    check('no page errors (desktop)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} catch (e) {
  failed++;
  console.log(' FAIL  unexpected error: ' + (e?.stack ?? e));
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall 3.9 checks passed');
process.exit(failed ? 1 : 0);
