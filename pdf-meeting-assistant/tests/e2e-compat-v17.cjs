// v1.8 — compatibility with data made by the REAL v1.7.0 build, in both directions.
// The released v1.7.0 package (unzipped from dist/archive) runs on port 8098, the current code on
// port 8099 (tests/run-local.sh). EMULATED tablet, synthetic pen, MOCK AI.
//   node tests/e2e-compat-v17.cjs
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
  // ---- start the released v1.7.0 package
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-v17-'));
  execSync(`unzip -q "${path.join(ROOT, 'dist/archive/pdf-meeting-assistant-v1.7.0.zip')}" -d "${work}"`);
  const appOld = path.join(work, 'pdf-meeting-assistant');
  const storeOld = path.join(work, 'store'); fs.mkdirSync(storeOld);
  const env = { ...process.env, APP_ENV: 'test', APP_TEST_ANTHROPIC_BASE_URL: 'http://127.0.0.1:8787', APP_TEST_CONFIG: JSON.stringify({ force_https: false, storage_dir: storeOld, anthropic_api_key: 'sk-test-mock', setup_key: 'setupkey-123456', lock_after_minutes: 10 }) };
  execSync(`php -r 'require "app/bootstrap.php"; Auth::setPassword("${PW}"); echo APP_VERSION;'`, { cwd: appOld, env });
  // the test router serves the folder it lives in, so it is copied into the v1.7 package
  fs.mkdirSync(path.join(appOld, 'tests'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'router.php'), path.join(appOld, 'tests', 'router.php'));
  const srv = spawn('php', ['-S', '127.0.0.1:8098', '-t', 'public', path.join(appOld, 'tests', 'router.php')], { cwd: appOld, env, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));

  const browser = await chromium.launch();
  const mk = async () => { const c = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], acceptDownloads: true }); await c.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); } catch (_) {} }); return c; };
  const errors = [];
  const open = async (ctx, base) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(base + ' ' + e.message)); await p.goto(base); await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' }).catch(async (e) => { throw new Error('sign-in did not complete at ' + base + ' — message: "' + await p.evaluate(() => (document.getElementById('lock-msg') || {}).textContent || '').catch(() => '?') + '" · ' + e.message.split('\n')[0]); }); return p; };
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


  let bOld, sOld, pNew, cNew, bNew;
  await step('In the released v1.7.0: annotate a document (pressure handwriting, AI answer, comparison, bookmark, notes) and make an encrypted backup', async () => {
    const c = await mk(); const p = await open(c, OLD);
    assert((await version(p)) === '1.7.0', 'really v1.7.0: ' + await version(p));
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    await p.setInputFiles('#file-input', path.join(FIX, 'outline', 'guideline.pdf'));
    await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId && window.__mas.indexer.complete, null, { timeout: 40000 });
    await p.click('#btn-note');
    const r = await p.evaluate(() => { const q = window.__mas.viewer.pages[0].el.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
    for (let i = 0; i < 4; i++) await pen(p, line(r.x + r.w * 0.2, r.y + r.h * (0.08 + i * 0.02), r.x + r.w * 0.6, r.y + r.h * (0.08 + i * 0.02)), 0.3 + i * 0.2);
    await p.click('#btn-pen'); await p.waitForTimeout(300);
    await circleLine(p, 0, 1);
    await p.waitForFunction(() => document.querySelectorAll('.card .card-foot:not([hidden])').length >= 1, null, { timeout: 25000 });
    await p.click('#btn-compare');
    await circleLine(p, 0, 2); await p.waitForFunction(() => window.__mas.compare.status === 'b', null, { timeout: 15000 });
    await circleLine(p, 1, 1); await p.waitForFunction(() => window.__mas.compare.status === 'done', null, { timeout: 25000 });
    await p.click('#btn-pen');
    await p.evaluate(() => { const n = window.__mas.nav; n.toggleBookmark(); const e = n.tocEntries().filter((x) => !x.docTitle)[0]; n.tocEdits[e.id] = { title: 'កែក្នុង v1.7' }; n.changed(); });
    await p.click('#tab-notes'); await p.click('#notes-editor'); await p.keyboard.insertText('កំណត់ត្រាពី v1.7'); await p.click('#tab-answers');
    await p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.notesDirty && !l.saving; }, null, { timeout: 20000 });
    sOld = await snap(p);
    assert(sOld.ann === 4 && sOld.cards === 2 && sOld.cmp === 1 && sOld.bm === 1 && sOld.toc === 'កែក្នុង v1.7', JSON.stringify({ ...sOld, annJson: undefined }));
    bOld = await backup(p, 'from-v17.masbackup');
    await c.close();
    return `4 strokes, 1 answer, 1 comparison, 1 bookmark, 1 renamed heading, notes; backup ${(fs.statSync(bOld).size / 1024).toFixed(0)} KB`;
  });

  await step('v1.8 restores the v1.7 backup: everything is there and identical; no AI request; the conversation panel is simply empty', async () => {
    cNew = await mk(); pNew = await open(cNew, NEW);
    assert((await version(pNew)).match(/^(1\.(8|9)|[23]\.)/), 'current build: ' + await version(pNew));
    const reqs = []; pNew.on('request', (q) => { if (/\/api\/(ask|compare|chat|handwriting)\.php/.test(q.url())) reqs.push(q.url()); });
    await restore(pNew, bOld, 1);
    await openDoc(pNew);
    const s = await snap(pNew);
    assert(s.annJson === sOld.annJson, 'handwriting byte-identical');
    assert(s.cards === 2 && s.cmp === 1 && s.sels === sOld.sels && s.bm === 1 && s.toc === 'កែក្នុង v1.7' && /កំណត់ត្រាពី v1.7/.test(s.notes), JSON.stringify({ ...s, annJson: undefined }));
    const ch = await pNew.evaluate(() => ({ d: window.__mas.chat.docConvs.length, g: window.__mas.chat.general.length, ask: document.querySelectorAll('.card [data-a="ask"]').length }));
    assert(ch.d === 0 && ch.g === 0 && ch.ask === 2, 'no conversations yet; old cards gained the "ask" button: ' + JSON.stringify(ch));
    assert(reqs.length === 0, 'restored without AI requests');
    return '4 strokes identical, answer + comparison + bookmark + heading edit + notes present, 0 AI requests';
  });

  await step('v1.8 continues from a v1.7 answer card (សួរបន្ត), adds a general conversation, saves and backs up', async () => {
    await pNew.evaluate(() => document.querySelector('.card:not(.card-compare) [data-a="ask"]').click());
    await pNew.waitForTimeout(300);
    assert(await pNew.evaluate(() => window.__mas.chat.scope) === 'selection', 'selected-passage scope from an old card');
    await pNew.fill('#chat-text', 'តើចំណុចនេះអនុវត្តយ៉ាងណា?'); await pNew.click('#chat-send');
    await pNew.waitForFunction(() => { const c = window.__mas.chat; return !c.busy && c.conv && c.conv.msgs.length === 2 && c.conv.msgs[1].text; }, null, { timeout: 25000 });
    await pNew.evaluate(() => window.__mas.chat.setScope('general'));
    await pNew.fill('#chat-text', 'សំណួរទូទៅមួយ'); await pNew.click('#chat-send');
    await pNew.waitForFunction(() => { const c = window.__mas.chat; return !c.busy && c.kind === 'general' && c.conv && c.conv.msgs.length === 2 && c.conv.msgs[1].text; }, null, { timeout: 25000 });
    await pNew.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.chatsDirty; }, null, { timeout: 20000 });
    const s = await snap(pNew);
    assert(s.annJson === sOld.annJson && s.cards === 2 && s.cmp === 1, 'v1.7 content untouched by the conversation');
    bNew = await backup(pNew, 'from-v18.masbackup');
    return `1 document conversation + 1 general conversation; v1.8 backup ${(fs.statSync(bNew).size / 1024).toFixed(0)} KB`;
  });

  await step('The v1.8 backup restores on a clean device with both conversations (0 AI requests)', async () => {
    const c = await mk(); const p = await open(c, NEW);
    const reqs = []; p.on('request', (q) => { if (/\/api\/(ask|compare|chat|handwriting)\.php/.test(q.url())) reqs.push(q.url()); });
    await restore(p, bNew, 1);
    await p.waitForFunction(() => window.__mas.chat.general.length === 1, null, { timeout: 15000 });
    await openDoc(p);
    const ch = await p.evaluate(() => ({ d: window.__mas.chat.docConvs.map((x) => x.msgs.length), g: window.__mas.chat.general.map((x) => x.msgs.length) }));
    assert(ch.d.length === 1 && ch.d[0] === 2 && ch.g[0] === 2, JSON.stringify(ch));
    assert(reqs.length === 0, 'no AI requests: ' + reqs.length);
    await c.close();
    return 'document conversation and general conversation restored from the backup';
  });

  await step('Roll-back: the released v1.7.0 restores the v1.8 backup and opens the document; conversations are ignored, nothing else is lost', async () => {
    const c = await mk(); const p = await open(c, OLD);
    await restore(p, bNew, 1);
    await openDoc(p);
    const s = await snap(p);
    assert(s.annJson === sOld.annJson && s.cards === 2 && s.cmp === 1 && s.bm === 1 && /កំណត់ត្រាពី v1.7/.test(s.notes), JSON.stringify({ ...s, annJson: undefined }));
    await c.close();
    return 'v1.7.0 shows the 4 strokes, the answer, the comparison, the bookmark and the notes from the v1.8 backup';
  });

  await step('No JavaScript errors in either version', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });

  console.log(`\n${results.length - fails}/${results.length} passed`);
  await browser.close();
  srv.kill();
  process.exit(fails ? 1 : 0);
})();
