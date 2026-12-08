// v2.1 — sync between devices through the real screens: turning sync on (recovery code), a second device joining
// with the code, a third device joining by pairing (comparison number), edits travelling both ways, a document
// downloaded on open, removing a device. EMULATED devices (three browser contexts on one local server), synthetic
// documents only, no AI requests. Needs a lane with sync_enabled (tests/run-local-port.sh sets it).
const pw = require('playwright');
const { devices } = pw;
const ENGINE = process.env.ENGINE || 'chromium';   // ENGINE=webkit: the same three devices in WebKit (Safari's engine)
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const STORE = process.env.STORE || '/tmp/mas-lane-7';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

(async () => {
  const browser = await pw[ENGINE].launch();
  const errors = [];
  const device = async (preset) => {
    const ctx = await browser.newContext({ ...devices[preset], acceptDownloads: true });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(preset + ': ' + e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    await p.click('#lib-enable'); await p.waitForSelector('#lib:not([hidden])');
    return p;
  };
  const saved = (p) => p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.calDirty && !l.notesDirty; }, null, { timeout: 20000 });
  const dialogTitled = (p, title, timeout = 60000) => p.waitForFunction((t) => !document.getElementById('dialog').hidden && document.getElementById('dialog-title').textContent === t, title, { timeout });
  const tr = (p, k) => p.evaluate((key) => import('./assets/js/i18n.js').then((m) => m.t(key)), k);
  const openSettings = async (p, btn) => { if (await p.evaluate(() => !document.getElementById('settings').hidden)) await p.click('#settings-close'); await p.click('#btn-settings'); await p.waitForFunction((b) => { const e = document.querySelector('#sync-adv ' + b); if (e && !e.hidden) e.closest('details').open = true; return document.querySelector(b + ':not([hidden])'); }, btn, { timeout: 15000 }); await p.waitForSelector(btn + ':not([hidden])', { timeout: 15000 }); };
  const syncNow = (p) => p.evaluate(() => window.__mas.syncui.engine.sync().catch((e) => e.code));
  let A, B, C, code, docTitle;

  await step('1. Device A (tablet): saved documents, notes and a meeting; Settings offers "Turn on sync"', async () => {
    A = await device('Galaxy Tab S4 landscape');
    await A.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer-long.pdf'));
    await A.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    docTitle = await A.evaluate(() => window.__mas.state.doc.title);
    await A.evaluate(() => document.getElementById('btn-new').click());
    await A.waitForFunction(() => !window.__mas.state.doc);
    await A.evaluate(() => { window.__mas.notes.setHtml('<p>កំណត់ត្រាសាកល្បង SYNTHETIC-NOTE</p>'); window.__mas.library.markNotesDirty(); window.__mas.calendar.upsert({ title: 'ប្រជុំសាកល្បង SYNTHETIC-MEETING', date: '2026-12-21', start: '08:30' }); });
    await saved(A);
    await openSettings(A, '#btn-sync-on');
    return `document "${docTitle}"`;
  });

  await step('2. Turning sync on: backup choice, recovery code must be confirmed, everything sent and checked', async () => {
    await A.click('#btn-sync-on');
    await A.waitForSelector('#actions:not([hidden])');
    const note = await A.textContent('#actions-list .action-note');
    assert(/១|1/.test(note) && note.includes(await tr(A, 'syncServerNote')), 'preview + server note shown: ' + note.slice(0, 120));
    await A.click('#actions-list [data-k="go"]');
    await dialogTitled(A, await tr(A, 'syncCodeTitle'), 10000);
    code = (await A.textContent('#dialog-body .sync-code')).trim();
    assert(/^([A-HJ-NP-Z2-9]{4}-){6}[A-HJ-NP-Z2-9]{2}$/.test(code), 'code format ' + code);
    await A.fill('#dialog-input', 'ZZZZ'); await A.click('#dialog-ok');
    await dialogTitled(A, await tr(A, 'syncCodeTitle'), 5000);            // wrong confirmation → asked again
    await A.fill('#dialog-input', code.replace(/-/g, '').slice(-4).toLowerCase()); await A.click('#dialog-ok');
    await dialogTitled(A, await tr(A, 'syncDoneTitle'));
    const body = await A.textContent('#dialog-body');
    await A.click('#dialog-ok');
    const st = await A.evaluate(() => ({ docs: window.__mas.library.docs.length, state: window.__mas.syncui.engine.state }));
    assert(st.docs === 1 && st.state === 'synced', JSON.stringify(st));
    return body.trim().slice(0, 90);
  });

  await step('3. The server holds no readable title, notes, meeting or recovery code', async () => {
    const all = [];
    const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : all.push(fs.readFileSync(p)); } };
    walk(path.join(STORE, 'sync'));
    for (const w of [docTitle, 'SYNTHETIC-NOTE', 'SYNTHETIC-MEETING', code.replace(/-/g, ''), 'khmer-textlayer-long']) assert(!all.some((b) => b.includes(Buffer.from(w))), 'readable on server: ' + w);
    return `${all.length} server files checked`;
  });

  await step('4. Device B (phone) joins with the recovery code: document listed "in the cloud", notes and meeting arrive', async () => {
    B = await device('iPhone 13');
    await openSettings(B, '#btn-sync-join');
    await B.click('#btn-sync-join');
    await B.click('#actions-list [data-k="code"]');
    await dialogTitled(B, await tr(B, 'syncJoinCode'), 10000);
    await B.fill('#dialog-input', code.replace(/-/g, ' ').toLowerCase());
    await B.click('#dialog-ok');
    await dialogTitled(B, await tr(B, 'syncDoneTitle'));
    await B.click('#dialog-ok');
    await B.click('#settings-close');
    const st = await B.evaluate(() => ({ docs: window.__mas.library.docs.map((d) => [d.title, !!d.remote]), notes: window.__mas.notes.cleanHtml, cal: window.__mas.calendar.events.map((e) => e.title) }));
    assert(st.docs.length === 1 && st.docs[0][1] === true, JSON.stringify(st.docs));
    assert(st.notes.includes('SYNTHETIC-NOTE') && st.cal.includes('ប្រជុំសាកល្បង SYNTHETIC-MEETING'), JSON.stringify(st));
    // v3.5.1 (owner request): no "in the cloud" mark in the library any more; the remote state is checked above (st.docs)
  });

  await step('5. Opening the document on B downloads it, checks it and shows its pages', async () => {
    await B.click('#lib-list .lib-open');
    await B.waitForFunction(() => (window.__mas.state.doc && window.__mas.viewer.pages.length > 0) || !document.getElementById('dialog').hidden, null, { timeout: 60000 });
    const dlg = await B.evaluate(() => (document.getElementById('dialog').hidden ? '' : document.getElementById('dialog-body').textContent));
    if (dlg) { const d = await B.evaluate(async () => { const v = window.__mas.library.vault; const docs = await v.listDocs(); let err = ''; try { await window.__mas.syncui.engine.download(docs[0].id); } catch (e) { err = (e.code || '') + ' ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | '); } return err + JSON.stringify(docs.map((x) => ({ remote: x.remote, sf: x.syncFiles && x.syncFiles.map((f) => f.p.map((q) => q[2])) }))); }); throw new Error('dialog: ' + dlg + ' ' + d); }
    // the pages show before the library finishes its bookkeeping for the open (last-opened time, list entry): wait for it
    await B.waitForFunction(() => window.__mas.library.docs[0] && window.__mas.library.docs[0].remote === false, null, { timeout: 10000 }).catch(() => {});
    const st = await B.evaluate(() => ({ pages: window.__mas.viewer.pages.length, remote: window.__mas.library.docs[0].remote }));
    if (st.remote) { const v = await B.evaluate(async () => { const d = (await window.__mas.library.vault.listDocs())[0]; return JSON.stringify({ remote: d.remote, gen: d.gen, chunks: d.files.map((f) => f.chunks), title: d.title, eng: window.__mas.syncui.engine.state, mem: (({ remote, gen, openedAt, updatedAt }) => ({ remote, gen, openedAt, updatedAt }))(window.__mas.library.docs[0]), vOpened: d.openedAt, seq: window.__mas.library._refreshSeq }); }); throw new Error('list says remote; vault: ' + v); }
    await B.evaluate(() => document.getElementById('btn-new').click());
    await B.waitForFunction(() => !window.__mas.state.doc);
    return `${st.pages} pages`;
  });

  await step('5b. Free up space on B removes only this device\'s copy after checking the cloud copy; Keep on this device brings it back', async () => {
    const sheet = async (key) => { await B.waitForSelector(`#actions:not([hidden]) #actions-list [data-k="${key}"]`); await B.click(`#actions-list [data-k="${key}"]`); };
    const info = () => B.evaluate(async () => { const v = window.__mas.library.vault; const d = (await v.listDocs())[0]; return { remote: !!d.remote, chunks: d.files.reduce((a, f) => a + (f.chunks || 0), 0), files: d.files.length, size: d.size, title: d.title }; });
    const before = await info();
    assert(!before.remote && before.chunks > 0, JSON.stringify(before));
    // without a connection the cloud copy cannot be checked: nothing is removed
    await B.context().setOffline(true);
    await B.click('#lib-list .lib-more'); await sheet('free'); await B.click('#dialog-ok');
    await B.waitForFunction((m) => { const el = document.getElementById('toast'); return !el.hidden && el.textContent.length > 0 && el.textContent !== m; }, await tr(B, 'libFreed'), { timeout: 20000 });
    const off = await info();
    await B.context().setOffline(false);
    assert(!off.remote && off.chunks === before.chunks, 'offline: kept ' + JSON.stringify(off));
    await B.evaluate(() => { document.getElementById('toast').hidden = true; });
    // online: checked on the server, then this device's copy is removed
    await B.click('#lib-list .lib-more'); await sheet('free'); await B.click('#dialog-ok');
    await B.waitForFunction(() => window.__mas.library.docs[0] && window.__mas.library.docs[0].remote === true, null, { timeout: 30000 }).catch(async () => { throw new Error('not freed; toast: ' + await B.textContent('#toast') + ' onLine ' + await B.evaluate(() => navigator.onLine)); });
    const freed = await info();
    assert(freed.remote && freed.chunks === 0 && freed.files === before.files && freed.size === before.size && freed.title === before.title, JSON.stringify(freed));
    // v3.5.1: the cloud mark was removed from the list by owner request; freed.remote above checks the same state
    // a sync must not treat the freed copy as a deletion: A still has its file
    await syncNow(B); await syncNow(A);
    const a = await A.evaluate(async () => { const d = (await window.__mas.library.vault.listDocs())[0]; return { remote: !!d.remote, chunks: d.files.reduce((x, f) => x + (f.chunks || 0), 0), bin: !!d.deletedAt }; });
    assert(!a.remote && a.chunks > 0 && !a.bin, 'A unchanged ' + JSON.stringify(a));
    // «Keep all on this device» — v3.5.1: moved from the removed «In the cloud» filter to Settings → Advanced
    await B.evaluate(() => document.getElementById('btn-keep-all').click());
    await B.waitForFunction(() => window.__mas.library.all.length && window.__mas.library.all.every((d) => !d.remote), null, { timeout: 60000 });
    const kept = await info();
    assert(!kept.remote && kept.chunks === before.chunks, JSON.stringify(kept));
    await B.click('[data-chip="all"]').catch(() => {});
    // it opens without a connection now. Playwright's WebKit cannot show this: with its offline switch on, reading
    // ANY in-memory Blob fails (NotReadableError) and the service worker cache is not consulted — also for a document
    // that never synced — so there the document is opened online and the offline part needs a real iPad / iPhone.
    const offlineOpen = ENGINE !== 'webkit';
    if (offlineOpen) await B.context().setOffline(true);
    await B.click('#lib-list .lib-open');
    await B.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length > 0, null, { timeout: 30000 }).catch(async (e) => { await B.context().setOffline(false); throw new Error('did not open offline; toast: ' + await B.textContent('#toast')); });
    const pages = await B.evaluate(() => window.__mas.viewer.pages.length);
    await B.context().setOffline(false);
    await B.evaluate(() => document.getElementById('btn-new').click());
    await B.waitForFunction(() => !window.__mas.state.doc);
    return `freed ${before.chunks} pieces → 0 → kept ${kept.chunks}; opened ${offlineOpen ? 'offline' : 'ONLINE (offline opening not checkable in this WebKit emulator)'} (${pages} pages)`;
  });

  await step('6. A meeting added on B and a rename on A reach the other device; nothing overwritten', async () => {
    await B.evaluate(() => window.__mas.calendar.upsert({ title: 'Added on phone SYNTHETIC', date: '2026-12-22', start: '10:00' }));
    await saved(B); await syncNow(B);
    await A.evaluate(() => { const d = window.__mas.library.docs[0]; return window.__mas.library._patch(d.id, { title: 'Renamed on tablet' }); });
    await syncNow(A); await syncNow(B);
    const a = await A.evaluate(() => window.__mas.calendar.events.map((e) => e.title).sort());
    // the document list on screen refreshes shortly after a sync (debounced): wait for it, do not read it mid-refresh
    await B.waitForFunction(() => window.__mas.library.docs[0] && window.__mas.library.docs[0].title === 'Renamed on tablet', null, { timeout: 5000 }).catch(() => {});
    const b = await B.evaluate(() => ({ cal: window.__mas.calendar.events.map((e) => e.title).sort(), title: window.__mas.library.docs[0].title }));
    assert(a.length === 2 && JSON.stringify(a) === JSON.stringify(b.cal), JSON.stringify([a, b.cal]));
    assert(b.title === 'Renamed on tablet', b.title);
  });

  await step('6b. Notes changed on both devices before syncing: nothing is lost — the losing text is shown in Settings → conflicts', async () => {
    const write = async (p, txt) => { await p.evaluate((h) => { window.__mas.notes.setHtml(h); window.__mas.library.markNotesDirty(); }, `<p>${txt}</p>`); await saved(p); };
    await write(A, 'SYNTHETIC written on the tablet');
    await write(B, 'SYNTHETIC written on the phone');
    await syncNow(A); await syncNow(B); await syncNow(A);
    const notes = async (p) => p.evaluate(async () => (await window.__mas.library.vault.kvGet('notes')).html);
    const [na, nb] = [await notes(A), await notes(B)];
    assert(na === nb, 'both devices end with the same notes: ' + JSON.stringify([na, nb]));
    // the device whose text was replaced lists it
    let P = null;
    for (const p of [B, A]) { if ((await p.evaluate(async () => (await window.__mas.syncui.engine.conflicts()).length)) > 0) { P = p; break; } }
    assert(P, 'a conflict is listed on one device');
    const lost = na.includes('tablet') ? 'SYNTHETIC written on the phone' : 'SYNTHETIC written on the tablet';
    await openSettings(P, '#btn-sync-conflicts');
    await P.click('#btn-sync-conflicts');
    await P.waitForSelector('#dialog:not([hidden]) .sync-conf');
    const body = await P.textContent('#dialog-body');
    assert(body.includes(lost), 'the replaced text is shown so it can be copied back: ' + body.slice(0, 200));
    await P.click('#dialog-cancel');                       // closing without "clear" keeps the list
    assert((await P.evaluate(async () => (await window.__mas.syncui.engine.conflicts()).length)) > 0, 'still listed after closing');
    await P.click('#settings-close').catch(() => {});
    return `kept "${na.replace(/<[^>]+>/g, '')}"; the other text listed on ${P === B ? 'the phone' : 'the tablet'}`;
  });

  await step('7. Device C joins by pairing: both screens show the same comparison number before the key is sent', async () => {
    C = await device('iPad Mini');
    await openSettings(C, '#btn-sync-join');
    await C.click('#btn-sync-join');
    await C.click('#actions-list [data-k="pair"]');
    await dialogTitled(C, await tr(C, 'syncJoinPair'), 10000);
    const pcode = (await C.textContent('#dialog-body .sync-code')).replace(/\D/g, '');
    assert(/^\d{8}$/.test(pcode), 'pairing code ' + pcode);
    await openSettings(A, '#btn-sync-add');
    await A.click('#btn-sync-add');
    await A.fill('#dialog-input', pcode); await A.click('#dialog-ok');
    await dialogTitled(A, await tr(A, 'syncAddDevice'), 15000);
    await A.waitForSelector('#dialog-body .sync-code');
    const onA = (await A.textContent('#dialog-body .sync-code')).replace(/\D/g, '');
    await C.waitForSelector('#sync-pair-msg .sync-code', { timeout: 15000 });
    const onC = (await C.textContent('#sync-pair-msg .sync-code')).replace(/\D/g, '');
    assert(onA === onC && onA.length === 6, `A ${onA} / C ${onC}`);
    await A.click('#dialog-ok');                           // "Same"
    await dialogTitled(C, await tr(C, 'syncDoneTitle'));
    await C.click('#dialog-ok');
    const n = await C.evaluate(() => window.__mas.library.docs.length);
    assert(n === 1, 'C has the document list');
    return 'number ' + onA;
  });

  await step('8. Removing device C from A: C stops syncing and keeps its documents', async () => {
    await A.click('#settings-close').catch(() => {});
    await openSettings(A, '#btn-sync-devices');
    await A.click('#btn-sync-devices');
    await A.waitForSelector('#actions:not([hidden])');
    const items = await A.$$eval('#actions-list [data-k]', (bs) => bs.map((b) => [b.dataset.k, b.textContent]));
    assert(items.length === 3, JSON.stringify(items));
    const cId = await C.evaluate(() => window.__mas.syncui.engine.conf.deviceId);
    await A.click(`#actions-list [data-k="${cId}"]`);
    await A.click('#dialog-ok');
    const r = await syncNow(C);
    const st = await C.evaluate(() => ({ state: window.__mas.syncui.engine.state, docs: window.__mas.library.docs.length, on: window.__mas.syncui.engine.enabled }));
    assert(r === 'device_revoked' && st.state === 'revoked' && !st.on && st.docs === 1, JSON.stringify([r, st]));
  });

  await step('8b. A accepts the offer to change the key: new recovery code, B is removed but keeps its documents, everything re-checked', async () => {
    const oldLk = await A.evaluate(() => window.__mas.syncui.engine.conf.lk);
    await A.waitForSelector('#dialog:not([hidden]) #dialog-ok');          // the offer shown right after removing C
    await A.click('#dialog-ok');
    await A.waitForSelector('#dialog:not([hidden]) .sync-code');
    const code = (await A.textContent('#dialog-body .sync-code')).trim();
    await A.fill('#dialog-input', code.replace(/-/g, '').slice(-4)); await A.click('#dialog-ok');
    await A.waitForFunction((o) => window.__mas.syncui.engine.conf && window.__mas.syncui.engine.conf.lk !== o && !document.getElementById('dialog').hidden, oldLk, { timeout: 180000 });
    const doneText = await A.textContent('#dialog-body');
    await A.click('#dialog-ok');
    const docsB = await B.evaluate(() => window.__mas.library.docs.length);
    const r = await syncNow(B);
    const stB = await B.evaluate(() => ({ state: window.__mas.syncui.engine.state, docs: window.__mas.library.docs.length }));
    // v3.5 (justified): B checks the server every ~2 s, so it usually finds out it was removed on its own before this
    // explicit sync; either way it must end "revoked" and keep every document.
    assert((r === 'device_revoked' || (r == null && stB.state === 'revoked')) && stB.docs === docsB, JSON.stringify([r, stB, docsB]));
    const v = await A.evaluate(() => window.__mas.syncui.engine.verify());
    assert(v.allGood && v.records >= 4, JSON.stringify(v));
    return doneText.slice(0, 90);
  });

  await step('9. No page errors on any device', async () => { assert(!errors.length, errors.join(' | ')); });

  console.log(`\ne2e-sync: ${passed} passed, ${failed} failed`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
