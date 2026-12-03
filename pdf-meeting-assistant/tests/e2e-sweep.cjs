// v1.9 QA — compatibility sweep. One everyday flow on many device / browser profiles; every screen is
// audited in light and dark: sideways scrolling, covered controls, controls outside the screen, touch
// target size, clipped Khmer text, JavaScript errors. EMULATED (Chromium, WebKit, Firefox engines with
// device sizes and user agents), MOCK Claude API. Not a physical device.
//   PROFILE=<name> node tests/e2e-sweep.cjs          (one profile; names in PROFILES below)
//   node tests/e2e-sweep.cjs --list
const pw = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const FIX = path.join(__dirname, 'fixtures');
const OUT = process.env.OUT || '/tmp/mas-sweep';
const D = pw.devices;
const UA = {
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Safari/537.36',
  samsungPhone: 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  telegramAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Telegram-Android/11.2.0',
  telegramIOS: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Telegram-iOS/11.2',
  messengerAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-S921B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/MESSENGER;FBAV/480.0.0.0;]',
  facebookIOS: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.0;FBBV/1;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBCR/;FBID/phone;FBLC/km_KH;FBOP/5]',
};
const PROFILES = {
  'samsung-tab-s9-land': { engine: 'chromium', dev: { ...D['Galaxy Tab S9 landscape'], userAgent: UA.samsung } },
  'samsung-tab-s9-port': { engine: 'chromium', dev: { ...D['Galaxy Tab S9'], userAgent: UA.samsung } },
  'samsung-tab-split': { engine: 'chromium', dev: { ...D['Galaxy Tab S9 landscape'], viewport: { width: 640, height: 800 }, userAgent: UA.samsung }, note: 'split screen, half of a landscape tablet' },
  'galaxy-s24': { engine: 'chromium', dev: { ...D['Galaxy S24'], userAgent: UA.samsungPhone } },
  'galaxy-s24-land': { engine: 'chromium', dev: { ...D['Galaxy S24 landscape'], userAgent: UA.samsungPhone } },
  'galaxy-a55': { engine: 'chromium', dev: D['Galaxy A55'] },
  'z-fold7-open': { engine: 'chromium', dev: D['Galaxy Z Fold 7'] },
  'z-fold7-cover': { engine: 'chromium', dev: D['Galaxy Z Fold 7 Cover'] },
  'z-flip7': { engine: 'chromium', dev: D['Galaxy Z Flip 7'] },
  'pixel-9': { engine: 'chromium', dev: D['Pixel 9'] },
  'moto-g4-small': { engine: 'chromium', dev: D['Moto G4'] },
  'android-tablet-nexus7': { engine: 'chromium', dev: D['Nexus 7 landscape'] },
  'windows-chrome': { engine: 'chromium', dev: { ...D['Desktop Chrome'], viewport: { width: 1366, height: 768 } } },
  'windows-edge': { engine: 'chromium', dev: { ...D['Desktop Edge'], viewport: { width: 1920, height: 1080 }, userAgent: UA.edge } },
  'windows-firefox': { engine: 'firefox', dev: { ...D['Desktop Firefox'], viewport: { width: 1366, height: 768 } } },
  'firefox-narrow': { engine: 'firefox', dev: { viewport: { width: 400, height: 800 }, userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0' }, note: 'Firefox engine at phone width (Firefox cannot emulate touch)' },
  'mac-safari': { engine: 'webkit', dev: { ...D['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
  'ipad-pro-land': { engine: 'webkit', dev: D['iPad Pro 11 landscape'] },
  'ipad-mini-port': { engine: 'webkit', dev: D['iPad Mini'] },
  'ipad-gen7-land': { engine: 'webkit', dev: D['iPad (gen 7) landscape'] },
  'iphone-se-1': { engine: 'webkit', dev: D['iPhone SE'] },
  'iphone-17-pro-max': { engine: 'webkit', dev: D['iPhone 17 Pro Max'] },
  'iphone-16e-pwa': { engine: 'webkit', dev: D['iPhone 16e'], standalone: true, note: 'home-screen app (standalone display mode emulated)' },
  'android-pwa': { engine: 'chromium', dev: D['Pixel 9'], standalone: true, note: 'installed PWA (standalone display mode emulated)' },
  'telegram-android': { engine: 'chromium', dev: { ...D['Pixel 9'], userAgent: UA.telegramAndroid }, noSW: true, inApp: true },
  'telegram-ios': { engine: 'webkit', dev: { ...D['iPhone 15'], userAgent: UA.telegramIOS }, noSW: true, inApp: true },
  'messenger-android': { engine: 'chromium', dev: { ...D['Galaxy S24'], userAgent: UA.messengerAndroid }, noSW: true, inApp: true },
  'facebook-ios': { engine: 'webkit', dev: { ...D['iPhone 15 Pro'], userAgent: UA.facebookIOS }, noSW: true, inApp: true },
};
if (process.argv.includes('--list')) { console.log(Object.keys(PROFILES).join('\n')); process.exit(0); }
const NAME = process.env.PROFILE || 'samsung-tab-s9-land';
const P = PROFILES[NAME];
if (!P) { console.log('unknown profile ' + NAME); process.exit(2); }
const WK = process.env.PLAYWRIGHT_BROWSERS_PATH;

const results = []; let fails = 0; const issues = [];
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pw[P.engine].launch(P.engine === 'chromium' && WK ? { executablePath: undefined } : {});
  const dev = { ...P.dev }; if (P.engine === 'firefox') { delete dev.isMobile; delete dev.hasTouch; }
  const ctx = await browser.newContext({ ...dev, ...(P.noSW ? { serviceWorkers: 'block' } : {}) });
  await ctx.addInitScript((standalone) => {
    try {
      localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true');
      if (standalone) {
        const mm = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q));
        try { Object.defineProperty(navigator, 'standalone', { get: () => true }); } catch (_) {}
      }
      document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true }); });
    } catch (_) {}
  }, !!P.standalone);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  const touch = !!dev.hasTouch;

  /** Audit what is on screen now. Only the top layer is audited (an open sheet hides what is behind it). */
  const audit = (label) => M(([label, touch]) => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const layers = ['.chat.hw-full .chat-input', '#nav', '#cal-sheet', '#dialog', '#actions', '#settings', '#pen-settings', '#scanner', '#arrange', '#lock'].map((s) => document.querySelector(s)).filter((e) => e && !e.hidden && e.getClientRects().length);
    const root = layers.length ? layers[layers.length - 1] : document.getElementById('app');
    const found = { label, overflowX: document.documentElement.scrollWidth - vw, covered: [], offscreen: [], small: [], clipped: [] };
    const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05 && !e.closest('[hidden]'); };
    const scrollParent = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (p.scrollHeight > p.clientHeight + 2 || p.scrollWidth > p.clientWidth + 2)) return p; } return null; };
    const name = (e) => (e.id || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 14) || e.className.toString().slice(0, 20));
    for (const e of root.querySelectorAll('button, a[href], input:not([type=hidden]), textarea, select, [role=tab], [role=radio]')) {
      if (!visible(e) || e.disabled) continue;
      const r = e.getBoundingClientRect();
      const sp = scrollParent(e);
      const box = sp ? sp.getBoundingClientRect() : { left: 0, top: 0, right: vw, bottom: vh };
      const inView = r.right > Math.max(0, box.left) + 2 && r.left < Math.min(vw, box.right) - 2 && r.bottom > Math.max(0, box.top) + 2 && r.top < Math.min(vh, box.bottom) - 2;
      if (!inView) { if (!sp) found.offscreen.push(name(e)); continue; }        // inside a scroll area it can be scrolled to
      if (!sp && (r.right > vw + 1 || r.left < -1)) found.offscreen.push(name(e));
      // the visible part of the control (a control half scrolled out of its scroll area is judged on what shows)
      const vx0 = Math.max(r.left, box.left, 0), vx1 = Math.min(r.right, box.right, vw), vy0 = Math.max(r.top, box.top, 0), vy1 = Math.min(r.bottom, box.bottom, vh);
      if (vx1 - vx0 < 8 || vy1 - vy0 < 8) continue;
      const cx = (vx0 + vx1) / 2, cy = (vy0 + vy1) / 2;
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== e && !e.contains(top) && !top.contains(e) && !(e.labels && [...e.labels].some((l) => l.contains(top)))) {
        if (!(top.closest && (top.closest('.toast') || top.closest('.preview-ribbon')))) found.covered.push(name(e) + ' ⟵ ' + (top.id || top.className.toString().slice(0, 24) || top.tagName));
      }
      const minT = touch ? 36 : 28;
      if ((r.width < minT || r.height < minT) && !e.closest('.lib-thumb') && e.type !== 'checkbox' && e.type !== 'range') found.small.push(name(e) + ` ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    for (const e of root.querySelectorAll('h1, h2, h3, b, span, p, button, label, small, li, a')) {
      if (!visible(e) || !/[ក-៿]/.test(e.textContent) || e.children.length > 3) continue;
      const cs = getComputedStyle(e);
      if (cs.overflow === 'visible' && cs.overflowY === 'visible') continue;
      if (e.scrollHeight > e.clientHeight + 3 && !/-webkit-box/.test(cs.display) && cs.textOverflow !== 'ellipsis' && cs.whiteSpace !== 'nowrap') found.clipped.push(e.textContent.trim().slice(0, 16));
    }
    return found;
  }, [label, touch]);
  const record = async (label) => {
    const a = await audit(label);
    const bad = a.overflowX > 1 || a.covered.length || a.offscreen.length || a.clipped.length;
    if (bad || a.small.length) issues.push(a);
    return a;
  };
  const shot = (label) => page.screenshot({ path: path.join(OUT, `${NAME}-${label}.png`) }).catch(() => {});
  const setTheme = async (v) => { await M((v) => { document.getElementById('btn-settings').click(); document.querySelector(`#set-theme [data-v="${v}"]`).click(); document.getElementById('settings-close').click(); }, v); await page.waitForTimeout(200); };
  const tap = async (sel) => { await page.click(sel, { timeout: 15000 }); };

  await step(`[${NAME}] Sign in${P.inApp ? ' (in-app browser notice dismissed)' : ''}`, async () => {
    await page.goto(BASE);
    if (P.inApp) { const b = page.locator('#inapp-note button', { hasText: 'បន្តនៅទីនេះ' }); await b.first().waitFor({ timeout: 8000 }); await b.first().click(); }
    await record('lock');
    await page.fill('#lock-password', 'meeting-pass-2026'); await tap('#lock-submit');
    await page.waitForSelector('#lock', { state: 'hidden', timeout: 30000 });
    return P.note || '';
  });

  await step('Home, library and a document: open, AI Pen answer, Note Pen stroke, Compare, search, notes', async () => {
    await tap('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    await record('home-empty');
    for (const f of ['outline/guideline.pdf', 'outline/report.pdf']) {
      const prev = await M(() => (window.__mas.state.doc ? window.__mas.state.doc.docId : null));
      await page.setInputFiles('#file-input', path.join(FIX, f));
      await page.waitForFunction((pv) => window.__mas.state.doc && window.__mas.state.doc.docId !== pv && window.__mas.viewer.pages.length && window.__mas.indexer.complete, prev, { timeout: 90000 });
      await page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 25000 });
    }
    await record('reader');
    await shot('reader');
    const ln = await M(async () => { const v = window.__mas.viewer; const m = await v.getTextModel(0); const l = m.lines.filter((x) => x.text.length > 45)[1]; v.scrollToRect(0, { x0: 0, y0: l.y0 / m.hPts - .02, x1: 1, y1: l.y1 / m.hPts }, .45); await new Promise((q) => setTimeout(q, 350)); const b = v.pages[0].el.getBoundingClientRect(); return { x0: b.left + l.x0 / m.wPts * b.width, x1: b.left + l.x1 / m.wPts * b.width, y: b.top + l.y1 / m.hPts * b.height }; });
    const n0 = await M(() => window.__mas.panel.cards.size);
    await M((ln) => { const el = document.getElementById('viewer'); const ev = (t, x, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 3, isPrimary: true, clientX: x, clientY: y, buttons: b, pressure: .5, bubbles: true, cancelable: true })); ev('pointerdown', ln.x0, ln.y + 2, 1); for (let i = 1; i <= 24; i++) ev('pointermove', ln.x0 + (ln.x1 - ln.x0) * i / 24, ln.y + 2, 1); ev('pointerup', ln.x1, ln.y + 2, 0); }, ln);
    await page.waitForFunction((n) => window.__mas.panel.cards.size > n && [...window.__mas.panel.cards.values()].pop().status === 'done', n0, { timeout: 30000 });
    await record('answer'); await shot('answer');
    await tap('#btn-note'); await page.waitForTimeout(200);
    await M(() => { const el = document.getElementById('viewer'); const r = window.__mas.viewer.pages[0].el.getBoundingClientRect(); const ev = (t, x, y, b) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 4, isPrimary: true, clientX: x, clientY: y, buttons: b, pressure: .6, bubbles: true, cancelable: true })); const y = Math.max(r.top + 40, 160); ev('pointerdown', r.left + 40, y, 1); for (let i = 1; i <= 20; i++) ev('pointermove', r.left + 40 + i * 6, y + i, 1); ev('pointerup', r.left + 160, y + 20, 0); });
    assert(await M(() => window.__mas.annotations.count) >= 1, 'note stroke stored');
    await record('note-pen');
    await tap('#btn-compare'); await page.waitForTimeout(250); await record('compare'); await shot('compare');
    await tap('#btn-pen');
    await tap('#btn-search'); await page.waitForSelector('#nav:not([hidden])'); await record('search'); await tap('#btn-search');
    await M(() => { document.getElementById('tab-notes').click(); }); await page.waitForTimeout(200);
    await page.click('#notes-editor'); await page.keyboard.insertText('កំណត់ត្រាសាកល្បង'); await record('notes');
    await M(() => document.getElementById('tab-answers').click());
    return `${await M(() => window.__mas.annotations.count)} note stroke(s), answer shown`;
  });

  await step('Ask AI: typed question answered; handwriting area opens; split screen or full screen as the device allows', async () => {
    await M(() => window.__mas.chat.show()); await page.waitForTimeout(250);
    await M(() => window.__mas.chat.setScope('general'));
    await page.fill('#chat-text', 'តើអនុក្រឹត្យជាអ្វី?'); await tap('#chat-send');
    await page.waitForFunction(() => { const c = window.__mas.chat; return !c.busy && c.conv && c.conv.msgs.length >= 2 && c.conv.msgs[1].text; }, null, { timeout: 30000 });
    await record('ask'); await shot('ask');
    await tap('.chat-mode [data-m="hw"]'); await page.waitForTimeout(300);
    const pad = await M(() => { const r = document.getElementById('hw-pad').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inView: r.bottom <= window.innerHeight + 1 && r.top >= 0 }; });
    await record('ask-handwrite');
    assert(pad.w >= 240 && pad.h >= 140 && pad.inView, 'writing area ' + JSON.stringify(pad));
    // full-screen writing must lie above everything (toolbar included) on every device
    if (!(await M(() => document.getElementById('chat').classList.contains('hw-full')))) await tap('#hw-full');
    await page.waitForTimeout(250);
    const onTop = await M(() => ['hw-send', 'hw-convert', 'hw-full', 'hw-undo'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && (t.id === id || document.getElementById(id).contains(t)); }));
    await record('ask-handwrite-full');
    assert(onTop, 'full-screen writing controls are on top');
    await tap('#hw-full');
    await tap('.chat-mode [data-m="type"]');
    await M(() => document.getElementById('tab-answers').click());
    return `writing area ${pad.w}×${pad.h}`;
  });

  await step('Settings, scanner (opens or explains), dark theme on every screen', async () => {
    await tap('#btn-settings'); await page.waitForTimeout(250); await record('settings'); await tap('#settings-close');
    await M(() => document.getElementById('btn-scan').click());
    await page.waitForSelector('#scanner:not([hidden])', { timeout: 10000 }); await page.waitForTimeout(800);
    await record('scanner');
    await M(() => document.querySelector('#scanner .sc-top button').click());
    await page.waitForSelector('#scanner', { state: 'hidden', timeout: 10000 }).catch(async () => { if (await page.isVisible('#dialog:not([hidden])')) await page.click('#dialog-ok'); });
    await setTheme('dark');
    await record('reader-dark'); await shot('reader-dark');
    await M(() => window.__mas.chat.show()); await page.waitForTimeout(200); await record('ask-dark');
    await M(() => document.getElementById('tab-answers').click());
    await tap('#btn-new'); await page.waitForTimeout(400); await record('home-dark'); await shot('home-dark');
    await setTheme('light'); await record('home'); await shot('home');
    return '';
  });

  await step('v2.0 calendar: month, week, upcoming, a new meeting form, in light and dark', async () => {
    await M(() => window.__mas.calendar.upsert({ title: 'ប្រជុំពិនិត្យរបាយការណ៍ប្រចាំខែ', date: window.__mas.calendar.selected, start: '09:00', end: '10:30', location: 'សាលប្រជុំធំ' }));
    await tap('#appnav [data-nav=calendar]'); await page.waitForSelector('#calview:not([hidden])');
    await record('cal-month'); await shot('cal-month');
    for (const v of ['week', 'upcoming']) { await tap(`#cal-mode [data-v=${v}]`); await page.waitForTimeout(150); await record('cal-' + v); }
    await tap('#cal-add'); await page.waitForSelector('#cal-sheet:not([hidden])'); await record('cal-form'); await shot('cal-form');
    await tap('#cal-sheet-close'); await page.waitForSelector('#cal-sheet', { state: 'hidden' });
    await setTheme('dark'); await tap('#cal-mode [data-v=month]'); await record('cal-month-dark');
    await setTheme('light'); await tap('#appnav [data-nav=home]'); await page.waitForSelector('#calview', { state: 'hidden' });
    return '';
  });

  await step('Audit: no sideways scrolling, no covered or off-screen controls, no clipped Khmer text on any screen', async () => {
    const hard = issues.filter((a) => a.overflowX > 1 || a.covered.length || a.offscreen.length || a.clipped.length);
    fs.writeFileSync(path.join(OUT, `${NAME}.json`), JSON.stringify({ profile: NAME, engine: P.engine, note: P.note || '', issues }, null, 1));
    assert(hard.length === 0, hard.map((a) => `${a.label}: ${a.overflowX > 1 ? 'overflowX ' + a.overflowX + ' ' : ''}${a.covered.length ? 'covered ' + a.covered.slice(0, 3).join(', ') + ' ' : ''}${a.offscreen.length ? 'offscreen ' + a.offscreen.slice(0, 3).join(', ') + ' ' : ''}${a.clipped.length ? 'clipped ' + a.clipped.slice(0, 3).join(', ') : ''}`).join(' | '));
    const small = issues.flatMap((a) => a.small.map((s) => a.label + ':' + s));
    return small.length ? `small targets (report only): ${[...new Set(small)].slice(0, 6).join(', ')}` : 'all touch targets comfortable';
  });
  await step('No JavaScript errors', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });
  console.log(`\n${results.length - fails}/${results.length} passed  (${NAME}, ${P.engine})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
