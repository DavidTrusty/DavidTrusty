// v2.0 preview: the single-file preview names ChandyDocument, the calendar works (on-device saving switched on
// with a preview password), and the SIMULATED schedule reading goes review → calendar. Nothing leaves the file.
const { chromium, webkit, devices } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'chandydocument-preview-v2.0.html');
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  for (const [tag, engine, dev] of [['Galaxy Tab S4 · Chromium', chromium, 'Galaxy Tab S4 landscape'], ['iPad Pro 11 · WebKit', webkit, 'iPad Pro 11 landscape']]) {
    const b = await engine.launch(engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const p = await (await b.newContext({ ...devices[dev] })).newPage();
    const errs = [], net = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) net.push(r.url()); });
    await p.goto(FILE);
    await step(`[${tag}] Notice and sign-in screen name ChandyDocument v2.0.0; the schedule reading is said to be simulated`, async () => {
      const t = await p.textContent('.preview-card');
      assert(/ChandyDocument v[23]\.0\.0/.test(t) && /schedule reading/.test(t) && /simulated/i.test(t), t.slice(0, 120));
      await p.click('.preview-card button'); await p.waitForSelector('#app:not([hidden])');
      assert(/ChandyDocument/.test(await p.title()), 'title: ' + await p.title());
    });
    await step(`[${tag}] Calendar: asks for on-device saving first, then opens with month view and the add button`, async () => {
      await p.click('#appnav [data-nav=calendar]');
      assert(await p.isVisible('#cal-need-lib'), 'explains that saving must be on');
      await p.click('#appnav [data-nav=home]');
      await p.click('#lib-enable'); await p.waitForSelector('#dialog:not([hidden])');
      await p.fill('#dialog-input', 'preview-pass-1'); await p.click('#dialog-ok');
      await p.waitForSelector('#lib:not([hidden])', { timeout: 15000 });
      await p.click('#appnav [data-nav=calendar]');
      await p.waitForSelector('#cal-main:not([hidden]) .cal-month, #cal-main:not([hidden]) #cal-body', { timeout: 10000 });
      assert(await p.isVisible('#cal-add'), 'add button');
    });
    await step(`[${tag}] Sample document → read schedule (SIMULATED) → review card with the source quote → added to the calendar`, async () => {
      await p.click('#appnav [data-nav=home]');
      await p.click('#preview-sample');
      await p.waitForSelector('#btn-sched', { state: 'visible', timeout: 20000 });
      await p.click('#btn-sched');
      await p.waitForSelector('.sr-card', { timeout: 20000 });
      const sheet = await p.textContent('#cal-sheet-body');
      assert(/SIMULATED/.test(sheet) && /មិនបានអានឯកសារពិតទេ/.test(sheet), 'labelled simulated: ' + sheet.slice(0, 160));
      assert(await p.$('.sr-f.uncertain'), 'one field highlighted as uncertain');
      await p.click('#sr-add');
      await p.waitForFunction(() => /✓/.test(document.querySelector('#cal-sheet-body h2')?.textContent || ''), null, { timeout: 15000 });
      await p.click('#cal-sheet [data-a=close]');
      await p.click('#btn-new');
      await p.waitForSelector('#home-later', { timeout: 10000 });
      await p.waitForFunction(() => /SIMULATED/.test(document.getElementById('home-sched').textContent), null, { timeout: 10000 });
      return 'meeting shown on the home screen';
    });
    await step(`[${tag}] No network requests and no JavaScript errors`, async () => {
      assert(!net.length, net.slice(0, 3).join(' '));
      assert(!errs.length, errs.slice(0, 3).join(' | '));
    });
    await b.close();
  }
  console.log(`\n${passed}/${passed + failed} passed`);
  process.exit(failed ? 1 : 0);
})();
