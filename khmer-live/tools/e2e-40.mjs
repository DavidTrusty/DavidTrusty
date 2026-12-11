// Targeted end-to-end checks of 4.0 (offline layer, source labels, back-online, Offline languages screen,
// text-translation options). AUTOMATED + FAKE SERVICE: headless Chromium on the built PWA (php -S); api/text.php
// is answered by a FAKE route in this script (fixed test data, not translations); "offline" is Chromium's own
// offline emulation (navigator.onLine = false + offline event) or an aborted request — not a real phone losing signal.
//   node tools/build-pwa.mjs && node tools/e2e-40.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots', '4.0');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-40-'));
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

const php = await startPhp();
const browser = await chromium.launch();

/** A fresh phone with its own storage; `history` sets the translation-history switch before the app starts. */
async function phone(history, ui = 'en') {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const sent = [];
  let mode = 'answer';
  await page.route('**/api/text.php', async (route) => {
    const b = JSON.parse(route.request().postData() || '{}');
    sent.push(b);
    if (mode === 'abort') return route.abort('internetdisconnected');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ translation: `FAKE[${b.tgtLang}] ${b.text}`, srcLang: 'en', provider: 'fake-e2e' }) });
  });
  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  await page.evaluate(([h, u]) => {
    const s = JSON.parse(localStorage.getItem('khmerlive.settings.v1') || '{}');
    localStorage.setItem('khmerlive.settings.v1', JSON.stringify({ ...s, onboarded: true, historyEnabled: h, ui: u }));
  }, [history, ui]);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector(id('hub-text'));
  return { ctx, page, errors, sent, setMode: (m) => { mode = m; } };
}

async function openText(page) {
  await page.click(id('hub-text'));
  await page.waitForSelector(id('text-input'));
}
async function typeAndWait(page, text, expectVia, timeout = 6000) {
  await page.fill(id('text-input'), '');
  await page.fill(id('text-input'), text);
  return page.waitForSelector(id(`text-via-${expectVia}`), { timeout }).then(() => true, () => false);
}

try {
  // ---- history ON: online answer is remembered, then used offline (labelled) -------------------------------------
  const a = await phone(true);
  await openText(a.page);
  check('options are collapsed below the result (style, typing, explain, confidential)', !(await a.page.$(id('text-register-everyday'))) && !!(await a.page.$(id('text-options'))));
  check('online: answer labelled "Online AI"', await typeAndWait(a.page, 'Good morning', 'online') && (await a.page.textContent(id('text-via-online'))).includes('Online AI'));
  check('online: one request', a.sent.length === 1);
  await a.page.screenshot({ path: join(shots, 'text-online-en.png') });
  await a.page.waitForTimeout(400); // the memory is written after the answer is shown
  await a.page.click(id('tool-back'));

  await a.ctx.setOffline(true);
  await openText(a.page);
  check('offline: a banner says only what is on this device is used, with a link to Offline languages', !!(await a.page.waitForSelector(id('text-offline'), { timeout: 3000 }).catch(() => null)));
  const before = a.sent.length;
  check('offline: the same text is answered from the device, labelled "Cached translation"', await typeAndWait(a.page, 'good morning.', 'cache') && (await a.page.textContent(id('text-translation'))).includes('FAKE[km] Good morning'));
  check('offline: it says this is an earlier translation, not a new one', !!(await a.page.$(id('text-offline-answer'))));
  check('offline: no request was attempted', a.sent.length === before, `${a.sent.length - before} sent`);
  await a.page.screenshot({ path: join(shots, 'text-offline-cached-en.png') });

  await a.page.fill(id('text-input'), 'A brand new sentence');
  await a.page.waitForSelector(id('text-offline-none'), { timeout: 5000 }).catch(() => null);
  check('offline: an unknown text is not invented — it says it will be translated when the internet is back', !!(await a.page.$(id('text-offline-none'))) && !(await a.page.$(id('text-result'))));
  check('offline: still no request', a.sent.length === before);
  await a.page.screenshot({ path: join(shots, 'text-offline-none-en.png') });

  await a.ctx.setOffline(false);
  const back = await a.page.waitForSelector(id('text-via-online'), { timeout: 6000 }).then(() => true, () => false);
  check('back online: the waiting text goes to the online AI by itself, once', back && a.sent.length === before + 1 && a.sent.at(-1).text === 'A brand new sentence');
  check('back online: it says so', !!(await a.page.$(id('text-offline-back'))));
  await a.page.click(id('tool-back'));

  // a request that fails to connect although the browser thinks it is online → device answer, labelled
  await a.page.reload({ waitUntil: 'networkidle' });
  await a.page.waitForSelector(id('hub-text'));
  await openText(a.page);
  a.setMode('abort');
  const n0 = a.sent.length;
  check('connection lost mid-request: answered from the device instead of an error', await typeAndWait(a.page, 'Good morning', 'cache') && !(await a.page.$(id('tool-error'))));
  check('connection lost: exactly one attempt was made (no retry loop)', a.sent.length === n0 + 1, `${a.sent.length - n0}`);
  a.setMode('answer');

  // saved translation → "Saved phrase"
  check('online again: a new text', await typeAndWait(a.page, 'Where is the bank?', 'online'));
  await a.page.click(id('text-save'));
  await a.page.waitForTimeout(400);
  await a.page.click(id('tool-back'));
  await a.ctx.setOffline(true);
  await openText(a.page);
  check('offline: a translation the user saved is labelled "Saved phrase"', await typeAndWait(a.page, 'where is the bank', 'saved'));
  await a.page.click(id('tool-back'));

  // confidential is never remembered
  await a.ctx.setOffline(false);
  await openText(a.page);
  await a.page.click(id('text-options'));
  await a.page.click(id('tool-confidential'));
  check('confidential: translated online', await typeAndWait(a.page, 'Secret plan for Monday', 'online'));
  check('confidential: the collapsed summary would show it (the switch is on)', (await a.page.isChecked(`${id('tool-confidential')} input`)));
  await a.page.waitForTimeout(400);
  await a.page.click(id('tool-back'));
  await a.ctx.setOffline(true);
  await openText(a.page);
  await a.page.fill(id('text-input'), 'Secret plan for Monday');
  await a.page.waitForSelector(id('text-offline-none'), { timeout: 5000 }).catch(() => null);
  check('confidential: not kept on the device (nothing to show offline)', !!(await a.page.$(id('text-offline-none'))));
  await a.page.click(id('tool-back'));
  await a.ctx.setOffline(false);

  // ---- Offline languages screen ----------------------------------------------------------------------------------------
  await a.page.click(id('hub-profile'));
  await a.page.click(id('profile-offline'));
  await a.page.waitForSelector(id('offline-languages'));
  check('Offline languages: reachable from Profile, shows online status', !!(await a.page.$(id('ol-online'))));
  const stats = await a.page.textContent(id('ol-cache-stats'));
  check('Offline languages: cached translations counted with their size', /^[23] translations · \d+(\.\d)? ?(B|KB)/.test(stats), stats);
  check('Offline languages: saved phrases counted', (await a.page.textContent(id('ol-saved'))).includes('· 1'));
  const langs = await a.page.$$eval('[data-testid^="ol-lang-"]', (els) => els.map((e) => e.getAttribute('data-testid')));
  check('Offline languages: the seven priority languages, each with Khmer', JSON.stringify(langs) === JSON.stringify(['ol-lang-en', 'ol-lang-zh', 'ol-lang-fr', 'ol-lang-th', 'ol-lang-vi', 'ol-lang-ja', 'ol-lang-ko']));
  check('Offline languages: says plainly that translation is online only and why there is no offline Khmer model',
    (await a.page.textContent(id('ol-lang-en'))).includes('online only') && (await a.page.textContent(id('ol-why'))).includes('630–900 MB'));
  check('Offline languages: storage used on this device is shown', !!(await a.page.$(id('ol-storage'))));
  await a.page.screenshot({ path: join(shots, 'offline-languages-en.png'), fullPage: true });
  await a.page.click(id('ol-cache-clear'));
  await a.page.waitForSelector(id('ol-cache-cleared'));
  check('Offline languages: cached translations can be deleted', (await a.page.textContent(id('ol-cache-stats'))).startsWith('0 translations'));
  await a.page.click(id('ol-back'));
  check('no page errors (history on)', a.errors.length === 0, a.errors.join(' | '));
  await a.ctx.close();

  // ---- history OFF (the default): nothing is kept ----------------------------------------------------------------------
  const b = await phone(false, 'km');
  await openText(b.page);
  check('history off: translated online', await typeAndWait(b.page, 'Good evening', 'online'));
  check('Khmer interface: the label reads "AI លើអ៊ីនធឺណិត"', (await b.page.textContent(id('text-via-online'))).includes('AI លើអ៊ីនធឺណិត'));
  await b.page.waitForTimeout(400);
  await b.page.screenshot({ path: join(shots, 'text-online-km.png') });
  await b.page.click(id('tool-back'));
  await b.ctx.setOffline(true);
  await openText(b.page);
  await b.page.fill(id('text-input'), 'Good evening');
  await b.page.waitForSelector(id('text-offline-none'), { timeout: 5000 }).catch(() => null);
  check('history off: nothing was kept, so nothing is shown offline', !!(await b.page.$(id('text-offline-none'))));
  await b.page.screenshot({ path: join(shots, 'text-offline-none-km.png') });
  await b.page.click(id('tool-back'));
  await b.page.click(id('hub-profile'));
  await b.page.click(id('profile-offline'));
  await b.page.waitForSelector(id('ol-offline'));
  check('Offline languages (km): offline status and the history hint', (await b.page.textContent(id('ol-cache'))).includes('ប្រវត្តិការបកប្រែ') && (await b.page.textContent(id('ol-cache-stats'))).startsWith('0 '));
  await b.page.screenshot({ path: join(shots, 'offline-languages-km.png'), fullPage: true });
  const idb = await b.page.evaluate(() => Object.keys(localStorage).join(','));
  check('no translated text in localStorage', !idb.includes('Good evening'));
  check('no page errors (history off)', b.errors.length === 0, b.errors.join(' | '));
  await b.ctx.close();
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
