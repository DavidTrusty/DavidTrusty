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
  await page.click(`${id('simple-settings')},${id('nav-profile')}`);
  await page.click(id('profile-general'));
  await page.fill(id('access-code'), '000000');
  await page.click(id('connect'));
  await page.waitForFunction((sel) => /បានភ្ជាប់|Connected/.test(document.querySelector(sel)?.textContent ?? ''), id('conn-status'), { timeout: 8000 });
  await page.click(id('settings-close'));
  await page.click(id('nav-home'));
}
const visible = (page, t) => page.locator(id(t)).first().isVisible().catch(() => false);
try {
  // ---- 1. guided setup: recommended path → Simple mode
  {
    const { ctx, page, errors } = await fresh();
    check('first start shows the guided setup with Khmer selected', !!(await page.waitForSelector(id('onboarding'), { timeout: 8000 }).catch(() => null)) && (await page.getAttribute(id('ob-ui-km'), 'aria-checked')) === 'true');
    await page.click(id('ob-ui-en'));
    check('choosing English in setup switches the setup at once', (await page.textContent(id('ob-title'))) === 'Choose a language');
    await page.click(id('ob-ui-km'));
    await page.click(id('ob-next'));
    check('step 2: Simple mode is preselected and marked recommended', (await page.getAttribute(id('ob-mode-simple'), 'aria-checked')) === 'true' && KHMER.test(await page.textContent(id('ob-mode-simple'))));
    await page.click(id('ob-next'));
    check('step 3: voice choice with a preview button', !!(await page.$(id('ob-voice-female'))) && !!(await page.$(id('ob-voice-listen'))));
    await page.click(id('ob-voice-male'));
    await page.click(id('ob-next'));
    await page.click(id('ob-mic-test'));
    const micResult = await page.waitForSelector(`${id('ob-mic-ok')},${id('ob-mic-no')}`, { timeout: 8000 }).catch(() => null);
    check('step 4: microphone permission and level test gives a clear answer (fake microphone)', !!micResult);
    await page.click(id('ob-next'));
    check('step 5: headphone check', !!(await page.$(id('ob-hp-listen'))));
    await page.click(id('ob-next'));
    for (const [w, h] of [[360, 780], [390, 844]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(300); const p = await layoutProblems(page); check(`setup (last step) at ${w} px: nothing clipped`, p.length === 0, p.join('; ')); }
    await page.click(id('ob-finish'));
    await page.waitForSelector(id('simple-home'), { timeout: 8000 });
    const st = await settings(page);
    check('setup ends in Simple mode with the chosen voice saved', st.uiMode === 'simple' && st.voice === 'male' && st.onboarded === true);
    check('Simple mode shows the three large actions, the orb and the Start button', await visible(page, 'hub-interpreter') && await visible(page, 'hub-media') && await visible(page, 'hub-conversation') && await visible(page, 'orb') && await visible(page, 'main-button'));
    check('Simple mode hides the advanced sections', !(await page.$(id('hub-meeting'))) && !(await page.$(id('hub-camera'))) && !(await page.$(id('nav-library'))));
    check('Simple mode shows microphone and connection status', await visible(page, 'mic-status') && await visible(page, 'conn'));
    check('no page errors in setup', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 2. Simple ⇄ Full without losing a running translation; persistence; language
  {
    const { ctx, page, errors } = await fresh();
    await page.click(id('onboarding-start'));
    await page.waitForSelector(id('simple-home'));
    check('Skip in setup keeps the recommended Simple mode', (await settings(page)).uiMode === 'simple');
    for (const ui of ['km', 'en']) {
      if (ui === 'en') await page.click(id('ui-en'));
      for (const [w, h] of [[360, 780], [390, 844]]) {
        await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400);
        const p = await layoutProblems(page);
        check(`Simple home ${ui} at ${w} px: nothing clipped or overlapping`, p.length === 0, p.join('; '));
      }
      await page.screenshot({ path: join(shots, `simple-home-${ui}.png`) });
    }
    const before = await settings(page);
    check('language switch in Simple mode leaves translation settings alone', before.ui === 'en' && before.voice === 'female' && before.mode === 'tv');
    await page.click(id('ui-km'));
    await signIn(page);
    await page.waitForSelector(id('simple-home'));
    await page.evaluate(() => { window.__noReload = true; });
    await page.click(id('main-button'));
    await page.waitForFunction(() => document.querySelector('[data-testid="main-button-label"]')?.textContent === 'បញ្ឈប់ការបកប្រែ', null, { timeout: 15000 });
    await page.waitForSelector(id('simulated-banner'), { timeout: 15000 }).catch(() => null);
    check('one tap in Simple mode starts translating right there (simulated)', await visible(page, 'simulated-banner'));
    await page.click(id('simple-to-full'));
    check('switching to Full mode is instant and keeps the running translation', await visible(page, 'hub-meeting') && (await page.textContent(id('main-button-label'))) === 'បញ្ឈប់ការបកប្រែ' && (await page.evaluate(() => window.__noReload)) === true);
    await page.screenshot({ path: join(shots, 'full-home-km.png') });
    await page.click(id('hub-to-simple'));
    check('…and back to Simple, still translating', await visible(page, 'simple-home') && (await page.textContent(id('main-button-label'))) === 'បញ្ឈប់ការបកប្រែ');
    await page.click(id('main-button'));
    await page.click(id('simple-settings'));
    check('Settings from Simple mode open Profile with the mode switch', !!(await page.waitForSelector(id('profile-mode'), { timeout: 5000 }).catch(() => null)));
    await page.click(id('mode-full'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector(`${id('home')},${id('profile')}`);
    check('the chosen mode is remembered after reopening', (await settings(page)).uiMode === 'full');
    check('no page errors while switching', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---- 3. live media controls: delay, skip, voice speed/volume, unplug setting, diagnostics
  {
    const { ctx, page, errors } = await fresh();
    await page.click(id('onboarding-start'));
    await page.click(id('simple-to-full'));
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
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall 3.3 checks passed');
process.exit(failed ? 1 : 0);
