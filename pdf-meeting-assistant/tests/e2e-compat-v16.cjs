// v1.7 — compatibility with data made by the REAL v1.6.0 build.
// Two app servers run side by side: the released v1.6.0 package (unzipped from dist/archive) on
// port 8098 and the current code on port 8099. A document is annotated in v1.6, backed up there,
// and the backup is restored in v1.7 — and the other way round (roll-back).
// EMULATED Chromium tablet, MOCK Claude API. Requires tests/run-local.sh; this script starts the
// v1.6 server itself.   node tests/e2e-compat-v16.cjs
const { chromium, devices } = require('playwright');
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
const OLD = 'http://127.0.0.1:8098/', NEW = process.env.BASE || 'http://127.0.0.1:8099/';
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  // ---- start the released v1.6.0 package
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-v16-'));
  execSync(`unzip -q "${path.join(ROOT, 'dist/archive/pdf-meeting-assistant-v1.6.0.zip')}" -d "${work}"`);
  const app16 = path.join(work, 'pdf-meeting-assistant');
  const store16 = path.join(work, 'store'); fs.mkdirSync(store16);
  const env = { ...process.env, APP_ENV: 'test', APP_TEST_ANTHROPIC_BASE_URL: 'http://127.0.0.1:8787', APP_TEST_CONFIG: JSON.stringify({ force_https: false, storage_dir: store16, anthropic_api_key: 'sk-test-mock', setup_key: 'setupkey-123456', lock_after_minutes: 10 }) };
  execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}"); echo APP_VERSION;'`, { cwd: app16, env });
  // the test router serves the folder it lives in, so it is copied into the v1.6 package
  fs.mkdirSync(path.join(app16, 'tests'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'router.php'), path.join(app16, 'tests', 'router.php'));
  const srv = spawn('php', ['-S', '127.0.0.1:8098', '-t', 'public', path.join(app16, 'tests', 'router.php')], { cwd: app16, env, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));

  const browser = await chromium.launch();
  const mk = async () => { const c = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], acceptDownloads: true }); await c.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} }); return c; };
  const errors = [];
  const open = async (ctx, base) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(base + ' ' + e.message)); await p.goto(base); await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' }); return p; };
  const version = (p) => p.evaluate(async () => (await (await fetch('api/session.php')).json()).version);
  const pen = (p, pts, pressure = 0.5) => p.evaluate(([pts, pressure]) => { const el = document.getElementById('viewer'); const ev = (t, q) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 3, isPrimary: true, clientX: q[0], clientY: q[1], buttons: t === 'pointerup' ? 0 : 1, pressure: t === 'pointerup' ? 0 : pressure, bubbles: true, cancelable: true })); ev('pointerdown', pts[0]); pts.slice(1).forEach((q) => ev('pointermove', q)); ev('pointerup', pts[pts.length - 1]); }, [pts, pressure]);
  const line = (x0, y0, x1, y1, n = 24) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);
  const ellipse = (cx, cy, rx, ry) => Array.from({ length: 61 }, (_, i) => { const a = Math.PI + i / 60 * 1.05 * 2 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
  const body = (p, pg, n) => p.evaluate(async ([pg, n]) => { const v = window.__mas.viewer; const m = await v.getTextModel(pg); const l = m.lines.filter((x) => x.text.length > 45 && x.x1 - x.x0 > m.wPts * 0.5)[n]; v.scrollToRect(pg, { x0: 0, y0: l.y0 / m.hPts - 0.02, x1: 1, y1: l.y1 / m.hPts }, 0.45); await new Promise((r) => setTimeout(r, 250)); const r = v.pages[pg].el.getBoundingClientRect(), k = r.width / m.wPts; return { x0: r.left + l.x0 * k, x1: r.left + l.x1 * k, y0: r.top + l.y0 * k, y1: r.top + l.y1 * k }; }, [pg, n]);
  const circleLine = async (p, pg, n) => { const l = await body(p, pg, n); await pen(p, ellipse((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, (l.x1 - l.x0) / 2 + 8, (l.y1 - l.y0) / 2 + 5)); };
  const saved = (p) => p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 20000 });
  const snap = (p) => p.evaluate(() => { const m = window.__mas; return { ann: m.annotations.count, annJson: JSON.stringify(m.annotations.serialize()), sels: m.state.selections.length, cards: document.querySelectorAll('.card .card-foot:not([hidden])').length, cmp: document.querySelectorAll('.card-compare').length, bm: m.nav.bookmarks.length, toc: m.nav.tocEntries().filter((e) => !e.docTitle)[0].title, notes: document.getElementById('notes-editor').innerText.replace(/\s+/g, ' ').trim(), page: m.viewer.currentPage }; });
  const backup = async (p, name) => { await p.click('#btn-settings'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#btn-backup')]); const f = path.join(work, name); fs.copyFileSync(await dl.path(), f); await p.click('#dialog-ok'); await p.click('#settings-close'); return f; };
  const restore = async (p, file, docs) => {
    await p.click('#btn-settings');
    await p.setInputFiles('#restore-input', file);
    await p.waitForSelector('#dialog:not([hidden])'); await p.fill('#dialog-input', PW); await p.click('#dialog-ok');
    await p.waitForFunction(() => window.__mas.library.active, null, { timeout: 15000 }).catch(async (e) => { throw new Error('library not active; dialog: ' + await p.evaluate(() => document.getElementById('dialog-title').textContent + ' | ' + document.getElementById('dialog-body').textContent.slice(0, 120) + ' | hidden=' + document.getElementById('dialog').hidden) + ' | ' + e.message.split('\n')[0]); });
    // the backup password is asked for (it may differ from the current one); then a summary dialog closes the restore
    for (let i = 0; i < 40; i++) {
      const st = await p.evaluate((n) => { const d = document.getElementById('dialog'), inp = document.getElementById('dialog-input'); return { done: window.__mas.library.docs.length === n, dlg: !d.hidden, pw: !d.hidden && !inp.hidden && inp.type === 'password' && inp.value === '' }; }, docs);
      if (st.pw) { await p.fill('#dialog-input', PW); await p.click('#dialog-ok'); await p.waitForTimeout(400); continue; }
      if (st.done) { if (st.dlg) await p.click('#dialog-ok'); break; }
      await p.waitForTimeout(500);
    }
    await p.waitForFunction((n) => window.__mas.library.docs.length === n, docs, { timeout: 20000 });
    await p.waitForTimeout(300);
    if (await p.isVisible('#dialog:not([hidden])')) await p.click('#dialog-ok');
    if (await p.isVisible('#settings:not([hidden])')) await p.click('#settings-close');
  };
  const openDoc = async (p) => { await p.click('.lib-item .lib-open'); await p.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && window.__mas.indexer.complete, null, { timeout: 40000 }); await p.waitForTimeout(600); };

  let b16, s16, p17, c17;
  await step('In the released v1.6.0: annotate a document (handwriting, AI answer, comparison, bookmark, renamed heading, notes) and make an encrypted backup', async () => {
    const c16 = await mk(); const p = await open(c16, OLD);
    assert((await version(p)) === '1.6.0', 'really v1.6.0: ' + await version(p));
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    await p.setInputFiles('#file-input', path.join(FIX, 'outline', 'guideline.pdf'));
    await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId && window.__mas.indexer.complete, null, { timeout: 40000 });
    await p.click('#btn-note');
    const r = await p.evaluate(() => { const q = window.__mas.viewer.pages[0].el.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
    for (let i = 0; i < 4; i++) await pen(p, line(r.x + r.w * 0.2, r.y + r.h * (0.08 + i * 0.02), r.x + r.w * 0.6, r.y + r.h * (0.08 + i * 0.02)));
    await p.click('#np-hl'); await pen(p, line(r.x + r.w * 0.2, r.y + r.h * 0.18, r.x + r.w * 0.5, r.y + r.h * 0.18)); await p.click('#np-hl');
    await p.click('#btn-pen');
    await circleLine(p, 0, 1);
    await p.waitForFunction(() => document.querySelectorAll('.card .card-foot:not([hidden])').length >= 1, null, { timeout: 20000 });
    await p.click('#btn-compare');
    await circleLine(p, 0, 2); await p.waitForFunction(() => window.__mas.compare.status === 'b');
    await circleLine(p, 1, 1); await p.waitForFunction(() => window.__mas.compare.status === 'done', null, { timeout: 20000 });
    await p.click('#btn-pen');
    await p.evaluate(() => { const n = window.__mas.nav; n.toggleBookmark(); const e = n.tocEntries().filter((x) => !x.docTitle)[0]; n.tocEdits[e.id] = { title: 'កែក្នុង v1.6' }; n.changed(); });
    await p.click('#tab-notes'); await p.click('#notes-editor'); await p.keyboard.insertText('កំណត់ត្រាពី v1.6'); await p.click('#tab-answers');
    await p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.notesDirty && !l.saving; }, null, { timeout: 20000 });
    s16 = await snap(p);
    assert(s16.ann === 5 && s16.cards === 2 && s16.cmp === 1 && s16.bm === 1 && s16.toc === 'កែក្នុង v1.6', JSON.stringify({ ...s16, annJson: undefined }));
    b16 = await backup(p, 'from-v16.masbackup');
    await c16.close();
    return `5 strokes, 1 answer, 1 comparison, 1 bookmark, 1 renamed heading, notes; backup ${(fs.statSync(b16).size / 1024).toFixed(0)} KB`;
  });

  await step('v1.7 restores the v1.6 backup: everything is there, identical, and drawn; no AI request is made', async () => {
    c17 = await mk(); p17 = await open(c17, NEW);
    assert(/^(1\.[789]|[23]\.)/.test(await version(p17)), 'current build: ' + await version(p17));
    const reqs = []; p17.on('request', (q) => { if (/\/api\/(ask|compare)\.php/.test(q.url())) reqs.push(q.url()); });
    await restore(p17, b16, 1);
    await openDoc(p17);
    const s = await snap(p17);
    assert(s.annJson === s16.annJson, 'handwriting byte-identical');
    assert(s.cards === 2 && s.cmp === 1 && s.sels === s16.sels && s.bm === 1 && s.toc === 'កែក្នុង v1.6' && /កំណត់ត្រាពី v1.6/.test(s.notes), JSON.stringify({ ...s, annJson: undefined }));
    await p17.evaluate(() => window.__mas.viewer.goToPage(0)); await p17.waitForTimeout(500);
    const ink = await p17.evaluate(() => { const a = window.__mas.annotations.forPage(0); const c = window.__mas.viewer.pages[0].ink; return a.map((s) => { const q = s.pts[Math.floor(s.pts.length / 2)]; const d = c.getContext('2d').getImageData(Math.round(q.nx * c.width) - 3, Math.round(q.ny * c.height) - 3, 7, 7).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 30) n++; return n; }); });
    assert(ink.every((n) => n > 0), 'every v1.6 stroke is drawn by the new engine: ' + ink.join(','));
    assert(reqs.length === 0, 'restored without AI requests');
    return `5 strokes identical and rendered (${ink.join('/')} px hits), answer + comparison + bookmark + heading edit + notes present, 0 AI requests`;
  });

  let b17, s17;
  await step('v1.7 adds new-style strokes (pressure pen, fountain pen) to that document and saves; the old strokes are untouched', async () => {
    await p17.click('#btn-note');
    const r = await p17.evaluate(() => { const q = window.__mas.viewer.pages[0].el.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
    await pen(p17, line(r.x + r.w * 0.2, r.y + r.h * 0.24, r.x + r.w * 0.6, r.y + r.h * 0.24), 0.9);
    await p17.click('#np-type'); await p17.click('#np-type');
    await pen(p17, line(r.x + r.w * 0.2, r.y + r.h * 0.27, r.x + r.w * 0.5, r.y + r.h * 0.30), 0.4);
    await saved(p17);
    s17 = await snap(p17);
    const all = JSON.parse(s17.annJson), old = JSON.parse(s16.annJson);
    assert(all.length === 7 && JSON.stringify(all.slice(0, 5)) === JSON.stringify(old), 'first five strokes unchanged');
    assert(all[5].pts[5].w !== undefined && all[6].style.pen === 'fountain', 'new strokes carry width / pen type');
    b17 = await backup(p17, 'from-v17.masbackup');
    return `7 strokes (5 old unchanged + 2 new with width data); v1.7 backup ${(fs.statSync(b17).size / 1024).toFixed(0)} KB`;
  });

  await step('Roll-back: the released v1.6.0 restores the v1.7 backup and opens the document (new strokes shown with an even width)', async () => {
    const c = await mk(); const p = await open(c, OLD);
    await restore(p, b17, 1);
    await openDoc(p);
    const s = await snap(p);
    assert(s.ann === 7 && s.cards === 2 && s.cmp === 1 && s.bm === 1 && /កំណត់ត្រាពី v1.6/.test(s.notes), JSON.stringify({ ...s, annJson: undefined }));
    await p.evaluate(() => window.__mas.viewer.goToPage(0)); await p.waitForTimeout(500);
    const ink = await p.evaluate(() => { const a = window.__mas.annotations.forPage(0); const c = window.__mas.viewer.pages[0].ink; return a.map((s) => { const q = s.pts[Math.floor(s.pts.length / 2)]; const d = c.getContext('2d').getImageData(Math.round(q.nx * c.width) - 3, Math.round(q.ny * c.height) - 3, 7, 7).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 30) n++; return n; }); });
    assert(ink.every((n) => n > 0), 'all seven strokes drawn by v1.6: ' + ink.join(','));
    await c.close();
    return `v1.6.0 shows all 7 strokes, the answer, the comparison, the bookmark and the notes from the v1.7 backup`;
  });

  await step('No JavaScript errors in either version', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });

  console.log(`\n${results.length - fails}/${results.length} passed`);
  await browser.close();
  srv.kill();
  fs.rmSync(work, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})();
