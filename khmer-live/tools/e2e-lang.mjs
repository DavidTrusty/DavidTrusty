// Targeted end-to-end check of the Khmer / English interface-language switch (3.2).
// AUTOMATED + SIMULATED: headless Chromium on the built PWA, no real phone. See docs/TESTING_REPORT.md.
//   node tools/build-pwa.mjs && node tools/e2e-lang.mjs
// Checks: Khmer default, instant switch without reload, persistence after reload, translation
// settings untouched, Profile and Settings controls in sync, no clipped or overlapping labels.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots', '3.2');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-lang-'));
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
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
  if (await page.waitForSelector(id('simple-to-full'), { timeout: 3000 }).catch(() => null)) await page.click(id('simple-to-full'));
  await page.waitForSelector(id('hub-meeting'));

  check('Khmer is the default interface language', KHMER.test(await page.textContent(id('home-heading'))) && (await page.getAttribute(id('ui-km'), 'aria-checked')) === 'true');
  check('home switch shows "ខ្មែរ | English" next to the profile button', (await page.textContent(id('ui-switch'))) === 'ខ្មែរEnglish' && !!(await page.$(id('hub-profile'))));

  // set some translation settings the switch must not touch
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('khmerlive.settings.v1') || '{}');
    localStorage.setItem('khmerlive.settings.v1', JSON.stringify({ ...s, voice: 'male', partnerLang: 'zh', direction: 'toKhmer' }));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector(id('hub-media'));
  const before = await settings(page);
  for (const [w, h] of [[360, 780], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(400); // let the layout follow the new width
    const p = await layoutProblems(page);
    check(`Khmer home at ${w} px: nothing clipped or overlapping`, p.length === 0, p.join('; '));
  }
  await page.screenshot({ path: join(shots, 'lang-home-km.png') });

  await page.evaluate(() => { window.__noReload = true; });
  await page.click(id('ui-en'));
  const heading = await page.textContent(id('home-heading'));
  check('switching to English updates the home screen at once, without a reload', !KHMER.test(heading) && /[A-Za-z]/.test(heading) && (await page.evaluate(() => window.__noReload)) === true, heading);
  const khmerLeft = await page.evaluate(() => [...document.querySelectorAll('[data-testid="home"] [dir="auto"]')]
    .filter((el) => /[ក-៿]/.test(el.textContent) && !el.closest('[data-testid="ui-switch"]')).map((el) => el.textContent.trim()).slice(0, 5));
  check('no Khmer text left on the English home screen (except the "ខ្មែរ" switch label)', khmerLeft.length === 0, khmerLeft.join(' | '));
  const nav = await page.textContent(id('nav-profile'));
  check('the floating navigation follows the switch', !KHMER.test(nav), nav);
  const after = await settings(page);
  check('the switch changes only the interface language (voice, partner language, direction, source untouched)',
    after.ui === 'en' && withoutUi(after) === withoutUi(before) && after.voice === 'male' && after.partnerLang === 'zh' && after.direction === 'toKhmer');
  for (const [w, h] of [[360, 780], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(400); // let the layout follow the new width
    const p = await layoutProblems(page);
    check(`English home at ${w} px: nothing clipped or overlapping`, p.length === 0, p.join('; '));
  }
  await page.screenshot({ path: join(shots, 'lang-home-en.png') });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector(id('hub-media'));
  check('English is kept after closing and reopening the app', !KHMER.test(await page.textContent(id('home-heading'))) && (await page.getAttribute(id('ui-en'), 'aria-checked')) === 'true');

  await page.click(id('nav-profile'));
  check('Profile has its own Language section, showing English', !!(await page.$(id('profile-language'))) && (await page.getAttribute(`${id('profile-ui-switch')} ${id('ui-en')}`, 'aria-checked')) === 'true');
  let p = await layoutProblems(page);
  check('English Profile: nothing clipped', p.length === 0, p.join('; '));
  await page.screenshot({ path: join(shots, 'lang-profile-en.png') });
  await page.click(`${id('profile-ui-switch')} ${id('ui-km')}`);
  check('switching back to Khmer from Profile works at once', KHMER.test(await page.textContent(id('profile-language'))) && KHMER.test(await page.textContent(id('nav-profile'))));
  p = await layoutProblems(page);
  check('Khmer Profile: nothing clipped', p.length === 0, p.join('; '));
  await page.screenshot({ path: join(shots, 'lang-profile-km.png') });

  await page.click(id('profile-general'));
  check('Profile → Settings shows the same choice (Khmer selected)', (await page.getAttribute(id('ui-km'), 'aria-pressed')) === 'true');
  await page.click(id('ui-en'));
  check('choosing English in Settings switches the Settings screen at once', await page.getByText('App language', { exact: true }).isVisible().catch(() => false));
  p = await layoutProblems(page);
  check('English Settings: nothing clipped', p.length === 0, p.join('; '));
  const final = await settings(page);
  check('translation settings still untouched after three switches', withoutUi(final) === withoutUi(before));
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall language checks passed');
process.exit(failed ? 1 : 0);
