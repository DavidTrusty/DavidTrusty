// v1.6 preview: Compare mode + table of contents inside the single-file preview (file://, no server,
// SIMULATED AI). WebKit iPhone 15 + Chromium Galaxy Tab S4.
// Usage: PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node preview/test-preview-v16.cjs
const { webkit, chromium, devices } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'meeting-assistant-preview-v1.8.html');
const SHOTS = path.join(__dirname, 'screenshots');
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const errors = [];
  for (const r of [{ tag: 'iPhone 15 · WebKit', key: 'iphone', engine: webkit, dev: devices['iPhone 15'], ptr: 'touch' }, { tag: 'Galaxy Tab S4 · Chromium', key: 'tablet', engine: chromium, dev: devices['Galaxy Tab S4 landscape'], ptr: 'pen' }]) {
    const browser = await r.engine.launch(r.engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const ctx = await browser.newContext({ ...r.dev });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} });
    const page = await ctx.newPage();
    const net = []; page.on('request', (q) => { const u = q.url(); if (!u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('file:')) net.push(u); });
    page.on('pageerror', (e) => errors.push(r.tag + ': ' + e.message));
    const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  [${r.tag}] ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  [${r.tag}] ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
    const M = (fn, a) => page.evaluate(fn, a);
    const stroke = (pts) => M(([pts, type]) => { const el = document.getElementById('viewer'); const ev = (t, [x, y], b) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: 3, isPrimary: true, clientX: x, clientY: y, buttons: b, width: type === 'touch' ? 40 : 1, height: type === 'touch' ? 40 : 1, bubbles: true, cancelable: true })); ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0); }, [pts, r.ptr]);
    const line = (x0, y0, x1, y1) => Array.from({ length: 25 }, (_, i) => [x0 + (x1 - x0) * i / 24, y0 + (y1 - y0) * i / 24]);
    const underline = async (pg, nth) => {
      const q = await M(async ([pg, nth]) => { const v = window.__mas.viewer; const m = await v.getTextModel(pg); const l = m.lines.filter((x) => x.text.length > 45)[nth]; v.scrollToRect(pg, { x0: 0, y0: l.y0 / m.hPts - 0.02, x1: 1, y1: l.y1 / m.hPts }, 0.5); await new Promise((r) => setTimeout(r, 250)); const b = v.pages[pg].el.getBoundingClientRect(); return { x0: b.left + l.x0 / m.wPts * b.width, x1: b.left + l.x1 / m.wPts * b.width, y1: b.top + l.y1 / m.hPts * b.height }; }, [pg, nth]);
      await stroke(line(q.x0 + 2, q.y1 + 2, q.x1 - 2, q.y1 + 2));
    };
    await page.goto(FILE);
    await step('Preview notice names v1.8.0 and says AI (including comparison) is simulated', async () => {
      const t = await page.textContent('.preview-card');
      assert(/v1\.8\.0/.test(t) && /simulated/i.test(t) && /ប្រៀបធៀប/.test(t), t.slice(0, 80));
      await page.click('.preview-card button');
      await page.waitForSelector('#app:not([hidden])');
    });
    await step('Sample document opens from the home screen (marked “not an official document”)', async () => {
      await page.click('#preview-sample');
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pageCount === 3 && window.__mas.indexer.complete, null, { timeout: 30000 });
      const t = await M(async () => (await window.__mas.viewer.getTextModel(0)).fullText.slice(0, 90));
      assert(/មិនមែនជាឯកសារផ្លូវការ/.test(t), t);
      return '3 pages';
    });
    await step('មាតិកា: headings detected locally, hierarchy, search, jump', async () => {
      await page.click('#btn-search'); await page.click('button[data-tab="toc"]');
      await page.waitForSelector('#toc-tree .toc-item');
      const info = await M(() => { const e = window.__mas.nav.tocEntries(); return { n: e.length, chapters: e.filter((x) => /^ជំពូកទី/.test(x.label)).length, arts: e.filter((x) => /^ប្រការ/.test(x.label)).length, title: (document.querySelector('.toc-doc') || {}).textContent || '' }; });
      assert(info.n === 14 && info.chapters === 3 && info.arts === 8, JSON.stringify(info));
      assert(/ប្រកាស ស្តីពី/.test(info.title), 'title: ' + info.title);
      await page.fill('#toc-search', 'អវសាន'); await page.waitForTimeout(450);
      await page.click('#toc-tree .toc-row >> nth=0'); await page.waitForTimeout(400);
      const pg = await M(() => window.__mas.viewer.currentPage);
      assert(pg === 2, 'jumped to page ' + (pg + 1));
      if (await page.isVisible('#nav')) await page.click('#nav-close');
      await page.screenshot({ path: path.join(SHOTS, `preview16-${r.key}-toc.png`) }).catch(() => {});
      return `${info.n} headings (3 chapters, 2 sections, 8 articles + title); “អវសានប្បញ្ញត្តិ” → page 3`;
    });
    await step('Compare: A (blue) → no answer yet → B (red) → one simulated comparison, labelled SIMULATED', async () => {
      await page.click('#btn-compare');
      await underline(0, 2);
      await page.waitForFunction(() => window.__mas.compare.status === 'b');
      await page.waitForTimeout(1200);
      assert(await page.locator('.card-compare').count() === 0, 'nothing produced after A only');
      const msg = await page.textContent('#cmp-msg');
      assert(/ជ្រើសរើសខ្លឹមសារ B/.test(msg), msg);
      await underline(1, 1);
      await page.waitForFunction(() => window.__mas.compare.status === 'done', null, { timeout: 20000 });
      const c = await M(() => { const el = document.querySelector('.card-compare'); return { text: el.querySelector('.card-body').textContent, heads: [...el.querySelectorAll('.card-body h3')].map((h) => h.textContent), rows: el.querySelectorAll('.card-body table tr').length, n: window.__mas.compare.requestCount, marks: window.__mas.compare.marks().map((m) => m.tone + m.page).join(','), wa: el.querySelector('.cmp-a .cmp-where').textContent, wb: el.querySelector('.cmp-b .cmp-where').textContent }; });
      assert(/SIMULATED/.test(c.text) && /មិនមែនជាការវិភាគរបស់ Claude/.test(c.text), 'labelled simulated');
      assert(c.heads.length === 6 && c.rows >= 4, `sections ${c.heads.length}, table rows ${c.rows}`);
      assert(c.n === 1 && c.marks === 'a0,b1', `requests ${c.n}, marks ${c.marks}`);
      await page.screenshot({ path: path.join(SHOTS, `preview16-${r.key}-compare.png`) }).catch(() => {});
      return `A: ${c.wa} · B: ${c.wb}; 6 sections + table; 1 simulated request`;
    });
    await step('Tap A returns to passage A; new comparison clears the bar; nothing left the device', async () => {
      await page.click('#cmp-bar [data-c="go-a"]'); await page.waitForTimeout(300);
      assert(await M(() => window.__mas.viewer.currentPage) === 0, 'back at A');
      await page.click('#cmp-bar [data-c="new"]');
      assert(await M(() => window.__mas.compare.status) === 'a', 'ready for a new comparison');
      assert(net.length === 0, 'network requests: ' + net.slice(0, 3).join(', '));
      return '0 network requests';
    });
    await browser.close();
  }
  n++; if (errors.length) { fails++; console.log('FAIL  page errors: ' + errors.slice(0, 3).join(' | ')); } else console.log('PASS  no JavaScript errors');
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})();
