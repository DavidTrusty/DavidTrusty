// v1.7 — pen engine, palm rejection, gesture confirmation, floating toolbar, pen settings.
// EMULATED: Chromium (Galaxy Tab S4 profile) or WebKit (iPad / iPhone profile). "S Pen",
// "Apple Pencil", "finger" and "palm" are SYNTHETIC pointer events (pointerType pen / touch with a
// pressure, tilt and contact size chosen by the test). No physical stylus, digitiser or hand was
// involved; real pressure curves, hover range, palm shapes and latency cannot be tested here.
// MOCK Claude API. Requires tests/run-local.sh.
//   node tests/e2e-pen.cjs
//   ENGINE=webkit DEVICE="iPad Pro 11" PLAYWRIGHT_BROWSERS_PATH=<dir> node tests/e2e-pen.cjs
const pw = require('playwright');
const fs = require('fs');
const path = require('path');

const ENGINE = process.env.ENGINE || 'chromium';
const DEVICE = process.env.DEVICE || (ENGINE === 'webkit' ? 'iPad Pro 11' : 'Galaxy Tab S4 landscape');
const BASE = process.env.BASE || 'http://127.0.0.1:8099/';
const STORE = process.env.STORE || '/tmp/mas-test-store';
const FIX = path.join(__dirname, 'fixtures');
const SHOTS = path.join(__dirname, '..', 'docs', 'screenshots');
const TAG = /iPhone/.test(DEVICE) ? 'iphone' : ENGINE === 'webkit' ? 'ipad' : 'tablet';
const PHONE = /iPhone|Pixel/.test(DEVICE);
const results = []; let fails = 0;
async function step(name, fn) {
  try { const i = await fn(); results.push({ name, ok: true, info: i || '' }); console.log(`PASS  ${name}${i ? '  — ' + i : ''}`); }
  catch (e) { fails++; results.push({ name, ok: false, info: e.message.split('\n')[0] }); console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 5).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const mockAll = () => { const f = path.join(STORE, 'mock.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).length : 0; };

// The app allows 12 AI requests a minute; this suite makes more. Either wait out the window (default), or the lane
// server was started with a higher limit for THIS suite (tests/run.mjs: MAS_RATE_RAISED=1) and no wait is needed.
// The limit itself is tested in tests/security.sh ("per-minute rate limit"), which is part of every run.
const rateWindow = () => (process.env.MAS_RATE_RAISED ? Promise.resolve() : new Promise((r) => setTimeout(r, 61000)));
(async () => {
  const browser = await pw[ENGINE].launch();
  const ctx = await browser.newContext({ ...pw.devices[DEVICE] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  let page = await ctx.newPage();
  const errors = [];
  const api = [];
  const wire = (p) => { p.on('pageerror', (e) => errors.push(e.message)); p.on('request', (r) => { const m = /\/api\/(ask|compare|search-ai|search-terms|overview|transcribe)\.php/.exec(r.url()); if (m) api.push(m[1]); }); };
  wire(page);
  const M = (fn, arg) => page.evaluate(fn, arg);
  const login = async () => { await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' }); };
  const openNew = async (file) => {
    const prev = await M(() => (window.__mas && window.__mas.state.doc ? window.__mas.state.doc.docId : null));
    await page.setInputFiles('#file-input', file);
    await page.waitForFunction((prev) => window.__mas && window.__mas.state.doc && window.__mas.state.doc.docId !== prev && window.__mas.viewer.pages.length, prev, { timeout: 60000 });
    await page.waitForFunction(() => window.__mas.indexer.complete && document.querySelector('.page canvas.pdf, .page-html'), null, { timeout: 120000 });
  };
  const saved = () => page.waitForFunction(() => { const l = window.__mas.library; return l.status === 'saved' && !l.dirty && !l.saving; }, null, { timeout: 20000 });
  /** Dispatch a list of pointer events: [type, pointerType, id, x, y, opts]. */
  const ptr = (evs) => M((evs) => {
    const el = document.getElementById('viewer');
    for (const [type, pt, id, x, y, o = {}] of evs) {
      const down = type !== 'pointerup' && type !== 'pointercancel' && !o.hover;
      const init = { pointerType: pt, pointerId: id, isPrimary: true, clientX: x, clientY: y, buttons: o.buttons !== undefined ? o.buttons : (down ? 1 : 0), button: o.button || 0, pressure: o.pressure !== undefined ? o.pressure : (down ? 0.5 : 0), width: o.size || (pt === 'touch' ? 30 : 1), height: o.size || (pt === 'touch' ? 30 : 1), tiltX: o.tiltX || 0, tiltY: o.tiltY || 0, bubbles: true, cancelable: true };
      if (o.coalesced) init.coalescedEvents = o.coalesced.map(([cx, cy, cp]) => new PointerEvent('pointermove', { ...init, clientX: cx, clientY: cy, pressure: cp === undefined ? init.pressure : cp }));
      el.dispatchEvent(new PointerEvent(type, init));
    }
  }, evs);
  const strokeEv = (pts, pt = 'pen', id = 3, o = {}) => [['pointerdown', pt, id, pts[0][0], pts[0][1], { ...o, pressure: pts[0][2] }], ...pts.slice(1).map((p) => ['pointermove', pt, id, p[0], p[1], { ...o, pressure: p[2] }]), ['pointerup', pt, id, pts[pts.length - 1][0], pts[pts.length - 1][1], o]];
  const draw = (pts, pt = 'pen', id = 3, o = {}) => ptr(strokeEv(pts, pt, id, o));
  const line = (x0, y0, x1, y1, n = 24) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);
  const ellipse = (cx, cy, rx, ry, sweep = 1.04, n = 48, a0 = Math.PI) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + i / n * sweep * 2 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
  /** Client rect of body line n (long lines) on a page, scrolled into view. */
  const bodyLine = (pg, n) => M(async ([pg, n]) => {
    const v = window.__mas.viewer; const m = await v.getTextModel(pg);
    const body = m.lines.filter((l) => l.text.length > 45 && l.x1 - l.x0 > m.wPts * 0.5);
    const l = body[n];
    v.scrollToRect(pg, { x0: 0, y0: Math.max(0, l.y0 / m.hPts - 0.02), x1: 1, y1: l.y1 / m.hPts }, 0.45);
    await new Promise((r) => setTimeout(r, 250));
    const r = v.pages[pg].el.getBoundingClientRect();
    const k = r.width / m.wPts;
    return { x0: r.left + l.x0 * k, x1: r.left + l.x1 * k, y0: r.top + l.y0 * k, y1: r.top + l.y1 * k, h: (l.y1 - l.y0) * k, text: l.text, index: m.lines.indexOf(l), next: m.lines[m.lines.indexOf(l) + 1] ? { y0: r.top + m.lines[m.lines.indexOf(l) + 1].y0 * k, y1: r.top + m.lines[m.lines.indexOf(l) + 1].y1 * k } : null };
  }, [pg, n]);
  const pageRect = (i = 0) => M((i) => { const r = window.__mas.viewer.pages[i].el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, i);
  const state = () => M(() => { const m = window.__mas; return { mode: m.input.mode, ann: m.annotations.count, sels: m.state.selections.length, cards: document.querySelectorAll('.card').length, preview: !!m.state.preview, confirm: !!document.querySelector('#sel-confirm:not([hidden])'), pending: m.input.pending.length, scroll: Math.round(document.getElementById('viewer').scrollTop), scale: +m.viewer.scale.toFixed(3), stats: { ...m.input.stats }, cmp: m.compare.status }; });
  const mode = (m) => page.click({ pen: '#btn-pen', note: '#btn-note', compare: '#btn-compare', scroll: '#btn-scroll' }[m]);
  const waitAnswer = (n) => page.waitForFunction((n) => document.querySelectorAll('.card .card-foot:not([hidden])').length >= n, n, { timeout: 20000 });
  const answers = () => M(() => document.querySelectorAll('.card .card-foot:not([hidden])').length);
  const settle = (ms = 900) => page.waitForTimeout(ms);
  const PAL = 'meeting-pass-2026';

  await step(`[${DEVICE}] Sign in, library on, open a Khmer document; the floating pen toolbar appears`, async () => {
    await page.goto(BASE);
    await login();
    assert(await page.isHidden('#pen-float'), 'no pen toolbar on the home screen');
    await page.click('#lib-enable');
    await page.waitForSelector('#lib:not([hidden])');
    await openNew(path.join(FIX, 'outline', 'guideline.pdf'));
    await saved();
    const f = await M(() => { const r = document.getElementById('pen-float').getBoundingClientRect(), v = document.getElementById('viewer').getBoundingClientRect(); return { vis: !document.getElementById('pen-float').hidden, right: v.right - r.right, btn: [...document.querySelectorAll('#pen-float .pf-btn')].map((b) => { const q = b.getBoundingClientRect(); return Math.round(Math.min(q.width, q.height)); }), labels: [...document.querySelectorAll('#pen-float .pf-btn span')].map((s) => s.textContent) }; });
    assert(f.vis, 'toolbar visible');
    assert(f.btn.length === 7 && Math.min(...f.btn) >= 44, 'seven buttons, touch sized: ' + f.btn.join(','));
    assert(f.labels.join(' ').includes('ប៊ិច AI') && f.labels.includes('ប្រៀបធៀប') && f.labels.includes('អូស'), 'Khmer labels: ' + f.labels.join(' | '));
    return `7 buttons (${Math.min(...f.btn)}–${Math.max(...f.btn)} px), labels: ${f.labels.join(' · ')}`;
  });

  // ------------------------------------------------------------ handwriting engine
  await step('Handwriting: every input point is used (coalesced events); pressure changes the line width; ballpoint stays even; fountain pen varies with direction', async () => {
    await page.click('#pen-float [data-k="note"]');
    const r = await pageRect(0);
    const mk = (y, press) => { const pts = []; for (let i = 0; i <= 60; i++) pts.push([r.x + r.w * 0.2 + i * 3, r.y + r.h * y + 10 * Math.sin(i / 4), press(i)]); return pts; };
    // soft pen with a pressure ramp, delivered as 15 events each carrying 4 coalesced samples
    const a = mk(0.10, (i) => 0.1 + 0.85 * i / 60);
    const ev = [['pointerdown', 'pen', 3, a[0][0], a[0][1], { pressure: a[0][2] }]];
    for (let i = 1; i < a.length; i += 4) { const ch = a.slice(i, i + 4); const last = ch[ch.length - 1]; ev.push(['pointermove', 'pen', 3, last[0], last[1], { pressure: last[2], coalesced: ch }]); }
    ev.push(['pointerup', 'pen', 3, a[a.length - 1][0], a[a.length - 1][1]]);
    await ptr(ev);
    await page.click('#np-type');                         // → ballpoint
    await draw(mk(0.15, (i) => 0.1 + 0.85 * i / 60));
    await page.click('#np-type');                         // → fountain
    await draw([...line(r.x + r.w * 0.2, r.y + r.h * 0.20, r.x + r.w * 0.4, r.y + r.h * 0.20, 20), ...line(r.x + r.w * 0.4, r.y + r.h * 0.20, r.x + r.w * 0.5, r.y + r.h * 0.26, 20)].map((p) => [p[0], p[1], 0.5]));
    await page.click('#np-type');                         // back to the soft pen
    const s = await M(() => window.__mas.annotations.forPage(0).map((a) => ({ pen: a.style.pen, n: a.pts.length, w: a.pts.map((p) => p.w) })));
    assert(s.length === 3, 'three strokes: ' + s.length);
    const soft = s[0], ball = s[1], fo = s[2];
    assert(soft.n >= 58, `all 61 samples kept (got ${soft.n})`);
    assert(soft.w[5] < 0.9 && soft.w[soft.n - 3] > 1.25, `light start ${soft.w[5]} → firm end ${soft.w[soft.n - 3]}`);
    assert(ball.w.every((w) => w === undefined), 'ballpoint has no width variation');
    const fw = fo.w.filter((w) => w !== undefined);
    assert(Math.max(...fw) - Math.min(...fw) > 0.2, `fountain pen varies: ${Math.min(...fw)}–${Math.max(...fw)}`);
    assert((await state()).cards === 0 && api.length === 0, 'handwriting never calls the AI');
    await page.screenshot({ path: path.join(SHOTS, `v17-${TAG}-handwriting.png`) });
    return `soft pen ${soft.n} points, width ×${soft.w[5]} → ×${soft.w[soft.n - 3]}; ballpoint even; fountain ×${Math.min(...fw)}–×${Math.max(...fw)}; 0 AI requests`;
  });

  await step('The ink is on screen while the pen is still down (before lifting), on the overlay only — the page is not redrawn', async () => {
    const r = await pageRect(0);
    const pts = line(r.x + r.w * 0.2, r.y + r.h * 0.30, r.x + r.w * 0.6, r.y + r.h * 0.30, 40);
    const redraws = await M(async ([pts]) => {
      const m = window.__mas; let n = 0; const orig = m.input.redrawPage.bind(m.input); m.input.redrawPage = (i) => { n++; orig(i); };
      const el = document.getElementById('viewer');
      const ev = (t, x, y) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 4, isPrimary: true, clientX: x, clientY: y, buttons: 1, pressure: 0.5, bubbles: true, cancelable: true }));
      ev('pointerdown', pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) ev('pointermove', p[0], p[1]);
      // count ink pixels along the stroke while the pen is still down
      const pg = m.viewer.pages[0], pr = pg.el.getBoundingClientRect();
      let hit = 0;
      for (const p of pts.slice(2, -2)) {
        let found = false;
        for (const c of [pg.ink, pg.wet]) { if (!c || !c.width) continue; const k = c.width / pr.width; const d = c.getContext('2d').getImageData(Math.round((p[0] - pr.left) * k) - 3, Math.round((p[1] - pr.top) * k) - 3, 7, 7).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { found = true; break; } if (found) break; }
        if (found) hit++;
      }
      const during = n;
      el.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'pen', pointerId: 4, clientX: pts[pts.length - 1][0], clientY: pts[pts.length - 1][1], bubbles: true }));
      m.input.redrawPage = orig;
      return { during, hit, total: pts.length - 4 };
    }, [pts]);
    assert(redraws.hit === redraws.total, `ink visible along the whole stroke before pen-up: ${redraws.hit}/${redraws.total}`);
    assert(redraws.during === 0, 'no page redraw while writing: ' + redraws.during);
    return `${redraws.hit}/${redraws.total} sample points inked while the pen is down; 0 page redraws during the stroke`;
  });

  await step('Annotations stay aligned after zooming in, zooming out and rotating the screen', async () => {
    const before = await M(() => { const m = window.__mas, a = m.annotations.forPage(0)[0], r = m.viewer.pages[0].el.getBoundingClientRect(); return { nx: a.pts[10].nx, ny: a.pts[10].ny, w: r.width }; });
    const inkAt = () => M(([nx, ny]) => { const pg = window.__mas.viewer.pages[0]; const c = pg.ink; if (!c.width) return -1; const d = c.getContext('2d').getImageData(Math.round(nx * c.width) - 4, Math.round(ny * c.height) - 4, 9, 9).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n; }, [before.nx, before.ny]);
    await M(() => { window.__mas.viewer.goToPage(0); });
    const a0 = await inkAt();
    await M(() => window.__mas.viewer.zoomBy(1.8)); await settle(500);
    const a1 = await inkAt();
    const w1 = await M(() => window.__mas.viewer.pages[0].el.getBoundingClientRect().width);
    await M(() => window.__mas.viewer.zoomBy(1 / 2.6)); await settle(500);
    const a2 = await inkAt();
    const vp = page.viewportSize();
    await page.setViewportSize({ width: vp.height, height: vp.width }); await settle(700);
    const a3 = await inkAt();
    await page.setViewportSize(vp); await settle(600);
    await M(() => window.__mas.viewer.fit('width')); await settle(400);
    const a4 = await inkAt();
    const same = await M(([nx, ny]) => { const a = window.__mas.annotations.forPage(0)[0]; return a.pts[10].nx === nx && a.pts[10].ny === ny; }, [before.nx, before.ny]);
    assert(same, 'stored coordinates untouched');
    assert([a0, a1, a2, a3, a4].every((n) => n > 0), `ink found at the same place of the page in every layout: ${[a0, a1, a2, a3, a4].join(',')}`);
    assert(w1 > before.w * 1.5, 'really zoomed');
    return `ink under the same page point at 100 %, 180 %, 70 %, rotated and back (${[a0, a1, a2, a3, a4].join('/')} px hits)`;
  });

  await step('Highlighter, undo / redo, stroke eraser (works while moving, one undo restores) and precise eraser (cuts a stroke)', async () => {
    const r = await pageRect(0);
    await M(() => window.__mas.annotations.clear());
    for (let i = 0; i < 3; i++) await draw(line(r.x + r.w * 0.2, r.y + r.h * (0.5 + i * 0.03), r.x + r.w * 0.7, r.y + r.h * (0.5 + i * 0.03), 30));
    await page.click('#pen-float [data-k="hl"]');
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.62, r.x + r.w * 0.6, r.y + r.h * 0.62, 20));
    let s = await M(() => ({ n: window.__mas.annotations.count, hl: window.__mas.annotations.forPage(0).filter((a) => a.style.highlighter).length }));
    assert(s.n === 4 && s.hl === 1, 'three pen strokes + one highlighter');
    await page.click('#np-undo'); assert((await state()).ann === 3, 'undo');
    await page.click('#np-redo'); assert((await state()).ann === 4, 'redo');
    // stroke eraser: drag down across the three lines; they must disappear before the pen lifts
    await page.click('#pen-float [data-k="eraser"]');
    const ex = r.x + r.w * 0.45;
    await ptr([['pointerdown', 'pen', 3, ex, r.y + r.h * 0.47], ...line(ex, r.y + r.h * 0.47, ex, r.y + r.h * 0.58, 20).map((p) => ['pointermove', 'pen', 3, p[0], p[1]])]);
    const mid = (await state()).ann;
    await ptr([['pointerup', 'pen', 3, ex, r.y + r.h * 0.58]]);
    assert(mid === 1, `erased while moving (before lifting): ${mid} left`);
    await page.click('#np-undo');
    assert((await state()).ann === 4, 'one undo brings back everything the drag erased');
    // precise eraser: a short dab on the middle of the first line splits it in two
    await page.click('#np-emode');
    await ptr([['pointerdown', 'pen', 3, ex, r.y + r.h * 0.5 - 3], ['pointermove', 'pen', 3, ex + 2, r.y + r.h * 0.5], ['pointermove', 'pen', 3, ex, r.y + r.h * 0.5 + 3], ['pointerup', 'pen', 3, ex, r.y + r.h * 0.5 + 3]]);
    const cut = await M(([fx]) => { const l = window.__mas.annotations.forPage(0); const parts = l.filter((a) => Math.abs(a.pts[0].ny - 0.5) < 0.01 && !a.style.highlighter); return { n: l.length, parts: parts.length, gap: parts.every((a) => a.pts.every((p) => Math.abs(p.nx - fx) > 0.004)) }; }, [(ex - r.x) / r.w]);
    assert(cut.n === 5 && cut.parts === 2 && cut.gap, `stroke cut in two with a gap: ${JSON.stringify(cut)}`);
    await page.click('#np-undo');
    assert((await state()).ann === 4, 'undo restores the whole stroke');
    await page.click('#np-emode');
    assert(api.length === 0, 'no AI request');
    return 'highlighter ✓ · undo/redo ✓ · stroke eraser removed 3 strokes mid-drag, 1 undo restored them · precise eraser split 1 stroke into 2, undo restored it';
  });

  await step('Favourite pens: press and hold keeps the current pen, a tap brings it back', async () => {
    await page.click('#pen-float [data-k="note"]');
    await M(() => { const i = window.__mas.input; i.noteStyle = { ...i.noteStyle, color: '#2e7d32', width: 0.006, pen: 'fountain', highlighter: false, eraser: false }; });
    const fav = page.locator('#np-favs .np-fav').nth(2);
    const b = await fav.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(750); await page.mouse.up();
    await M(() => { const i = window.__mas.input; i.noteStyle = { ...i.noteStyle, color: '#111111', width: 0.0022, pen: 'ball' }; });
    await page.locator('#np-favs .np-fav').nth(2).click();
    const st = await M(() => window.__mas.input.noteStyle);
    assert(st.color === '#2e7d32' && st.width === 0.006 && st.pen === 'fountain', JSON.stringify(st));
    await page.locator('#np-favs .np-fav').nth(0).click();
    return 'saved green fountain pen in slot 3 and restored it with one tap';
  });

  // ------------------------------------------------------------ palm rejection (synthetic contacts)
  await step('Palm rejection: a resting hand during and right after a stylus stroke makes no ink, no scrolling, no zoom', async () => {
    await M(() => { window.__mas.annotations.clear(); window.__mas.viewer.goToPage(0); });
    await settle(300);
    const r = await pageRect(0);
    const s0 = await state();
    const pen = strokeEv(line(r.x + r.w * 0.2, r.y + r.h * 0.4, r.x + r.w * 0.6, r.y + r.h * 0.4, 30).map((p) => [p[0], p[1], 0.6]), 'pen', 3);
    // palm lands mid-stroke (large contact), slides; a second contact joins (would be a pinch); both lift after the pen
    pen.splice(8, 0, ['pointerdown', 'touch', 21, r.x + r.w * 0.7, r.y + r.h * 0.7, { size: 85 }], ['pointermove', 'touch', 21, r.x + r.w * 0.7, r.y + r.h * 0.6, { size: 85 }]);
    pen.splice(16, 0, ['pointerdown', 'touch', 22, r.x + r.w * 0.5, r.y + r.h * 0.75, { size: 30 }], ['pointermove', 'touch', 22, r.x + r.w * 0.4, r.y + r.h * 0.8, { size: 30 }]);
    pen.push(['pointermove', 'touch', 21, r.x + r.w * 0.7, r.y + r.h * 0.5, { size: 85 }], ['pointerup', 'touch', 21, r.x + r.w * 0.7, r.y + r.h * 0.5], ['pointerup', 'touch', 22, r.x + r.w * 0.4, r.y + r.h * 0.8]);
    // 150 ms after the pen lifts: a small contact (side of the little finger) drags across the page
    await ptr(pen);
    await page.waitForTimeout(150);
    await draw(line(r.x + r.w * 0.6, r.y + r.h * 0.7, r.x + r.w * 0.6, r.y + r.h * 0.45, 12), 'touch', 23, { size: 28 });
    const s1 = await state();
    assert(s1.ann === s0.ann + 1, `only the stylus stroke exists: ${s0.ann} → ${s1.ann}`);
    assert(Math.abs(s1.scroll - s0.scroll) < 2 && s1.scale === s0.scale, `no scroll (${s0.scroll}→${s1.scroll}), no zoom`);
    assert(s1.stats.palmIgnored >= 3, 'contacts were classified as palm: ' + JSON.stringify(s1.stats));
    return `1 stylus stroke kept; 3 hand contacts ignored; scroll ${s1.scroll - s0.scroll} px; zoom unchanged`;
  });

  await step('The hand lands BEFORE the pen: the finger stroke it started is dropped and the pen stroke is not interrupted', async () => {
    await settle(2800);                                        // finger drawing is back (Balanced: 2.5 s)
    assert(await M(() => window.__mas.input.fingerDraw), 'finger drawing returned by itself');
    const r = await pageRect(0);
    const s0 = await state();
    await ptr([
      ['pointerdown', 'touch', 31, r.x + r.w * 0.65, r.y + r.h * 0.75, { size: 34 }],          // looks like a finger: starts a stroke
      ['pointermove', 'touch', 31, r.x + r.w * 0.66, r.y + r.h * 0.74, { size: 34 }],
      ['pointerdown', 'pen', 3, r.x + r.w * 0.2, r.y + r.h * 0.45, { pressure: 0.5 }],          // then the pen arrives
      ...line(r.x + r.w * 0.2, r.y + r.h * 0.45, r.x + r.w * 0.5, r.y + r.h * 0.45, 20).map((p) => ['pointermove', 'pen', 3, p[0], p[1], { pressure: 0.5 }]),
      ['pointermove', 'touch', 31, r.x + r.w * 0.67, r.y + r.h * 0.7, { size: 34 }],
      ['pointerup', 'pen', 3, r.x + r.w * 0.5, r.y + r.h * 0.45],
      ['pointerup', 'touch', 31, r.x + r.w * 0.67, r.y + r.h * 0.7],
    ]);
    const s1 = await state();
    const last = await M(() => { const l = window.__mas.annotations.forPage(0); const a = l[l.length - 1]; return { n: a.pts.length, y: a.pts[0].ny }; });
    assert(s1.ann === s0.ann + 1 && last.n >= 18 && Math.abs(last.y - 0.45) < 0.01, `pen stroke complete (${last.n} points), palm stroke gone (${s0.ann} → ${s1.ann})`);
    assert(s1.stats.penPreempted >= 1, 'pre-empted');
    // a finished finger scribble followed 300 ms later by the pen is taken back as well
    await settle(2800);
    await draw(line(r.x + r.w * 0.6, r.y + r.h * 0.8, r.x + r.w * 0.66, r.y + r.h * 0.78, 6), 'touch', 32, { size: 30 });
    const mid = (await state()).ann;
    await page.waitForTimeout(300);
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.5, r.x + r.w * 0.5, r.y + r.h * 0.5, 20), 'pen', 3);
    const s2 = await state();
    assert(mid === s1.ann + 1 && s2.ann === s1.ann + 1, `finger scribble retracted when the pen followed: ${s1.ann} → ${mid} → ${s2.ann}`);
    assert(await M(() => !window.__mas.annotations.undoStack.some((o) => o.type === 'add' && o.items[0].token && o.items[0].pts.length < 9 && o.items[0].pts[0].ny > 0.75)), 'no undo step left for the retracted mark');
    return `pen stroke ${last.n} points uninterrupted; palm stroke discarded; later finger scribble retracted (${s2.stats.palmRetracted} retraction)`;
  });

  await step('Fingers still navigate: a resting hand that only wobbles does not scroll, a real swipe and a two-finger pinch do', async () => {
    const r = await pageRect(0);
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.55, r.x + r.w * 0.3, r.y + r.h * 0.55, 8), 'pen', 3);
    await page.waitForTimeout(900);                              // past the "ignore everything" grace, inside the navigate-only window
    const s0 = await state();
    await ptr([['pointerdown', 'touch', 41, r.x + r.w * 0.5, r.y + r.h * 0.7], ['pointermove', 'touch', 41, r.x + r.w * 0.5 + 4, r.y + r.h * 0.7 + 6], ['pointermove', 'touch', 41, r.x + r.w * 0.5 - 3, r.y + r.h * 0.7 + 3], ['pointerup', 'touch', 41, r.x + r.w * 0.5 - 3, r.y + r.h * 0.7 + 3]]);
    const s1 = await state();
    assert(s1.scroll === s0.scroll && s1.ann === s0.ann, 'wobble: no scroll, no ink');
    await ptr([['pointerdown', 'touch', 42, r.x + r.w * 0.5, r.y + r.h * 0.7], ...line(r.x + r.w * 0.5, r.y + r.h * 0.7, r.x + r.w * 0.5, r.y + r.h * 0.7 - 160, 10).map((p) => ['pointermove', 'touch', 42, p[0], p[1]]), ['pointerup', 'touch', 42, r.x + r.w * 0.5, r.y + r.h * 0.7 - 160]]);
    await settle(400);
    const s2 = await state();
    assert(s2.scroll > s1.scroll + 100 && s2.ann === s1.ann, `swipe scrolls (${s1.scroll} → ${s2.scroll}) without drawing`);
    const cx = r.x + r.w * 0.5, cy = 420;
    await ptr([['pointerdown', 'touch', 43, cx - 60, cy], ['pointerdown', 'touch', 44, cx + 60, cy], ...Array.from({ length: 10 }, (_, k) => [['pointermove', 'touch', 43, cx - 60 - (k + 1) * 9, cy], ['pointermove', 'touch', 44, cx + 60 + (k + 1) * 9, cy]]).flat(), ['pointerup', 'touch', 43, cx - 150, cy], ['pointerup', 'touch', 44, cx + 150, cy]]);
    await settle(400);
    const s3 = await state();
    assert(s3.scale > s2.scale * 1.5 && s3.ann === s2.ann, `pinch zooms (${s2.scale} → ${s3.scale})`);
    await M(() => { window.__mas.viewer.fit('width'); window.__mas.viewer.goToPage(0); });
    return `wobble ±6 px ignored; swipe scrolled ${s2.scroll - s1.scroll} px; pinch ×${(s3.scale / s2.scale).toFixed(2)}; no ink from fingers`;
  });

  await step('Settings keep working: “Stylus only” (fingers never draw), “Finger drawing” (finger draws at once), “Automatic” (finger draws again after a pause)', async () => {
    await settle(2800);
    const r = await pageRect(0);
    const set = (v) => M((v) => { document.querySelector(`#set-finger button[data-v="${v}"]`).click(); }, v);
    const fingerLine = (y, id) => draw(line(r.x + r.w * 0.2, r.y + r.h * y, r.x + r.w * 0.5, r.y + r.h * y, 14), 'touch', id);
    await set('stylus');
    let a = (await state()).ann; await fingerLine(0.3, 51); assert((await state()).ann === a, 'stylus only: finger does not draw');
    await set('finger');
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.33, r.x + r.w * 0.3, r.y + r.h * 0.33, 6), 'pen', 3);
    await page.waitForTimeout(800);
    a = (await state()).ann; await fingerLine(0.36, 52); assert((await state()).ann === a + 1, 'finger drawing: finger draws right after the pen');
    await set('auto');
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.39, r.x + r.w * 0.3, r.y + r.h * 0.39, 6), 'pen', 3);
    await page.waitForTimeout(900);
    a = (await state()).ann; await fingerLine(0.42, 53); assert((await state()).ann === a, 'automatic: finger navigates shortly after the pen');
    await settle(2800);
    a = (await state()).ann; await fingerLine(0.45, 54); assert((await state()).ann === a + 1, 'automatic: finger draws again by itself');
    assert((await state()).cards === 0 && api.length === 0, 'no AI involved');
    return 'stylus-only ✓ · finger ✓ · automatic: blocked 0.9 s after the pen, drawing again after 2.8 s';
  });

  await step('Stylus buttons (as the Pointer Events standard reports them): eraser end erases; side button erases when the option is on and writes when it is off; hover shows a ring', async () => {
    const r = await pageRect(0);
    await M(() => window.__mas.annotations.clear());
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.3, r.x + r.w * 0.6, r.y + r.h * 0.3, 20), 'pen', 3);
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.35, r.x + r.w * 0.6, r.y + r.h * 0.35, 20), 'pen', 3);
    const x = r.x + r.w * 0.4;
    await draw(line(x, r.y + r.h * 0.28, x, r.y + r.h * 0.32, 8), 'pen', 3, { buttons: 32 });           // eraser end
    assert((await state()).ann === 1, 'eraser end removed the first stroke');
    await draw(line(x, r.y + r.h * 0.33, x, r.y + r.h * 0.37, 8), 'pen', 3, { buttons: 2 });            // side button
    assert((await state()).ann === 0, 'side button erased');
    await M(() => { window.__mas.input.pen.barrelErase = false; });
    await draw(line(x, r.y + r.h * 0.4, x + 80, r.y + r.h * 0.4, 8), 'pen', 3, { buttons: 2 });
    assert((await state()).ann === 1, 'with the option off the side button writes normally');
    await M(() => { window.__mas.input.pen.barrelErase = true; });
    await ptr([['pointermove', 'pen', 3, x, r.y + r.h * 0.5, { hover: true }]]);
    const ring = await M(() => { const e = document.querySelector('.pen-hover'); return e && !e.hidden; });
    assert(ring, 'hover ring shown');
    const caps = await M(() => window.__mas.input.caps);
    assert(caps.hover && caps.eraserEnd && caps.barrelButton && caps.pressure, JSON.stringify(caps));
    return 'eraser end ✓ · side button erase on/off ✓ · hover ring ✓ (synthetic events — whether a real S Pen / Pencil reports these is a device check)';
  });

  // ------------------------------------------------------------ AI gestures and confirmation
  let line0;
  await step('AI Pen: a clear circle is sent at once; nothing is smoothed before recognition', async () => {
    await M(() => window.__mas.annotations.clear());
    await page.click('#pen-float [data-k="pen"]');
    const n0 = mockAll();
    line0 = await bodyLine(0, 1);
    await draw(ellipse((line0.x0 + line0.x1) / 2, (line0.y0 + line0.y1) / 2, (line0.x1 - line0.x0) / 2 + 8, line0.h * 0.5 + 5, 1.05, 60));
    await waitAnswer(1);
    const s = await state();
    assert(!s.confirm && mockAll() === n0 + 1, 'sent directly, one request');
    const sel = await M(() => { const s = window.__mas.state.selections[0]; return { text: s.text, gesture: s.gesture, raw: s.strokes[0].pts.length, w: s.strokes[0].pts[0].w }; });
    assert(sel.gesture === 'circle' && sel.text.replace(/\s/g, '').includes(line0.text.replace(/\s/g, '').slice(0, 25)), sel.text.slice(0, 50));
    assert(sel.raw >= 58 && sel.w === undefined, `raw stroke kept for recognition (${sel.raw} points, unshaped)`);
    return `circle → “${sel.text.slice(0, 30)}…” · 1 request · ${sel.raw} raw points`;
  });

  await step('An unfinished circle (70 % of a loop) and a circle made of three separate strokes still select the intended lines', async () => {
    const l = await bodyLine(1, 1);
    const want = await M(async ([i]) => (await window.__mas.viewer.getTextModel(1)).lines[i].text.replace(/\s/g, '').slice(0, 20), [l.index]);
    const full = ellipse((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, (l.x1 - l.x0) / 2 + 8, l.h * 0.5 + 5, 0.72, 50, Math.PI * 0.6);
    await draw(full);
    await page.waitForFunction(() => window.__mas.state.preview || window.__mas.state.selections.length >= 2, null, { timeout: 8000 });
    let s = await state();
    const t1 = await M(() => (window.__mas.state.preview ? window.__mas.state.preview.selection.text : window.__mas.state.selections[1].text).replace(/\s/g, ''));
    assert(t1.includes(want), 'unfinished loop selects the line: ' + t1.slice(0, 40));
    const asked1 = s.confirm;
    if (s.confirm) await page.click('#sel-confirm [data-k="cancel"]'); else await M(() => document.getElementById('btn-undo').click());
    await settle(300);
    const l2 = await bodyLine(1, 3);
    const want2 = await M(async ([i]) => (await window.__mas.viewer.getTextModel(1)).lines[i].text.replace(/\s/g, '').slice(0, 20), [l2.index]);
    const loop = ellipse((l2.x0 + l2.x1) / 2, (l2.y0 + l2.y1) / 2, (l2.x1 - l2.x0) / 2 + 8, l2.h * 0.5 + 5, 1, 60, 0);
    const before = (await state()).sels;
    await ptr([...strokeEv(loop.slice(0, 21)), ...strokeEv(loop.slice(22, 41).reverse(), 'pen', 4), ...strokeEv(loop.slice(42, 61), 'pen', 5)]);
    await page.waitForFunction((b) => window.__mas.state.preview || window.__mas.state.selections.length > b, before, { timeout: 8000 });
    s = await state();
    const g = await M(() => { const x = window.__mas.state.preview ? window.__mas.state.preview.selection : window.__mas.state.selections[window.__mas.state.selections.length - 1]; return { g: x.gesture, t: x.text.replace(/\s/g, '') }; });
    assert(g.g === 'circle' && g.t.includes(want2), `three strokes read as one circle round the line: ${g.g} ${g.t.slice(0, 30)}`);
    if (s.confirm) await page.click('#sel-confirm [data-k="cancel"]'); else await M(() => document.getElementById('btn-undo').click());
    return `70 % loop → intended line (${asked1 ? 'asked first' : 'sent directly'}); 3-stroke circle → intended line`;
  });

  await step('Uncertain mark (a line drawn through the middle of the text): highlighted preview, NO request until confirmed; “wider” / “as drawn” change it; confirm sends exactly one', async () => {
    await settle(700);
    const n0 = mockAll(), c0 = await answers(), a0 = api.length;
    const l = await bodyLine(1, 0);
    assert(l.next, 'has a next line');
    const y = (l.y0 + l.y1) / 2;                                   // straight through the middle of the text: underline or not?
    await draw(line(l.x0 + 20, y, l.x0 + (l.x1 - l.x0) * 0.5, y, 24));
    await page.waitForSelector('#sel-confirm:not([hidden])', { timeout: 6000 });
    await settle(1200);
    assert(api.length === a0 && mockAll() === n0, 'nothing sent while the preview is shown');
    const p0 = await M(() => ({ text: window.__mas.state.preview.selection.text, conf: window.__mas.state.preview.made.confidence, doubts: window.__mas.state.preview.made.doubts, btns: [...document.querySelectorAll('#sel-confirm button')].map((b) => b.dataset.k), q: document.querySelector('#sel-confirm .sel-q').textContent, hl: window.__mas.input.selectionsProvider().filter((s) => s.preview).length }));
    assert(p0.conf < 0.6 && p0.btns.includes('ok') && p0.btns.includes('cancel') && p0.hl === 1, JSON.stringify(p0).slice(0, 200));
    await page.screenshot({ path: path.join(SHOTS, `v17-${TAG}-confirm.png`) });
    let wider = '';
    if (p0.btns.includes('wide')) {
      await page.click('#sel-confirm [data-k="wide"]');
      wider = await M(() => window.__mas.state.preview.selection.text);
      assert(wider.length > p0.text.length, 'wider selects more');
      await page.click('#sel-confirm [data-k="base"]');
      assert((await M(() => window.__mas.state.preview.selection.text)) === p0.text, '“as drawn” returns to the original');
    }
    assert(api.length === a0, 'still nothing sent');
    await page.click('#sel-confirm [data-k="ok"]');
    await waitAnswer(c0 + 1);
    assert(mockAll() === n0 + 1 && api.length === a0 + 1, `exactly one request after confirming (${mockAll() - n0})`);
    assert(!(await state()).confirm, 'prompt gone');
    return `“${p0.q}” · reasons: ${p0.doubts.join(', ')} · confidence ${p0.conf} · buttons ${p0.btns.join('/')}${wider ? ` · wider: ${p0.text.length} → ${wider.length} chars` : ''} · 1 request only after ✓`;
  });

  await step('Cancelling a preview, drawing a new mark over it, changing mode or pressing Undo never sends anything', async () => {
    const n0 = mockAll(), a0 = api.length;
    const l = await bodyLine(2, 0);
    const y = (l.y0 + l.y1) / 2;
    const amb = () => draw(line(l.x0 + 20, y, l.x0 + (l.x1 - l.x0) * 0.5, y, 24));
    await amb(); await page.waitForSelector('#sel-confirm:not([hidden])');
    await page.click('#sel-confirm [data-k="cancel"]');
    await amb(); await page.waitForSelector('#sel-confirm:not([hidden])');
    await page.click('#btn-undo');
    assert(!(await state()).preview, 'undo dismissed it');
    await amb(); await page.waitForSelector('#sel-confirm:not([hidden])');
    await page.click('#btn-scroll');
    assert(!(await state()).preview, 'mode change dismissed it');
    await page.click('#btn-pen');
    await settle(900);
    assert(mockAll() === n0 && api.length === a0, 'no request from any of them');
    return '3 previews dismissed three ways; 0 requests';
  });

  await step('A finger mark while a stylus is in use is never sent without asking (possible palm); the same mark by pen is sent directly', async () => {
    const l = await bodyLine(2, 2);
    const circle = () => ellipse((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, (l.x1 - l.x0) / 2 + 8, l.h * 0.5 + 5, 1.05, 60);
    await draw(line(l.x0, l.y0 - 80, l.x0 + 5, l.y0 - 80, 2), 'pen', 3);      // the stylus was just used (a dot: ignored as a mark)
    await settle(3000);                                                      // finger drawing is allowed again
    const n0 = mockAll();
    await draw(circle(), 'touch', 61, { size: 32 });
    await page.waitForSelector('#sel-confirm:not([hidden])', { timeout: 6000 });
    await settle(1000);
    assert(mockAll() === n0, 'finger mark waits for confirmation');
    const conf = await M(() => window.__mas.state.preview.made.confidence);
    await page.click('#sel-confirm [data-k="cancel"]');
    const c0 = await answers();
    await draw(circle(), 'pen', 3);
    await waitAnswer(c0 + 1);
    assert(mockAll() === n0 + 1, 'pen mark sent directly');
    return `finger circle (recogniser confidence ${conf}) → asked first, 0 requests; pen circle → 1 request`;
  });

  // ------------------------------------------------------------ Compare mode with the new engine
  await step('Compare: a palm cannot become passage B; A stays through zoom and page change; B (uncertain) is confirmed; exactly one request', async () => {
    await rateWindow();                                        // the app's own rate limit (12 requests / minute) applies to tests too
    await page.click('#pen-float [data-k="compare"]');
    const c0 = api.filter((x) => x === 'compare').length;
    const la = await bodyLine(0, 2);
    await draw(ellipse((la.x0 + la.x1) / 2, (la.y0 + la.y1) / 2, (la.x1 - la.x0) / 2 + 8, la.h * 0.5 + 5, 1.05, 60), 'pen', 3);
    await page.waitForFunction(() => window.__mas.compare.status === 'b', null, { timeout: 8000 });
    const A = await M(() => window.__mas.compare.cur.a.text);
    // the hand comes down right after the pen and smears: must not be taken as B
    const r = await pageRect(0);
    await page.waitForTimeout(200);
    await draw(line(r.x + r.w * 0.6, la.y1 + 60, r.x + r.w * 0.75, la.y1 + 110, 12), 'touch', 71, { size: 70 });
    await draw(line(r.x + r.w * 0.5, la.y1 + 90, r.x + r.w * 0.55, la.y1 + 95, 6), 'touch', 72, { size: 26 });
    await settle(1500);
    let s = await state();
    assert(s.cmp === 'b' && !s.confirm && api.filter((x) => x === 'compare').length === c0, 'palm did not complete the comparison: ' + s.cmp);
    await M(() => { const v = window.__mas.viewer; v.zoomBy(1.5); v.zoomBy(1 / 1.5); v.goToPage(2); });
    assert((await M(() => window.__mas.compare.cur.a.text)) === A, 'A unchanged');
    // B: an ambiguous underline → asks → confirm
    const lb = await bodyLine(2, 1);
    const y = (lb.y0 + lb.y1) / 2;
    await draw(line(lb.x0 + 20, y, lb.x0 + (lb.x1 - lb.x0) * 0.5, y, 24), 'pen', 3);
    await page.waitForSelector('#sel-confirm:not([hidden])', { timeout: 6000 });
    const q = await page.textContent('#sel-confirm .sel-q');
    assert(/ប្រៀបធៀប/.test(q), 'compare wording: ' + q);
    await settle(800);
    assert(api.filter((x) => x === 'compare').length === c0, 'nothing sent before B is confirmed');
    await page.click('#sel-confirm [data-k="ok"]');
    await page.waitForFunction(() => window.__mas.compare.status === 'done', null, { timeout: 20000 });
    assert(api.filter((x) => x === 'compare').length === c0 + 1, 'exactly one comparison request');
    const marks = await M(() => window.__mas.compare.marks().map((m) => m.tone + m.page).join(','));
    assert(marks === 'a0,b2', marks);
    // blue and red are different on screen at both places
    const tones = await M(() => { const out = {}; for (const m of window.__mas.compare.marks()) { const pg = window.__mas.viewer.pages[m.page]; const c = pg.ink; const r = m.rectsN[0]; if (!c.width) { out[m.tone] = null; continue; } const d = c.getContext('2d').getImageData(Math.round((r.x0 + r.x1) / 2 * c.width), Math.round((r.y0 + r.y1) / 2 * c.height), 1, 1).data; out[m.tone] = [d[0], d[1], d[2]]; } return out; });
    await page.screenshot({ path: path.join(SHOTS, `v17-${TAG}-compare.png`) });
    return `palm (70 px) and a small touch ignored as B; A kept through zoom + page change; B confirmed; 1 request; marks ${marks}; pixel under B ${JSON.stringify(tones.b)}`;
  });

  // ------------------------------------------------------------ floating toolbar
  await step('Floating toolbar: switches modes, steps back while drawing, can be dragged, folded, moved to the left hand, switched off — and remembers it', async () => {
    await page.click('#cmp-bar [data-c="cancel"]');
    const act = () => M(() => document.getElementById('pen-float').dataset.active);
    await page.click('#pen-float [data-k="scroll"]'); assert((await state()).mode === 'scroll' && await act() === 'scroll', 'scroll');
    await page.click('#pen-float [data-k="hl"]'); assert((await state()).mode === 'note' && await M(() => window.__mas.input.noteStyle.highlighter), 'highlighter');
    await page.click('#pen-float [data-k="eraser"]'); assert(await M(() => window.__mas.input.noteStyle.eraser), 'eraser');
    await page.click('#pen-float [data-k="note"]'); assert(await M(() => !window.__mas.input.noteStyle.eraser && !window.__mas.input.noteStyle.highlighter), 'note pen');
    const r = await pageRect(await M(() => window.__mas.viewer.currentPage));
    await draw(line(r.x + r.w * 0.3, 400, r.x + r.w * 0.5, 400, 10), 'pen', 3);
    const n = (await state()).ann;
    await page.click('#pen-float [data-k="undo"]'); assert((await state()).ann === n - 1, 'undo button undoes handwriting');
    // ghost while a stroke is in progress
    await ptr([['pointerdown', 'pen', 3, r.x + r.w * 0.3, 420], ['pointermove', 'pen', 3, r.x + r.w * 0.35, 420]]);
    const ghost = await M(() => document.getElementById('pen-float').classList.contains('ghost'));
    await ptr([['pointerup', 'pen', 3, r.x + r.w * 0.35, 420]]);
    assert(ghost && !(await M(() => document.getElementById('pen-float').classList.contains('ghost'))), 'steps back only while drawing');
    // drag it to the left side
    const g = await page.locator('#pen-float .pf-grip').boundingBox();
    const v = await M(() => { const q = document.getElementById('viewer').getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
    await page.mouse.move(v.x + v.w * 0.5, v.y + v.h * 0.5, { steps: 6 }); await page.mouse.move(v.x + 30, v.y + v.h * 0.5, { steps: 6 }); await page.mouse.up();
    const p1 = await M(() => document.getElementById('pen-float').getBoundingClientRect().left - document.getElementById('viewer').getBoundingClientRect().left);
    assert(p1 < 40, 'now at the left edge: ' + p1);
    await page.waitForTimeout(200);
    await page.click('#pen-float .pf-fold');
    const folded = await M(() => { const q = document.getElementById('pen-float').getBoundingClientRect(); return Math.round(Math.max(q.width, q.height)); });
    assert(folded <= 60, 'folded to a small button: ' + folded);
    await page.reload(); await page.waitForSelector('#lock:not([hidden]), #app:not([hidden])');
    await page.waitForTimeout(1500);                // the sign-in screen shows for a moment while the saved session is checked
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) await login();
    await page.waitForSelector('.lib-item'); await page.click('.lib-item .lib-open');
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length, null, { timeout: 30000 });
    await settle(500);
    const after = await M(() => { const q = document.getElementById('pen-float').getBoundingClientRect(), vv = document.getElementById('viewer').getBoundingClientRect(); return { left: q.left - vv.left, size: Math.max(q.width, q.height), folded: document.getElementById('pen-float').classList.contains('folded') }; });
    assert(after.folded && after.left < 40, 'position and folded state remembered: ' + JSON.stringify(after));
    await page.click('#pen-float .pf-grip');
    assert(!(await M(() => document.getElementById('pen-float').classList.contains('folded'))), 'tap opens it again');
    return `7 actions ✓ · ghost while drawing ✓ · dragged to the left edge (${Math.round(p1)} px) · folded to ${folded} px · remembered after reload`;
  });

  // ------------------------------------------------------------ pen settings + practice area
  await step('Pen settings: three presets (Balanced is the default), sliders, hand, toolbar switch — saved on the device', async () => {
    await page.click('#btn-settings'); await page.click('#btn-pen-settings');
    await page.waitForSelector('#pen-settings:not([hidden]) .pen-presets');
    const get = () => M(() => ({ ...window.__mas.input.pen, preset: JSON.parse(localStorage.getItem('mas.pen1') || '{}').preset || 'balanced' }));
    const d = await get();
    assert(d.preset === 'balanced' && d.delay === 650 && d.palm === 'normal', 'Balanced by default: ' + JSON.stringify(d));
    const titles = await page.locator('.pen-presets button b').allTextContents();
    assert(titles.join('|') === 'លឿន|មានតុល្យភាព|ច្បាស់លាស់', titles.join('|'));
    await page.click('.pen-presets button[data-v="fast"]'); const f = await get();
    await page.click('.pen-presets button[data-v="precision"]'); const p = await get();
    assert(f.delay < d.delay && f.smoothing === 0 && f.palm === 'low', 'Fast: ' + JSON.stringify(f));
    assert(p.delay > d.delay && p.smoothing > d.smoothing && p.palm === 'high', 'Precision: ' + JSON.stringify(p));
    await page.click('.pen-presets button[data-v="balanced"]');
    await M(() => { const s = document.getElementById('penSmoothing'); s.value = 30; s.dispatchEvent(new Event('input', { bubbles: true })); const dl = document.getElementById('penDelay'); dl.value = 900; dl.dispatchEvent(new Event('input', { bubbles: true })); const w = document.getElementById('penWidth'); w.value = 50; w.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('[data-seg="hand"] button[data-v="left"]');
    await page.click('[data-seg="palm"] button[data-v="high"]');
    const c = await get();
    assert(c.smoothing === 0.3 && c.delay === 900 && c.palm === 'high' && c.preset === 'custom', JSON.stringify(c));
    assert(await M(() => window.__mas.input.noteStyle.width === 0.005), 'thickness applied');
    await page.click('#sw-float');
    assert(await page.isHidden('#pen-float'), 'toolbar can be switched off');
    await page.click('#sw-float');
    await page.click('#pen-settings-close');
    await page.reload(); await page.waitForSelector('#lock:not([hidden]), #app:not([hidden])');
    await page.waitForTimeout(1500);                // the sign-in screen shows for a moment while the saved session is checked
    await page.waitForFunction(() => { const l = document.getElementById('lock'), b = document.getElementById('lock-submit'); return l.hidden || !b.disabled; }, null, { timeout: 30000 }).catch(() => {}); /* v2.0: wait for the app's sign-in decision (see TESTING-REPORT) */ if (await page.isVisible('#lock')) await login();
    const again = await M(() => ({ ...window.__mas.input.pen, w: window.__mas.input.noteStyle.width, st: JSON.parse(localStorage.getItem('mas.pen1')) }));
    assert(again.smoothing === 0.3 && again.delay === 900 && again.palm === 'high' && again.w === 0.005 && again.st.hand === 'left', 'restored after restart: ' + JSON.stringify(again).slice(0, 160));
    return `Fast ${f.delay} ms / 0 % smoothing / palm low · Balanced ${d.delay} ms / ${d.smoothing * 100} % / normal · Precision ${p.delay} ms / ${p.smoothing * 100} % / high · custom values survive a restart`;
  });

  await step('Practice area: handwriting and AI-style marks work without a document, without any network request', async () => {
    const before = api.length;
    const net = []; const onReq = (r) => { if (/\/api\//.test(r.url()) && !/session|ping/.test(r.url())) net.push(r.url()); }; page.on('request', onReq);
    assert(await M(() => !window.__mas.state.doc), 'no document open');
    await page.click('#btn-settings'); await page.click('#btn-pen-settings');
    await page.waitForSelector('#practice-canvas');
    await M(() => document.getElementById('practice-page').scrollIntoView({ block: 'center' }));
    await settle(300);
    const b = await page.locator('#practice-canvas').boundingBox();
    const pe = (evs) => M((evs) => { const el = document.getElementById('practice-canvas'); for (const [t, pt, id, x, y, p] of evs) el.dispatchEvent(new PointerEvent(t, { pointerType: pt, pointerId: id, isPrimary: true, clientX: x, clientY: y, buttons: t === 'pointerup' ? 0 : 1, pressure: p === undefined ? 0.5 : p, width: pt === 'touch' ? 30 : 1, height: pt === 'touch' ? 30 : 1, bubbles: true, cancelable: true })); }, evs);
    const st = (pts, pt = 'pen') => [['pointerdown', pt, 9, pts[0][0], pts[0][1], pts[0][2]], ...pts.slice(1).map((q) => ['pointermove', pt, 9, q[0], q[1], q[2]]), ['pointerup', pt, 9, pts[pts.length - 1][0], pts[pts.length - 1][1]]];
    await pe(st(Array.from({ length: 40 }, (_, i) => [b.x + 40 + i * 5, b.y + b.height - 22 + 6 * Math.sin(i / 3), 0.2 + 0.7 * i / 40])));
    const inked = await M(() => { const c = document.getElementById('practice-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n; });
    assert(inked > 200, 'handwriting drawn: ' + inked);
    const out1 = await page.textContent('#practice-out');
    await page.click('[data-seg="ptab"] button[data-v="ai"]');
    await M(() => document.getElementById('practice-page').scrollIntoView({ block: 'center' }));
    await settle(300);
    const tr = await M(() => { const p = document.querySelector('#practice-text p').getBoundingClientRect(); return { x: p.left, y: p.top, w: p.width, h: p.height }; });
    await pe(st(ellipse(tr.x + tr.w / 2, tr.y + tr.h / 2, tr.w / 2 + 6, tr.h / 2 + 2, 1.04, 60)));
    await page.waitForFunction(() => /«/.test(document.getElementById('practice-out').textContent), null, { timeout: 6000 });
    const out2 = await page.textContent('#practice-out');
    assert(/រង្វង់/.test(out2) && /ក្រសួង/.test(out2), out2);
    const caps = await page.locator('#pen-caps li.yes').allTextContents();
    assert(caps.some((c) => /សម្ពាធ/.test(c)), 'pressure reported after practising with a pressure pen: ' + caps.join(' | '));
    await page.screenshot({ path: path.join(SHOTS, `v17-${TAG}-practice.png`) });
    await page.click('#pen-settings-close');
    page.off('request', onReq);
    assert(net.length === 0 && api.length === before, 'no API request: ' + net.join(','));
    return `write: ${inked} ink pixels (“${out1.trim()}”) · AI tab: “${out2.trim().slice(0, 70)}…” · device list shows ${caps.length} items · 0 requests`;
  });

  // ------------------------------------------------------------ persistence and compatibility
  await step('Saving: new pen strokes (with width data) come back exactly after closing and reopening; a v1.3–v1.6 style stroke still loads and draws', async () => {
    await page.click('.lib-item .lib-open');
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && document.querySelector('.page canvas.pdf'), null, { timeout: 30000 });
    await M(() => { window.__mas.annotations.clear(); window.__mas.viewer.goToPage(0); });
    await settle(400);
    await page.click('#btn-note');
    const r = await pageRect(0);
    await draw(Array.from({ length: 40 }, (_, i) => [r.x + r.w * 0.2 + i * 4, r.y + r.h * 0.2 + 8 * Math.sin(i / 4), 0.2 + 0.7 * i / 40]));
    // an annotation exactly as v1.6 stored it: no pen type, no per-point width
    await M(() => { const a = window.__mas.annotations; a.add(0, Array.from({ length: 20 }, (_, i) => ({ nx: 0.2 + i * 0.02, ny: 0.3 })), { color: '#c62828', width: 0.0035, highlighter: false, eraser: false }); });
    const before = await M(() => JSON.stringify(window.__mas.annotations.serialize()));
    await saved();
    await page.click('#btn-new'); await page.waitForSelector('.lib-item'); await page.click('.lib-item .lib-open');
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && window.__mas.annotations.count === 2, null, { timeout: 30000 });
    const after = await M(() => JSON.stringify(window.__mas.annotations.serialize()));
    assert(before === after, 'identical after reopening');
    await M(() => window.__mas.viewer.goToPage(0)); await settle(500);
    const drawn = await M(() => { const pg = window.__mas.viewer.pages[0]; const c = pg.ink; const px = (nx, ny) => { const d = c.getContext('2d').getImageData(Math.round(nx * c.width) - 3, Math.round(ny * c.height) - 3, 7, 7).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n; }; const a = window.__mas.annotations.forPage(0); return [px(a[0].pts[20].nx, a[0].pts[20].ny), px(0.4, 0.3)]; });
    assert(drawn[0] > 0 && drawn[1] > 0, 'both rendered: ' + drawn.join(','));
    const fields = await M(async () => Object.keys(await window.__mas.library.vault.loadState(window.__mas.state.doc.libId)));
    for (const k of ['v', 'annotations', 'selections', 'comparisons', 'tocEdits', 'bookmarks', 'history', 'pos']) assert(fields.includes(k), 'state field kept: ' + k);
    return `2 strokes byte-identical after reopen (${before.length} chars); old-format stroke rendered; saved state has the same fields as v1.6`;
  });

  // v2.2: root cause of an intermittent failure of the step above under heavy load — saved handwriting was drawn only
  // once the page IMAGE was ready (about 1 s on a busy device). It is now drawn as soon as the page is near the screen.
  // Made deterministic here by holding the page image back for 3 seconds.
  await step('Reopening on a slow device: saved handwriting is shown before the page image is ready', async () => {
    await page.click('#btn-new'); await page.waitForSelector('.lib-item');
    await M(() => { const v = window.__mas.viewer; if (!v.__slow) { const orig = v._renderPage.bind(v); v._renderPage = async (...a) => { await new Promise((r) => setTimeout(r, 3000)); return orig(...a); }; v.__slow = orig; } });
    await page.click('.lib-item .lib-open');
    await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pages.length && window.__mas.annotations.count === 2, null, { timeout: 30000 });
    const t0 = Date.now();
    await page.waitForFunction(() => { const pg = window.__mas.viewer.pages[0]; const c = pg.ink; if (!c.width) return false; const d = c.getContext('2d').getImageData(Math.round(0.4 * c.width) - 3, Math.round(0.3 * c.height) - 3, 7, 7).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) return true; return false; }, null, { timeout: 2500, polling: 50 });
    const ms = Date.now() - t0;
    const st = await M(() => { const pg = window.__mas.viewer.pages[0]; return { image: !!pg.canvas }; });
    assert(!st.image, 'the page image was not held back — the check proved nothing');
    await M(() => { const v = window.__mas.viewer; v._renderPage = v.__slow; v.__slow = null; });
    await page.waitForFunction(() => !!window.__mas.viewer.pages[0].canvas, null, { timeout: 15000 });
    return `handwriting visible ${ms} ms after reopening, page image still pending`;
  });

  await step('Many annotations: 1,500 strokes on a page — writing a new one costs the same, and it is saved', async () => {
    const t = await M(async () => {
      const m = window.__mas; const list = [];
      for (let i = 0; i < 1500; i++) { const x0 = 0.08 + (i % 20) * 0.042, y0 = 0.4 + Math.floor(i / 20) * 0.007; const pts = []; for (let k = 0; k < 30; k++) pts.push({ nx: x0 + k * 0.001 + 0.003 * Math.cos(k / 3), ny: y0 + 0.003 * Math.sin(k / 2.3) }); list.push({ page: 0, style: { color: '#14284b', width: 0.0025, highlighter: false }, pts }); }
      m.viewer.goToPage(0);
      await new Promise((r) => setTimeout(r, 400));
      m.annotations.load(list);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const pg = m.viewer.pages[0]; const el = document.getElementById('viewer'); const r = pg.el.getBoundingClientRect();
      const ev = (t, x, y) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 4, isPrimary: true, clientX: x, clientY: y, buttons: t === 'pointerup' ? 0 : 1, pressure: 0.5, bubbles: true, cancelable: true }));
      const t0 = performance.now();
      ev('pointerdown', r.left + r.width * 0.2, r.top + r.height * 0.15);
      for (let i = 1; i <= 60; i++) ev('pointermove', r.left + r.width * 0.2 + i * 4, r.top + r.height * 0.15 + 8 * Math.sin(i / 4));
      ev('pointerup', r.left + r.width * 0.2 + 240, r.top + r.height * 0.15);
      pg.ink.getContext('2d').getImageData(0, 0, 1, 1);
      return { ms: performance.now() - t0, n: m.annotations.count, cache: !!pg.annCache };
    });
    assert(t.n === 1501 && t.cache, JSON.stringify(t));
    assert(t.ms < 250, `one more stroke on top of 1,500 took ${t.ms.toFixed(0)} ms`);
    await saved();
    return `stroke 1,501 drawn and committed in ${t.ms.toFixed(0)} ms (cached layer in use); saved`;
  });

  await step('Writing while an AI answer is streaming: every stroke is kept, the answer still arrives', async () => {
    await rateWindow();
    await M(() => { window.__mas.annotations.clear(); window.__mas.viewer.goToPage(1); });
    await settle(500);
    await page.click('#btn-pen');
    const l = await bodyLine(1, 4);
    const c0 = await answers();
    await draw(ellipse((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, (l.x1 - l.x0) / 2 + 8, l.h * 0.5 + 5, 1.05, 60));
    const r = await pageRect(1);
    // v1.9: the switch to Note Pen happens inside the page, the moment the answer is in progress — a separate
    // automation click could take longer than the short mock answer on a loaded machine, and then the
    // scenario ("write while it streams") would not be exercised at all. The checks below are unchanged.
    const res = await M(async ([x, y, w]) => {
      const m = window.__mas, el = document.getElementById('viewer');
      const t0w = performance.now();
      while (![...m.panel.cards.values()].some((c) => c.status === 'loading' || c.status === 'streaming') && performance.now() - t0w < 8000) await new Promise((q) => requestAnimationFrame(q));
      document.getElementById('btn-note').click();
      const ev = (t, px, py) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 4, isPrimary: true, clientX: px, clientY: py, buttons: t === 'pointerup' ? 0 : 1, pressure: 0.5, bubbles: true, cancelable: true }));
      let streaming = 0; const times = [];
      for (let s = 0; s < 6; s++) {
        if ([...m.panel.cards.values()].some((c) => c.status === 'streaming' || c.status === 'loading')) streaming++;
        ev('pointerdown', x, y + s * 14);
        for (let i = 1; i <= 30; i++) { const t0 = performance.now(); ev('pointermove', x + i * w / 40, y + s * 14 + 5 * Math.sin(i / 3)); times.push(performance.now() - t0); }
        ev('pointerup', x + 30 * w / 40, y + s * 14);
        await new Promise((q) => requestAnimationFrame(q));
      }
      return { n: m.annotations.count, streaming, max: Math.max(...times) };
    }, [r.x + r.w * 0.2, r.y + r.h * 0.1, r.w * 0.5]);
    await waitAnswer(c0 + 1);
    assert(res.n === 6, 'six strokes kept: ' + res.n);
    assert(res.streaming >= 1, 'strokes were drawn while the answer was in progress');
    return `6 strokes during the answer (${res.streaming} started while it was loading / streaming), slowest input event ${res.max.toFixed(1)} ms; answer completed`;
  });

  await step('Scanned document and a 219-page document: handwriting and marking work the same', async () => {
    await openNew(path.join(FIX, 'khmer-scanned.pdf'));
    await page.click('#btn-note');
    let r = await pageRect(0);
    await draw(line(r.x + r.w * 0.2, r.y + r.h * 0.2, r.x + r.w * 0.6, r.y + r.h * 0.2, 30).map((p) => [p[0], p[1], 0.6]));
    assert((await state()).ann === 1, 'stroke on the scan');
    await page.click('#btn-pen');
    const c0 = await answers(), a0 = api.length;
    await draw(ellipse(r.x + r.w * 0.5, r.y + r.h * 0.4, r.w * 0.3, r.h * 0.04, 1.05, 60));
    await waitAnswer(c0 + 1);
    assert(api.length === a0 + 1 && !(await state()).confirm, 'a mark on a scanned page is sent as an image region, without a prompt');
    await openNew(path.join(FIX, 'outline', 'law-long.pdf'));
    await M(() => window.__mas.viewer.goToPage(149)); await settle(900);
    await page.click('#btn-note');
    r = await pageRect(149);
    const ms = await M(([x, y, w]) => { const el = document.getElementById('viewer'); const ev = (t, px, py) => el.dispatchEvent(new PointerEvent(t, { pointerType: 'pen', pointerId: 4, isPrimary: true, clientX: px, clientY: py, buttons: t === 'pointerup' ? 0 : 1, pressure: 0.5, bubbles: true, cancelable: true })); const t0 = performance.now(); ev('pointerdown', x, y); for (let i = 1; i <= 80; i++) ev('pointermove', x + i * w / 100, y + 6 * Math.sin(i / 3)); ev('pointerup', x + 0.8 * w, y); return performance.now() - t0; }, [r.x + r.w * 0.1, Math.max(r.y + 80, 300), r.w]);
    const st = await M(() => ({ n: window.__mas.annotations.forPage(149).length, canv: [...document.querySelectorAll('canvas')].filter((c) => c.width > 0).length, mp: +([...document.querySelectorAll('canvas')].reduce((s, c) => s + c.width * c.height, 0) / 1e6).toFixed(1) }));
    assert(st.n === 1, 'stroke on page 150');
    assert(st.mp < 60, 'canvas memory stays bounded on a long document: ' + st.mp + ' MP');
    return `scan: 1 stroke + 1 region request; 219-page law, page 150: 81-point stroke handled in ${ms.toFixed(0)} ms, ${st.canv} live canvases (${st.mp} megapixels in total)`;
  });

  await step('No JavaScript errors; AI requests made only by confirmed or clear marks', async () => {
    assert(errors.length === 0, errors.slice(0, 3).join(' | '));
    return `requests this run — ask: ${api.filter((x) => x === 'ask').length}, compare: ${api.filter((x) => x === 'compare').length}`;
  });

  fs.writeFileSync(path.join(__dirname, `e2e-pen-${TAG}.json`), JSON.stringify({ device: DEVICE, engine: ENGINE, results }, null, 1));
  console.log(`\n${results.length - fails}/${results.length} passed`);
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
