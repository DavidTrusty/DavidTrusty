// Hosting check (Settings → Check the server): signed-in only; reports PHP limits, extensions, SQLite (driver, version,
// WAL, a write/read round trip in a throw-away database inside the app's own storage that is deleted again), this
// app's own file count and a "ready for sync" summary. Runs against the LOCAL test server only — the real hosting
// figures come from running it on the server (docs/HOSTING-CHECK.md).
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const STORE = process.env.STORE || '';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await ctx.addInitScript(() => { localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"'); });
  let r;
  await step('1. Not signed in: refused', async () => { const s = (await fetch(BASE + 'api/hosting-check.php')).status; assert(s === 401, 'status ' + s); return '401'; });
  await step('2. Signed in: SQLite round trip, WAL, private storage, ready summary; no paths or secrets in the answer', async () => {
    await p.goto(BASE);
    await p.waitForFunction(() => !document.getElementById('lock-submit').disabled);
    await p.fill('#lock-password', 'meeting-pass-2026'); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    const raw = await p.evaluate(async () => (await fetch('api/hosting-check.php')).text());
    r = JSON.parse(raw);
    assert(r.sqlite.pdo_sqlite && r.sqlite.write_read === true && r.sqlite.wal === true && /^3\./.test(r.sqlite.version), JSON.stringify(r.sqlite));
    assert(Object.values(r.ready).every(Boolean), JSON.stringify(r.ready));
    assert(typeof r.app_files.count === 'number', 'file count');
    assert(r.opcache && typeof r.opcache.jit === 'boolean' && typeof r.opcache.enabled === 'boolean', JSON.stringify(r.opcache));
    assert(!raw.includes('/tmp/') && !/sk-test|setupkey|meeting-pass/.test(raw), 'a path or secret in the answer');
    return `SQLite ${r.sqlite.version}, ${r.app_files.count} app files`;
  });
  await step('3. The throw-away database was deleted', async () => {
    if (!STORE) return 'skipped (STORE not given)';
    const left = fs.readdirSync(STORE).filter((f) => f.startsWith('hostcheck-'));
    assert(!left.length, left.join(', ')); return 'none left';
  });
  await step('4. Settings shows the new rows', async () => {
    await p.click('#btn-settings'); await p.click('#btn-hosting'); await p.waitForSelector('#dialog:not([hidden]) .host-t');
    const t = await p.textContent('.host-t');
    assert(t.includes('SQLite') && t.includes('Ready for sync') && /PHP JIT(✓ off|⚠ on)/.test(t), t.slice(-300)); return 'shown';
  });
  await step('5. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await b.close();
  console.log(`\n${passed}/${passed + failed} hosting check steps passed`);
  process.exit(failed ? 1 : 0);
})();
