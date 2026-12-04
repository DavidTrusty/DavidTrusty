// v1.5 library on the iPad / iPhone engine (Playwright WebKit, EMULATED iPad Pro 11 and
// iPhone 15 — not physical devices). No AI calls. Requires tests/run-local.sh.
// Usage: PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node tests/e2e-library-ipad.cjs
const { webkit, devices } = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const browser = await webkit.launch();
  const errors = [];
  for (const dev of (process.env.DEVS || 'iPad Pro 11,iPad Pro 11 landscape,iPhone 15').split(',')) {
    const ctx = await browser.newContext({ ...devices[dev], acceptDownloads: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
    let page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(dev + ': ' + e.message));
    const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  [${dev}] ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  [${dev}] ${name}  — ${e.message.split('\n').slice(0, 2).join(' / ')}`); } };
    const M = (fn, a) => page.evaluate(fn, a);
    const login = async () => { await page.waitForSelector('#lock:not([hidden])'); await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden', timeout: 20000 }); };
    const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.notesDirty && !l.saving; }, null, { timeout: 20000 });
    const draw = (mode) => M((mode) => { const el = document.getElementById('viewer'); const r = el.getBoundingClientRect(); const ev = (t, x, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'touch', pointerId: 5, isPrimary: true, clientX: x, clientY: y, buttons: b, width: 40, height: 40, bubbles: true, cancelable: true })); const y = r.top + r.height * 0.5; ev('pointerdown', r.left + r.width * 0.25, y, 1); for (let i = 1; i < 20; i++) ev('pointermove', r.left + r.width * (0.25 + i * 0.02), y + i, 1); ev('pointerup', r.left + r.width * 0.65, y + 20, 0); }, mode);
    await page.goto((process.env.BASE || 'http://127.0.0.1:8099/'));
    await login();
    let ids = [];
    await step('permission → library on; PDF and Word document saved', async () => {
      await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
      for (const f of ['khmer-textlayer-long.pdf', 'docs/khmer-meeting.docx']) {
        await page.setInputFiles('#file-input', path.join(FIX, f));
        await page.waitForFunction((nm) => window.__mas.state.doc && window.__mas.state.doc.libId && window.__mas.state.doc.name === nm, path.basename(f), { timeout: 60000 });
        await saved(); ids.push(await M(() => window.__mas.state.doc.libId));
      }
      return '2 documents';
    });
    await step('handwriting + bookmark + Khmer notes on the Word document are saved; reload restores them', async () => {
      await page.click('#btn-note'); await draw(); await page.waitForTimeout(700); await page.click('#btn-pen');
      await M(() => window.__mas.viewer.goToPage(2)); await page.waitForTimeout(400);
      await M(() => window.__mas.nav.toggleBookmark());
      await page.click('#tab-notes'); await page.click('#notes-editor'); await page.keyboard.insertText('កំណត់ត្រាលើ iPad'); await page.click('#tab-answers');
      await saved();
      await page.reload();
      await page.waitForSelector('#app:not([hidden]), #lock:not([hidden])'); await page.waitForTimeout(600);
      await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) await login();
      await page.waitForSelector('.lib-item');
      const tb = await M(() => document.querySelector('.toolbar').scrollWidth <= innerWidth + 1);
      await page.click(`.lib-item[data-id="${ids[1]}"] .lib-open`);
      await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pageCount >= 3, ids[1], { timeout: 60000 });
      await page.waitForTimeout(800);
      const s = await M(() => ({ page: window.__mas.viewer.currentPage, ann: window.__mas.annotations.count, bm: window.__mas.nav.bookmarks.length, notes: document.getElementById('notes-editor').innerText.trim(), kind: window.__mas.viewer.kind, tb: document.querySelector('.toolbar').scrollWidth <= innerWidth + 1 }));
      assert(s.ann === 1 && s.bm === 1 && /iPad/.test(s.notes) && s.kind === 'html' && s.page >= 1 && s.tb && tb, JSON.stringify(s));
      return `Word doc restored at page ${s.page + 1}: 1 stroke, 1 bookmark, notes`;
    });
    await step('lock → password → same state; wrong password refused', async () => {
      await M(() => document.getElementById('btn-lock-now').click());
      await page.waitForSelector('#lock:not([hidden])');
      await page.fill('#lock-password', 'wrong-pass-1'); await page.click('#lock-submit');
      await page.waitForFunction(() => document.getElementById('lock-msg').textContent.length > 0);
      await login();
      // v3.1: the wrong password above is reported after signing in (security alert, tested in e2e-sechistory); acknowledge it
      await page.waitForFunction(() => !document.getElementById('dialog').hidden, null, { timeout: 5000 });
      await page.click('#dialog-cancel');
      const s = await M(() => ({ ann: window.__mas.annotations.count, active: window.__mas.library.active }));
      assert(s.ann === 1 && s.active, JSON.stringify(s));
      return 'ok';
    });
    await step('backup → delete all → restore', async () => {
      await page.click('#btn-settings');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btn-backup')]);
      const f = path.join(os.tmpdir(), `ipad-${n}.masbackup`); fs.copyFileSync(await dl.path(), f);
      await page.click('#dialog-ok');
      await page.click('#btn-lib-disable'); await page.click('#dialog-ok');
      await page.waitForFunction(() => !window.__mas.library.exists);
      await page.setInputFiles('#restore-input', f);
      await page.waitForSelector('#dialog:not([hidden])');
      if (await page.isVisible('#dialog-input') && /បើក|Turn on/.test(await page.textContent('#dialog-title'))) { await page.fill('#dialog-input', PW); await page.click('#dialog-ok'); }
      await page.waitForFunction(() => window.__mas.library.active && !document.getElementById('dialog').hidden && document.getElementById('dialog-input').value === '', null, { timeout: 20000 });
      await page.fill('#dialog-input', PW); await page.click('#dialog-ok');
      // the two backed-up documents come back (the document still open on screen was saved again when
      // the library was switched back on, so it may be listed in addition)
      await page.waitForFunction((ids) => ids.every((id) => window.__mas.library.docs.some((d) => d.id === id)), ids, { timeout: 90000 });
      const body = await page.textContent('#dialog-body');
      assert(/២/.test(body), body);
      await page.click('#dialog-ok'); await page.click('#settings-close');
      return `backup ${(fs.statSync(f).size / 1048576).toFixed(1)} MB restored`;
    });
    await ctx.close();
  }
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(`${n - fails}/${n} passed`);
  await browser.close();
  process.exit(fails || errors.length ? 1 : 0);
})();
