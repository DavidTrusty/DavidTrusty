// v2.2 bulk import and text reading in the browser, with SYNTHETIC files generated below (never real documents):
// a folder of 300 files (Khmer letters, PDFs with and without a text layer, a photo, identical copies, files that
// cannot be imported, an empty file) → saved one by one into nested folders, identical files skipped, errors listed,
// choosing the same folder again saves nothing new, cancelling mid-way keeps what was saved and choosing again
// continues; afterwards the text is read on the device (scans marked as needing OCR, nothing invented). Then a
// 2 000-document library is timed (list and search). Times and memory are printed, not asserted tightly.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-bulk.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const BIG = +(process.env.BIG || 2000);
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const KD = '០១២៣៤៥៦៧៨៩';
const kh = (x) => String(x).replace(/\d/g, (d) => KD[d]);

// ------------------------------------------------------------------ synthetic folder
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-bulk-'));
// Folder and file names on disk are ASCII: Playwright 1.63's folder upload hangs when the chosen folder's path contains
// Khmer and passes files under Khmer sub-folders as 0 bytes (a test-tool limit, checked separately; in real use the
// browser builds the list). Khmer folder names are covered by the Khmer base folder typed below and by the unit test.
const ROOT = path.join(TMP, 'import-root');
const subs = ['letters/in/2025', 'letters/out', 'reports', 'PDF'];
for (const s of subs) fs.mkdirSync(path.join(ROOT, s), { recursive: true });
const topics = ['ការគ្រប់គ្រងឯកសារ', 'ថវិកាប្រចាំឆ្នាំ', 'ការបណ្តុះបណ្តាលបុគ្គលិក', 'បច្ចេកវិទ្យាព័ត៌មាន', 'ការប្រជុំប្រចាំខែ', 'សិក្ខាសាលាថ្នាក់ជាតិ'];
const letter = (i) => `ព្រះរាជាណាចក្រកម្ពុជា\nជាតិ សាសនា ព្រះមហាក្សត្រ\nក្រសួងសាកល្បងឌីជីថល\nលេខ ${kh(1000 + i)}/២៥ សសក\n`
  + `កម្មវត្ថុ៖ ${i % 3 === 0 ? 'ការអញ្ជើញចូលរួម' : i % 3 === 1 ? 'របាយការណ៍ស្តីពី' : 'សំណើស្តីពី'}${topics[i % topics.length]} លើកទី ${kh(i)}\n`
  + `ថ្ងៃទី${kh(1 + (i % 28))} ខែមីនា ឆ្នាំ២០២៥\nសូមគោរពជូន ឯកឧត្តម ប្រធាននាយកដ្ឋាន។ ឯកសារសាកល្បងលេខ ${i} សម្រាប់តេស្តនាំចូលច្រើន។\n`;
let made = 0; const expect = { saved: 0, skipped: 0, failed: 0 };
for (let i = 0; i < 270; i++) { fs.writeFileSync(path.join(ROOT, subs[i % 3], `letter-${String(i).padStart(3, '0')}.txt`), letter(i)); made++; }
expect.saved += 270;
const pdfs = ['khmer-draft-subdecree.pdf', 'khmer-long.pdf', 'khmer-scanned.pdf', 'khmer-textlayer.pdf', ...fs.readdirSync(path.join(FIX, 'schedule')).filter((f) => f.endsWith('.pdf')).map((f) => 'schedule/' + f)];
for (const f of pdfs) { fs.copyFileSync(path.join(FIX, f), path.join(ROOT, 'PDF', path.basename(f))); made++; }
expect.saved += pdfs.length;
fs.copyFileSync(path.join(FIX, 'docs', 'photo-1.jpg'), path.join(ROOT, 'PDF', 'photo-1.jpg')); made++; expect.saved++;
fs.copyFileSync(path.join(FIX, 'docs', 'khmer-meeting.docx'), path.join(ROOT, subs[1], 'khmer-meeting.docx')); made++; expect.saved++;
for (let i = 0; i < 6; i++) { fs.writeFileSync(path.join(ROOT, subs[2], `copy-${i}.txt`), letter(i * 7)); made++; expect.skipped++; }
for (let i = 0; i < 3; i++) { const b = Buffer.alloc(4000); for (let j = 0; j < b.length; j++) b[j] = (j * 37 + i) % 256; b[0] = 0; fs.writeFileSync(path.join(ROOT, `data-${i}.bin`), b); made++; expect.failed++; }
fs.writeFileSync(path.join(ROOT, 'empty.txt'), ''); made++; expect.failed++;
while (made < 300) { const i = 1000 + made; fs.writeFileSync(path.join(ROOT, subs[1], `extra-${made}.txt`), letter(i)); made++; expect.saved++; }
// a second, separate set for cancel / continue
const ROOT2 = path.join(TMP, 'set2');
fs.mkdirSync(ROOT2);
for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(ROOT2, `s2-${i}.txt`), letter(5000 + i));

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const netList = []; let net = 0; page.on('request', (r) => { // any AI request, or any sync action except the existing "is sync available" check (no document content; sync is off here)
    if (/\/api\/(ask|compare|chat|handwriting|overview|search|transcribe|schedule|sync)/.test(r.url()) && !(/\/api\/sync\.php/.test(r.url()) && /^\{"a":"info"\}$/.test(r.postData() || ''))) { net++; netList.push(r.method() + ' ' + r.url().replace(/^.*\/api\//, 'api/') + ' ' + (r.postData() || '').slice(0, 80)); } });
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
  const imp = () => M(() => { const s = window.__mas.importState(); return s && { total: s.total, done: s.done, saved: s.saved.length, skipped: s.skipped.length, failed: s.failed.length, running: s.running, cancelled: s.cancelled, ms: s.endedAt - s.startedAt }; });
  const heap = () => M(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
  // iPad / iPhone Safari has no folder picker (the app offers "choose several files" there), so WebKit runs use the
  // multiple-file picker with every file of the folder — the real iPad path; sub-folders are then not kept.
  const FLAT = ENGINE === 'webkit';
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const startDir = async (dir, folder = '') => {
    if (FLAT) await page.setInputFiles('#bulk-files', walk(dir)); else await page.setInputFiles('#bulk-dir', dir);
    await page.waitForSelector('#dialog:not([hidden])');
    if (folder) await page.fill('#dialog-input', folder);
    await page.click('#dialog-ok');
  };
  const finished = () => page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 600000, polling: 500 });

  await page.goto(BASE);
  await page.waitForSelector('#lock:not([hidden])'); await page.fill('#lock-password', PW); await page.click('#lock-submit');
  await page.waitForSelector('#lock', { state: 'hidden', timeout: 20000 });
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');

  let first;
  await step(`Folder of ${made} files: each saved into nested folders, identical files skipped, unsupported and empty files listed`, async () => {
    const h0 = await heap();
    await startDir(ROOT, 'នាំចូល ២០២៦');
    await page.waitForSelector('#bulk-card:not([hidden])');
    await finished();
    first = await imp();
    assert(first.total === made && first.saved === expect.saved && first.skipped === expect.skipped && first.failed === expect.failed, JSON.stringify({ first, expect }));
    const docs = await M(() => window.__mas.library.all.map((d) => ({ f: d.folder, n: d.name, o: d.openedAt })));
    const f = new Set(docs.map((d) => d.f));
    if (FLAT) assert(f.size === 1 && f.has('នាំចូល ២០២៦'), 'one folder: ' + [...f].join(' | '));
    else assert(f.has('នាំចូល ២០២៦/import-root/letters/in') /* 5 levels → kept to 4 */ && f.has('នាំចូល ២០២៦/import-root/PDF'), 'nested folders: ' + [...f].slice(0, 8).join(' | '));
    assert(docs.every((d) => !d.o), 'imported documents are not marked as opened');
    const h1 = await heap();
    return `${first.saved} saved, ${first.skipped} identical skipped, ${first.failed} listed · ${(first.ms / 1000).toFixed(1)} s (${Math.round(first.ms / made)} ms/file) · heap ${h0}→${h1} MB`;
  });

  await step('Import report lists every file not imported, with the reason and the identical document', async () => {
    await page.click('#bulk-errors');
    const txt = await page.textContent('#dialog-body');
    await page.click('#dialog-ok');
    assert(/data-0\.bin/.test(txt) && /empty\.txt/.test(txt) && /copy-0\.txt = letter-000|letter-000\.txt = copy-0/.test(txt), txt.slice(0, 300));   // which one is the copy depends on the order files are read
    return 'ok';
  });

  await step('Choosing the same folder again saves nothing new (everything recognised by its hash)', async () => {
    await startDir(ROOT);
    await finished();
    const s = await imp();
    assert(s.saved === 0 && s.skipped === expect.saved + expect.skipped && s.failed === expect.failed, JSON.stringify(s));
    return `${s.skipped} recognised in ${(s.ms / 1000).toFixed(1)} s`;
  });

  await step('Cancel mid-way keeps what was saved; choosing the same files again continues with the rest', async () => {
    await startDir(ROOT2);
    await page.waitForFunction(() => window.__mas.importState().done >= 12, null, { timeout: 60000, polling: 50 });
    await page.click('#bulk-cancel');
    await finished();
    const a = await imp();
    assert(a.cancelled && a.saved >= 12 && a.saved < 60, JSON.stringify(a));
    await startDir(ROOT2); await finished();
    const b = await imp();
    assert(b.saved === 60 - a.saved && b.skipped === a.saved, JSON.stringify({ a, b }));
    return `${a.saved} before cancel, ${b.saved} after continuing`;
  });

  await step('Pause / continue', async () => {
    const dir = path.join(TMP, 'set3'); fs.mkdirSync(dir);
    for (let i = 0; i < 200; i++) fs.writeFileSync(path.join(dir, `s3-${i}.txt`), letter(7000 + i));   // enough that the import is still running when Pause is tapped
    await startDir(dir);
    await page.waitForFunction(() => window.__mas.importState().done >= 3, null, { timeout: 60000, polling: 50 });
    await page.click('#bulk-pause');
    const d0 = (await imp()).done; await page.waitForTimeout(1500); const d1 = (await imp()).done;
    const label = await page.textContent('#bulk-title');
    await page.click('#bulk-pause'); await finished();
    const s = await imp();
    assert(d1 - d0 <= 1 && /ផ្អាក|Paused/.test(label) && s.saved === 200, JSON.stringify({ d0, d1, label, s }));
    return `paused at ${d1}, finished 200`;
  });

  await step('Text read on the device after importing: letters and text-layer PDFs searchable; the scan marked "needs OCR"; nothing sent', async () => {
    const t0 = Date.now();
    // polled from here (a page function returning a Promise would count as true at once)
    while ((await M(() => window.__mas.library.textPending().then((p) => p.length))) > 0) { if (Date.now() - t0 > 900000) throw new Error('text queue did not finish'); await M(() => window.dispatchEvent(new WheelEvent("wheel", { deltaY: 0 }))); /* someone present: the app locks itself after 10 idle minutes, which stops the queue */ await page.waitForTimeout(2000); }
    const ms = Date.now() - t0;
    const r = await M(async () => {
      const l = window.__mas.library; const by = (n) => l.all.find((d) => d.name === n);
      const get = async (n) => { const d = by(n); const x = await l.vault.kvGet('text:' + d.id); return x && { s: x.source, len: x.t.length, empty: (x.empty || []).length }; };
      return { letter: await get('letter-005.txt'), pdf: await get('khmer-textlayer.pdf'), scan: await get('khmer-scanned.pdf'), photo: await get('photo-1.jpg'), docx: await get('khmer-meeting.docx') };
    });
    assert(r.letter.s === 'doc' && r.letter.len > 100 && r.pdf.s === 'pdf' && r.pdf.len > 500 && r.scan.s === 'none' && r.scan.len === 0 && r.photo.s === 'none' && r.docx.s === 'doc', JSON.stringify(r));
    assert(net === 0, 'network requests to AI/sync: ' + netList.join(' | '));
    return `${(ms / 1000).toFixed(0)} s for ${first.saved + 90} documents · ${JSON.stringify(r)}`;
  });

  await step('Suggestions work on an imported letter (category and date from its text)', async () => {
    const r = await M(async () => {
      const l = window.__mas.library; const d = l.all.find((x) => x.name === 'letter-003.txt');
      const { categorize, documentDate } = await import('./assets/js/docintel.js');
      const t = await l._text(d.id); return { c: categorize(t, d.title).category, date: documentDate(t) };
    });
    assert(r.c === 'invitation' && r.date === '2025-03-04', JSON.stringify(r));
    return JSON.stringify(r);
  });

  await step(`A ${BIG}-document library: list and search stay quick`, async () => {
    const r = await M(async (BIG) => {
      const l = window.__mas.library;
      const need = BIG - l.all.length; const t0 = performance.now();
      for (let i = 0; i < need; i++) {
        const txt = `ឯកសារសាកល្បងលេខ ${i} — test document ${i}`;
        await l.addDocument({ name: `gen-${i}.txt`, title: `ឯកសារ ${i} ${i % 50 === 0 ? 'ថវិកា' : 'ទូទៅ'}`, kind: 'txt', scan: false, folder: 'Gen/' + (i % 20), openedAt: 0, pageCount: 1 }, [{ name: `gen-${i}.txt`, type: 'text/plain', role: 'file', data: new Blob([txt]) }], { quiet: true });
      }
      const addMs = performance.now() - t0;
      const t1 = performance.now(); l.render(); const renderMs = performance.now() - t1;
      const s = document.getElementById('lib-search'); s.value = 'ថវិកា';
      const t2 = performance.now(); s.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 0)); l.render(); const searchMs = performance.now() - t2;
      const shown = document.querySelectorAll('#lib-list .lib-item').length;
      s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true }));
      const t3 = performance.now(); const all = await l.vault.listDocs(); const listMs = performance.now() - t3;
      return { total: l.all.length, need, addMs: Math.round(addMs), renderMs: Math.round(renderMs), searchMs: Math.round(searchMs), shown, listMs: Math.round(listMs), listed: all.length };
    }, BIG);
    assert(r.total >= BIG && r.listed >= BIG && r.shown >= Math.ceil(r.need / 50), JSON.stringify(r));   // every 50th generated title contains the search word
    assert(r.renderMs < 3000 && r.searchMs < 3000, 'too slow: ' + JSON.stringify(r));
    return `${r.total} documents · add ${r.need} in ${(r.addMs / 1000).toFixed(1)} s · render ${r.renderMs} ms · search ${r.searchMs} ms (${r.shown} shown) · decrypt list ${r.listMs} ms · heap ${await heap()} MB`;
  });

  await step('No page errors', async () => { assert(!errors.length, errors.slice(0, 3).join(' | ')); return '0'; });
  await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
