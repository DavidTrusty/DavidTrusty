// v1.5 preview: the encrypted library inside the single-file preview (file://, no server).
// WebKit iPhone 15 + Chromium Pixel 7. Usage: PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node preview/test-preview-library.cjs
const { webkit, chromium, devices } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'chandydocument-preview-v2.0.html');
const FIX = path.join(__dirname, '..', 'tests', 'fixtures');
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const errors = [];
  for (const r of [{ tag: 'iPhone 15 · WebKit', engine: webkit, dev: devices['iPhone 15'] }, { tag: 'Pixel 7 · Chromium', engine: chromium, dev: devices['Pixel 7'] }]) {
    const browser = await r.engine.launch(r.engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const ctx = await browser.newContext({ ...r.dev });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
    const page = await ctx.newPage();
    const net = []; page.on('request', (q) => { const u = q.url(); if (!u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('file:')) net.push(u); });
    page.on('pageerror', (e) => errors.push(r.tag + ': ' + e.message));
    const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  [${r.tag}] ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  [${r.tag}] ${name}  — ${e.message.split('\n')[0]}`); } };
    const start = async () => { await page.goto(FILE); if (await page.isVisible('.preview-card')) await page.click('.preview-card button'); await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])'); };
    await start();
    await step('home screen; turn on saving with a chosen password; document saved', async () => {
      assert(await page.isVisible('#lib-consent'), 'permission card');
      await page.click('#lib-enable');
      await page.waitForSelector('#dialog:not([hidden])'); await page.fill('#dialog-input', 'preview-pass-1'); await page.click('#dialog-ok');
      await page.waitForSelector('#lib:not([hidden])', { timeout: 15000 });
      await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 30000 });
      await page.click('#tab-notes'); await page.click('#notes-editor'); await page.keyboard.insertText('កំណត់ត្រាក្នុងកំណែសាកល្បង'); await page.click('#tab-answers');
      await page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.notesDirty && !l.saving; }, null, { timeout: 15000 });
      return 'saved';
    });
    await step('reload the preview → document and notes are still there', async () => {
      await start();
      await page.waitForTimeout(600);
      await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) { await page.fill('#lock-password', 'preview-pass-1'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); }
      await page.waitForSelector('.lib-item', { timeout: 15000 });
      await page.click('.lib-item .lib-open');
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pageCount === 2, null, { timeout: 30000 });
      const notes = await page.evaluate(() => document.getElementById('notes-editor').innerText);
      assert(/កំណត់ត្រាក្នុងកំណែសាកល្បង/.test(notes), notes);
      return 'restored';
    });
    await step('lock → chosen password unlocks, another does not', async () => {
      await page.evaluate(() => document.getElementById('btn-lock-now').click());
      await page.waitForSelector('#lock:not([hidden])');
      await page.fill('#lock-password', 'some-other-text'); await page.click('#lock-submit');
      // the preview has no server, so any text "signs in" — but the saved documents stay locked:
      // the app asks for the password that protects them
      await page.waitForSelector('#dialog:not([hidden])', { timeout: 15000 });
      const still = await page.evaluate(() => !window.__mas.library.active);
      await page.click('#dialog-cancel');
      await page.waitForSelector('#lock', { state: 'hidden' });
      assert(still && await page.isHidden('#lib'), 'wrong password must not open the saved documents');
      await page.evaluate(() => document.getElementById('btn-lock-now').click());
      await page.waitForSelector('#lock:not([hidden])');
      await page.fill('#lock-password', 'preview-pass-1'); await page.click('#lock-submit');
      await page.waitForFunction(() => window.__mas.library.active, null, { timeout: 15000 });
      return 'ok';
    });
    await step('no network requests', async () => { assert(net.length === 0, net.join(',')); return 'offline-only'; });
    await browser.close();
  }
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(`${n - fails}/${n} passed`);
  process.exit(fails || errors.length ? 1 : 0);
})();
