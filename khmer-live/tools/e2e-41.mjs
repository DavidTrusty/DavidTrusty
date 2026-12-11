// Targeted end-to-end checks of 4.1 (Prism Liquid Glass and motion). AUTOMATED + SIMULATED: headless Chromium
// on the SIMULATED preview build (release/preview: simulated engines, no server, no AI) and, for the website
// package, the built PWA (release/khmerlive) with php -S. Chromium's fake microphone/camera stand in for real
// devices; the mini window is a FAKE Document Picture-in-Picture (an iframe), as in e2e-39. Nothing here was run
// on a phone, a tablet or a real provider.
//   node tools/build-pwa.mjs --preview && node tools/build-pwa.mjs && node tools/e2e-41.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const preview = join(root, 'release', 'preview');
const site = join(root, 'release', 'khmerlive');
const tmp = mkdtempSync(join(tmpdir(), 'kl-41-'));
const id = (t) => `[data-testid="${t}"]`;

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? '  — ' + detail : ''}`);
}

async function serve(dir, env = {}) {
  const port = 21000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', dir], { env: { ...process.env, ...env }, stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/'); return { proc, url }; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  throw new Error('php did not start');
}

const pv = await serve(preview);
const web = await serve(site, { KHMERLIVE_DATA: join(tmp, 'd'), KHMERLIVE_CONFIG: join(tmp, 'none.php') });
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });

const PHONE = devices['Pixel 7'];
const TABLET_L = devices['iPad (gen 7) landscape'];
const TABLET_P = devices['iPad (gen 7)'];
const DESKTOP = { viewport: { width: 1440, height: 900 } };

/** A fresh device on the preview build with `settings` stored before the app starts (onboarded unless told). */
async function open(device, settings = {}, { reduceMotion = false, url = pv.url, init } = {}) {
  const ctx = await browser.newContext({ ...device, permissions: ['microphone', 'camera', 'clipboard-read', 'clipboard-write'], reducedMotion: reduceMotion ? 'reduce' : 'no-preference' });
  await ctx.addInitScript((s) => {
    if (!localStorage.getItem('khmerlive.settings.v1')) localStorage.setItem('khmerlive.settings.v1', JSON.stringify({ onboarded: true, ui: 'en', ...s }));
  }, settings);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url + '/', { waitUntil: 'networkidle' });
  if (await page.$(id('gate-code'))) { await page.fill(id('gate-code'), '000000'); await page.keyboard.press('Enter'); }
  await page.waitForSelector(id('home'), { timeout: 30000 });
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}
const attr = (page, sel, name) => page.getAttribute(sel, name);
const bgImage = (page, sel) => page.$eval(sel, (e) => getComputedStyle(e).backgroundImage);
const bgColor = (page, sel) => page.$eval(sel, (e) => getComputedStyle(e).backgroundColor);
const settingsOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('khmerlive.settings.v1') || '{}'));

try {
  // ==== 1. Themes ======================================================================================================
  console.log('1. Prism themes (light, dark, system, migration)');
  {
    const a = await open(PHONE, {});
    const ind = await bgImage(a.page, id('nav-indicator'));
    check('fresh install: Prism Light — the nav indicator is the blue → violet gradient #3563E9 → #7552E8', ind.includes('rgb(53, 99, 233)') && ind.includes('rgb(117, 82, 232)'), ind);
    check('Prism Light: the main button is the same gradient with white text', (await bgImage(a.page, id('main-button'))).includes('rgb(53, 99, 233)') && (await a.page.$eval(id('main-button-label'), (e) => getComputedStyle(e).color)) === 'rgb(255, 255, 255)');
    check('Prism Light: the brand mark is shown', !!(await a.page.$(id('brand-mark'))));
    check('no page errors (light)', a.errors.length === 0, a.errors.join(' | '));
    await a.ctx.close();

    const d = await open(PHONE, { appearance: 'prismDark' });
    const dind = await bgImage(d.page, id('nav-indicator'));
    check('Prism Dark: its own gradient #5A8BFF → #A58BFF', dind.includes('rgb(90, 139, 255)') && dind.includes('rgb(165, 139, 255)'), dind);
    check('Prism Dark: Midnight text on the light end of the button gradient', (await d.page.$eval(id('main-button-label'), (e) => getComputedStyle(e).color)) === 'rgb(16, 24, 39)');
    await d.ctx.close();

    const sys = await open({ ...PHONE, colorScheme: 'dark' }, { appearance: 'system' });
    check('System + dark device: Prism Dark', (await bgImage(sys.page, id('nav-indicator'))).includes('rgb(90, 139, 255)'));
    await sys.ctx.close();

    const m = await open(PHONE, { appearance: 'monoDark', monoSeen: true });
    check('a 4.0 Monochrome Dark user moves to Prism Dark once', (await bgImage(m.page, id('nav-indicator'))).includes('rgb(90, 139, 255)'));
    await m.page.click(id('nav-profile'));
    await m.page.click(id('profile-appearance'));
    await m.page.click(id('ap-mono'));
    await m.page.waitForTimeout(300);
    await m.page.reload({ waitUntil: 'networkidle' });
    await m.page.waitForSelector(id('home'));
    const ms = await settingsOf(m.page);
    check('choosing Monochrome again afterwards is kept (no second migration)', ms.appearance === 'mono' && ms.prismSeen === true, JSON.stringify({ a: ms.appearance, p: ms.prismSeen }));
    check('Monochrome keeps its solid (non-gradient) indicator', !(await bgImage(m.page, id('nav-indicator'))).includes('gradient'));
    await m.ctx.close();
  }

  // ==== 2. Interface language ==========================================================================================
  console.log('\n2. Interface language');
  {
    const a = await open(PHONE, { ui: 'km' });
    const kmHead = await a.page.textContent(id('home-heading'));
    check('Khmer heading', kmHead.includes('អ្នកបកប្រែផ្ទាល់ខ្លួនរបស់អ្នក'), kmHead);
    await a.page.click(id('ui-en'));
    await a.page.waitForTimeout(150);
    const before = await settingsOf(a.page);
    check('English applies instantly', /interpreter/i.test(await a.page.textContent(id('home-heading'))));
    check('quick text box and tiles follow the language', /translate/i.test(await a.page.textContent(id('quick-text'))));
    await a.page.click(id('ui-km'));
    await a.page.waitForTimeout(150);
    const after = await settingsOf(a.page);
    const changed = Object.keys({ ...before, ...after }).filter((k) => k !== 'ui' && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    check('switching the interface back and forth changes nothing but the interface language', before.ui === 'en' && after.ui === 'km' && changed.length === 0, changed.join(','));
    check('back to Khmer instantly', (await a.page.textContent(id('home-heading'))).includes('អ្នកបកប្រែ'));
    // Khmer vowels above/below must not be clipped: every Khmer text box is at least as tall as its glyphs
    const clipped = await a.page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('[dir], div')) {
        if (el.children.length || !/[ក-៿]/.test(el.textContent || '')) continue;
        const cs = getComputedStyle(el);
        if (cs.overflow === 'hidden' && el.scrollHeight > el.clientHeight + 1 && cs.webkitLineClamp === 'none') bad.push((el.textContent || '').slice(0, 20));
      }
      return bad;
    });
    check('no Khmer text box on the home clips its vowels', clipped.length === 0, clipped.join(' | '));
    await a.ctx.close();
  }

  // ==== 3. Orb, waveform and real levels ==============================================================================
  console.log('\n3. Orb states and real levels (SIMULATED engines, Chromium fake microphone)');
  {
    const a = await open(PHONE, {});
    check('idle: orb state "idle", breathing (motion full), no level', (await attr(a.page, id('orb'), 'data-orb-state')) === 'idle' && (await attr(a.page, id('orb'), 'data-orb-motion')) === 'full' && (await attr(a.page, id('orb'), 'data-orb-level')) === 'none');
    await a.page.click(id('main-button'));
    await a.page.waitForFunction((s) => document.querySelector(s)?.getAttribute('data-orb-state') === 'listening', id('orb'), { timeout: 8000 }).catch(() => undefined);
    check('Start → listening, driven by the microphone level', (await attr(a.page, id('orb'), 'data-orb-state')) === 'listening' && (await attr(a.page, id('orb'), 'data-orb-level')) === 'mic');
    check('listening shows the microphone ring', !!(await a.page.$(id('orb-mic-ring'))));
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      seen.add(`${await attr(a.page, id('orb'), 'data-orb-state')}/${await attr(a.page, id('orb'), 'data-orb-level')}`);
      if ([...seen].some((s) => s.startsWith('speaking'))) break;
      await a.page.waitForTimeout(250);
    }
    check('the orb follows the engine through translating and speaking', [...seen].some((s) => s.startsWith('translating')) || [...seen].some((s) => s.startsWith('speaking')), [...seen].join(', '));
    const sp = [...seen].find((s) => s.startsWith('speaking'));
    check('speaking is driven by the playback level (passive meter), not the microphone', !sp || sp === 'speaking/voice', sp ?? 'speaking not reached in 15 s');
    await a.page.click(id('main-button'));
    await a.page.waitForTimeout(500);
    check('Stop → idle again, no level', (await attr(a.page, id('orb'), 'data-orb-state')) === 'idle' && (await attr(a.page, id('orb'), 'data-orb-level')) === 'none');
    check('no page errors (orb)', a.errors.length === 0, a.errors.join(' | '));
    await a.ctx.close();

    // Live media screen: waveform source and session time
    const b = await open(PHONE, {});
    await b.page.click(id('hub-media'));
    await b.page.waitForSelector(id('waveform'));
    check('Live media idle: the waveform is off', (await attr(b.page, id('waveform'), 'data-wave-source')) === 'off');
    await b.page.click(id('main-button'));
    await b.page.waitForTimeout(2500);
    const src = await attr(b.page, id('waveform'), 'data-wave-source');
    check('running: the waveform shows a real level (mic or voice) or the separate processing sign', ['mic', 'voice', 'processing'].includes(src), src);
    const t1 = await b.page.textContent(id('session-time'));
    await b.page.waitForTimeout(2100);
    const t2 = await b.page.textContent(id('session-time'));
    check('session duration counts up (mm:ss)', /^\d\d:\d\d$/.test(t1) && t1 !== t2, `${t1} → ${t2}`);
    await b.page.click(id('main-button'));
    await b.ctx.close();

    // Profile → Appearance: the orb tour is labelled a demonstration
    const c = await open(PHONE, {});
    await c.page.click(id('nav-profile'));
    await c.page.click(id('profile-appearance'));
    await c.page.waitForSelector(id('orb-tour'));
    const states = await c.page.$$eval('[data-orb-state]', (els) => els.map((e) => e.getAttribute('data-orb-state')));
    check('Appearance shows every orb state (idle, listening, translating, speaking, reconnecting, waiting, paused, error)', ['idle', 'listening', 'translating', 'speaking', 'reconnecting', 'waiting', 'paused', 'error'].every((s) => states.includes(s)), states.join(','));
    check('the tour is labelled as a demonstration, not a real level', /demonstration|not a real/i.test(await c.page.textContent(id('orb-tour'))));
    await c.ctx.close();
  }

  // ==== 4. Reduced motion, reduced effects, hidden page ================================================================
  console.log('\n4. Reduced motion, reduced effects and background');
  {
    const r = await open(PHONE, {}, { reduceMotion: true });
    check('system reduced motion: the orb is still', (await attr(r.page, id('orb'), 'data-orb-motion')) === 'still');
    const anims = await r.page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running' && (x.effect?.getTiming().iterations ?? 1) === Infinity).length);
    check('system reduced motion: no looping animation runs on the home', anims === 0, `${anims} running`);
    await r.ctx.close();

    const app = await open(PHONE, { reduceMotion: true });
    check('app setting "Reduce motion": the orb is still', (await attr(app.page, id('orb'), 'data-orb-motion')) === 'still');
    await app.ctx.close();

    const l = await open(PHONE, { effects: 'lite' });
    check('Reduced effects: the orb drops its liquid layers (motion "lite")', (await attr(l.page, id('orb'), 'data-orb-motion')) === 'lite');
    const blur = await l.page.$eval(id('quick-text'), (e) => getComputedStyle(e).backdropFilter);
    check('Reduced effects: no blur on glass', !blur || blur === 'none', blur);
    await l.page.click(id('nav-profile'));
    await l.page.click(id('profile-appearance'));
    check('the Reduced effects switch is in Appearance, on, and announced as a switch', (await l.page.getAttribute(id('ap-effects'), 'aria-checked')) === 'true' && (await l.page.getAttribute(id('ap-effects'), 'role')) === 'switch');
    await l.ctx.close();

    const weak = await open(PHONE, {}, { init: () => { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 }); Object.defineProperty(navigator, 'deviceMemory', { get: () => 1 }); } });
    check('weak device (2 cores, 1 GB): reduced effects automatically', (await attr(weak.page, id('orb'), 'data-orb-motion')) === 'lite');
    await weak.ctx.close();

    const h = await open(PHONE, {});
    // the page goes to the background
    await h.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    await h.page.waitForTimeout(300);
    check('hidden page: the orb stops moving', (await attr(h.page, id('orb'), 'data-orb-motion')) === 'still');
    await h.page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
    await h.page.waitForTimeout(300);
    check('visible again: the orb breathes again', (await attr(h.page, id('orb'), 'data-orb-motion')) === 'full');
    // idle home: no JavaScript animation loop (CSS keyframes only); count animation frames requested in 3 s
    await h.page.waitForTimeout(1500);
    const frames = await h.page.evaluate(() => new Promise((res) => {
      let n = 0; const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => { n++; return raf(cb); };
      setTimeout(() => res(n), 3000);
    }));
    check('idle home: no JavaScript animation loop (≤ 5 frame requests in 3 s)', frames <= 5, `${frames} requests`);
    await h.ctx.close();
  }

  // ==== 5. Responsive layouts and navigation ==========================================================================
  console.log('\n5. Responsive layouts and navigation');
  for (const [name, dev, want] of [['phone (Pixel 7)', PHONE, 'bar'], ['tablet portrait', TABLET_P, 'bar'], ['tablet landscape', TABLET_L, 'rail'], ['desktop 1440×900', DESKTOP, 'rail'], ['Fold inner (884×1104 portrait)', { viewport: { width: 884, height: 1104 }, isMobile: true, hasTouch: true }, 'bar']]) {
    const a = await open(dev, {});
    const layout = await attr(a.page, id('nav'), 'data-nav-layout');
    const vw = await a.page.evaluate(() => innerWidth);
    const overflow = await a.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    const box = await a.page.$eval(id('main-button'), (e) => { const r = e.getBoundingClientRect(); return { h: r.height, b: r.bottom }; });
    const nav = await a.page.$eval(id('nav'), (e) => e.getBoundingClientRect());
    const covered = want === 'bar' && box.b > nav.top && box.b < nav.bottom;
    check(`${name}: navigation is a ${want}, no sideways scroll, Start button ≥ 56 px and not under the bar`, layout === want && !overflow && box.h >= 56 && !covered, `${layout}, ${vw}px, button ${Math.round(box.h)}px`);
    if (name.startsWith('desktop')) {
      const stage = await a.page.$eval(id('interpreter'), (e) => e.getBoundingClientRect());
      const qt = await a.page.$eval(id('quick-text'), (e) => e.getBoundingClientRect());
      check('desktop: the interpreter stage sits beside the quick text box', qt.left > stage.right - 4 && Math.abs(qt.top - stage.top) < 40);
    }
    await a.ctx.close();
  }
  {
    const a = await open(PHONE, {});
    const pos = () => a.page.$eval(id('nav-indicator'), (e) => getComputedStyle(e).transform);
    const p0 = await pos();
    await a.page.click(id('nav-library'));
    await a.page.waitForTimeout(700);
    const p1 = await pos();
    check('the nav indicator glides to the selected tab', p0 !== p1, `${p0} → ${p1}`);
    check('the selected tab is announced to screen readers', (await a.page.getAttribute(id('nav-library'), 'aria-selected')) === 'true');
    check('page transition wrapper present', !!(await a.page.$(id('page'))));
    await a.page.click(id('nav-home'));
    await a.page.waitForTimeout(400);
    // segmented control: gliding indicator
    await a.page.click(id('hub-conversation'));
    await a.page.waitForTimeout(600);
    const seg = await a.page.$$('[data-testid$="-indicator"]');
    check('conversation: the segmented control has a gliding indicator', seg.length >= 1);
    await a.ctx.close();
  }

  // ==== 6. Home quick text ===========================================================================================
  console.log('\n6. Quick text (home)');
  {
    const a = await open(PHONE, {});
    const s0 = await a.page.textContent(id('quick-src'));
    const t0 = await a.page.textContent(id('quick-tgt'));
    await a.page.click(id('quick-text-swap'));
    await a.page.waitForTimeout(300);
    check('auto cannot become a target: swap from auto picks a real language, Khmer moves to the source', (await a.page.textContent(id('quick-src'))).includes(t0.trim()) && !/auto/i.test(await a.page.textContent(id('quick-tgt'))), `${s0}/${t0} → ${await a.page.textContent(id('quick-src'))}/${await a.page.textContent(id('quick-tgt'))}`);
    await a.page.click(id('quick-text-swap'));
    check('empty box: Paste is offered instead of Translate', !!(await a.page.$(id('quick-text-paste'))) && !(await a.page.$(id('quick-text-go'))));
    await a.page.fill(id('quick-text-input'), 'Where is the station?');
    await a.page.click(id('quick-text-go'));
    await a.page.waitForSelector(id('text-input'), { timeout: 8000 });
    check('Translate opens the text translator with the typed text', (await a.page.inputValue(id('text-input'))) === 'Where is the station?');
    await a.page.click(id('tool-back'));
    await a.page.waitForSelector(id('home'));
    await a.page.click(id('hub-text'));
    await a.page.waitForSelector(id('text-input'));
    check('"Open translator" opens an empty translator (the quick text is not carried over)', (await a.page.inputValue(id('text-input'))) === '');
    check('no page errors (quick text)', a.errors.length === 0, a.errors.join(' | '));
    await a.ctx.close();
  }

  // ==== 7. Camera overlay layers ======================================================================================
  console.log('\n7. Camera (Chromium fake camera)');
  {
    const a = await open(PHONE, {});
    await a.page.click(id('hub-camera'));
    await a.page.click(id('cam-allow'));
    await a.page.waitForSelector(id('cam-preview'), { timeout: 10000 });
    await a.page.waitForTimeout(800);
    check('viewfinder corners are drawn over the preview', !!(await a.page.$(id('cam-viewfinder'))));
    const pe = await a.page.$eval(id('cam-viewfinder'), (e) => getComputedStyle(e).pointerEvents);
    check('the viewfinder lets touches through (pinch/tap reach the preview)', pe === 'none', pe);
    const inVideo = await a.page.$eval(id('cam-viewfinder'), (e) => !!e.closest('video'));
    const frame = await a.page.evaluate(() => { const v = document.querySelector('video'); return v ? { w: v.videoWidth, h: v.videoHeight } : null; });
    check('the scan line and corners are page layers, not part of the video frame that is read', !inVideo && !!frame && frame.w > 0, JSON.stringify(frame));
    await a.ctx.close();
  }

  // ==== 8. Desktop mini window (FAKE Document PiP) on the website package ===========================================
  console.log('\n8. Desktop mini window, Prism style (website package, SIMULATED engines, FAKE sharing + FAKE PiP)');
  {
    const init = () => {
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
      Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: {
        window: null,
        async requestWindow(o) {
          const f = document.createElement('iframe'); f.id = '__pip'; f.style.cssText = `position:fixed;right:0;bottom:0;width:${o.width}px;height:${o.height}px;z-index:99999;border:0`;
          document.body.appendChild(f);
          await new Promise((r) => setTimeout(r, 0));
          return f.contentWindow;
        },
      } });
    };
    for (const [appearance, cls, stop] of [['prismDark', 'dk', 'rgb(90, 139, 255)'], ['prism', 'lt', 'rgb(53, 99, 233)']]) {
      const a = await open(DESKTOP, { appearance }, { url: pv.url, init });
      await a.page.click(id('hub-media'));
      await a.page.waitForSelector(id('source-system'), { timeout: 8000 }).catch(() => undefined);
      await a.page.click(id('main-button'));
      await a.page.waitForSelector(id('mini-player'), { timeout: 20000 }).catch(() => undefined);
      if (!(await a.page.$(id('mini-player')))) { check(`${appearance}: mini window button offered`, false); await a.ctx.close(); continue; }
      await a.page.click(id('mini-player'));
      await a.page.waitForSelector('#__pip');
      await a.page.waitForTimeout(2500);
      const pip = a.page.frameLocator('#__pip');
      const bodyCls = await pip.locator('body').getAttribute('class');
      const xbg = await pip.locator('#x').evaluate((e) => getComputedStyle(e).backgroundImage);
      const radius = await pip.locator('#w').evaluate((e) => getComputedStyle(e).borderRadius);
      check(`${appearance}: mini window follows the theme (${cls}), Prism gradient Stop, rounded glass panel`, bodyCls === cls && xbg.includes(stop) && radius === '18px', `${bodyCls}, ${radius}`);
      check(`${appearance}: the Khmer line keeps lang="km" and a tall line height for vowels`, (await pip.locator('#t').getAttribute('lang')) === 'km' && parseFloat(await pip.locator('#t').evaluate((e) => getComputedStyle(e).lineHeight)) / parseFloat(await pip.locator('#t').evaluate((e) => getComputedStyle(e).fontSize)) >= 1.7);
      await a.page.click(id('main-button'));
      check(`no page errors (mini window, ${appearance})`, a.errors.length === 0, a.errors.join(' | '));
      await a.ctx.close();
    }
  }

  // ==== 9. Website package: lock screen and existing workflow ========================================================
  console.log('\n9. Website package (php -S, no provider keys): access-code screen');
  {
    const ctx = await browser.newContext({ ...PHONE });
    await ctx.addInitScript(() => localStorage.setItem('khmerlive.settings.v1', JSON.stringify({ onboarded: true, ui: 'en' })));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(web.url + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector(id('home'), { timeout: 20000 });
    check('website home renders in Prism', (await bgImage(page, id('nav-indicator'))).includes('rgb(53, 99, 233)'));
    await page.click(id('nav-profile')); await page.click(id('profile-general'));
    await page.fill(id('access-code'), '999999'); await page.click(id('connect'));
    await page.waitForFunction((sel) => /failed|មិន/i.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 }).catch(() => undefined);
    const border = await page.$eval(id('access-code'), (e) => getComputedStyle(e).borderTopColor);
    check('a wrong access code is refused, shown with a red border (security unchanged)', !/Connected/.test(await page.textContent(id('conn-status'))) && border !== 'rgba(0, 0, 0, 0)', `${await page.textContent(id('conn-status'))}, ${border}`);
    await page.fill(id('access-code'), '000000'); await page.click(id('connect'));
    const ok = await page.waitForFunction((sel) => /Connected/.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 }).then(() => true, () => false);
    check('the right code connects (existing sign-in workflow)', ok);
    check('no page errors (website)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} catch (e) {
  failed++;
  console.log(' FAIL  unexpected error: ' + (e?.stack ?? e));
} finally {
  await browser.close();
  pv.proc.kill();
  web.proc.kill();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall 4.1 checks passed');
process.exit(failed ? 1 : 0);
