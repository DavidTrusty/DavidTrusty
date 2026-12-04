// v2.2 on-device OCR in the browser (Tesseract.js, Khmer + English, served from this site only):
// off by default (nothing downloaded), switched on in Settings, scanned PDF pages and photos read in the library's
// background queue, sideways photo turned automatically, table page, an unreadable photo discarded (not stored as
// garbage), accuracy measured against the known text, search inside the text, details (confidence, uncertain /
// unreadable pages), stopping and continuing, originals unchanged, no network use except this site's own files.
// All pages are SYNTHETIC (tools/make-ocr-fixtures.cjs) — never real documents.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-ocr.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const crypto = require('crypto');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const FIX = path.join(__dirname, 'fixtures');
const OCR = path.join(FIX, 'ocr');
const TRUTH = JSON.parse(fs.readFileSync(path.join(OCR, 'truth.json'), 'utf8'));
// the text of the synthetic letters in fixtures/schedule (drawn by tests/make-schedule-fixtures.cjs), for the small-print scans
const LETTERS = JSON.parse(fs.readFileSync(path.join(OCR, 'letters-truth.json'), 'utf8'));
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const FILES = {
  scan: path.join(OCR, 'scan-2pages.pdf'),       // image-only PDF: photo page + table page
  side: path.join(OCR, 'p1-sideways.jpg'),       // photo turned 90°
  table: path.join(OCR, 'p2-table.jpg'),
  bad: path.join(OCR, 'p1-unreadable.jpg'),      // far too blurred: must not be stored as text
  text: path.join(FIX, 'khmer-textlayer.pdf'),   // has a text layer: OCR not needed
};
// character accuracy: 1 − edit distance / length, spaces ignored (OCR spacing of Khmer differs from the source)
function charAcc(truth, got) {
  const a = [...truth.replace(/\s/g, '')], c = [...got.replace(/\s/g, '')];
  let prev = Array.from({ length: c.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= c.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === c[j - 1] ? 0 : 1)); prev = cur; }
  return 1 - prev[c.length] / a.length;
}
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (process.env.DEBUG) console.log('CONSOLE', m.text().slice(0, 400)); });
  const reqs = []; page.on('request', (r) => reqs.push({ url: r.url(), post: r.postData() || '' }));
  const failedReqs = []; page.on('requestfailed', (r) => failedReqs.push(r.url().replace(/^https?:\/\/[^/]+/, '')));
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
  const rec = (id) => M((id) => window.__mas.library.textRecord(id), id);
  const ocrReqs = () => reqs.filter((r) => r.url.includes('/assets/vendor/tesseract/'));
  // the text queue runs only on the library screen; the 10-minute auto-lock is held off with a wheel event
  // (polled from here: a page function returning a Promise would count as "true" at once)
  const waitQueue = async (cond, ms = 300000) => {
    for (let t0 = Date.now(); ; await page.waitForTimeout(500)) {
      if (await cond()) return Date.now() - t0;
      if (Date.now() - t0 > ms) throw new Error('timeout; queue ' + JSON.stringify(await M(() => window.__mas.textState())));
      await M(() => document.dispatchEvent(new WheelEvent('wheel', { bubbles: true })));
    }
  };
  const idle = async () => !(await M(() => { const s = window.__mas.textState(); return s && s.running; }));
  const allRead = () => M(async () => { const L = window.__mas.library; return (await L.textPending()).length === 0; });
  const ocrDone = () => M(async () => { const L = window.__mas.library; return (await L.textPending()).length === 0 && (await L.ocrPending()).length === 0; });
  const setOcr = async (v) => {
    await M(() => document.getElementById('btn-settings').click());
    await page.waitForSelector('#settings:not([hidden])');
    await page.click(`#set-ocr button[data-v="${v}"]`);
    await page.click('#settings-close');
  };
  const details = async (id) => {
    if (await page.isVisible('[data-chip="all"]')) await page.click('[data-chip="all"]');
    await page.click(`.lib-item[data-id="${id}"] .lib-more`);
    await page.waitForSelector('#actions:not([hidden])');
    await page.click('#actions-list [data-k="details"]');
    await page.waitForSelector('#dialog:not([hidden])');
    return page.textContent('#dialog-body');
  };

  await page.goto(BASE);
  await page.waitForSelector('#lock:not([hidden])'); await page.fill('#lock-password', PW); await page.click('#lock-submit');
  await page.waitForSelector('#lock', { state: 'hidden', timeout: 20000 });
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  const ids = {};

  await step('OCR is off by default: scans and photos are saved and marked "no text"; the OCR engine is not downloaded', async () => {
    assert(await M(() => !localStorage.getItem('mas.ocr')), 'setting already present');
    await page.setInputFiles('#bulk-files', Object.values(FILES));
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
    await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 60000 });
    const docs = await M(() => window.__mas.library.all.map((d) => ({ id: d.id, name: d.name })));
    for (const [k, f] of Object.entries(FILES)) { const d = docs.find((x) => x.name === path.basename(f)); assert(d, 'not imported: ' + f); ids[k] = d.id; }
    await waitQueue(async () => (await allRead()) && (await idle()));
    const r = {}; for (const k of Object.keys(FILES)) r[k] = await rec(ids[k]);
    assert(r.scan.source === 'none' && r.scan.empty.join() === '1,2', 'scan: ' + JSON.stringify({ ...r.scan, t: undefined }));
    assert(r.side.source === 'none' && r.bad.source === 'none' && r.table.source === 'none', 'photos without OCR must have no text');
    assert(r.text.source === 'pdf' && r.text.t.length > 200, 'text-layer PDF read directly');
    assert(ocrReqs().length === 0, 'OCR files downloaded while OCR is off: ' + ocrReqs().length);
    return `5 saved; 4 marked without text, 1 read from its text layer; 0 OCR downloads`;
  });

  let ocrMs = 0;
  await step('Switching OCR on reads the scanned PDF pages and photos on the device (Khmer + English), sideways photo turned', async () => {
    await setOcr('on');
    assert(await M(() => localStorage.getItem('mas.ocr') === '"on"'), 'setting not kept');
    if (process.env.DEBUG) { await page.waitForTimeout(3000); console.log('DBG', JSON.stringify(await M(async () => { const L = window.__mas.library; return { tp: await L.textPending(), op: await L.ocrPending(), need: L._ocrNeed && [...L._ocrNeed], kinds: L.all.map((d) => [d.id, d.kind, d.remote, d.damaged]), q: window.__mas.textState(), can: window.__mas.textCanRun() }; }))); }
    ocrMs = await waitQueue(async () => (await ocrDone()) && (await idle()));
    const r = {}; for (const k of Object.keys(FILES)) r[k] = await rec(ids[k]);
    const acc = {
      scan: charAcc(TRUTH.p1 + TRUTH.p2, r.scan.t), side: charAcc(TRUTH.p1, r.side.t), table: charAcc(TRUTH.p2, r.table.t),
    };
    assert(r.scan.source === 'ocr' && r.scan.ocrPages.join() === '1,2' && r.scan.empty.length === 0, 'scan: ' + JSON.stringify({ ...r.scan, t: r.scan.t.slice(0, 80) }));
    assert(r.side.source === 'ocr' && r.side.ocrAngle === 270, 'sideways photo: ' + JSON.stringify({ ...r.side, t: r.side.t.slice(0, 80) }));
    assert(r.table.source === 'ocr', 'table page read');
    // thresholds below the accuracy measured while building this (scan 0.966–0.971, sideways 0.996, table 0.944),
    // leaving room for engine-to-engine rendering differences, not for a broken reader
    assert(acc.scan >= 0.9 && acc.side >= 0.95 && acc.table >= 0.88, 'accuracy ' + JSON.stringify(acc));
    assert(/MEF\/2026\/0417|12 March 2026/.test(r.side.t), 'English line read: ' + r.side.t.slice(-200));
    assert(r.text.source === 'pdf' && !r.text.ocrAt, 'text-layer PDF not OCR-read');
    return `accuracy (characters, spaces ignored): scan PDF ${(acc.scan * 100).toFixed(1)}% · sideways photo ${(acc.side * 100).toFixed(1)}% · table ${(acc.table * 100).toFixed(1)}% · confidence ${r.scan.ocrConf}/${r.side.ocrConf}/${r.table.ocrConf} · ${(ocrMs / 1000).toFixed(1)} s for 4 documents (5 pages, incl. first engine load)`;
  });

  await step('An unreadable photo is reported as unreadable — no garbage characters are stored as its text', async () => {
    const r = await rec(ids.bad);
    assert(r.source === 'none' && r.t === '' && r.ocrAt && (r.unreadable || []).join() === '1', JSON.stringify({ ...r }));
    return `confidence ${r.ocrConf}% → discarded`;
  });

  await step('Only this site was contacted: the engine and language files come from /assets/vendor/tesseract/, no CDN, no AI or document upload', async () => {
    const origin = new URL(BASE).origin;
    const ext = reqs.filter((r) => !r.url.startsWith(origin) && !/^(blob|data):/.test(r.url));
    assert(ext.length === 0, 'external: ' + ext.slice(0, 3).map((r) => r.url).join(' '));
    // sign-in (session / login) and the content-free sync availability check are expected; nothing else
    const api = reqs.filter((r) => /\/api\//.test(r.url) && !/\/api\/(session|login)\.php/.test(r.url) && !(/\/api\/sync\.php/.test(r.url) && /^\{"a":"info"\}$/.test(r.post)));
    assert(api.length === 0, 'API calls: ' + api.slice(0, 3).map((r) => r.url + ' ' + r.post.slice(0, 60)).join(' | '));
    const files = [...new Set(ocrReqs().map((r) => new URL(r.url).pathname.replace(/^.*tesseract\//, '')))];
    assert(files.some((f) => f.startsWith('core/')) && files.includes('lang/khm.traineddata.gz') && files.includes('lang/eng.traineddata.gz') && files.includes('worker.min.js'), files.join(', '));
    assert(!ocrReqs().some((r) => r.post), 'nothing posted');
    return files.join(', ');
  });

  await step('Originals are unchanged (same SHA-256 as the files chosen)', async () => {
    for (const k of ['scan', 'side', 'bad']) {
      const h = await M(async (id) => { const { files } = await window.__mas.library.vault.loadFiles(id); const b = await files[0].blob.arrayBuffer(); return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join(''); }, ids[k]);
      assert(h === sha(FILES[k]), k + ' changed');
    }
    return '3 checked';
  });

  await step('Library search finds documents by words inside their (OCR) text, marked "found in the text"', async () => {
    const phrase = 'សមាជិកកិច្ចប្រជុំត្រូវរក្សាការសម្ងាត់';   // page 2 only (scan PDF page 2, table photo)
    await page.fill('#lib-search', phrase);
    await page.waitForSelector(`.lib-item[data-id="${ids.scan}"] .lib-intext`, { timeout: 10000 });
    const shown = await M(() => [...document.querySelectorAll('#lib-list .lib-item')].map((e) => e.dataset.id));
    assert(shown.includes(ids.table) && !shown.includes(ids.side) && !shown.includes(ids.bad), 'shown: ' + shown.length);
    await page.fill('#lib-search', 'Inter-ministerial');
    await page.waitForSelector(`.lib-item[data-id="${ids.side}"] .lib-intext`, { timeout: 10000 });
    await page.fill('#lib-search', '');
    return `Khmer phrase → ${shown.length} documents; English word found in the sideways photo`;
  });

  await step('Details show how the text was read: OCR on this device, confidence, unreadable pages, original unchanged', async () => {
    let txt = await details(ids.scan);
    await page.click('#dialog-cancel');
    assert(/OCR/.test(txt) && /[\d០-៩]+%/.test(txt), txt.slice(-300));   // Khmer digits in the Khmer interface
    txt = await details(ids.bad);
    await page.click('#dialog-cancel');
    assert(/ទំព័រមិនអាចអានបាន|Unreadable pages/.test(txt), txt.slice(0, 300));
    return 'ok';
  });

  await step('Stopping OCR part-way stores nothing for the document in progress; switching on again completes it', async () => {
    // "read again" for the scan, then switch OCR off as soon as it starts reading a page
    await details(ids.scan);
    await page.check('#dm-reread'); await page.click('#dialog-ok'); await page.waitForSelector('#dialog', { state: 'hidden' });
    assert((await rec(ids.scan)) === null, 'text not forgotten');
    await page.waitForFunction(() => /OCR|ស្កេន|scan/.test(document.getElementById('lib-text-line').textContent) && !document.getElementById('lib-text-line').hidden, null, { timeout: 30000, polling: 100 }).catch(() => {});
    await setOcr('off');
    await waitQueue(idle, 60000);
    const mid = await rec(ids.scan);
    assert(mid === null || (mid.source === 'none' && !mid.ocrAt), 'partial OCR stored: ' + JSON.stringify(mid && { ...mid, t: mid.t.slice(0, 40) }));
    await setOcr('on');
    await waitQueue(async () => (await ocrDone()) && (await idle()));
    const r = await rec(ids.scan);
    assert(r && r.source === 'ocr' && r.ocrPages.join() === '1,2', JSON.stringify(r && { ...r, t: r.t.slice(0, 40) }));
    return mid === null ? 'stopped before storing; read again afterwards' : 'text layer stored without OCR; OCR completed afterwards';
  });

  const importOne = async (file) => {
    await page.setInputFiles('#bulk-files', [file]);
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
    await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 60000 });
    await page.click('#bulk-close').catch(() => {});
    return M((n) => window.__mas.library.all.find((d) => d.name === n).id, path.basename(file));
  };
  const reread = async (id) => { await details(id); await page.check('#dm-reread'); await page.click('#dialog-ok'); await page.waitForSelector('#dialog', { state: 'hidden' }); };

  await step('Small print (a low-resolution phone scan of a whole letter) is enlarged automatically and read better', async () => {
    const id = await importOne(path.join(FIX, 'schedule', 'invite-letter-scan.jpg'));
    ids.letter = id;
    await waitQueue(async () => (await ocrDone()) && (await idle()));
    const r = await rec(id);
    const acc = charAcc(LETTERS['invite-letter-scan'], r.t);
    // measured: 93.9 % read as it is, 97.0 % enlarged (Chromium). The letter has a "handwritten" date and a number.
    assert(r.source === 'ocr' && r.ocrEnlarged > 1.5 && acc >= 0.95, JSON.stringify({ acc, enl: r.ocrEnlarged, conf: r.ocrConf }));
    return `enlarged ×${r.ocrEnlarged}, accuracy ${(acc * 100).toFixed(1)}%, confidence ${r.ocrConf}%`;
  });

  await step('Pause on the progress line stops reading scans (nothing stored for the page in progress); Continue finishes', async () => {
    await reread(ids.scan);
    // tap Pause the moment it shows, checked and clicked in one step inside the page: Playwright's own click first
    // waits for the button to be "stable", and on a busy WebKit main thread a 2-page scan can finish meanwhile
    await page.waitForFunction(() => { const b = document.getElementById('lib-ocr-btn'); if (b && !b.hidden && b.dataset.act === 'pause' && !document.getElementById('lib-text-line').hidden) { b.click(); return true; } return false; }, null, { timeout: 30000, polling: 50 })
      .catch(async (e) => { throw new Error('Pause not shown: ' + e.message.split('\n')[0] + ' · line: ' + await page.evaluate(() => document.getElementById('lib-text-line').outerHTML)); });
    await page.waitForSelector('#lib-ocr-btn[data-act="resume"]:not([hidden])', { timeout: 30000 });
    await waitQueue(idle, 60000);
    await page.waitForTimeout(2500);   // the queue looks again: the text layer may be read, the scan must wait
    const mid = await rec(ids.scan);
    assert(mid === null || (mid.source === 'none' && !mid.ocrAt), 'OCR result stored while paused: ' + JSON.stringify(mid && { ...mid, t: mid.t.slice(0, 30) }));
    const line = await page.textContent('#lib-text-msg');
    await page.click('#lib-ocr-btn[data-act="resume"]').catch(async (e) => { throw new Error('Continue click: ' + e.message.split('\n')[0] + ' · line: ' + await page.evaluate(() => document.getElementById('lib-text-line').outerHTML)); });
    await waitQueue(async () => (await ocrDone()) && (await idle()));
    const r = await rec(ids.scan);
    assert(r.source === 'ocr' && r.ocrPages.join() === '1,2', 'not completed after Continue');
    return `“${line.trim()}” → continued, 2 pages read`;
  });

  await step('Offline: the kept engine reads without a connection (Chromium); where the browser cannot (WebKit worker), the app says so and Try again works once online', async () => {
    const hasSw = await M(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
    if (!hasSw) return 'SKIPPED — no service worker controls the page in this run';
    await waitQueue(async () => !(await M(() => window.__mas.ocrLoaded())), 20000);   // engine unloaded: it must load again from the cache
    await ctx.setOffline(true);
    let offlineOk = false;
    try {
      await reread(ids.side);
      const retryShown = () => page.isVisible('#lib-ocr-btn[data-act="retry"]');
      await waitQueue(async () => ((await ocrDone()) && (await idle())) || (await retryShown()), 150000);
      offlineOk = !(await retryShown());
    } finally { await ctx.setOffline(false); }
    if (!offlineOk) {
      // Playwright's WebKit does not serve a worker's own script from the service-worker cache. The document is
      // left unread (no text invented), the line offers "Try again", and it succeeds with the connection back.
      assert(ENGINE === 'webkit', 'offline OCR failed on ' + ENGINE);
      const mid = await rec(ids.side);
      assert(mid === null || !mid.ocrAt, 'something stored for a failed reading');
      await page.click('#lib-ocr-btn[data-act="retry"]');
      await waitQueue(async () => (await ocrDone()) && (await idle()), 150000);
    }
    const r = await rec(ids.side);
    assert(r && r.source === 'ocr' && r.ocrAngle === 270, JSON.stringify(r && { ...r, t: r.t.slice(0, 30) }));
    return offlineOk ? 'sideways photo read again with the network off' : 'NOT available offline in this engine: reported, nothing stored, read after "Try again" online — requires a real iPad to confirm';
  });

  await step('The engine is unloaded when the queue is finished (memory freed); no extra IndexedDB copy of the language files', async () => {
    // after a run the queue looks once more (2 s later) for documents added meanwhile, and unloads when none are left
    await waitQueue(async () => !(await M(() => window.__mas.ocrLoaded())), 15000).catch(() => { throw new Error('engine still loaded after 15 s'); });
    const dbs = await M(async () => (indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : null));
    assert(!dbs || !dbs.includes('keyval-store'), 'IndexedDB: ' + JSON.stringify(dbs));
    const sw = await M(async () => { if (!navigator.serviceWorker || !navigator.serviceWorker.controller) return null; const c = await caches.open('mas-ocr-tesseract-7.0.0'); return (await c.keys()).length; });
    return `IndexedDB: ${JSON.stringify(dbs)} · offline cache: ${sw === null ? 'no service worker in this run' : sw + ' OCR files'}`;
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return 'none'; });
  console.log(`\n${n - fails}/${n} OCR steps passed (${ENGINE}, ${DEVICE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
