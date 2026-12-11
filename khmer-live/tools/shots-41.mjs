// Khmer Live 4.1 — rendered previews of the Prism Liquid Glass redesign (the SIMULATED preview build).
//   node tools/shots-41.mjs release/preview docs/screenshots/4.1 [scene,scene,…]
// Every picture is the real app code running in Chromium with simulated engines (no server, no AI):
// it shows the design, not a real translation. Phone = Pixel 7, tablet = iPad (gen 7) landscape,
// desktop = 1440×900.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const [, , dir = 'release/preview', out = 'docs/screenshots/4.1', only = ''] = process.argv;
const want = only ? only.split(',') : null;
mkdirSync(out, { recursive: true });
const id = (t) => `[data-testid="${t}"]`;

async function serve(root) {
  const port = 21000 + Math.floor(Math.random() * 20000);
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', root], { stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/'); return { proc, url }; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  throw new Error('server did not start');
}

const PHONE = { ...devices['Pixel 7'], deviceScaleFactor: 2 };
const TABLET = { ...devices['iPad (gen 7) landscape'], deviceScaleFactor: 2 };
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

const srv = await serve(dir);
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const made = [];

async function open(device, settings, { reduceMotion = false, full = false, init } = {}) {
  // a "full page" picture = a tall window (the app scrolls inside its own view, not the page)
  if (full) device = { ...device, viewport: { width: device.viewport.width, height: 2300 } };
  const ctx = await browser.newContext({ ...device, permissions: ['microphone', 'camera', 'clipboard-read'], reducedMotion: reduceMotion ? 'reduce' : 'no-preference' });
  await ctx.addInitScript((s) => {
    if (!localStorage.getItem('khmerlive.settings.v1')) localStorage.setItem('khmerlive.settings.v1', JSON.stringify({ onboarded: true, ui: 'km', ...s }));
  }, settings);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  await page.goto(srv.url + '/', { waitUntil: 'networkidle' });
  if (await page.$(id('gate-code'))) { await page.fill(id('gate-code'), '000000'); await page.keyboard.press('Enter'); }
  await page.waitForSelector(settings.onboarded === false ? id('onboarding') : id('home'), { timeout: 30000 });
  await page.waitForTimeout(600);
  return { ctx, page };
}

async function shot(name, device, settings, act, opts = {}) {
  if (want && !want.includes(name)) return;
  const { ctx, page } = await open(device, settings, opts);
  try {
    if (act) await act(page);
    await page.waitForTimeout(opts.settle ?? 900);
    // JPEG (quality 88): the soft gradients of the design make PNGs 5–10× larger for no visible gain
    const file = join(out, `${name}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 88 });
    made.push(file);
  } catch (e) { console.error(name, e.message); }
  await ctx.close();
}

const startLive = async (page, ms = 6000) => { await page.click(id('main-button')); await page.waitForTimeout(ms); };

// 1–2: home, light and dark (phone, whole page)
await shot('01-home-light', PHONE, { appearance: 'prism' }, null, { full: true });
await shot('02-home-dark', PHONE, { appearance: 'prismDark' }, null, { full: true });
await shot('01b-home-light-en', PHONE, { appearance: 'prism', ui: 'en' }, null);
await shot('02b-home-dark-live', PHONE, { appearance: 'prismDark' }, (p) => startLive(p, 7000));
// 3: text translation (typed through the home quick box)
await shot('03-text', PHONE, { appearance: 'prism' }, async (p) => {
  await p.fill(id('quick-text-input'), 'Where is the nearest pharmacy?');
  await p.click(id('quick-text-go'));
  await p.waitForSelector(id('text-input'), { timeout: 10000 }).catch(() => undefined);
  await p.waitForTimeout(2500);
});
// 4: conversation with the orb / waveform
await shot('04-conversation', PHONE, { appearance: 'prismDark' }, async (p) => { await p.click(id('hub-conversation')); await p.waitForTimeout(800); await p.click(id('main-button')).catch(() => undefined); await p.waitForTimeout(6000); });
// 5: Live media (website screen; the Android app shows the native screen, rendered separately)
await shot('05-live-media', PHONE, { appearance: 'prism' }, async (p) => { await p.click(id('hub-media')); await p.waitForTimeout(800); await p.click(id('main-button')); await p.waitForTimeout(7000); });
await shot('05b-live-media-dark', PHONE, { appearance: 'prismDark' }, async (p) => { await p.click(id('hub-media')); await p.waitForTimeout(800); await p.click(id('main-button')); await p.waitForTimeout(7000); });
// 6: camera translation (Chromium's fake camera)
await shot('06-camera', PHONE, { appearance: 'prismDark' }, async (p) => { await p.click(id('hub-camera')); await p.waitForTimeout(2500); });
// 7: settings (Profile → Appearance with the orb states)
await shot('07-settings', PHONE, { appearance: 'prism' }, async (p) => { await p.click(id('nav-profile')); await p.waitForTimeout(700); }, { full: true });
await shot('07b-appearance-orbs', PHONE, { appearance: 'prism' }, async (p) => { await p.click(id('nav-profile')); await p.waitForTimeout(500); await p.click(id('profile-appearance')); await p.waitForTimeout(1500); }, { full: true });
await shot('07c-appearance-orbs-dark', PHONE, { appearance: 'prismDark' }, async (p) => { await p.click(id('nav-profile')); await p.waitForTimeout(500); await p.click(id('profile-appearance')); await p.waitForTimeout(1500); }, { full: true });
// more screens
await shot('11-library', PHONE, { appearance: 'prism' }, async (p) => { await p.click(id('nav-library')); await p.waitForTimeout(700); });
await shot('12-offline', PHONE, { appearance: 'prismDark' }, async (p) => { await p.click(id('hub-offline')); await p.waitForTimeout(800); });
await shot('13-activity', PHONE, { appearance: 'prismDark' }, async (p) => { await p.click(id('nav-activity')); await p.waitForTimeout(700); });
// 10: desktop and tablet
await shot('10-desktop', DESKTOP, { appearance: 'prism' }, null);
await shot('10b-desktop-dark-live', DESKTOP, { appearance: 'prismDark' }, (p) => startLive(p, 7000));
await shot('10c-tablet', TABLET, { appearance: 'prism' }, null);
await shot('10d-tablet-dark', TABLET, { appearance: 'prismDark' }, null);
// 9: desktop mini window (Chrome/Edge Document Picture-in-Picture). FAKE: an iframe in the page stands in for the
// always-on-top window, and a FAKE sharing dialog supplies computer sound (as in tools/e2e-39.mjs)
const fakeDesktop = () => {
  navigator.mediaDevices.getDisplayMedia = async () => {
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
  Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: { window: null, async requestWindow(o) {
    const f = document.createElement('iframe'); f.id = '__pip';
    f.style.cssText = `position:fixed;right:24px;bottom:24px;width:${o.width}px;height:${o.height}px;z-index:99999;border:0;border-radius:14px;box-shadow:0 18px 48px rgba(16,24,39,.35)`;
    document.body.appendChild(f); await new Promise((r) => setTimeout(r, 0)); return f.contentWindow;
  } } });
};
const mini = async (p) => {
  await p.click(id('hub-media')); await p.waitForTimeout(800); await p.click(id('main-button'));
  await p.waitForSelector(id('mini-player'), { timeout: 20000 }); await p.click(id('mini-player'));
  await p.waitForTimeout(6000);
  await p.frameLocator('#__pip').locator('#o').click(); await p.waitForTimeout(3000);
};
await shot('09-desktop-mini-window-dark', DESKTOP, { appearance: 'prismDark' }, mini, { init: fakeDesktop });
await shot('09b-desktop-mini-window-light', DESKTOP, { appearance: 'prism' }, mini, { init: fakeDesktop });
await shot('14-gate', PHONE, { appearance: 'prism', onboarded: false }, null);

await browser.close();
srv.proc.kill();
console.log(made.join('\n'));
