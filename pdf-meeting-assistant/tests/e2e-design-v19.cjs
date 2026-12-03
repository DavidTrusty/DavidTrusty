// v1.9 — the redesign itself: one layout for both themes, PDF colours untouched, home dashboard,
// library grid/list, Ask AI split screen, visual-effects fallback, reduced motion, Khmer text not clipped.
// EMULATED: Chromium / WebKit device profiles, MOCK Claude API. Requires a server (tests/run-local.sh or BASE).
//   node tests/e2e-design-v19.cjs
//   ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-design-v19.cjs
//   DEVICE=desktop node tests/e2e-design-v19.cjs      (Windows desktop Chrome size, 1366×768, mouse)
const pw = require('playwright');
const path = require('path');

const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || 'Galaxy Tab S4 landscape';
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const FIX = path.join(__dirname, 'fixtures');
const PHONE = /iPhone|Pixel|Galaxy S/.test(DEVICE);
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await pw[ENGINE].launch();
  const dev = DEVICE === 'desktop' ? { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' } : pw.devices[DEVICE];
  const ctx = await browser.newContext({ ...dev });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b) b.click(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true }); }); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const M = (fn, a) => page.evaluate(fn, a);
  const setTheme = async (v) => { await M((v) => { document.getElementById('btn-settings').click(); document.querySelector(`#set-theme [data-v="${v}"]`).click(); document.getElementById('settings-close').click(); }, v); await page.waitForTimeout(250); };
  /** Positions of every visible control in the toolbar, panel tabs and home screen. */
  const layout = () => M(() => [...document.querySelectorAll('.toolbar button, .panel-tabs button, #panel-expand, #panel-toggle, .home-tiles button, #lib-view button, .hc-open, .lib-item')]
    .filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden')
    .map((b) => { const r = b.getBoundingClientRect(); return (b.id || b.dataset.v || b.className.split(' ')[0]) + ':' + [r.left, r.top, r.width, r.height].map(Math.round).join(','); }));
  const openNew = async (file) => {
    const prev = await M(() => (window.__mas.state.doc ? window.__mas.state.doc.docId : null));
    await page.setInputFiles('#file-input', file);
    await page.waitForFunction((pv) => window.__mas.state.doc && window.__mas.state.doc.docId !== pv && window.__mas.viewer.pages.length && window.__mas.indexer.complete, prev, { timeout: 60000 });
    await page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 20000 });
  };

  await step(`[${DEVICE}] Sign-in screen: new look, version shown in settings, no Khmer text clipped`, async () => {
    await page.goto(BASE);
    const c = await M(() => { const r = document.querySelector('.lock-card').getBoundingClientRect(); const s = getComputedStyle(document.querySelector('.lock-card')); return { w: Math.round(r.width), radius: parseFloat(s.borderTopLeftRadius) }; });
    assert(c.radius >= 24, 'rounded sign-in card ' + c.radius);
    await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    const v = await M(() => document.querySelector('.version').textContent);
    // v2.0: the version line now also carries the app name; it must show the version in this tree
    const want = require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'bootstrap.php'), 'utf8').match(/APP_VERSION = '([\d.]+)'/)[1];
    assert(v.includes('v' + want) && /កំណែកម្មវិធី/.test(v) && /ChandyDocument/.test(v), 'version line: ' + v);
    return `card ${c.w} px, radius ${c.radius}; “${v.trim()}”`;
  });

  await step('Home dashboard: date in Khmer, six large labelled shortcuts (v2.0 adds «scan a schedule»), all reachable', async () => {
    await page.click('#lib-enable'); await page.waitForSelector('#lib:not([hidden])');
    const h = await M(() => ({ date: document.getElementById('home-date').textContent, tiles: [...document.querySelectorAll('.home-tiles .tile')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) }; }) }));
    assert(/^ថ្ងៃ.+ទី.+ខែ.+ឆ្នាំ/.test(h.date), 'Khmer date: ' + h.date);
    // v2.0: a sixth shortcut, «ស្កេនកាលវិភាគ», was added on purpose (feature change, not a relaxed check)
    assert(h.tiles.length === 6 && h.tiles.every((t) => t.h >= 56 && t.w >= 100 && t.t.length > 1), 'tiles: ' + JSON.stringify(h.tiles));
    assert(h.tiles.map((t) => t.t).join('|') === 'បញ្ចូលឯកសារ|ស្កេនឯកសារ|ស្កេនកាលវិភាគ|សួរ AI|កំណត់ត្រា|បណ្ណាល័យ', 'labels: ' + h.tiles.map((t) => t.t).join('|'));
    return h.date + ' · ' + h.tiles.map((t) => `${t.w}×${t.h}`).join(', ');
  });

  await step('Library: grid ⇄ compact list, remembered after closing the app; continue-reading card opens the last document (0 AI requests)', async () => {
    for (const f of ['outline/guideline.pdf', 'outline/report.pdf']) await openNew(path.join(FIX, f));
    await page.click('#btn-new'); await page.waitForTimeout(400);
    const g = await M(() => ({ grid: document.getElementById('lib-list').classList.contains('grid'), items: document.querySelectorAll('.lib-item').length, badge: document.querySelector('.lib-item .lib-type').textContent, cont: !document.getElementById('home-continue').hidden && document.querySelector('.hc-main b').textContent }));
    assert(g.grid && g.items === 2 && g.badge === 'PDF', 'grid view: ' + JSON.stringify(g));
    assert(g.cont, 'continue card shown');
    await page.click('#lib-view [data-v="list"]');
    await page.reload(); await page.waitForSelector('#lock', { state: 'visible' }).catch(() => {});
    // v1.9 QA: the sign-in button stays disabled until the app has decided (sign-in needed, or the remembered
    // session opens directly). Wait for that decision first; otherwise the click waits on a screen about to close.
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 });
    if (await page.isVisible('#lock-password')) { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); }
    await page.waitForSelector('.lib-item');
    assert(await M(() => document.getElementById('lib-list').classList.contains('list')), 'list view remembered');
    await page.click('#lib-view [data-v="grid"]');
    let ai = 0; page.on('request', (r) => { if (/\/api\/(ask|chat|compare)/.test(r.url())) ai++; });
    await page.click('.hc-open');
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 30000 });
    const title = await M(() => window.__mas.state.doc.title);
    assert(title && g.cont.includes(title.slice(0, 6)), `opened “${title}” from the card “${g.cont}”`);
    assert(ai === 0, 'no AI request');
    return `grid → list → (reload) list kept; continue card opened “${title}”`;
  });

  let lightLayout;
  await step('Light and dark share one layout: every control in the same place; only colours change', async () => {
    await setTheme('light');
    lightLayout = await layout();
    const lightBg = await M(() => getComputedStyle(document.body).backgroundImage.slice(0, 40));
    await setTheme('dark');
    const darkLayout = await layout();
    const darkBg = await M(() => getComputedStyle(document.body).backgroundImage.slice(0, 40));
    const diff = lightLayout.filter((x, i) => x !== darkLayout[i]);
    assert(lightLayout.length > 8 && lightLayout.length === darkLayout.length && diff.length === 0, `moved: ${diff.slice(0, 4).join(' ; ')} (${lightLayout.length}/${darkLayout.length})`);
    assert(lightBg !== darkBg, 'background differs between themes');
    await page.click('#btn-new'); await page.waitForTimeout(300);
    const homeDark = await layout(); await setTheme('light'); const homeLight = await layout();
    assert(homeDark.join() === homeLight.join(), 'home screen identical in both themes');
    return `${lightLayout.length} controls in the reader and ${homeLight.length} on the home screen: identical positions in both themes`;
  });

  await step('Dark mode does not alter PDF colours; "automatic" follows the device setting', async () => {
    // v1.9 QA: wait for the first page to be drawn (under heavy test load it took longer than the former fixed 0.5 s)
    await page.click('.lib-item .lib-open'); await page.waitForFunction(() => window.__mas.viewer.pages.length && document.querySelector('.page canvas.pdf'), null, { timeout: 30000 });
    await setTheme('dark');
    const f = await M(() => { const c = document.querySelector('.page canvas.pdf'); return c ? getComputedStyle(c).filter : 'no canvas'; });
    assert(f === 'none', 'PDF canvas filter in dark mode: ' + f);
    // v1.9 QA: each emulated device change is awaited until the page has received it. WebKit delivers it a moment
    // later (about 0.1 s with a document open, more under load); switching dark → light before the first change
    // arrived made WebKit see no change at all, something a real device cannot do. See the testing report.
    const deviceIs = async (scheme) => {
      await M((d) => { window.__qa = matchMedia('(prefers-color-scheme: dark)'); window.__qaGot = null; window.__qa.addEventListener('change', (e) => { window.__qaGot = e.matches; }, { once: true }); }, null);
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForFunction((d) => window.__qaGot === d || window.__qa.matches === d && window.__qaGot !== null, scheme === 'dark', { timeout: 5000 }).catch(() => {});
    };
    await deviceIs('dark'); await setTheme('auto');
    const a1 = await M(() => document.documentElement.dataset.theme);
    // and up to 5 s for the switch instead of a fixed 200 ms
    await deviceIs('light');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light', null, { timeout: 5000 }).catch(() => {});
    const a2 = await M(() => document.documentElement.dataset.theme);
    assert(a1 === 'dark' && a2 === 'light', `auto: ${a1} → ${a2}`);
    await setTheme('light');
    return 'filter: none · auto: dark → light with the device';
  });

  await step('Visual effects: "simple" removes every blur; glass is never placed over the document', async () => {
    const blurOf = () => M(() => ['.toolbar', '.panel'].map((s) => { const cs = getComputedStyle(document.querySelector(s), '::before'); return (cs.backdropFilter || cs.webkitBackdropFilter || 'none'); }));
    const overDoc = await M(() => ['.pen-float', '.mode-pill', '.note-palette', '.cmp-bar', '.back-pill', '.nav-drawer'].map((s) => { const e = document.querySelector(s); if (!e) return 'none'; const cs = getComputedStyle(e); return cs.backdropFilter || cs.webkitBackdropFilter || 'none'; }));
    assert(overDoc.every((x) => x === 'none'), 'blur over the document: ' + overDoc);
    await M(() => { document.getElementById('btn-settings').click(); document.querySelector('#set-fx [data-v="full"]').click(); document.getElementById('settings-close').click(); });
    const full = await blurOf();
    await M(() => { document.getElementById('btn-settings').click(); document.querySelector('#set-fx [data-v="lite"]').click(); document.getElementById('settings-close').click(); });
    const lite = await blurOf();
    assert(full.every((x) => /blur/.test(x)) && lite.every((x) => x === 'none'), `full ${full} · simple ${lite}`);
    await M(() => { document.getElementById('btn-settings').click(); document.querySelector('#set-fx [data-v="auto"]').click(); document.getElementById('settings-close').click(); });
    return `full: blur on toolbar and panel · simple: none · over the page: none (${overDoc.length} floating elements checked)`;
  });

  await step('Reduced motion: no transitions or animations when the device asks for less motion', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const t = await M(() => getComputedStyle(document.querySelector('.tb')).transitionDuration);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const t2 = await M(() => getComputedStyle(document.querySelector('.tb')).transitionDuration);
    assert(/^0s|^1e-05s|^0\.00001s/.test(t) || parseFloat(t) === 0, 'reduced: ' + t);
    return `reduced: ${t} · normal: ${t2}`;
  });

  if (!PHONE) {
    await step('Ask AI opens as a wider split screen (document | conversation); its width is kept separately from the answers panel', async () => {
      const w = () => M(() => Math.round(document.getElementById('panel').getBoundingClientRect().width / document.getElementById('workspace').getBoundingClientRect().width * 100));
      await page.click('#tab-answers'); await page.waitForTimeout(200);
      const a = await w();
      await page.click('#tab-chat'); await page.waitForTimeout(250);
      const c = await w();
      const viewerVisible = await M(() => document.getElementById('viewer').getBoundingClientRect().width > 250);
      assert(c > a + 8 && viewerVisible, `answers ${a}% · Ask AI ${c}% · document visible ${viewerVisible}`);
      const sp = await M(() => { const r = document.getElementById('splitter').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.move(sp.x, sp.y); await page.mouse.down(); await page.mouse.move(sp.x - 80, sp.y, { steps: 6 }); await page.mouse.up();
      const c2 = await w();
      await page.click('#tab-answers'); await page.waitForTimeout(200);
      const a2 = await w();
      assert(c2 > c && a2 === a, `dragged Ask AI ${c}→${c2}% · answers stays ${a}% (${a2}%)`);
      await page.screenshot({ path: path.join(__dirname, '..', 'docs', 'screenshots', `v19-${DEVICE === 'desktop' ? 'desktop' : ENGINE === 'webkit' ? 'ipad' : 'tablet'}-ask-split.png`) });
      return `answers ${a}% · Ask AI ${c}% → dragged ${c2}% · answers still ${a2}%`;
    });
  }

  await step('Written Khmer labels on the four pen modes; Khmer text not clipped anywhere visible', async () => {
    const m = await M(() => {
      const modes = ['btn-pen', 'btn-note', 'btn-compare', 'btn-scroll'].map((id) => { const b = document.getElementById(id); const s = b.querySelector('span'); return { id, shown: !!(s && s.getClientRects().length && getComputedStyle(s).display !== 'none'), text: s ? s.textContent : '' }; });
      const clipped = [...document.querySelectorAll('.toolbar span, .panel-tabs span, .home-tiles span, .chat-scope span, .lib-main b, .tile span')]
        .filter((e) => e.getClientRects().length && /[ក-៿]/.test(e.textContent))
        .filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return e.scrollHeight > e.clientHeight + 2 && cs.overflow !== 'visible' && r.height > 0; })
        .map((e) => e.textContent.trim().slice(0, 12));
      return { modes, clipped };
    });
    const shown = m.modes.filter((x) => x.shown).length;
    if (!PHONE) assert(shown === 4, 'mode labels shown: ' + JSON.stringify(m.modes));
    assert(m.clipped.length === 0, 'clipped Khmer: ' + m.clipped.join(', '));
    return `${shown}/4 mode labels written (${m.modes.map((x) => x.text).join(' · ')}); no clipped Khmer text`;
  });

  await step('No JavaScript errors', async () => { assert(errors.length === 0, errors.slice(0, 3).join(' | ')); });
  console.log(`\n${results.length - fails}/${results.length} passed  (${DEVICE}, ${ENGINE})`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
