// v1.6 — heading detection in the real app + the hierarchical មាតិកា panel.
// EMULATED: Chromium (Galaxy Tab S4 profile) or WebKit (iPhone profile), MOCK Claude API.
// Not a physical device, not the live API. Requires tests/run-local.sh.
//   node tests/e2e-outline.cjs
//   ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-outline.cjs
const pw = require('playwright');
const fs = require('fs');
const path = require('path');

const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || (ENGINE === 'webkit' ? 'iPhone 15' : 'Galaxy Tab S4 landscape');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const FIX = path.join(__dirname, 'fixtures');
const OUT = path.join(FIX, 'outline');
const SHOTS = path.join(__dirname, '..', 'docs', 'screenshots');
const TAG = ENGINE === 'webkit' ? 'iphone' : 'tablet';
const results = []; let fails = 0;
const report = {};
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 12).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const mock = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).length : 0; };
const squash = (s) => String(s || '').normalize('NFC').replace(/[\s​‌‍.\-–—:៖។]+/g, '');

/** Compare detected headings with the labelled ones. Word documents repaginate, so pages are only compared for PDFs. */
function score(outline, truth, usePages) {
  const used = new Set(); let tp = 0; const missed = [];
  for (const t of truth) {
    const want = squash(t.label + t.title).slice(0, 18);
    const j = outline.findIndex((e, k) => !used.has(k) && (!usePages || e.page === t.page) && squash(e.label + e.title).startsWith(want));
    if (j >= 0) { used.add(j); tp++; t._m = outline[j]; } else missed.push(t);
  }
  const fp = outline.filter((_, k) => !used.has(k));
  const m = truth.filter((t) => t._m); let rel = 0;
  for (let i = 1; i < m.length; i++) if (Math.sign(m[i].level - m[i - 1].level) === Math.sign(m[i]._m.level - m[i - 1]._m.level)) rel++;
  return { expected: truth.length, detected: outline.length, correct: tp, falsePositives: fp.length, missed: missed.length, precision: outline.length ? tp / outline.length : 1, recall: truth.length ? tp / truth.length : 1, nesting: m.length > 1 ? rel / (m.length - 1) : 1, fpList: fp.map((e) => `${e.label} ${e.title}`.trim().slice(0, 50)), missedList: missed.map((e) => `${e.label} ${e.title}`.trim().slice(0, 50)) };
}
const pct = (x) => (x * 100).toFixed(1) + '%';

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, arg) => page.evaluate(fn, arg);
  const openNew = async (file) => {
    const prev = await M(() => (window.__mas && window.__mas.state.doc ? window.__mas.state.doc.docId : null));
    await page.setInputFiles('#file-input', file);
    await page.waitForFunction((prev) => window.__mas && window.__mas.state.doc && window.__mas.state.doc.docId !== prev && window.__mas.viewer.pages.length, prev, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.indexer.complete, null, { timeout: 180000 });
  };
  const toc = () => M(() => window.__mas.nav.tocEntries().map((e) => ({ level: e.level, label: e.label, title: e.title, page: e.page, source: e.source, docTitle: !!e.docTitle, id: e.id })));
  const openToc = async () => {
    if (!(await page.isVisible('#nav'))) await page.click('#btn-search');
    if (await page.getAttribute('button[data-tab="toc"]', 'aria-selected') !== 'true') await page.click('button[data-tab="toc"]');
  };
  const closeNav = async () => { if (await page.isVisible('#nav')) await page.click('#nav-close'); };
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 20000 });

  await step(`[${DEVICE}] Sign in and switch on the encrypted library`, async () => {
    await page.goto(BASE);
    await page.fill('#lock-password', 'meeting-pass-2026');
    await page.click('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden' });
    await page.click('#lib-enable');
    await page.waitForSelector('#lib:not([hidden])');
  });

  // ------------------------------------------------------------ accuracy in the real app
  for (const name of ['guideline', 'report', 'circular']) {
    await step(`Heading detection in the app — ${name}.pdf vs labelled headings`, async () => {
      const truth = JSON.parse(fs.readFileSync(path.join(OUT, `${name}-truth.json`), 'utf8')).headings;
      const n0 = mock();
      await openNew(path.join(OUT, `${name}.pdf`));
      const s = score(await toc(), truth, true);
      report[`${name}.pdf`] = s;
      assert(mock() === n0, 'heading detection must not call the AI');
      assert(s.precision >= 0.9 && s.recall >= 0.9, `precision ${pct(s.precision)} recall ${pct(s.recall)}; false+ ${s.fpList.join(' | ')}; missed ${s.missedList.join(' | ')}`);
      return `expected ${s.expected}, detected ${s.detected}, correct ${s.correct}, false+ ${s.falsePositives}, missed ${s.missed}, nesting ${pct(s.nesting)}; 0 AI requests`;
    });
  }
  for (const name of ['guideline', 'report', 'circular']) {
    await step(`Heading detection in the app — ${name}.docx (Word) vs labelled headings`, async () => {
      const truth = JSON.parse(fs.readFileSync(path.join(OUT, `${name}-truth.json`), 'utf8')).headings;
      await openNew(path.join(OUT, `${name}.docx`));
      const s = score(await toc(), truth, false);
      report[`${name}.docx`] = s;
      assert(s.precision >= 0.8 && s.recall >= 0.8, `precision ${pct(s.precision)} recall ${pct(s.recall)}; false+ ${s.fpList.join(' | ')}; missed ${s.missedList.join(' | ')}`);
      return `expected ${s.expected}, detected ${s.detected}, correct ${s.correct}, false+ ${s.falsePositives} ${s.fpList.length ? '[' + s.fpList.join(' | ') + ']' : ''}, missed ${s.missed} ${s.missedList.length ? '[' + s.missedList.join(' | ') + ']' : ''}, nesting ${pct(s.nesting)}`;
    });
  }

  // held-out document (written by hand after the detector was finished; see docs/HEADING-ACCURACY.md)
  for (const ext of ['pdf', 'docx']) {
    await step(`Held-out prakas.${ext}: chapters / sections / ប្រការ, three-line centred title, lists, table, signature block`, async () => {
      const truth = JSON.parse(fs.readFileSync(path.join(FIX, 'heldout', 'prakas-truth.json'), 'utf8')).headings;
      await openNew(path.join(FIX, 'heldout', `prakas.${ext}`));
      const s = score(await toc(), truth, false);
      report[`heldout prakas.${ext}`] = s;
      assert(s.precision >= 0.9 && s.recall >= 0.9, `precision ${pct(s.precision)} recall ${pct(s.recall)}; false+ ${s.fpList.join(' | ')}; missed ${s.missedList.join(' | ')}`);
      return `expected ${s.expected}, detected ${s.detected}, correct ${s.correct}, false+ ${s.falsePositives} ${s.fpList.length ? '[' + s.fpList.join(' | ') + ']' : ''}, missed ${s.missed}, nesting ${pct(s.nesting)}`;
    });
  }
  await step('PDF whose Khmer text layer is garbled (LibreOffice export): treated as unreadable — no invented headings, AI reading offered', async () => {
    await openNew(path.join(FIX, 'heldout', 'prakas-libreoffice.pdf'));
    const t = await toc();
    assert(t.length === 0, 'no headings from garbled text: ' + t.map((e) => e.title).join(' | ').slice(0, 120));
    await openToc();
    assert(/អានមិនបាន/.test(await page.textContent('#nav-toc')) && await page.isVisible('#toc-transcribe'), 'honest message + AI offer');
    await closeNav();
    return '0 headings; message “… អក្សរក្នុងឯកសារអានមិនបាន …” with the consent-based AI reading button';
  });

  // ------------------------------------------------------------ the panel
  await step('មាតិកា panel: document title, hierarchy with indentation, right-aligned page numbers, long titles wrap', async () => {
    await openNew(path.join(OUT, 'guideline.pdf'));
    await saved();
    await openToc();
    await page.waitForSelector('.toc-item');
    const info = await M(() => {
      const items = [...document.querySelectorAll('#toc-tree .toc-item')];
      const box = document.getElementById('toc-tree').getBoundingClientRect();
      const depth = (el) => +(el.className.match(/\bd(\d)\b/) || [0, 0])[1];
      const left = (el) => el.querySelector('.toc-label').getBoundingClientRect().left;
      const tops = items.filter((el) => depth(el) === 0), subs = items.filter((el) => depth(el) === 1);
      const pagesRight = items.every((el) => Math.abs(el.querySelector('.toc-page').getBoundingClientRect().right - (box.right - 8)) < 6);
      const clipped = items.filter((el) => { const l = el.querySelector('.toc-label'); return l.scrollWidth > l.clientWidth + 1; }).length;
      return { n: items.length, tops: tops.length, subs: subs.length, indent: subs.length && tops.length ? left(subs[0]) - left(tops[0]) : 0, pagesRight, clipped, title: (document.querySelector('.toc-doc') || {}).textContent || '', bold: getComputedStyle(tops[0].querySelector('.toc-row')).fontWeight };
    });
    assert(info.title.includes('សេចក្តីណែនាំ'), 'document title shown: ' + info.title);
    assert(info.tops >= 4 && info.subs >= 6, `tops ${info.tops} subs ${info.subs}`);
    assert(info.indent >= 10, 'sub-headings indented: ' + info.indent);
    assert(info.pagesRight, 'page numbers right-aligned');
    assert(info.clipped === 0, 'no truncated titles: ' + info.clipped);
    assert(+info.bold >= 600, 'main headings prominent');
    await page.screenshot({ path: path.join(SHOTS, `v16-${TAG}-toc.png`) });
    return `${info.n} rows (${info.tops} main, ${info.subs} sub), indent ${Math.round(info.indent)} px, 0 truncated`;
  });

  await step('Collapse all / expand all / single section toggle', async () => {
    const all = await page.locator('#toc-tree .toc-item').count();
    await page.click('#toc-collapse');
    const collapsed = await page.locator('#toc-tree .toc-item').count();
    await page.click('#toc-tree .toc-tw >> nth=1');
    const one = await page.locator('#toc-tree .toc-item').count();
    await page.click('#toc-expand');
    const expanded = await page.locator('#toc-tree .toc-item').count();
    assert(collapsed < all && one > collapsed && expanded >= all, `${all} → ${collapsed} → ${one} → ${expanded}`);
    return `${all} rows → collapsed ${collapsed} → one section open ${one} → all open ${expanded}`;
  });

  await step('Search within the contents (finds a sub-heading, keeps its parent visible)', async () => {
    await page.fill('#toc-search', 'តួនាទី');
    await page.waitForTimeout(450);
    const rows = await page.locator('#toc-tree .toc-item').allTextContents();
    assert(rows.length >= 1 && rows.length <= 6 && rows.some((r) => r.includes('តួនាទី')), rows.join(' | ').slice(0, 200));
    await page.fill('#toc-search', 'zzzz');
    await page.waitForTimeout(450);
    assert(await page.locator('#toc-tree .nav-msg').count() === 1, 'no-match message');
    await page.fill('#toc-search', '');
    await page.waitForTimeout(450);
    return `${rows.length} rows for “តួនាទី”; clear message when nothing matches`;
  });

  await step('Tap a heading → exact position (heading at top of view), brief highlight, Back returns', async () => {
    const before = await M(() => window.__mas.viewer.getPosition());
    const target = await M(() => { const n = window.__mas.nav; const e = n._toc.filter((x) => x.page >= 1)[2]; return { i: n._toc.indexOf(e), page: e.page, y0: e.y0, text: `${e.label} ${e.title}` }; });
    await page.click(`#toc-tree .toc-row[data-t="${target.i}"]`);
    await page.waitForTimeout(500);
    const at = await M((t) => { const v = window.__mas.viewer; const p = v.pages[t.page]; const pr = p.el.getBoundingClientRect(), vr = v.viewerEl.getBoundingClientRect(); const y = pr.top + t.y0 / p.hPts * pr.height; return { rel: (y - vr.top) / vr.height, hl: window.__mas.input.searchHighlight, cur: v.currentPage }; }, target);
    assert(at.rel > 0.02 && at.rel < 0.35, `heading at ${at.rel.toFixed(2)} of the view`);
    assert(at.hl && at.hl.page === target.page, 'highlight on the heading');
    await page.waitForTimeout(2900);
    assert(await M(() => window.__mas.input.searchHighlight === null), 'highlight is brief');
    await page.click('#back-pill');
    await page.waitForTimeout(300);
    const after = await M(() => window.__mas.viewer.getPosition());
    assert(after.index === before.index, `back to page ${before.index + 1}, got ${after.index + 1}`);
    return `“${target.text.slice(0, 30)}” on page ${target.page + 1} placed ${(at.rel * 100).toFixed(0)}% from the top; highlight cleared after ~2.6 s; Back works`;
  });

  await step('Current section is highlighted while scrolling', async () => {
    await openToc();
    const seen = [];
    for (const frac of [0.18, 0.45, 0.8]) {
      await M((f) => { const v = document.getElementById('viewer'); v.scrollTop = (v.scrollHeight - v.clientHeight) * f; }, frac);
      // the highlight follows scrolling after a short pause (150 ms throttle); wait for it rather than a fixed 450 ms,
      // which a loaded CI runner can exceed — the comparison below is unchanged
      await page.waitForFunction(() => { const n = window.__mas.nav; const i = n._currentTocIndex(n._toc); const el = document.querySelector('#toc-tree .toc-item.cur .toc-label'); const sq = (x) => String(x || '').normalize('NFC').replace(/[\s\u200b\u200c\u200d.\-–—:៖។]+/g, ''); return i >= 0 && el && sq(el.textContent).startsWith(sq(`${n._toc[i].label} ${n._toc[i].title}`).slice(0, 12)); }, null, { timeout: 3000 }).catch(() => {});
      const cur = await M(() => { const el = document.querySelector('#toc-tree .toc-item.cur .toc-label'); return el ? el.textContent.trim() : ''; });
      const want = await M(() => { const n = window.__mas.nav; const i = n._currentTocIndex(n._toc); return i >= 0 ? `${n._toc[i].label} ${n._toc[i].title}`.trim() : ''; });
      assert(cur && squash(cur).startsWith(squash(want).slice(0, 12)), `at ${frac}: shown “${cur}” expected “${want}”`);
      seen.push(cur.slice(0, 18));
    }
    assert(new Set(seen).size >= 2, 'section changes while scrolling: ' + seen.join(' / '));
    assert(await page.locator('#toc-tree .toc-item.cur').count() === 1, 'exactly one current row');
    return seen.join(' → ');
  });

  let libId;
  await step('Manual corrections: rename, hide, change level — saved with the document and restored after reopening', async () => {
    libId = await M(() => window.__mas.state.doc.libId);
    await page.click('#toc-editmode');
    const before = await toc();
    const menu = async (i, key) => { await page.click(`#toc-tree .toc-edit[data-e="${i}"]`); await page.click(`#actions-list [data-k="${key}"]`); };
    await menu(0, 'rename');
    await page.fill('#dialog-input', 'សេចក្តីផ្តើម (កែដោយដៃ)');
    await page.click('#dialog-ok');
    await menu(1, 'hide');
    await menu(3, 'in');
    await page.click('#toc-editmode');
    const after = await toc();
    const real = before.filter((e) => !e.docTitle), now = after.filter((e) => !e.docTitle);
    assert(now.length === real.length - 1, `one hidden: ${real.length} → ${now.length}`);
    assert(now[0].title === 'សេចក្តីផ្តើម (កែដោយដៃ)', 'renamed: ' + now[0].title);
    const lv = now.find((e) => e.id === real[3].id);
    assert(lv.level === real[3].level + 1, 'level adjusted');
    await saved();
    await page.click('#btn-new');
    await page.waitForSelector('#lib-list .lib-item');
    await page.click(`.lib-item[data-id="${libId}"] .lib-open`);
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && window.__mas.indexer.complete, null, { timeout: 30000 });
    const again = (await toc()).filter((e) => !e.docTitle);
    assert(again.length === now.length && again[0].title === 'សេចក្តីផ្តើម (កែដោយដៃ)' && again.find((e) => e.id === real[3].id).level === real[3].level + 1, 'corrections restored');
    // restore original for one entry
    await openToc(); await page.click('#toc-editmode');
    await page.click('#toc-tree .toc-edit[data-e="0"]'); await page.click('#actions-list [data-k="reset"]');
    await page.click('#toc-editmode');
    assert((await toc()).filter((e) => !e.docTitle)[0].title === real[0].title, 'restore original');
    return 'rename + hide + indent survive closing and reopening the document; “restore original” works';
  });

  await step('PDF with its own bookmarks: the author’s outline is used, page references validated', async () => {
    await openNew(path.join(OUT, 'guideline-bookmarks.pdf'));
    await page.waitForFunction(() => window.__mas.nav.pdfOutline && window.__mas.nav.pdfOutline.length, null, { timeout: 10000 });
    const t = await toc();
    const pages = await M(() => window.__mas.viewer.pageCount);
    assert(t.length >= 14 && t.every((e) => e.source === 'pdf' && e.page >= 0 && e.page < pages), `${t.length} entries`);
    await openToc();
    const note = await page.textContent('#nav-toc .nav-note');
    assert(/PDF/.test(note), note);
    const i = await M(() => window.__mas.nav._toc.findIndex((e) => e.page === 2));
    await page.click(`#toc-tree .toc-row[data-t="${i}"]`);
    await page.waitForTimeout(400);
    assert(await M(() => window.__mas.viewer.currentPage) === 2, 'bookmark jump');
    return `${t.length} bookmark entries, all within 1–${pages}; jump works`;
  });

  await step('Scanned document: no pretended headings; offers AI reading with consent; AI headings are labelled and validated', async () => {
    await openNew(path.join(FIX, 'khmer-scanned.pdf'));
    const n0 = mock();
    const t0 = await toc();
    assert(t0.length === 0, 'no headings invented for a scan: ' + t0.length);
    await openToc();
    const msg = await page.textContent('#nav-toc');
    assert(/ស្កេន/.test(msg) && await page.isVisible('#toc-transcribe'), 'honest message + offer');
    assert(mock() === n0, 'nothing sent before consent');
    await page.click('#toc-transcribe');
    await page.waitForSelector('#dialog:not([hidden])');
    const consent = await page.textContent('#dialog-body');
    assert(/\$|USD|ដុល្លារ/.test(consent), 'cost estimate shown: ' + consent.slice(0, 80));
    await page.click('#dialog-ok');
    await page.waitForFunction(() => window.__mas.nav.tocEntries().length > 0, null, { timeout: 30000 });
    // close any follow-up dialog
    if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok');
    const t1 = await toc();
    const pages = await M(() => window.__mas.viewer.pageCount);
    assert(t1.every((e) => e.source === 'ai' && e.page >= 0 && e.page < pages), 'AI headings labelled + valid pages');
    assert(t1.some((e) => e.title.includes('គោលការណ៍ទូទៅ')), 'AI-suggested (unnumbered) heading accepted');
    assert(!t1.some((e) => e.title.includes('ឯកសារទាំងអស់ត្រូវរក្សាទុក')), 'ordinary paragraph not a heading');
    await openToc();
    await page.waitForSelector('#toc-tree .toc-ai');
    const badges = await page.locator('#toc-tree .toc-ai').count();
    await page.screenshot({ path: path.join(SHOTS, `v16-${TAG}-toc-ai.png`) });
    return `0 headings before consent; after consent ${t1.length} AI headings, ${badges} “AI” badges; ${mock() - n0} mock request(s) for ${pages} page(s)`;
  });

  await step('219-page law: outline stays responsive (collapsed by default, search, jump)', async () => {
    const t0 = Date.now();
    await openNew(path.join(OUT, 'law-long.pdf'));
    const indexMs = Date.now() - t0;
    const truth = JSON.parse(fs.readFileSync(path.join(OUT, 'law-long-truth.json'), 'utf8')).headings;
    const tm = await M(() => { const n = window.__mas.nav; window.__mas.indexer.idx._toc = null; const a = performance.now(); const e = n.tocEntries(); return { ms: performance.now() - a, n: e.length }; });
    const s = score(await toc(), truth, true);
    report['law-long.pdf'] = s;
    assert(s.precision >= 0.98 && s.recall >= 0.98, `precision ${pct(s.precision)} recall ${pct(s.recall)}`);
    await openToc();
    const r0 = Date.now();
    await page.waitForSelector('#toc-tree .toc-item');
    const rows = await page.locator('#toc-tree .toc-item').count();
    const render = await M(() => { const a = performance.now(); window.__mas.nav.renderToc(); return performance.now() - a; });
    assert(rows < tm.n / 2, `collapsed by default: ${rows} of ${tm.n}`);
    assert(tm.ms < 1500 && render < 800, `outline ${tm.ms.toFixed(0)} ms, render ${render.toFixed(0)} ms`);
    await page.fill('#toc-search', 'មាត្រា ៦១២');
    await page.waitForTimeout(500);
    const hit = page.locator('#toc-tree .toc-item.leaf .toc-row').first();
    const txt = await hit.textContent();
    await hit.click();
    await page.waitForTimeout(400);
    const want = truth.find((h) => h.label.replace(/[.\-\s]/g, '') === 'មាត្រា៦១២').page;
    const cur = await M(() => window.__mas.input.searchHighlight && window.__mas.input.searchHighlight.page);
    assert(cur === want, `article 612 page ${cur} vs ${want}`);
    return `${tm.n} headings detected in ${tm.ms.toFixed(0)} ms (indexing ${indexMs} ms total), ${rows} rows shown collapsed, render ${render.toFixed(0)} ms; “${txt.trim().slice(0, 24)}” → page ${want + 1}`;
  });

  await step('No JavaScript errors', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });

  fs.writeFileSync(path.join(__dirname, `e2e-outline-${TAG}.json`), JSON.stringify({ device: DEVICE, engine: ENGINE, results, accuracy: report }, null, 1));
  console.log(`\n${results.length - fails}/${results.length} passed`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
