// v2.6 secure redaction in the browser: marks are drawn on the pages, the export is a NEW picture-only PDF in which
// the marked words are really gone (no text layer, no fonts, no properties, black pixels where marked), the app's own
// check after building is real (it rejects a file that still has text), and the original is byte-for-byte unchanged.
// SYNTHETIC fixtures only.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-redact.cjs   (after tests/run-local-port.sh L)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os'); const crypto = require('crypto');
const { execFileSync } = require('child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const PW = 'meeting-pass-2026';
const FX = path.join(__dirname, 'fixtures');
const FILES = [path.join(FX, 'khmer-textlayer.pdf'), path.join(FX, 'docs/khmer-meeting.docx'), path.join(FX, 'docs/photo-1.jpg')];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-redact-'));
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ }
    window.__saved = [];
    globalThis.__masSaveFile = async (blob, name) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); window.__saved.push({ name, type: blob.type, b64: btoa(s) }); return true; };
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const reqs = []; page.on('request', (r) => { if (/\/api\/(ask|compare|chat|knowledge|write|tasks|overview|handwriting|transcribe|schedule|search-rank|search-expand)\.php/.test(r.url())) reqs.push(r.url()); });
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); try { if (await page.isVisible('#actions:not([hidden])')) await page.click('#actions-cancel'); if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok'); } catch (_) { /* ignore */ } } };
  const login = async () => { await page.waitForSelector('#lock:not([hidden])'); await page.waitForFunction(() => !document.getElementById('lock-submit').disabled); await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const idByName = (name) => M((name) => { const d = window.__mas.library.all.find((x) => (x.name || '').includes(name)); return d ? d.id : null; }, name);
  const startRedact = async (id) => { M((id) => { window.__mas.library.c.redact(id); }, id); await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id && window.__mas.viewer.pages.length > 0, id, { timeout: 60000 }); };
  const origHash = (id) => M(async (id) => { const { files } = await window.__mas.library.vault.loadFiles(id); const b = await files[0].blob.arrayBuffer(); return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join(''); }, id);
  const exportNow = async () => {
    const k = await M(() => window.__saved.length);
    await page.click('#rd-export');
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');                 // confirm
    await page.waitForSelector('#rd-report', { timeout: 120000 });
    const report = await page.textContent('#rd-report');
    await page.click('#dialog-ok');
    await page.waitForSelector('#actions:not([hidden])'); await page.click('#actions-list [data-k="file"]');
    await page.waitForFunction((k) => window.__saved.length === k + 1, k);
    const s = await M(() => window.__saved[window.__saved.length - 1]);
    return { report, name: s.name, bytes: Buffer.from(s.b64, 'base64') };
  };
  // pixels of the exported PDF, rendered again with PDF.js in the page: share of dark pixels inside a normalised rectangle
  const darkShare = (b64, pageNo, r) => M(async ({ b64, pageNo, r }) => {
    const { pdfjsLib, pdfWorker } = await import('./assets/js/viewer.js');
    const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const pdf = await pdfjsLib.getDocument({ worker: pdfWorker(), data: u8, isEvalSupported: false, isImageDecoderSupported: false }).promise;
    const pg = await pdf.getPage(pageNo), vp = pg.getViewport({ scale: 1.2 });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const cx = c.getContext('2d'); await pg.render({ canvasContext: cx, viewport: vp }).promise;
    const x = Math.round(r.x0 * c.width), y = Math.round(r.y0 * c.height), w = Math.max(1, Math.round((r.x1 - r.x0) * c.width)), h = Math.max(1, Math.round((r.y1 - r.y0) * c.height));
    const d = cx.getImageData(x, y, w, h).data; let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 50 && d[i + 1] < 50 && d[i + 2] < 50) dark++;
    await pdf.destroy();
    return dark / (d.length / 4);
  }, { b64, pageNo, r });

  await page.goto(BASE);
  await login();
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
  await page.setInputFiles('#bulk-files', FILES);
  await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
  await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 300000, polling: 300 });
  if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
  const [A, W, P] = [await idByName('khmer-textlayer'), await idByName('khmer-meeting.docx'), await idByName('photo-1')];
  const hashA = sha(fs.readFileSync(FILES[0])), hashP = sha(fs.readFileSync(FILES[2]));

  await step('Redaction starts from the document menu; nothing can be exported before an area is marked', async () => {
    assert(A && W && P, 'three documents saved');
    await startRedact(A);
    await page.waitForSelector('#redact-bar');
    assert(await page.isDisabled('#rd-export'), 'export enabled with no marks');
    return 'bar shown';
  });

  let target, other;
  await step('Dragging on a page marks an area; a tap does not; undo removes the last one; no pen mark or AI request is made', async () => {
    const box = await page.locator('#pages .page').first().boundingBox();
    const sx = box.x + box.width * 0.2, sy = box.y + Math.min(box.height * 0.15, 120);
    if (pw.devices[DEVICE].hasTouch && ENGINE === 'webkit') {
      await M(({ sx, sy }) => { const el = document.elementFromPoint(sx, sy); const ev = (t, x, y) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: t === 'pointerup' ? 0 : 1 })); ev('pointerdown', sx, sy); ev('pointermove', sx + 60, sy + 20); ev('pointermove', sx + 120, sy + 40); ev('pointerup', sx + 120, sy + 40); ev('pointerdown', sx + 200, sy + 80); ev('pointerup', sx + 200, sy + 80); }, { sx, sy });
    } else {
      await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 60, sy + 20, { steps: 4 }); await page.mouse.move(sx + 120, sy + 40, { steps: 4 }); await page.mouse.up();
      await page.mouse.move(sx + 200, sy + 80); await page.mouse.down(); await page.mouse.up();
    }
    await page.waitForFunction(() => window.__mas.redactor.marks.length === 1);
    assert((await page.locator('.redact-box').count()) === 1, 'one box drawn (the tap made none)');
    assert(!(await page.isDisabled('#rd-export')), 'export enabled');
    await page.click('#rd-undo');
    assert((await M(() => window.__mas.redactor.marks.length)) === 0 && (await page.locator('.redact-box').count()) === 0, 'undo');
    const ink = await M(() => window.__mas.annotations && window.__mas.annotations.strokes ? Object.values(window.__mas.annotations.strokes).flat().length : 0).catch(() => 0);
    assert(!ink && reqs.length === 0, `ink ${ink}, requests ${reqs.length}`);
    return 'mark, tap ignored, undo';
  });

  let out;
  await step('The words under a mark are not in the new file: no text, no fonts, no properties — and the marked area is black while the rest is readable', async () => {
    const items = await M(async () => {
      const v = window.__mas.viewer, pg = await v.getPage(0), vp = pg.getViewport({ scale: 1 });
      const tc = await pg.getTextContent();
      return tc.items.filter((x) => (x.str || '').trim().length >= 6 && x.width > 40).map((x) => { const [, , , , e, f] = x.transform; const h = x.height || 12; return { str: x.str, x0: e / vp.width, x1: (e + x.width) / vp.width, y0: (vp.height - f - h) / vp.height, y1: (vp.height - f + h * 0.35) / vp.height }; });
    });
    assert(items.length >= 4, 'text items on page 1: ' + items.length);
    target = items[1]; other = items.find((x) => Math.abs(x.y0 - target.y0) > 0.08) || items[items.length - 1];
    await M((t) => window.__mas.redactor.add(0, Math.max(0, t.x0 - 0.01), Math.max(0, t.y0 - 0.005), Math.min(1, t.x1 + 0.01), Math.min(1, t.y1 + 0.005)), target);
    out = await exportNow();
    fs.writeFileSync(path.join(TMP, 'redacted.pdf'), out.bytes);
    const raw = out.bytes.toString('latin1');
    assert(/^%PDF-1\./.test(raw), 'a PDF');
    for (const k of ['/Font', '/Annots', '/Author', '/CreationDate', '/Metadata', ' Tj', ' TJ', '/ToUnicode']) assert(!raw.includes(k), 'found in the file: ' + k);
    const pages = (raw.match(/\/Type \/Page\b/g) || []).length, images = (raw.match(/\/Subtype \/Image/g) || []).length;
    assert(pages >= 1 && pages === images, `pages ${pages}, images ${images}`);
    const chk = await M(() => window.__mas.redactor.last.check);
    assert(chk.ok && chk.textItems === 0 && chk.props.length === 0, JSON.stringify(chk));
    const b64 = out.bytes.toString('base64');
    const inMark = await darkShare(b64, 1, { x0: target.x0, y0: target.y0 + 0.002, x1: target.x1, y1: target.y1 - 0.002 });
    const elsewhere = await darkShare(b64, 1, other);
    assert(inMark > 0.985, 'marked area is not solid black: ' + inMark.toFixed(3));
    assert(elsewhere < 0.6 && elsewhere > 0.005, 'an unmarked line should still show text on white: ' + elsewhere.toFixed(3));
    assert(/\.pdf$/.test(out.name), out.name);
    return `${pages} page(s), ${Math.round(out.bytes.length / 1024)} KB; marked area ${(inMark * 100).toFixed(1)}% black; other line ${(elsewhere * 100).toFixed(0)}% dark`;
  });

  await step('The app\'s check after building is real: given a PDF that still has text (the original), it reports the text and says "not ok"', async () => {
    const r = await M(async (id) => { const { files } = await window.__mas.library.vault.loadFiles(id); return window.__mas.redactor.verify(new Uint8Array(await files[0].blob.arrayBuffer())); }, A);
    assert(r.ok === false && r.textItems > 0, JSON.stringify(r));
    return `original: ${r.textItems} text items → rejected`;
  });

  await step('The original document is byte-for-byte unchanged, and its saved text is still there', async () => {
    assert((await origHash(A)) === hashA, 'original PDF changed');
    const rec = await M((id) => window.__mas.library.textRecord(id), A);
    assert(rec && rec.t && rec.t.length > 50, 'text record of the original');
    assert(!(await M(() => window.__mas.redactor.active)), 'redaction mode ended after saving');
    assert((await page.locator('.redact-box').count()) === 0 && !(await page.isVisible('#redact-bar')), 'marks and bar removed');
    return 'same SHA-256';
  });

  await step('A photograph can be redacted the same way (one-page picture PDF, black where marked)', async () => {
    await startRedact(P);
    await page.waitForSelector('#redact-bar');
    await M(() => window.__mas.redactor.add(0, 0.3, 0.3, 0.6, 0.5));
    const o = await exportNow();
    const raw = o.bytes.toString('latin1');
    assert((raw.match(/\/Subtype \/Image/g) || []).length === 1 && !raw.includes('/Font'), 'one picture page');
    const inMark = await darkShare(o.bytes.toString('base64'), 1, { x0: 0.32, y0: 0.32, x1: 0.58, y1: 0.48 });
    assert(inMark > 0.985, 'photo area not black: ' + inMark.toFixed(3));
    assert((await origHash(P)) === hashP, 'original photo changed');
    return `${Math.round(o.bytes.length / 1024)} KB`;
  });

  await step('A Word document is not accepted for redaction (explained), and nothing is exported', async () => {
    const k = await M(() => window.__saved.length);
    M((id) => { window.__mas.library.c.redact(id); }, W);
    await page.waitForSelector('#dialog:not([hidden])', { timeout: 60000 });
    assert(!(await page.isVisible('#redact-bar')), 'bar shown for a Word document');
    await page.click('#dialog-ok');
    assert((await M(() => window.__saved.length)) === k && !(await M(() => window.__mas.redactor.active)), 'nothing started');
    return 'refused with an explanation';
  });

  await step('Marks belong to one document: opening another document or locking ends redaction and discards them', async () => {
    await startRedact(A); await page.waitForSelector('#redact-bar');
    await M(() => window.__mas.redactor.add(0, 0.1, 0.1, 0.4, 0.2));
    await M((id) => window.__mas.library.open(id), P);
    await page.waitForFunction((id) => window.__mas.state.doc && window.__mas.state.doc.libId === id, P);
    await page.waitForFunction(() => !window.__mas.redactor.active, null, { timeout: 10000 });
    assert((await page.locator('.redact-box').count()) === 0, 'boxes left on the other document');
    await startRedact(A); await page.waitForSelector('#redact-bar');
    await M(() => window.__mas.redactor.add(0, 0.1, 0.1, 0.4, 0.2));
    await M(() => window.__mas.lockNow());
    await page.waitForSelector('#lock:not([hidden])');
    assert(!(await M(() => window.__mas.redactor.active)) && !(await page.isVisible('#redact-bar')), 'still redacting while locked');
    await login();
    return 'ended both times';
  });

  await step('The redacted copy can be saved into the library as a new document with no readable text; the original stays', async () => {
    const nBefore = await M(() => window.__mas.library.all.length);
    await startRedact(A); await page.waitForSelector('#redact-bar');
    await M((t) => window.__mas.redactor.add(0, Math.max(0, t.x0 - 0.01), Math.max(0, t.y0 - 0.005), Math.min(1, t.x1 + 0.01), Math.min(1, t.y1 + 0.005)), target);
    await page.click('#rd-export');
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');
    await page.waitForSelector('#rd-report', { timeout: 120000 }); await page.click('#dialog-ok');
    await page.waitForSelector('#actions:not([hidden])'); await page.click('#actions-list [data-k="lib"]');
    await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialog-ok');                  // the usual import confirmation
    await page.waitForFunction((k) => window.__mas.library.all.length === k + 1, nBefore, { timeout: 60000 });
    await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running; }, null, { timeout: 60000 });
    if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
    const r = await M(async (word) => { const l = window.__mas.library; const d = [...l.all].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]; await new Promise((x) => setTimeout(x, 1500)); const rec = await l.textRecord(d.id); return { name: d.name, has: !!(rec && rec.t && rec.t.includes(word)), len: rec && rec.t ? rec.t.length : 0 }; }, target.str.trim().slice(0, 12));
    assert(/\.pdf$/.test(r.name) && !r.has && r.len === 0, JSON.stringify(r));
    assert((await origHash(A)) === hashA, 'original changed');
    return `${r.name}: no text stored`;
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return 'none'; });

  console.log(`\n${n - fails}/${n} redaction steps passed (${ENGINE}, ${DEVICE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
