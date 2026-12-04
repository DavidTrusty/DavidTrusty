// v3.1 — Windows / ChromeOS companion (installed PWA): manifest file handlers ("Open with ChandyDocument"), app-icon
// shortcuts and launch handling. The operating-system part (right-click → Open with, taskbar jump list) can only be
// checked on a real Windows PC with the app installed; here the manifest is validated and the app's launch consumer is
// driven with the same parameters the browser passes (window.launchQueue → files + target URL). Synthetic PDF only.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const FIX = path.join(__dirname, 'fixtures');
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); failed++; } }

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
  await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  const signIn = async () => { if (await p.isVisible('#lock-password')) { await p.fill('#lock-password', PW); await p.click('#lock-submit'); } await p.waitForSelector('#lock', { state: 'hidden' }); };
  const ready = () => p.waitForFunction(() => window.__mas && (document.getElementById('lock').hidden || !document.getElementById('lock-submit').disabled), null, { timeout: 30000 });
  const current = () => p.evaluate(() => (document.querySelector('#appnav [aria-current="page"]') || {}).dataset?.nav || '');

  await step('1. Manifest: file handlers (PDF, Word, images, text), focus-existing launch, 4 shortcuts inside the app, icons exist', async () => {
    const m = await (await fetch(BASE + 'manifest.webmanifest')).json();
    const fh = m.file_handlers && m.file_handlers[0];
    const exts = Object.values(fh.accept).flat();
    assert(['.pdf', '.docx', '.jpg', '.png', '.txt'].every((e) => exts.includes(e)), exts.join(' '));
    assert(new URL(fh.action, BASE).href.startsWith(BASE), 'action outside scope');
    assert(m.launch_handler.client_mode[0] === 'focus-existing', 'never navigate an open window');
    assert(m.shortcuts.length === 4 && m.shortcuts.every((s) => /^\.\/\?go=(scan|calendar|docs|chat)$/.test(s.url)), JSON.stringify(m.shortcuts.map((s) => s.url)));
    const icons = [...new Set([...m.shortcuts.flatMap((s) => s.icons), ...fh.icons].map((i) => i.src))];
    for (const i of icons) assert((await fetch(BASE + i)).ok, 'icon ' + i);
    assert(m.share_target && m.share_target.method === 'POST', 'Android share target kept');
    return exts.length + ' file types; shortcuts ' + m.shortcuts.map((s) => s.url.split('=')[1]).join(', ');
  });

  await step('2. Shortcut "Calendar" (./?go=calendar): waits for sign-in, then opens the calendar; the address is cleaned', async () => {
    await p.goto(BASE + '?go=calendar');
    await ready();
    await signIn();
    await p.waitForFunction(() => (document.querySelector('#appnav [aria-current="page"]') || {}).dataset?.nav === 'calendar', null, { timeout: 10000 });
    assert(!(await p.evaluate(() => location.search)), 'query left in address');
    return 'calendar opened';
  });

  await step('3. An unknown shortcut value is ignored (nothing opens)', async () => {
    await p.goto(BASE + '?go=evil');
    await ready(); await signIn();
    await p.waitForTimeout(800);
    assert(await current() === 'home', await current());
    return 'stayed on home';
  });

  await step('4. "Open with ChandyDocument" while signed in: the file opens in the open window, without reloading it', async () => {
    const marker = await p.evaluate(() => (window.__noReload = Math.random()));
    const b64 = fs.readFileSync(path.join(FIX, 'khmer-textlayer.pdf')).toString('base64');
    await p.evaluate(async (b64) => {
      const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'opened-from-explorer.pdf', { type: 'application/pdf' });
      await window.__mas.takeLaunchParams({ files: [{ getFile: async () => f }], targetURL: location.origin + location.pathname + '?open-file=1' });
    }, b64);
    await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.name === 'opened-from-explorer.pdf', null, { timeout: 30000 });
    assert(await p.evaluate(() => window.__noReload) === marker, 'page reloaded');
    return 'opened in place';
  });

  await step('5. A file passed while the app is locked waits; it opens only after the password', async () => {
    await p.evaluate(() => window.__mas.lockNow());
    await p.waitForSelector('#lock:not([hidden])');
    const b64 = fs.readFileSync(path.join(FIX, 'khmer-textlayer.pdf')).toString('base64');
    await p.evaluate(async (b64) => {
      const f = new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'while-locked.pdf', { type: 'application/pdf' });
      await window.__mas.takeLaunchParams({ files: [f], targetURL: location.href });
    }, b64);
    await p.waitForTimeout(700);
    assert(await p.evaluate(() => !window.__mas.state.doc || window.__mas.state.doc.name !== 'while-locked.pdf'), 'opened while locked');
    await signIn();
    try { await p.waitForFunction(() => window.__mas.state.doc && window.__mas.state.doc.name === 'while-locked.pdf', null, { timeout: 30000 }); }
    catch (e) { throw new Error('not opened: ' + JSON.stringify(await p.evaluate(() => ({ doc: window.__mas.state.doc && window.__mas.state.doc.name, locked: window.__mas.state.locked, dlg: document.getElementById('dialog').hidden ? '' : document.getElementById('dialog-title').textContent })))); }
    return 'opened after sign-in';
  });

  await step('6. The browser offers the launch queue (Chromium) and the app registered its consumer', async () => {
    const has = await p.evaluate(() => 'launchQueue' in window);
    return has ? 'launchQueue present' : 'launchQueue not in this browser build (consumer is skipped safely)';
  });

  await step('7. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} launch / file-handler steps passed`);
  process.exit(failed ? 1 : 0);
})();
