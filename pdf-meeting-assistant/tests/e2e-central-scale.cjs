// v3.5 central library — a LARGER library: 300 synthetic documents imported through the real file picker on device
// A, uploaded to the central library, then shown on an empty device B. Measures (does not assume): upload time and
// request count on A, time until B lists all 300, list rendering, latency of single changes both ways with 300
// documents present (rename A→B, annotation B→A), and the server storage used. Local server only.
// Usage: tests/run-local-port.sh L && BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-central-scale.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8360/';
const STORE = process.env.STORE || '/tmp/mas-lane-6';
const N = Number(process.env.SCALE_N || 300);
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }
const du = (dir) => { let n = 0; for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); n += f.isDirectory() ? du(p) : fs.statSync(p).size; } return n; };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const profile = async (preset, name) => {
    const ctx = await browser.newContext({ ...devices[preset] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.autoSync', 'true'); localStorage.setItem('mas.lang', JSON.stringify('en')); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    p.reqs = { all: 0, head: 0, byAction: {}, s429: 0 };
    p.on('request', (q) => { if (!q.url().includes('api/sync.php')) return; p.reqs.all++; try { const a = JSON.parse(q.postData() || '{}').a; p.reqs.byAction[a] = (p.reqs.byAction[a] || 0) + 1; } catch (_) { /* ignore */ } });
    p.on('response', (r) => { if (r.url().includes('api/sync.php') && r.status() === 429) p.reqs.s429++; });
    return p;
  };
  const signIn = async (p) => {
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && (!document.getElementById('lock-submit').disabled || document.getElementById('lock').hidden), null, { timeout: 30000 });
    if (await p.evaluate(() => !document.getElementById('lock').hidden)) { await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' }); }
  };
  const count = (p) => p.evaluate(() => (window.__mas.library.all || []).filter((d) => !d.binnedAt).length);
  // async checks (IndexedDB reads) are polled with evaluate, so a pending promise is never taken as "true"
  const until = async (p, fn, arg, ms, label) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg)) return; await sleep(150); } throw new Error('timed out: ' + label); };
  const waitFor = async (p, fn, arg, ms, label) => { try { await p.waitForFunction(fn, arg, { timeout: ms, polling: 200 }); } catch (_) { throw new Error('timed out: ' + label); } };
  let A, B, upMs = 0;

  await step(`1. Device A imports ${N} documents through "Import many documents" and every one reaches the central library`, async () => {
    A = await profile('Desktop Chrome', 'A');
    await signIn(A);
    await waitFor(A, () => window.__mas.library.active && window.__mas.syncui.engine && window.__mas.syncui.engine.enabled, null, 30000, 'A connected (library created at sign-in)');
    const files = Array.from({ length: N }, (_, i) => ({ name: `synthetic-${String(i).padStart(4, '0')}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`SYNTHETIC document ${i}\n` + 'ឯកសារសាកល្បង '.repeat(40 + (i % 50)) + `\n#${i}-${Math.random()}`) }));
    const t0 = Date.now();
    for (let i = 0; i < N; i += 50) {                     // in batches of 50, as a person would pick a folder's files
      const n0 = await count(A);
      await A.setInputFiles('#bulk-files', files.slice(i, i + 50));          // "Import many documents"
      await A.waitForSelector('#dialog:not([hidden]) #dialog-ok'); await A.click('#dialog-ok');
      await waitFor(A, (n) => window.__mas.library.all.filter((d) => !d.binnedAt).length >= n && !(window.__mas.importState() || {}).running, n0 + Math.min(50, N - i), 300000, 'import batch');
    }
    const importMs = Date.now() - t0;
    A.reqs.all = 0; A.reqs.byAction = {};
    const t1 = Date.now();
    await waitFor(A, (n) => { const e = window.__mas.syncui.engine; return e && !e.running && Object.keys(e.idx).filter((k) => k.startsWith('doc:')).length >= n && e.state === 'synced'; }, N, 900000, 'all uploaded');
    upMs = Date.now() - importMs > 0 ? Date.now() - t0 : 0;
    const d = await A.evaluate(() => window.__mas.syncui.diagnostics());
    assert(d.local === N && d.cloud === N && d.up === 0, JSON.stringify({ local: d.local, cloud: d.cloud, up: d.up }));
    return `import ${(importMs / 1000).toFixed(1)} s; all ${N} in the central library ${(upMs / 1000).toFixed(1)} s after the first file was picked (${((Date.now() - t1) / 1000).toFixed(1)} s after the import finished); sync requests after import: ${A.reqs.all} ${JSON.stringify(A.reqs.byAction)}; HTTP 429: ${A.reqs.s429}`;
  });

  let listMs = 0;
  await step(`2. An empty device B signs in and lists all ${N} documents (names first, files on demand); the list shows 200 with "Show more"`, async () => {
    B = await profile('iPad Pro 11', 'B');
    const t0 = Date.now();
    await signIn(B);
    await waitFor(B, (n) => window.__mas.library.active && window.__mas.library.all.filter((d) => !d.binnedAt).length >= n, N, 300000, `B lists ${N}`);
    listMs = Date.now() - t0;
    const remote = await B.evaluate(() => window.__mas.library.all.filter((d) => d.remote).length);
    const r = await B.evaluate(async () => { const t = performance.now(); window.__mas.library.render(); const ms = performance.now() - t; return { ms, items: document.querySelectorAll('#lib-list .lib-item').length, more: !!document.getElementById('lib-show-more') }; });
    return `B listed ${N} in ${(listMs / 1000).toFixed(1)} s from opening the page (${remote} not downloaded = metadata only); one list render ${r.ms.toFixed(0)} ms, ${r.items} items drawn, "Show more": ${r.more}; B requests: ${JSON.stringify(B.reqs.byAction)}`;
  });

  await step(`3. With ${N} documents present: a rename on A reaches B, and an annotation edit on B reaches A (3 times each, measured)`, async () => {
    const ids = await A.evaluate(() => window.__mas.library.all.slice(0, 3).map((d) => d.id));
    const ab = [], ba = [];
    for (let i = 0; i < 3; i++) {
      const title = `SYNTHETIC renamed ${i}`;
      await A.evaluate(([id, t]) => window.__mas.library._patch(id, { title: t }), [ids[i], title]);
      let t0 = Date.now();
      await waitFor(B, ([id, t]) => (window.__mas.library.all.find((d) => d.id === id) || {}).title === t, [ids[i], title], 60000, 'rename on B');
      ab.push(Date.now() - t0);
      const mark = `SYNTHETIC note ${i}`;
      await B.evaluate(async ([id, m]) => { await window.__mas.library.vault.saveState(id, { notePen: [{ page: 0, text: m }] }, { marks: 1 }); window.__mas.syncui.soon(); }, [ids[i], mark]);
      t0 = Date.now();
      await until(A, async ([id, m]) => { const s = await window.__mas.library.vault.loadState(id); return !!(s && s.notePen && s.notePen[0].text === m); }, [ids[i], mark], 60000, 'annotation on A');
      ba.push(Date.now() - t0);
    }
    return `rename A→B ${ab.map((x) => (x / 1000).toFixed(1)).join(' / ')} s; annotation B→A ${ba.map((x) => (x / 1000).toFixed(1)).join(' / ')} s`;
  });

  await step('4. Server resources: storage used, database size, devices', async () => {
    const total = du(path.join(STORE, 'sync'));
    const db = fs.statSync(path.join(STORE, 'sync', 'index.sqlite')).size;
    const info = await A.evaluate(() => window.__mas.syncui.engine.api('info', {}, window.__mas.syncui.engine.conf.token));
    return `${(total / 1048576).toFixed(1)} MB in storage/sync (index.sqlite ${(db / 1024).toFixed(0)} KB), ${info.objects} encrypted records, ${info.devices} devices`;
  });

  if (errors.length) { console.log('page errors: ' + errors.slice(0, 3).join(' | ')); failed++; }
  await browser.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
