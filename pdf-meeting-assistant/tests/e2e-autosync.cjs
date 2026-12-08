// v3.3 — "open the site → sign in → everything syncs". EMULATED devices (browser contexts on one local server with
// sync_enabled), SYNTHETIC documents only, no AI requests. No sync button, code or pairing is touched in steps 1–4.
const { chromium, devices } = require('playwright');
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
  const browser = await chromium.launch();
  const errors = [];
  const dialogsSeen = new Map();
  const signIn = async (preset, lang = 'en') => {
    const ctx = await browser.newContext({ ...devices[preset], acceptDownloads: true });
    await ctx.addInitScript((l) => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.autoSync', 'true'); localStorage.setItem('mas.lang', JSON.stringify(l)); }, lang);
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(preset + ': ' + e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    // record every dialog that opens: normal sign-in → sync must not ask anything
    await p.evaluate(() => { window.__dlg = []; new MutationObserver(() => { const d = document.getElementById('dialog'); if (!d.hidden) window.__dlg.push(document.getElementById('dialog-title').textContent); }).observe(document.getElementById('dialog'), { attributes: true, attributeFilter: ['hidden'] }); });
    await p.fill('#lock-password', PW); await p.click('#lock-submit'); await p.waitForSelector('#lock', { state: 'hidden' });
    return p;
  };
  const autoDone = (p) => p.waitForFunction(() => window.__mas.state.lastAutoSync, null, { timeout: 30000 }).then(() => p.evaluate(() => window.__mas.state.lastAutoSync));
  const synced = (p) => p.waitForFunction(() => { const e = window.__mas.syncui.engine; return e && e.enabled && e.state === 'synced' && !e.running; }, null, { timeout: 60000 });
  // a sync asked for while one runs only queues another; wait until the engine is idle and run one whole pass of our own
  const syncNow = (p) => p.evaluate(async () => {
    const e = window.__mas.syncui.engine; const idle = async () => { while (e.running) { try { await e.running; } catch (_) {} await new Promise((r) => setTimeout(r, 50)); } };
    await window.__mas.library.flush(); await idle();
    try { await e.sync(); await idle(); return 'ok'; } catch (x) { return x.code || String(x); }
  });
  const saved = (p) => p.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving && !l.notesDirty; }, null, { timeout: 20000 });
  const titles = (p) => p.evaluate(() => window.__mas.library.docs.map((d) => d.title).sort());
  let A, B, C, docTitle;

  await step('1. Device A signs in: the encrypted library and sync switch on by themselves (no button, no code, no question)', async () => {
    A = await signIn('Galaxy Tab S4 landscape');
    const how = await autoDone(A);
    assert(how === 'created', 'outcome ' + how);
    await synced(A);
    const r = await A.evaluate(() => ({ lib: window.__mas.library.active, dlg: window.__dlg, chip: !document.getElementById('sync-chip').hidden, chipText: document.getElementById('sync-chip-text').textContent }));
    assert(r.lib && !r.dlg.length && r.chip && r.chipText === 'Saved' /* v3.5.1: plain words by owner request; still shown only after the server acknowledged (state 'synced') */ && (await A.evaluate(() => document.getElementById('sync-chip').dataset.state)) === 'synced', JSON.stringify(r));
    return `library on, sync ${how}, indicator "${r.chipText}", 0 dialogs`;
  });

  await step('2. A adds a document, notes, a meeting, a project task and Knowledge Centre history; they sync on their own', async () => {
    await A.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer.pdf'));
    await A.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    docTitle = await A.evaluate(() => window.__mas.state.doc.title);
    await A.evaluate(() => document.getElementById('btn-new').click());
    await A.evaluate(async () => {
      window.__mas.notes.setHtml('<p>SYNTHETIC-AUTONOTE</p>'); window.__mas.library.markNotesDirty();
      window.__mas.calendar.upsert({ title: 'SYNTHETIC-AUTOMEETING', date: '2026-12-22', start: '09:00' });
      await window.__mas.library.vault.kvSet('kc:history', [{ id: 'h1', q: 'SYNTHETIC-KCQUESTION', at: Date.now() }]);
    });
    await saved(A);
    await A.waitForFunction(() => window.__mas.syncui.engine.state === 'synced' && window.__mas.syncui.engine.conf.lastSync > 0, null, { timeout: 30000 });
    assert(await syncNow(A) === 'ok', 'sync');
    return `"${docTitle}" + notes + meeting + Knowledge Centre history`;
  });

  await step('3. The server keeps only ciphertext: no title, notes, meeting, question or password; the account envelope is password-sealed', async () => {
    const all = [];
    const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : all.push(fs.readFileSync(p)); } };
    walk(path.join(STORE, 'sync'));
    for (const w of [docTitle, 'SYNTHETIC-AUTONOTE', 'SYNTHETIC-AUTOMEETING', 'SYNTHETIC-KCQUESTION', PW]) assert(!all.some((b) => b.includes(Buffer.from(w))), 'readable on server: ' + w);
    const env = await A.evaluate(async () => (await (await fetch('api/sync.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': (await import('./assets/js/ai.js')).getCsrf() }, body: JSON.stringify({ a: 'envelopes' }) })).json()).envelopes);
    const lk = await A.evaluate(() => window.__mas.syncui.engine.conf.lk);
    assert(env.account && /^p1\.[A-Za-z0-9_-]+\.600000\.[A-Za-z0-9_-]+$/.test(env.account.data) && !env.account.data.includes(lk) && !env.recovery, JSON.stringify(Object.keys(env)));
    return `${all.length} server files checked; envelope p1 (PBKDF2 600,000); no recovery envelope unless made in Advanced`;
  });

  await step('4. Device B (phone) just signs in: it connects to the same library; document, notes, meeting, history arrive; no question asked', async () => {
    B = await signIn('iPhone 13');
    const how = await autoDone(B);
    assert(how === 'joined', 'outcome ' + how);
    await synced(B);
    await B.waitForFunction((t) => window.__mas.library.docs.some((d) => d.title === t), docTitle, { timeout: 30000 });
    const r = await B.evaluate(async () => ({ notes: window.__mas.notes.getHtml ? window.__mas.notes.getHtml() : (await window.__mas.library.vault.kvGet('notes')), cal: JSON.stringify(await window.__mas.library.vault.kvGet('calendar')), kc: JSON.stringify(await window.__mas.library.vault.kvGet('kc:history')), dlg: window.__dlg }));
    assert(JSON.stringify(r.notes).includes('SYNTHETIC-AUTONOTE') && r.cal.includes('SYNTHETIC-AUTOMEETING') && r.kc.includes('SYNTHETIC-KCQUESTION'), JSON.stringify(r).slice(0, 300));
    assert(!r.dlg.length, 'dialogs: ' + r.dlg.join(', '));
    return `joined; document listed, notes + meeting + history present, 0 dialogs`;
  });

  await step('5. A rename on B reaches A by itself (B syncs after the change, A when it comes back to the app)', async () => {
    const id = await B.evaluate((t) => window.__mas.library.docs.find((d) => d.title === t).id, docTitle);
    await B.evaluate(async (i) => { await window.__mas.library._patch(i, { title: 'SYNTHETIC renamed on phone' }); }, id);
    await B.waitForFunction(() => window.__mas.syncui.engine.state === 'synced', null, { timeout: 30000 });
    await syncNow(B);
    await A.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await A.waitForFunction(() => window.__mas.library.docs.some((d) => d.title === 'SYNTHETIC renamed on phone'), null, { timeout: 30000 });
    return 'rename arrived on A';
  });

  await step('6. Device C already had its own library: signing in merges both — nothing lost, nothing duplicated', async () => {
    C = await signIn('Galaxy Tab S4 landscape');
    await autoDone(C);
    // stand-in for "a device with documents from before sync": turn sync off here (Advanced), add a document, and
    // connect again with the sign-in password — exactly what a sign-in does
    await C.evaluate(() => window.__mas.syncui.engine.turnOff());
    await C.setInputFiles('#file-input', path.join(FIX, 'khmer-draft-subdecree.pdf'));
    await C.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.libId, null, { timeout: 60000 });
    const cTitle = await C.evaluate(() => window.__mas.state.doc.title);
    await C.evaluate(() => document.getElementById('btn-new').click());
    await saved(C);
    const how = await C.evaluate((pw) => window.__mas.syncui.autoConnect(pw), PW);
    assert(how === 'joined', 'outcome ' + how);
    await synced(C); await syncNow(C);
    await C.waitForFunction(() => window.__mas.library.docs.length >= 2, null, { timeout: 30000 }).catch(() => {});
    const tc = await titles(C);
    await syncNow(A);
    await A.waitForFunction(() => window.__mas.library.docs.length >= 2, null, { timeout: 30000 }).catch(() => {});
    const ta = await titles(A);
    assert(tc.includes(cTitle) && tc.includes('SYNTHETIC renamed on phone') && tc.length === 2, 'C: ' + tc.join(' | '));
    assert(ta.includes(cTitle) && ta.length === 2, 'A: ' + ta.join(' | '));
    return `C: ${tc.length} documents, A: ${ta.length} documents`;
  });

  await step('7. A wrong password never connects and changes nothing', async () => {
    const r = await C.evaluate(async () => { const e = window.__mas.syncui.engine; await e.turnOff(); const how = await window.__mas.syncui.autoConnect('not-the-password-2026'); return { how, on: e.enabled, docs: window.__mas.library.docs.length }; });
    assert(r.how === 'password-mismatch' && !r.on && r.docs === 2, JSON.stringify(r));
    assert(await C.evaluate((pw) => window.__mas.syncui.autoConnect(pw), PW) === 'joined', 'reconnect');
    return 'refused; documents kept; the right password connects again';
  });

  await step('8. Password changed on A: the envelope is re-sealed, so other devices sign in with the new password', async () => {
    const NEWPW = 'SYNTHETIC-new-pass-2026';
    await A.evaluate((p) => window.__mas.syncui.passwordChanged(p), NEWPW);
    const r = await C.evaluate(async (args) => {
      const e = window.__mas.syncui.engine; const lk = e.conf.lk; await e.turnOff();
      const old = await window.__mas.syncui.autoConnect(args.old);
      const now = await window.__mas.syncui.autoConnect(args.neu);
      return { old, now, same: e.conf && e.conf.lk === lk };
    }, { old: PW, neu: NEWPW });
    assert(r.old === 'password-mismatch' && r.now === 'joined' && r.same, JSON.stringify(r));
    await A.evaluate((p) => window.__mas.syncui.passwordChanged(p), PW);   // put the test password back
    return 'old password refused, new one connects, same library key';
  });

  await step('9. Mass removal guard: 6 of 7 documents vanishing on one device are not deleted everywhere without asking; "Keep" brings them back', async () => {
    const files = ['khmer-meeting.txt', 'khmer-meeting.docx', 'khmer-meeting.odt', 'khmer-meeting.rtf', 'khmer-meeting-libreoffice.pdf'].map((f) => path.join(FIX, 'docs', f));
    await B.setInputFiles('#bulk-files', files);
    await B.waitForSelector('#dialog:not([hidden])'); await B.click('#dialog-ok');
    await B.waitForFunction(() => { const s = window.__mas.importState(); return s && !s.running && s.endedAt; }, null, { timeout: 120000, polling: 300 });
    if (await B.isVisible('#dialog:not([hidden]) #dialog-ok')) await B.click('#dialog-ok');
    await saved(B); await syncNow(B); await syncNow(B);
    await B.waitForFunction(() => window.__mas.library.docs.length >= 7, null, { timeout: 30000 }).catch(() => {});
    const n0 = (await titles(B)).length;
    assert(n0 === 7, 'documents on B: ' + n0);
    // simulate losing them (not the normal delete, which goes to the bin first)
    await B.evaluate(async () => { const l = window.__mas.library; for (const d of l.docs.slice(0, 6)) await l.vault.deleteDoc(d.id); await l.refresh(); });
    const p = syncNow(B);
    await B.waitForFunction(() => !document.getElementById('dialog').hidden && /many documents/.test(document.getElementById('dialog-title').textContent), null, { timeout: 30000 });
    await B.click('#dialog-cancel');               // "Keep"
    await p; await syncNow(B);
    await B.waitForFunction(() => window.__mas.library.docs.length === 7, null, { timeout: 30000 });
    await syncNow(A);
    await A.waitForFunction(() => window.__mas.library.docs.length >= 7, null, { timeout: 30000 }).catch(() => {});
    const na = (await titles(A)).length;
    assert(na === 7, 'documents on A after "Keep": ' + na);
    return `asked once; kept; B back to 7 (listed from the cloud), A still has 7`;
  });

  // v3.4.2 (owner decision, 7 December 2026: "sync everything"): this step checked the opposite in v3.3–v3.4.1
  // (restricted stayed on the device). It now checks that a restricted document reaches the other device with its label.
  await step('9b. A document classified "restricted" syncs to the other device too (v3.4.2), keeping its label', async () => {
    await A.route('**/api/sync.php**', (r) => r.abort());            // no sync while it is imported and classified
    const before = await A.evaluate(() => window.__mas.library.docs.map((d) => d.id));
    await A.setInputFiles('#file-input', path.join(FIX, 'khmer-textlayer-long.pdf'));   // not in the library yet
    await A.waitForFunction((b) => window.__mas.state.doc && window.__mas.state.doc.libId && !b.includes(window.__mas.state.doc.libId), before, { timeout: 60000 });
    const id = await A.evaluate(() => window.__mas.state.doc.libId);
    await A.evaluate(async (i) => { await window.__mas.library._patch(i, { classification: 'restricted', title: 'SYNTHETIC-RESTRICTED' }); }, id);
    await A.evaluate(() => document.getElementById('btn-new').click());
    await saved(A);
    await A.unroute('**/api/sync.php**');
    assert(await syncNow(A) === 'ok', 'sync');
    const r = await A.evaluate((i) => ({ inIdx: !!window.__mas.syncui.engine.idx['doc:' + i], here: window.__mas.library.docs.some((d) => d.id === i) }), id);
    await syncNow(B);
    await B.waitForFunction(() => window.__mas.library.all.some((d) => d.title === 'SYNTHETIC-RESTRICTED'), null, { timeout: 60000 }).catch(() => {});
    const tb = await titles(B);
    const cls = await B.evaluate(() => (window.__mas.library.all.find((d) => d.title === 'SYNTHETIC-RESTRICTED') || {}).classification);
    assert(r.here && r.inIdx && tb.includes('SYNTHETIC-RESTRICTED') && cls === 'restricted', JSON.stringify({ r, tb, cls }));
    return `in the sync index; on B, labelled ${cls}`;
  });

  await step('10. Settings: no set-up buttons in normal view; recovery options only under "Advanced"', async () => {
    await A.click('#btn-settings');
    await A.waitForSelector('#set-sync:not([hidden])');
    const r = await A.evaluate(() => {
      const vis = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && e.checkVisibility(); };
      return { now: vis('btn-sync-now'), on: vis('btn-sync-on'), join: vis('btn-sync-join'), code: vis('btn-sync-code'), adv: !!document.querySelector('#sync-adv #btn-sync-code'), open: document.getElementById('sync-adv').open };
    });
    assert(r.now && !r.on && !r.join && !r.code && r.adv && !r.open, JSON.stringify(r));
    await A.click('#sync-adv > summary');
    assert(await A.isVisible('#btn-sync-code'), 'recovery code under Advanced');
    await A.click('#settings-close');
    return 'Sync now + Devices only; recovery code under Advanced';
  });

  await step('11. No JavaScript errors on any device', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} sign-in sync steps passed`);
  process.exit(failed ? 1 : 0);
})();
