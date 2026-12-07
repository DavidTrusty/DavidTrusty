// v3.4.1 folder explorer in the browser: starter folders (never moving documents), new / nested folders, breadcrumb,
// multi-select move, drag-and-drop, rename (documents follow), colour and icon, copy, delete with confirmation and
// restore from the recycle bin, every folder synced (v3.4.2: no device-only folders), upload into the open
// folder, on-device folder suggestion with accept, misplaced check, Knowledge Centre limited to a folder, long press
// on touch screens, everything kept after a reload. SYNTHETIC documents only (written here), no AI request.
// Usage: BASE=http://127.0.0.1:83L0/ STORE=/tmp/mas-lane-L node tests/e2e-folders.cjs   (after tests/run-local-port.sh L)
//        DEVICE='iPhone 15' COLOR=dark … for the phone run (long press instead of drag-and-drop)
const pw = require('playwright');
const path = require('path'); const fs = require('fs'); const os = require('os');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const DEVICE = process.env.DEVICE || '';
const COLOR = process.env.COLOR || 'light';
const SHOTS = process.env.SHOTS || '';
const PW = 'meeting-pass-2026';
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };

// synthetic Khmer/English letters — kinds the on-device classifier recognises
const LETTERS = {
  'inv-board': 'លិខិតអញ្ជើញ\nសូមគោរពអញ្ជើញ ឯកឧត្តម លោកជំទាវ ចូលរួមកិច្ចប្រជុំ ស្តីពីការពិនិត្យផែនការថវិកាឆ្នាំ២០២៧ ដែលនឹងប្រព្រឹត្តទៅនៅថ្ងៃទី១៥ ខែមករា ឆ្នាំ២០២៧ វេលាម៉ោង ៨:៣០ ព្រឹក នៅសាលប្រជុំ ក។ Invitation to the meeting.',
  'inv-water': 'លិខិតអញ្ជើញ\nសូមគោរពអញ្ជើញ លោកប្រធាននាយកដ្ឋាន ចូលរួមកិច្ចប្រជុំពិភាក្សា ស្តីពីគម្រោងផ្គត់ផ្គង់ទឹកស្អាត ថ្ងៃទី២០ ខែមករា ឆ្នាំ២០២៧ ម៉ោង ២:០០ រសៀល។',
  'law-roads': 'ច្បាប់\nស្តីពីការគ្រប់គ្រងផ្លូវថ្នល់\nជំពូកទី១ បទប្បញ្ញត្តិទូទៅ\nមាត្រា ១ ច្បាប់នេះមានគោលបំណងកំណត់ការគ្រប់គ្រងផ្លូវថ្នល់។\nមាត្រា ២ ច្បាប់នេះមានវិសាលភាពអនុវត្តលើផ្លូវជាតិ។',
  'report-q4': 'របាយការណ៍\nស្តីពីលទ្ធផលការងារប្រចាំត្រីមាសទី៤ ឆ្នាំ២០២៦\nI. សេចក្តីផ្តើម\nII. លទ្ធផលសម្រេចបាន\nIII. បញ្ហាប្រឈម\nIV. ទិសដៅបន្ត។ Quarterly report.',
  'letter-hr': 'លិខិតជម្រាបជូន\nកម្មវត្ថុ៖ ការស្នើសុំបុគ្គលិកបន្ថែម\nយោង៖ លិខិតលេខ ១២៣ ចុះថ្ងៃទី១ ខែធ្នូ ឆ្នាំ២០២៦\nសេចក្តីដូចមានចែងក្នុងកម្មវត្ថុ និងយោងខាងលើ ខ្ញុំសូមជម្រាបជូន។',
  'report-water': 'របាយការណ៍\nស្តីពីវឌ្ឍនភាពគម្រោងផ្គត់ផ្គង់ទឹកស្អាត ខែធ្នូ ឆ្នាំ២០២៦\nI. សេចក្តីផ្តើម II. វឌ្ឍនភាព III. សំណូមពរ។',
};

(async () => {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mas-folders-'));
  const files = Object.entries(LETTERS).map(([k, v]) => { const f = path.join(TMP, k + '.txt'); fs.writeFileSync(f, v); return f; });
  const extra = path.join(TMP, 'inv-late.txt'); fs.writeFileSync(extra, LETTERS['inv-board'].replace('២០២៧', '២០២៨') + '\nលិខិតអញ្ជើញទី២');
  const here = path.join(TMP, 'minutes-jan.txt'); fs.writeFileSync(here, 'កំណត់ហេតុកិច្ចប្រជុំ ថ្ងៃទី១៥ ខែមករា ឆ្នាំ២០២៧ (synthetic minutes)');

  const browser = await pw.chromium.launch();
  const dev = DEVICE ? pw.devices[DEVICE] : { viewport: { width: 1366, height: 900 } };
  const touch = !!(dev && dev.hasTouch);
  const ctx = await browser.newContext({ ...dev, colorScheme: COLOR });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const ai = []; page.on('request', (r) => { if (/\/api\/(knowledge|ask|chat|overview|schedule|search-expand|search-rank)\.php/.test(r.url())) ai.push(r.url()); });
  const M = (fn, a) => page.evaluate(fn, a);
  const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); if (SHOTS) await shot('fail-' + n).catch(() => {}); } };
  const shot = async (name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); } };
  // after a reload the app may unlock by itself from the cached key (within the lock time) — then there is nothing to type
  const login = async () => {
    await page.waitForFunction(() => document.getElementById('lock').hidden || !document.getElementById('lock-submit').disabled, null, { timeout: 30000 })
      .catch(async () => { throw new Error('sign-in button stays disabled: ' + await M(() => document.getElementById('lock-sub').textContent)); });
    if (await M(() => document.getElementById('lock').hidden)) return;
    await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
  };
  const docBy = (k) => M((k) => { const d = window.__mas.library.all.find((x) => (x.name || '').startsWith(k)); return d ? { id: d.id, folder: d.folder || '', binnedAt: d.binnedAt || 0, classification: d.classification || 'normal', title: d.title } : null; }, k);
  const folderOf = async (k) => ((await docBy(k)) || {}).folder;
  const listed = () => M(() => [...document.querySelectorAll('#lib-list .lib-item[data-id]')].map((li) => window.__mas.library.all.find((d) => d.id === li.dataset.id).name));
  const cards = () => M(() => [...document.querySelectorAll('#lx-folders .lx-folder')].map((li) => li.dataset.path));
  const go = (p) => M((p) => window.__mas.library.x.go(p), p);
  const dlg = async () => page.waitForSelector('#dialog:not([hidden])');
  // the dialog's effects are asynchronous (vault writes, then a render); a second dialog may open straight after
  const ok = async () => { await page.click('#dialog-ok'); await page.waitForTimeout(150); await page.waitForFunction(() => window.__mas.library.status !== 'saving'); await page.waitForTimeout(350); };
  const sheet = async (k) => { await page.waitForSelector('#actions:not([hidden])'); await page.click(`#actions-list [data-k="${k}"]`); };
  const pick = async (pathTo) => { await dlg(); await page.locator(`#dialog-body input[name="lx-to"][value="${pathTo.replace(/"/g, '\\"')}"]`).first().check(); await ok(); };
  const newFolder = async (name, local = false) => { await page.click('#lx-newf'); await dlg(); await page.fill('#dialog-input', name); if (local) await page.check('#lx-new-local'); await ok(); };
  const home = async () => { await M(() => document.getElementById('btn-new').click()); await page.waitForSelector('#lib:not([hidden]) #lib-x:not([hidden])'); };
  const folderMenu = async (p) => {
    if (process.env.DBG) await M(() => { window.__ev = []; if (!window.__evOn) { window.__evOn = 1; for (const t of ['pointerdown', 'pointerup', 'click']) document.addEventListener(t, (e) => window.__ev.push(t + ':' + (e.pointerType || '') + ':' + String(e.target.className).slice(0, 30) + ':' + e.defaultPrevented), true); } });
    await page.click(`#lx-folders .lx-folder[data-path="${p}"] .lx-fmore`);
    if (process.env.DBG) { await page.waitForTimeout(400); console.log('DBG', p, await M(() => JSON.stringify({ ev: window.__ev, actions: document.getElementById('actions').hidden, sw: JSON.stringify(window.__mas.library.x._swallow), lf: window.__mas.library.x._longFired, lp: !!window.__mas.library.x._lpCancel, sheet: document.getElementById('actions-title') ? document.getElementById('actions-title').textContent : '', sel: window.__mas.library.x.selecting }))); }
  };

  await page.goto(BASE);
  await login();
  await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');

  await step('6 synthetic letters imported into the top level; the explorer offers starter folders; no AI request', async () => {
    await page.setInputFiles('#bulk-files', files);
    await dlg(); await page.click('#dialog-ok');
    await page.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 120000, polling: 300 });
    if (await page.isVisible('#dialog:not([hidden]) #dialog-ok')) await page.click('#dialog-ok');
    for (let t0 = Date.now(); (await M(async () => (await window.__mas.library.vault.kvKeys('text:')).length)) < 6; await page.waitForTimeout(300)) if (Date.now() - t0 > 60000) throw new Error('texts not stored');
    await page.waitForSelector('#lib-x:not([hidden]) #lx-start:not([hidden])');
    const l = await listed();
    assert(l.length === 6, 'top level lists ' + l.length);
    assert(!ai.length, 'AI requests: ' + ai.join(','));
    return `${l.length} documents, starter offer shown`;
  });

  await step('Starter folders: created empty and renameable; NO existing document is moved', async () => {
    await page.click('#lx-start-yes'); await dlg();
    const boxes = await page.locator('#dialog-body [data-st]').count();
    await ok();
    await page.waitForFunction(() => document.querySelectorAll('#lx-folders .lx-folder').length >= 9, null, { timeout: 5000 }).catch(() => {});
    const c = await cards();
    assert(boxes === 9 && c.length === 9, `offered ${boxes}, created ${c.length}`);
    assert(c.includes('ឯកសារកិច្ចប្រជុំ') && c.includes('ច្បាប់ និងបទប្បញ្ញត្តិ'), 'Khmer starter names: ' + c.join(', '));
    const moved = await M(() => window.__mas.library.docs.filter((d) => d.folder).length);
    assert(moved === 0, moved + ' documents were moved');
    assert(await page.isHidden('#lx-start'), 'offer hidden once folders exist');
    await shot('01-starters');
    return c.length + ' folders, 0 documents moved';
  });

  await step('New folder and nested subfolder; breadcrumb shows each level and goes back up', async () => {
    await newFolder('Board 2026');
    await page.click('#lx-folders .lx-folder[data-path="Board 2026"] .lx-fopen');
    await page.waitForSelector('.lx-crumb.cur:has-text("Board 2026")');
    await newFolder('Minutes');
    await page.click('#lx-folders .lx-folder[data-path="Board 2026/Minutes"] .lx-fopen');
    const crumbs = await M(() => [...document.querySelectorAll('#lx-crumbs .lx-crumb')].map((b) => b.textContent.trim()));
    assert(crumbs.length === 3 && crumbs[2] === 'Minutes', 'crumbs: ' + crumbs.join(' › '));
    assert(await page.isVisible('#lx-empty'), 'empty-folder message');
    await page.click('#lx-crumbs .lx-crumb[data-go="Board 2026"]');
    assert((await M(() => window.__mas.library.cwd)) === 'Board 2026', 'back to parent');
    await page.click('#lx-crumbs .lx-crumb[data-go=""]');
    return crumbs.join(' › ');
  });

  await step('Multi-select: two documents moved together with the folder picker', async () => {
    await page.click('#lx-select');
    for (const k of ['inv-board', 'inv-water']) { const d = await docBy(k); await page.click(`#lib-list .lib-item[data-id="${d.id}"] .lib-main`); }
    assert((await page.textContent('#lx-selcount')).match(/2|២/), 'count shows 2');
    await page.click('#lx-sel-move');
    await pick('Board 2026/Minutes');
    const f = [await folderOf('inv-board'), await folderOf('inv-water')];
    assert(f.every((x) => x === 'Board 2026/Minutes'), 'folders: ' + f.join(','));
    assert(await page.isHidden('#lx-selbar'), 'select mode ends');
    const l = await listed();
    assert(l.length === 4 && !l.some((x) => x.startsWith('inv-')), 'top level now: ' + l.join(','));
    return 'moved 2';
  });

  if (!touch) {
    await step('Drag-and-drop (computer): a document onto a folder card, a folder onto a breadcrumb', async () => {
      const d = await docBy('law-roads');
      await page.dragAndDrop(`#lib-list .lib-item[data-id="${d.id}"]`, '#lx-folders .lx-folder[data-path="ច្បាប់ និងបទប្បញ្ញត្តិ"]');
      await page.waitForFunction((id) => (window.__mas.library.all.find((x) => x.id === id).folder || '') === 'ច្បាប់ និងបទប្បញ្ញត្តិ', d.id, { timeout: 5000 });
      // folder → folder, then back to the top level through the breadcrumb
      await page.dragAndDrop('#lx-folders .lx-folder[data-path="ឯកសារយោង"]', '#lx-folders .lx-folder[data-path="Board 2026"]');
      await page.waitForFunction(() => !!window.__mas.library.x.tree().get('Board 2026/ឯកសារយោង'), null, { timeout: 5000 });
      await go('Board 2026');
      await page.dragAndDrop('#lx-folders .lx-folder[data-path="Board 2026/ឯកសារយោង"]', '#lx-crumbs .lx-crumb[data-go=""]');
      await page.waitForFunction(() => !!window.__mas.library.x.tree().get('ឯកសារយោង'), null, { timeout: 5000 });
      await go('');
      return 'document and folder dropped';
    });
  } else {
    await step('Long press (touch screen) opens the document menu and the folder menu', async () => {
      const d = await docBy('law-roads');
      const press = async (sel) => {
        const b = await page.locator(sel).first().boundingBox();
        const x = b.x + b.width / 2, y = b.y + Math.min(20, b.height / 2);
        await page.locator(sel).first().dispatchEvent('pointerdown', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: true });
        await page.waitForTimeout(750);
        await page.locator(sel).first().dispatchEvent('pointerup', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true });
      };
      await press(`#lib-list .lib-item[data-id="${d.id}"]`);
      await page.waitForSelector('#actions:not([hidden]) [data-k="folder"]');
      await sheet('folder');
      await pick('ច្បាប់ និងបទប្បញ្ញត្តិ');
      assert((await folderOf('law-roads')) === 'ច្បាប់ និងបទប្បញ្ញត្តិ', 'moved from the long-press menu');
      await press('#lx-folders .lx-folder[data-path="ឯកសារយោង"]');
      await page.waitForSelector('#actions:not([hidden]) [data-k="rename"]');
      await page.click('#actions-cancel');
      await shot('02-phone-folders');
      return 'menus open after 550 ms';
    });
  }

  await step('Rename a folder: its documents and subfolders follow; colour and icon kept in the synced record', async () => {
    await folderMenu('Board 2026'); await sheet('look'); await dlg();
    await page.click('#dialog-body .lx-sw.c-red span'); await page.click('#dialog-body .lx-ic input[value="meeting"] + span'); await ok();
    await folderMenu('Board 2026'); await sheet('rename'); await dlg(); await page.fill('#dialog-input', 'Board meetings'); await ok();
    const f = await folderOf('inv-board');
    assert(f === 'Board meetings/Minutes', 'document folder ' + f);
    const rec = await M(async () => Object.values((await window.__mas.library.vault.kvGet('folders')).items).find((r) => r.path === 'Board meetings'));
    assert(rec && rec.color === 'red' && rec.icon === 'meeting', 'record: ' + JSON.stringify(rec));
    assert((await cards()).includes('Board meetings') && !(await cards()).includes('Board 2026'), 'card renamed');
    return 'Board 2026 → Board meetings';
  });

  await step('Favourite and pin: shown in quick access at the top level', async () => {
    await folderMenu('Board meetings'); await sheet('pin');
    await folderMenu('របាយការណ៍'); await sheet('fav');
    await page.waitForFunction(() => document.querySelectorAll('#lx-quick .lx-qchip').length >= 2, null, { timeout: 5000 }).catch(() => {});
    const q = await M(() => [...document.querySelectorAll('#lx-quick .lx-qchip')].map((b) => b.dataset.go));
    assert(q.includes('Board meetings') && q.includes('របាយការណ៍'), 'quick: ' + q.join(','));
    return q.join(', ');
  });

  await step('Copy a document into a folder (file and readable text copied; the original stays)', async () => {
    const d = await docBy('report-q4');
    await page.click(`#lib-list .lib-item[data-id="${d.id}"] .lib-more`); await sheet('copy');
    await pick('របាយការណ៍');
    await page.waitForFunction(() => window.__mas.library.all.filter((x) => (x.name || '').startsWith('report-q4')).length === 2, null, { timeout: 10000 });
    const copy = await M(() => window.__mas.library.all.find((x) => (x.name || '').startsWith('report-q4') && x.folder === 'របាយការណ៍'));
    const tx = await M(async (id) => ((await window.__mas.library.textRecord(id)) || {}).t || '', copy.id);
    assert(/ត្រីមាស/.test(tx), 'copied text');
    assert((await folderOf('report-q4')) === '' || (await docBy('report-q4')).folder === '', 'original still at the top level');
    return 'copy in របាយការណ៍';
  });

  await step('Delete a folder holding documents: clear count, documents to the bin; restore brings them back to their folder', async () => {
    await folderMenu('Board meetings'); await sheet('delete'); await dlg();
    const body = await page.textContent('#dialog-body');
    assert(/2|២/.test(body), 'confirmation names the count: ' + body);
    await ok();
    const d = await docBy('inv-board');
    assert(d.binnedAt > 0, 'in the bin');
    assert(!(await cards()).includes('Board meetings'), 'folder gone');
    const d2 = await docBy('inv-water');
    await page.click('#lib-chips [data-chip="bin"]');
    for (const x of [d, d2]) { await page.click(`#lib-list .lib-item[data-id="${x.id}"] .lib-main`); await sheet('restore'); await page.waitForTimeout(300); }
    if (await page.isVisible('#lib-chips [data-chip="all"]')) await page.click('#lib-chips [data-chip="all"]');
    const after = await docBy('inv-board'), after2 = await docBy('inv-water');
    assert(!after.binnedAt && after.folder === 'Board meetings/Minutes', 'restored to ' + after.folder);
    assert(!after2.binnedAt && after2.folder === 'Board meetings/Minutes', 'second restored to ' + after2.folder);
    assert(!!(await M(() => !!window.__mas.library.x.tree().get('Board meetings/Minutes'))), 'folder reappears with its document');
    return 'binned 2, restored into Board meetings/Minutes';
  });

  // v3.4.2 (owner decision, 7 December 2026): everything syncs. This step replaces the v3.4.1 "device-only folder"
  // step: the option is gone, and folders a v3.4.1 device kept locally join the synced records without moving anything.
  await step('Every folder syncs (v3.4.2): no device-only choice; a v3.4.1 device-only folder joins the synced folders; moving into a folder changes no classification', async () => {
    await page.click('#lx-newf'); await dlg();
    assert(!(await page.$('#lx-new-local')), 'the device-only checkbox is still offered');
    await page.fill('#dialog-input', 'Private HR'); await ok();
    // a folder record left in 'folders:local' by a v3.4.1 device
    await M(async () => { const L = window.__mas.library; await L.vault.kvSet('folders:local', { v: 1, items: { f01d0001: { path: 'Old private', color: 'red', icon: 'lock' } } }); await L.loadFolders(); L.render(); });
    const recs = await M(async () => ({ s: Object.values(((await window.__mas.library.vault.kvGet('folders')) || { items: {} }).items), l: Object.values(((await window.__mas.library.vault.kvGet('folders:local')) || { items: {} }).items).map((r) => r.path) }));
    const moved = recs.s.find((r) => r.path === 'Old private');
    assert(recs.s.some((r) => r.path === 'Private HR') && moved && moved.color === 'red' && moved.icon === 'lock' && !recs.l.length, JSON.stringify(recs));
    const d = await docBy('letter-hr');
    await page.click(`#lib-list .lib-item[data-id="${d.id}"] .lib-more`); await sheet('folder');
    await pick('Private HR');
    await page.waitForTimeout(300);
    assert(await page.isHidden('#dialog'), 'a confidentiality question appeared');
    const a = await docBy('letter-hr');
    assert(a.folder === 'Private HR' && (a.classification || 'normal') === 'normal', JSON.stringify(a));
    return 'Private HR and Old private in the synced record; letter-hr moved, classification unchanged';
  });

  await step('Upload into the open folder: the new document is saved there', async () => {
    await go('Board meetings');
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#lx-upload')]);
    await fc.setFiles(here);
    await page.waitForFunction(() => window.__mas.library.all.some((x) => (x.name || '').startsWith('minutes-jan')), null, { timeout: 20000 });
    const f = await folderOf('minutes-jan');
    assert(f === 'Board meetings', 'saved in ' + f);
    await M(() => window.__mas.library.flush());
    await home();
    // its readable text is stored on this device (indexer, or the background text queue at home) — needed below
    const hasText = () => M(async () => { const d = window.__mas.library.all.find((x) => (x.name || '').startsWith('minutes-jan')); return !!((await window.__mas.library.textRecord(d.id)) || {}).t; });
    for (let t0 = Date.now(); !(await hasText()); await page.waitForTimeout(500)) if (Date.now() - t0 > 60000) throw new Error('text of the uploaded document not stored');
    return f;
  });

  await step('On-device suggestion for a new unfiled invitation: accept moves it to the meetings folder', async () => {
    await go('');
    await page.setInputFiles('#file-input', extra);
    await page.waitForFunction(() => window.__mas.library.x.sugs.some((s) => (window.__mas.library.all.find((d) => d.id === s.id) || {}).name === 'inv-late.txt'), null, { timeout: 30000 });
    await home();
    await page.waitForSelector('#lx-sugs:not([hidden])');
    const s = await M(() => window.__mas.library.x.sugs[0]);
    assert(s.path === 'ឯកសារកិច្ចប្រជុំ' && s.reason === 'kind', JSON.stringify(s));
    await page.click('#lx-sugs [data-sug="yes"]');
    await page.waitForFunction(() => (window.__mas.library.all.find((d) => d.name === 'inv-late.txt') || {}).folder === 'ឯកសារកិច្ចប្រជុំ', null, { timeout: 5000 });
    assert(!ai.length, 'AI requests: ' + ai.join(','));
    return 'suggested ' + s.path + ' (kind), 0 requests';
  });

  await step('Misplaced check: a law filed under reports is flagged; nothing moves until ticked', async () => {
    const d = await docBy('law-roads');
    await M(async (id) => window.__mas.library.patchMany([[id, { folder: 'របាយការណ៍' }]]), d.id);
    await folderMenu('របាយការណ៍'); await sheet('check'); await dlg();
    const rows = await page.locator('#dialog-body [data-mv]').count();
    assert(rows >= 1, 'flagged ' + rows);
    await page.click('#dialog-cancel');
    assert((await folderOf('law-roads')) === 'របាយការណ៍', 'not moved without consent');
    return rows + ' flagged';
  });

  await step('Knowledge Centre limited to a folder and its subfolders (Ask AI about this folder)', async () => {
    await M(() => window.__mas.library.c.askFolder('Board meetings'));
    await page.waitForSelector('#kview:not([hidden]) #k-q');
    await page.waitForFunction(() => window.__mas.knowledge.docs.length > 0, null, { timeout: 30000 });
    const v = await page.inputValue('#k-folder');
    const scope = await M(() => window.__mas.knowledge._scope().map((d) => d.folder));
    const all = await M(() => window.__mas.knowledge.docs.map((d) => d.folder));
    const inside = all.filter((f) => f === 'Board meetings' || f.startsWith('Board meetings/'));
    assert(v === 'Board meetings', 'k-folder = ' + v);
    if (inside.length < 3) {
      const lib = await M(async () => Promise.all(window.__mas.library.docs.map(async (d) => [d.name, d.folder || '', !!((await window.__mas.library.textRecord(d.id)) || {}).t])));
      throw new Error('documents with text inside the folder: ' + JSON.stringify(all) + ' library: ' + JSON.stringify(lib));
    }
    assert(scope.length === inside.length && scope.every((f) => f === 'Board meetings' || f.startsWith('Board meetings/')), 'scope: ' + scope.join(','));
    await page.click('#appnav [data-nav="home"]');
    await page.waitForSelector('#kview', { state: 'hidden' });
    await M(() => document.getElementById('lib').scrollIntoView());
    return scope.length + ' documents in scope';
  });

  await step('Calendar: link documents to a meeting, make its meeting folder (confirmed), open the folder from the event', async () => {
    await M(() => document.getElementById('btn-new').click());
    const inv = await docBy('inv-board'), rep = await docBy('report-q4');
    const day = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10);
    const evId = await M(([inv, day]) => { const c = window.__mas.calendar; c.open({ date: day }); const e = c.upsert({ title: 'Board meeting', date: day, start: '09:00', doc: { id: inv.id, name: inv.title } }); c.showEvent(e, day); return e.id; }, [inv, day]);
    await page.waitForSelector('#cal-sheet:not([hidden]) .cal-rel');
    // link a document (it stays where it is)
    await page.click('#cal-sheet [data-a="madd"]'); await dlg();
    await page.check(`#dialog-body [data-ln="${rep.id}"]`); await ok();
    await page.waitForSelector(`#cal-sheet [data-a="unlink:${rep.id}"]`);
    assert((await folderOf('report-q4')) === rep.folder, 'linking moved the document');
    // meeting folder: confirmation first; the invitation and the linked document move into it
    await page.click('#cal-sheet [data-a="mfolder-make"]'); await dlg();
    const body = await page.textContent('#dialog-body');
    await ok();
    await page.waitForSelector('#cal-sheet [data-a="mfolder"]');
    const ev = await M((id) => window.__mas.calendar.get(id), evId);
    assert(ev.folder && ev.folder.startsWith('ឯកសារកិច្ចប្រជុំ/') && ev.folder.endsWith(day + ' Board meeting') && body.includes(ev.folder), 'folder ' + ev.folder);
    assert((await folderOf('inv-board')) === ev.folder && (await folderOf('report-q4')) === ev.folder, 'documents not moved into the meeting folder');
    assert(ev.docs.length === 1 && ev.docs[0].id === rep.id, 'linked list');
    const rel = await M(() => [...document.querySelectorAll('#cal-sheet .cal-rel-list li')].length);
    assert(rel === 2, 'related documents shown: ' + rel);
    // open the folder from the event → the library at that folder
    await page.click('#cal-sheet [data-a="mfolder"]');
    await page.waitForFunction((f) => window.__mas.library.cwd === f && !document.getElementById('lib').hidden, ev.folder);
    assert(await M(() => document.getElementById('calview').hidden), 'calendar still open');
    const names = await listed();
    assert(names.length === 2, 'folder lists ' + names.join(','));
    // the event is kept in the synced calendar with only ids and names (no document content)
    assert(Object.keys(ev.docs[0]).sort().join() === 'id,name', 'linked entry holds more than id and name: ' + Object.keys(ev.docs[0]));
    await shot('05-meeting-folder');
    return ev.folder;
  });

  await step('Sort and list view; everything kept after a reload (records, locations, migrated folder)', async () => {
    const st = await M(() => ({ chip: window.__mas.library.filter.chip, q: window.__mas.library.filter.q, bar: !document.getElementById('lx-bar').hidden, x: !document.getElementById('lib-x').hidden, lib: !document.getElementById('lib').hidden }));
    assert(st.bar, 'explorer bar hidden: ' + JSON.stringify(st));
    await page.selectOption('#lx-sort', 'modified');
    await page.click('#lib-view [data-v="list"]');
    await shot('03-explorer');
    await page.reload(); await login();
    await page.waitForSelector('#lib-x:not([hidden])');
    const c = await cards();
    assert(c.includes('Board meetings') && c.includes('Private HR') && c.includes('Old private') && c.includes('ឯកសារកិច្ចប្រជុំ'), 'cards: ' + c.join(','));
    assert((await page.inputValue('#lx-sort')) === 'modified', 'sort kept');
    assert(await M(() => document.getElementById('lx-folders').classList.contains('list')), 'list view');
    assert((await folderOf('inv-water')) === 'Board meetings/Minutes', 'location kept');
    await page.click('#lib-view [data-v="grid"]');
    return c.length + ' folders after reload';
  });

  await step('No page errors', async () => { assert(!errors.length, errors.join(' | ')); return ''; });
  console.log(`\n${n - fails}/${n} passed`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
