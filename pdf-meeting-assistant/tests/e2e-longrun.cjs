// v1.5 endurance test: the activity of a long meeting compressed into a few minutes
// (EMULATED Chromium tablet, mock Claude API). Checks memory, canvases, storage growth,
// save reliability and that nothing is lost. Requires tests/run-local.sh.
// Usage: node tests/e2e-longrun.cjs   (CYCLES=240 by default ≈ 4 h at one action/minute)
const { chromium, devices } = require('playwright');
const path = require('path');
const FIX = path.join(__dirname, 'fixtures');
const CYCLES = +(process.env.CYCLES || 240);
(async () => {
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  const login = async () => { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.notesDirty && !l.saving; }, null, { timeout: 30000 });
  const stats = () => M(async () => { if (window.gc) window.gc(); const e = await navigator.storage.estimate(); return { heap: Math.round(performance.memory.usedJSHeapSize / 1048576), canvases: document.querySelectorAll('canvas').length, dom: document.querySelectorAll('*').length, storage: Math.round(e.usage / 1048576) }; });
  const stroke = (pts, type = 'pen') => M(([pts, type]) => { const el = document.getElementById('viewer'); const ev = (t, [x, y], b) => el.dispatchEvent(new PointerEvent(t, { pointerType: type, pointerId: 3, isPrimary: true, clientX: x, clientY: y, buttons: b, bubbles: true, cancelable: true })); ev('pointerdown', pts[0], 1); pts.slice(1).forEach((p) => ev('pointermove', p, 1)); ev('pointerup', pts[pts.length - 1], 0); }, [pts, type]);
  await page.goto((process.env.BASE || 'http://127.0.0.1:8099/'));
  await login();
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  const ids = [];
  for (const f of ['khmer-textlayer-long.pdf', 'khmer-long.pdf']) {
    await page.setInputFiles('#file-input', path.join(FIX, f));
    await page.waitForFunction((n) => window.__mas.state.doc && window.__mas.state.doc.libId && window.__mas.state.doc.name === n, f, { timeout: 60000 });
    await saved();
    ids.push(await M(() => window.__mas.state.doc.libId));
    if (f !== 'khmer-long.pdf') { await page.click('#btn-new'); await page.waitForSelector('.lib-item'); }
  }
  let cur = 1; const expect = [{ ann: 0, cards: 0 }, { ann: 0, cards: 0 }]; let notesWords = 0, ai = 0, switches = 0, locks = 0, maxSave = 0;
  const base = await stats();
  console.log('start', JSON.stringify(base));
  const samples = [];
  const t0 = Date.now();
  for (let c = 1; c <= CYCLES; c++) {
    if (process.env.TRACE) console.log('c', c, Date.now() - t0);
    const b = await M(() => { const r = document.getElementById('viewer').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, n: window.__mas.viewer.pageCount }; });
    await M((pg) => window.__mas.viewer.goToPage(pg), (c * 7) % b.n);          // read around the document
    await page.waitForTimeout(60);
    // handwriting
    await page.click('#btn-note');
    const y = b.y + b.h * (0.2 + (c % 5) * 0.13);
    await stroke(Array.from({ length: 20 }, (_, i) => [b.x + 80 + i * 14, y + Math.sin(i / 2) * 8]));
    await page.click('#btn-pen');
    expect[cur].ann++;
    // typed notes
    if (c % 3 === 0) { await page.click('#tab-notes'); await page.click('#notes-editor'); await M(() => window.__mas.notes.focusEnd()); const foc = await M(() => document.activeElement && document.activeElement.id); const toast = await M(() => !document.getElementById('toast').hidden && document.getElementById('toast').textContent); if (foc !== 'notes-editor') console.log(`cycle ${c}: editor not focused after tap (active=${foc}, toast=${toast})`); const l0 = await M(() => document.getElementById('notes-editor').innerText.length); await page.keyboard.insertText(` ចំណុច${c}`); const l1 = await M(() => document.getElementById('notes-editor').innerText.length); if (l1 <= l0 || process.env.TRACE) console.log(`cycle ${c}: notes length ${l0} → ${l1}`, JSON.stringify(await M(() => { const s = getSelection(); const ed = document.getElementById('notes-editor'); return { inEd: s.rangeCount ? ed.contains(s.getRangeAt(0).commonAncestorContainer) : null, hidden: document.getElementById('notes').hidden, edRect: ed.getBoundingClientRect().height, ce: ed.isContentEditable, dialog: !document.getElementById('dialog').hidden, lock: !document.getElementById('lock').hidden, loading: !document.getElementById('loading-doc').hidden }; }))); await page.click('#tab-answers'); notesWords++; }
    // an AI question every 12th cycle (paced for the server's 12/minute limit)
    if (c % 12 === 0) {
      const y2 = b.y + b.h * (0.3 + ((c / 12) % 4) * 0.12);
      const n0 = await M(() => document.querySelectorAll('.card').length);
      await stroke(Array.from({ length: 25 }, (_, i) => [b.x + b.w * 0.2 + i * (b.w * 0.5 / 24), y2]));
      await page.waitForFunction((n) => document.querySelectorAll('.card').length > n, n0, { timeout: 3000 }).catch(() => {});   // gesture is recognised ~0.7 s after the stroke
      await page.waitForFunction(() => [...window.__mas.panel.cards.values()].every((c) => c.status === 'done' || c.status === 'error') && window.__mas.state.requests.size === 0, null, { timeout: 40000 });
      // no card may still LOOK busy once it is finished
      const stale = await M(() => [...document.querySelectorAll('.card .spinner')].filter((e) => e.getClientRects().length > 0).length);
      if (stale) { console.log(`FAIL  cycle ${c}: ${stale} visible spinner(s) on finished cards`); process.exitCode = 1; }
      const errs = await M(() => [...window.__mas.panel.cards.values()].filter((c) => c.status === 'error').length);
      if (errs) { console.log(`FAIL  cycle ${c}: ${errs} answer(s) ended in an error`); process.exitCode = 1; }
      const got = await M((n) => document.querySelectorAll('.card .card-foot:not([hidden])').length, n0);
      expect[cur].cards = got; ai++;
      if (process.env.TRACE) console.log('AI', c, 'doc', cur, 'cards', got, JSON.stringify(await M(() => [...window.__mas.panel.cards.values()].map((k) => [k.status, k.sel.page, (k.brief || '').length, k.foot.hidden]))));
      await page.waitForTimeout(5200);
    }
    // switch documents through the library
    if (c % 20 === 0) {
      await saved();
      await page.click('#btn-new'); await page.waitForSelector('.lib-item');
      cur = 1 - cur;
      await page.click(`.lib-item[data-id="${ids[cur]}"] .lib-open`);
      await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pageCount > 50, ids[cur], { timeout: 60000 });
      await page.waitForTimeout(300);
      const got = await M(() => ({ ann: window.__mas.annotations.count, cards: document.querySelectorAll('.card .card-foot:not([hidden])').length }));
      if (process.env.TRACE) console.log('RESTORED', c, 'doc', cur, JSON.stringify(await M(() => [...window.__mas.panel.cards.values()].map((k) => [k.status, k.sel.page, (k.brief || '').length, k.foot.hidden]))));
      if (got.ann !== expect[cur].ann || got.cards !== expect[cur].cards) { console.log(`FAIL  cycle ${c}: restored ${JSON.stringify(got)} expected ${JSON.stringify(expect[cur])}`); process.exitCode = 1; }
      switches++;
    }
    if (c % 60 === 0) { await saved(); await M(() => document.getElementById('btn-lock-now').click()); await page.waitForSelector('#lock:not([hidden])'); await login(); locks++; }
    if (c % 40 === 0) {
      const ts = Date.now(); await M(() => window.__mas.library.markDirty(0)); await saved(); maxSave = Math.max(maxSave, Date.now() - ts);
      const s = await stats(); samples.push(s);
      console.log(`cycle ${c}`, JSON.stringify(s));
    }
  }
  await saved();
  const end = await stats();
  const notes = await M(() => document.getElementById('notes-editor').innerText);
  const stateSize = await M(async (ids) => { const out = []; for (const id of ids) { const r = await new Promise((res) => { const q = window.__mas.library.vault.db.transaction('state').objectStore('state').get(id); q.onsuccess = () => res(q.result); }); out.push(Math.round(r.byteLength / 1024)); } return out; }, ids);
  const heapGrowth = end.heap - base.heap;
  const ok = !errors.length && heapGrowth < 120 && end.canvases <= base.canvases + 12 && (notes.match(/ចំណុច/g) || []).length === notesWords && !process.exitCode;
  if (!ok) console.log('checks:', JSON.stringify({ errors: errors.length, heapGrowth, canv: [base.canvases, end.canvases], exit: process.exitCode }));
  console.log(`\n${CYCLES} cycles in ${Math.round((Date.now() - t0) / 1000)} s: ${expect[0].ann + expect[1].ann} handwriting strokes, ${ai} AI questions, ${notesWords} note entries, ${switches} document switches, ${locks} lock/unlock`);
  console.log(`heap ${base.heap} → ${end.heap} MB (growth ${heapGrowth} MB); canvases ${base.canvases} → ${end.canvases}; DOM nodes ${base.dom} → ${end.dom}; storage ${base.storage} → ${end.storage} MB; saved state per document ${stateSize.join(' / ')} KB; slowest save ${maxSave} ms`);
  const found = (notes.match(/ចំណុច/g) || []).length;
  const vaultNotes = await M(async () => ((await window.__mas.library.vault.kvGet('notes')).html.match(/ចំណុច/g) || []).length);
  const nums = new Set((notes.match(/ចំណុច(\d+)/g) || []).map((x) => +x.replace(/\D/g, '')));
  const missing = []; for (let c = 3; c <= CYCLES; c += 3) if (!nums.has(c)) missing.push(c);
  console.log('missing note entries (cycle numbers):', JSON.stringify(missing)); if (missing.length) console.log('NOTES TEXT:', JSON.stringify(notes.slice(-260)));
  console.log(`note entries typed ${notesWords}, on screen ${found}, in the encrypted library ${vaultNotes}`);
  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(ok ? 'PASS  long-run' : 'FAIL  long-run');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
