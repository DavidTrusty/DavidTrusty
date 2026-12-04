// v3.2 automatic encrypted backups and retention through the real screens (Chromium tablet). Everything is off by
// default. The folder picker cannot be driven by a test: window.showDirectoryPicker is replaced by a folder in the
// browser's own private file system (OPFS) — the same FileSystemDirectoryHandle API the real picker returns.
// A second browser context without the folder API stands in for Android / iPad / iPhone (reminder bar instead).
// SYNTHETIC document only.
const { chromium, devices } = require('playwright');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (opts = {}) => {
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'], acceptDownloads: true });
    await ctx.addInitScript((noFolder) => {
      localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"');
      if (noFolder) { delete window.showDirectoryPicker; window.showDirectoryPicker = undefined; }
      else window.showDirectoryPicker = async () => { const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('SYNTHETIC-backups', { create: true }); };
    }, !!opts.noFolder);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    await page.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.library.status === 'saved', null, { timeout: 20000 });
    return page;
  };
  const files = (p) => p.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('SYNTHETIC-backups', { create: true }); const out = []; for await (const [n] of d.entries()) out.push(n); return out.sort(); });
  const toastHas = (p, w) => p.waitForFunction((x) => [...document.querySelectorAll('.toast')].some((t) => t.textContent.includes(x)), w, { timeout: 15000 });
  let A;

  await step('1. Off by default: Settings shows "Automatic backup: Off", bin "Never"; the folder row is offered (Chromium)', async () => {
    A = await open();
    await A.click('#btn-settings');
    await A.waitForSelector('#set-bk');
    const r = await A.evaluate(() => ({ bk: document.querySelector('#set-bk .on')?.dataset.v, bin: document.querySelector('#set-bin .on')?.dataset.v, folder: !document.getElementById('bk-folder-row').hidden, note: document.getElementById('bk-auto-note').textContent }));
    assert(r.bk === 'off' && r.bin === '0' && r.folder, JSON.stringify(r));
    assert(await A.evaluate(async () => (await window.__mas.library.autoCheck()) === 'not-due'), 'off must never be due');
    return r.note.slice(0, 80);
  });

  await step('2. Choose a folder + Daily: an encrypted backup is written there by itself, checked, readable only with the password', async () => {
    await A.click('#btn-bk-folder');
    await A.waitForFunction(() => /SYNTHETIC-backups/.test(document.getElementById('bk-folder-name').textContent));
    await A.click('#set-bk [data-v="daily"]');
    await toastHas(A, 'Automatic backup saved');
    const names = await files(A);
    assert(names.length === 1 && /^chandydocument-auto-\d{8}-\d{6}\.masbackup$/.test(names[0]), JSON.stringify(names));
    const chk = await A.evaluate(async () => {
      const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('SYNTHETIC-backups');
      let f; for await (const [, e] of d.entries()) f = await e.getFile();
      const { Vault } = await import('./assets/js/vault.js');
      const info = await Vault.readBackup(f);
      const raw = new TextDecoder().decode(new Uint8Array(await f.arrayBuffer()));
      const res = await window.__mas.library.vault.verifyBackup(f, 'meeting-pass-2026');
      let wrong = 'accepted'; try { await window.__mas.library.vault.verifyBackup(f, 'wrong-password-x'); } catch (e) { wrong = e.code || 'refused'; }
      return { docs: info.header.records.filter((r) => r.s === 'docs').length, plain: /SYNTHETIC|ក្រសួង/.test(raw), bad: res.bad, wrong };
    });
    assert(chk.docs === 1 && !chk.plain && chk.bad === 0 && chk.wrong !== 'accepted', JSON.stringify(chk));
    return `1 file, ${chk.docs} document, no readable text, wrong password ${chk.wrong}`;
  });

  await step('3. Not due again the same day; when due again a second file is written', async () => {
    assert(await A.evaluate(async () => (await window.__mas.library.autoCheck()) === 'not-due'), 'due again at once');
    await A.waitForTimeout(1100);   // names have one-second resolution
    const r = await A.evaluate(async () => { localStorage.setItem('mas.lib.backupAt', String(Date.now() - 25 * 3600000)); return window.__mas.library.autoCheck(); });
    assert(r === 'saved', r);
    assert((await files(A)).length === 2, 'two files');
    return 'saved';
  });

  await step('4. Keep 3: older automatic backups are removed, other files in the folder are never touched', async () => {
    await A.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('SYNTHETIC-backups'); const w = await (await d.getFileHandle('my-own-notes.txt', { create: true })).createWritable(); await w.write('mine'); await w.close(); });
    await A.click('#set-bk-keep [data-v="3"]');
    for (let i = 0; i < 3; i++) {
      await A.waitForTimeout(1100);
      const r = await A.evaluate(async () => { localStorage.setItem('mas.lib.backupAt', String(Date.now() - 25 * 3600000)); return window.__mas.library.autoCheck(); });
      assert(r === 'saved', r);
    }
    const names = await files(A);
    const auto = names.filter((n) => n.startsWith('chandydocument-auto-'));
    assert(auto.length === 3 && names.includes('my-own-notes.txt'), JSON.stringify(names));
    return names.length + ' files: 3 automatic + your own file';
  });

  await step('5. Nothing runs while a dialog is open (it waits: "later")', async () => {
    const r = await A.evaluate(async () => {
      localStorage.setItem('mas.lib.backupAt', String(Date.now() - 25 * 3600000));
      document.getElementById('dialog').hidden = false;
      const res = await window.__mas.library.autoCheck();
      document.getElementById('dialog').hidden = true;
      return res;
    });
    assert(r === 'later', r);
    return r;
  });

  await step('6. Bin retention: asks first; an expired item with no newer backup waits; after a backup it is removed', async () => {
    const id = await A.evaluate(() => window.__mas.library.docs[0].id);
    await A.evaluate(async (i) => { await window.__mas.library._patch(i, { binnedAt: Date.now() - 40 * 86400000 }); localStorage.setItem('mas.lib.backupAt', String(Date.now() - 45 * 86400000)); localStorage.setItem('mas.bk.period', '"off"'); }, id);
    await A.click('#set-bin [data-v="30"]');
    await A.waitForSelector('#dialog:not([hidden])');
    const warn = await A.textContent('#dialog-body');
    assert(/30 days/.test(warn) && /cannot be undone/.test(warn), warn);
    await A.click('#dialog-ok');
    await A.waitForFunction(() => /waiting for a new backup/.test(document.getElementById('bin-auto-note').textContent), null, { timeout: 10000 });
    assert(await A.evaluate((i) => window.__mas.library.all.some((d) => d.id === i), id), 'removed without a backup');
    await A.evaluate(async () => { localStorage.setItem('mas.lib.backupAt', String(Date.now())); await window.__mas.library.applyBinRetention(); });
    await toastHas(A, 'removed permanently from the bin');
    assert(await A.evaluate((i) => !window.__mas.library.all.some((d) => d.id === i), id), 'still there after a backup');
    return 'waited, then removed';
  });

  await step('7. Without folder access (stands in for Android / iPad / iPhone): a reminder bar on the home screen (not over the open document), never a pop-up; "Back up now" saves and hides it', async () => {
    const B = await open({ noFolder: true });
    await B.click('#btn-settings');
    const note = await B.textContent('#bk-auto-note');
    assert(await B.isHidden('#bk-folder-row') && /cannot save files on its own/.test(note), note);
    await B.click('#set-bk [data-v="weekly"]');
    await B.click('#settings-close');
    await B.waitForFunction(() => !document.getElementById('bk-due').hidden, null, { timeout: 10000 });
    assert(!(await B.isVisible('#bk-due')), 'the reminder must not show over the open document');
    await B.evaluate(() => document.getElementById('btn-new').click());   // back to the home screen (the document stays saved)
    await B.waitForSelector('#bk-due', { state: 'visible', timeout: 10000 });
    assert(await B.isHidden('#dialog'), 'a dialog popped up');
    const [dl] = await Promise.all([B.waitForEvent('download', { timeout: 20000 }), B.click('#bk-due-now')]);
    assert(/\.masbackup$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await B.waitForSelector('#dialog:not([hidden])'); await B.click('#dialog-ok');   // the manual backup's "saved and checked" message
    await B.waitForSelector('#bk-due', { state: 'hidden' });
    assert(await B.evaluate(async () => (await window.__mas.library.autoCheck()) === 'not-due'), 'still due after the backup');
    return dl.suggestedFilename();
  });

  await step('8. Server: monthly usage logs beyond "usage_log_months" are pruned, newest kept, other files untouched', async () => {
    const { execFileSync } = require('child_process');
    const fs = require('fs'), os = require('os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-usage-'));
    for (const m of ['2024-01', '2024-02', '2025-11', '2025-12', '2026-12']) fs.writeFileSync(path.join(dir, `usage-${m}.log`), '{}\n');
    fs.writeFileSync(path.join(dir, 'other.log'), 'x');
    const out = execFileSync('php', ['-r', `require 'app/lib/Limits.php'; echo Limits::pruneUsageLogs($argv[1], 3);`, dir], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
    const left = fs.readdirSync(dir).sort();
    fs.rmSync(dir, { recursive: true, force: true });
    assert(out.trim() === '2' && left.join(',') === 'other.log,usage-2025-11.log,usage-2025-12.log,usage-2026-12.log', out + ' ' + left.join(','));
    return 'removed 2, kept 3 newest + other.log';
  });

  await step('9. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} automatic backup / retention steps passed`);
  process.exit(failed ? 1 : 0);
})();
