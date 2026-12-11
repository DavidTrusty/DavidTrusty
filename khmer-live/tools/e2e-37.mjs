// Targeted end-to-end checks of 3.7 (translation styles, text translation, personal dictionary).
// AUTOMATED + FAKE SERVICE: headless Chromium on the built PWA (php -S), with api/text.php answered by a FAKE
// route in this script (no AI provider is called; the answers below are fixed test data, not translations).
//   node tools/build-pwa.mjs && node tools/e2e-37.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'release', 'khmerlive');
const shots = join(root, 'docs', 'screenshots', '3.7');
mkdirSync(shots, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'kl-37-'));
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
try {
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  /** every body the page sent to text.php */
  const sent = [];
  await page.route('**/api/text.php', async (route) => {
    const b = JSON.parse(route.request().postData() || '{}');
    sent.push(b);
    const short = b.alternatives;
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        translation: `FAKE[${b.tgtLang}] ${b.text}`, srcLang: 'en', provider: 'fake-e2e',
        ...(short ? { alternatives: [{ text: `FAKE-ALT ${b.text}`, meaning: 'FAKE meaning' }] } : {}),
        ...(b.romanize ? { romanization: 'FAKE romanisation' } : {}),
      }),
    });
  });

  await page.goto(php.url + '/', { waitUntil: 'networkidle' });
  if (await page.waitForSelector(id('onboarding-start'), { timeout: 8000 }).catch(() => null)) await page.click(id('onboarding-start'));
  await page.waitForSelector(id('hub-text'));

  // ---- personal dictionary (Profile → dictionary): add, edit, search -------------------------------------
  await page.click(id('hub-profile')).catch(() => page.click(id('nav-profile')));
  await page.click(id('profile-dictionary'));
  await page.fill(id('dict-src'), 'Elysee');
  await page.fill(id('dict-km'), 'វិមាន');
  await page.click(id('dict-save'));
  await page.click(id('dict-edit-0'));
  check('dictionary: tapping a term fills the form for editing', (await page.inputValue(id('dict-src'))) === 'Elysee' && !!(await page.$(id('dict-cancel'))));
  await page.fill(id('dict-km'), 'វិមានអេលីហ្សេ');
  await page.click(id('dict-save'));
  check('dictionary: the edit replaces the term (no duplicate)', (await page.textContent(id('dict-term-0'))).includes('វិមានអេលីហ្សេ') && !(await page.$(id('dict-term-1'))));
  for (const [s, k] of [['Senate', 'ព្រឹទ្ធសភា'], ['ASEAN', 'អាស៊ាន'], ['Ministry', 'ក្រសួង'], ['Governor', 'អភិបាល'], ['Embassy', 'ស្ថានទូត'], ['Treaty', 'សន្ធិសញ្ញា']]) {
    await page.fill(id('dict-src'), s); await page.fill(id('dict-km'), k); await page.click(id('dict-save'));
  }
  await page.fill(id('dict-search'), 'asean');
  const visible = await page.$$eval('[data-testid^="dict-term-"]', (els) => els.length);
  check('dictionary: search narrows a longer list', visible === 1 && (await page.textContent('[data-testid^="dict-term-"]')).includes('អាស៊ាន'));
  await page.fill(id('dict-search'), 'zzzz');
  check('dictionary: a search with no match says so', !!(await page.$(id('dict-nomatch'))));
  await page.screenshot({ path: join(shots, 'dictionary.png') });
  await page.click(id('dictionary-back'));
  await page.click(id('nav-home'));

  // ---- text translation ---------------------------------------------------------------------------------------
  await page.click(id('hub-text'));
  await page.waitForSelector(id('text-input'));
  // 4.0: style and switches sit under "Options" (collapsed) below the result
  check('text (4.0): options are collapsed and summarised (Natural · translate while typing)', /Natural|ធម្មជាតិ/.test(await page.textContent(id('text-options-summary')).catch(() => '')));
  await page.click(id('text-options'));
  check('text: Natural is the default style, with Formal, Casual and Literal', (await page.getAttribute(id('text-register-everyday'), 'aria-pressed')) === 'true');
  check('text: four styles offered', !!(await page.$(id('text-register-formal'))) && !!(await page.$(id('text-register-casual'))) && !!(await page.$(id('text-register-literal'))));
  check('text: translate-while-typing is on by default', (await page.getAttribute(`${id('text-auto')} input`, 'aria-checked').catch(() => null)) !== 'false' && (await page.isChecked(`${id('text-auto')} input`)));

  await page.type(id('text-input'), 'Hello at the Elysee', { delay: 40 });
  await page.waitForTimeout(400);
  check('text: no request while still typing (debounce)', sent.length === 0, `${sent.length} sent`);
  await page.waitForSelector(id('text-translation'), { timeout: 5000 });
  check('text: one request after the pause, translated automatically', sent.length === 1 && (await page.textContent(id('text-translation'))).includes('FAKE[km] Hello at the Elysee'));
  check('text: only the dictionary terms used in the text are sent', sent[0]?.glossary === 'Elysee = វិមានអេលីហ្សេ', JSON.stringify(sent[0]?.glossary));
  check('text: Natural ("everyday") style sent; alternatives asked for a short phrase; no romanisation for Khmer',
    sent[0]?.register === 'everyday' && sent[0]?.alternatives === true && sent[0]?.romanize === false);
  check('text: alternatives with their meaning are shown', (await page.textContent(id('text-alts'))).includes('FAKE meaning'));
  await page.click(id('text-alt-0'));
  check('text: an alternative can be chosen as the translation', (await page.textContent(id('text-translation'))).startsWith('FAKE-ALT'));

  // the language picker: search, pick, then it is offered as a recent language
  await page.click(id('text-tgt-more'));
  await page.waitForSelector(id('text-tgt-picker'));
  await page.fill(id('text-tgt-search'), 'jap');
  check('text: the language list is searchable', (await page.$$('[data-testid^="text-tgt-pick-"]')).length === 1);
  await page.fill(id('text-tgt-search'), 'zzz');
  check('text: a search with no language says so', !!(await page.$(id('text-tgt-nomatch'))));
  await page.fill(id('text-tgt-search'), 'Chinese');
  await page.screenshot({ path: join(shots, 'language-picker.png') });
  await page.click(id('text-tgt-pick-zh'));
  await page.waitForFunction(() => document.querySelector('[data-testid="text-roman"]'), null, { timeout: 5000 }).catch(() => null);
  check('text: changing the language translates again by itself, with romanisation for Chinese',
    sent.length === 2 && sent[1].tgtLang === 'zh' && sent[1].romanize === true && (await page.textContent(id('text-roman'))) === 'FAKE romanisation');
  check('text: the chosen language now has its own pill', (await page.getAttribute(id('text-tgt-zh'), 'aria-pressed')) === 'true');

  // going back to a text already translated costs no request (in-memory cache)
  await page.click(id('text-tgt-km'));
  await page.waitForTimeout(1700);
  check('text: returning to an earlier language/text is answered from memory (no request)', sent.length === 2, `${sent.length} sent`);
  await page.screenshot({ path: join(shots, 'text-result.png') });

  // auto translation off: typing sends nothing until Translate is pressed
  await page.click(id('text-auto'));
  await page.fill(id('text-input'), 'Something else entirely');
  await page.waitForTimeout(1800);
  check('text: with translate-while-typing off, nothing is sent until Translate', sent.length === 2, `${sent.length} sent`);
  await page.click(id('tool-translate'));
  await page.waitForFunction(() => document.querySelector('[data-testid="text-translation"]')?.textContent.includes('Something else'), null, { timeout: 5000 }).catch(() => null);
  check('text: Translate sends one request', sent.length === 3 && sent[2].alternatives === true && !sent[2].glossary);
  await page.click(id('tool-back'));

  // preferences survive a reload (codes and switches only)
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector(id('hub-text'));
  await page.click(id('hub-text'));
  await page.waitForSelector(id('text-input'));
  await page.click(id('text-options'));
  check('text: recent language and the typing switch are remembered after reload',
    !!(await page.$(id('text-tgt-zh'))) && !(await page.isChecked(`${id('text-auto')} input`)));
  const stored = await page.evaluate(() => localStorage.getItem('kl.textPrefs.v1') || '');
  check('text: the stored preferences hold no text', !stored.includes('Hello') && !stored.includes('Something'));
  await page.click(id('tool-back'));

  // ---- settings: four styles, Natural default -------------------------------------------------------------------
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('khmerlive.settings.v1') || '{}'));
  check('settings: the saved style is Natural ("everyday") unless changed', (s.register ?? 'everyday') === 'everyday');
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  php.proc.kill();
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
