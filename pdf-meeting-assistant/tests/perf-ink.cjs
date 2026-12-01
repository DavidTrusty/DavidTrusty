// TEST-ONLY: drawing-engine measurements, used to compare versions (v1.6 baseline vs current).
// EMULATED: Chromium with a Galaxy Tab S4 profile, synthetic pointer events, optional CPU
// throttling to stand in for an older tablet. These numbers are software processing times inside
// the browser. They are NOT pen-to-ink latency of a physical stylus (that includes the digitiser,
// the OS and the display, which cannot be measured here).
//   node tests/perf-ink.cjs [--out file.json] [--cpu 4] [--base http://127.0.0.1:8099/]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const BASE = arg('--base', 'http://127.0.0.1:8099/');
const CPU = +arg('--cpu', '1');
const OUT = arg('--out', '');
const FIX = path.join(__dirname, 'fixtures');

(async () => {
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); /* v1.7: these older suites accept the new "is this the text?" prompt automatically */ document.addEventListener('DOMContentLoaded', () => { new MutationObserver(() => { const b = document.querySelector('#sel-confirm:not([hidden]) button[data-k="ok"]'); if (b && !window.__noAutoConfirm) { window.__autoConfirmed = (window.__autoConfirmed || 0) + 1; b.click(); } }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); }); localStorage.setItem('mas.ack.v1', 'true'); } catch (_) {} });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE);
  await page.fill('#lock-password', 'meeting-pass-2026'); await page.click('#lock-submit');
  await page.waitForSelector('#lock', { state: 'hidden' });
  await page.setInputFiles('#file-input', path.join(FIX, 'outline', 'guideline.pdf'));
  await page.waitForFunction(() => window.__mas.state.doc && window.__mas.indexer.complete && document.querySelector('.page canvas.pdf'), null, { timeout: 60000 });
  const cdp = await ctx.newCDPSession(page);
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const version = await page.evaluate(async () => (await (await fetch('api/session.php')).json()).version);

  const res = await page.evaluate(async () => {
    const M = window.__mas, input = M.input, viewer = M.viewer, ann = M.annotations;
    const el = document.getElementById('viewer');
    const pageEl = viewer.pages[0].el;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const stats = (a) => { const s = a.slice().sort((x, y) => x - y); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { n: s.length, mean: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(3), p50: +q(0.5).toFixed(3), p95: +q(0.95).toFixed(3), max: +s[s.length - 1].toFixed(3) }; };
    const rect = () => pageEl.getBoundingClientRect();
    const ev = (type, x, y, extra = {}) => new PointerEvent(type, { pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1, pressure: type === 'pointerup' ? 0 : 0.5, width: 1, height: 1, bubbles: true, cancelable: true, ...extra });
    const setMode = (m) => document.getElementById(m === 'note' ? 'btn-note' : m === 'pen' ? 'btn-pen' : 'btn-scroll').click();
    /** A handwriting-like path: loops moving to the right (CSS px, relative to the page). */
    const scribble = (x0, y0, n, step = 3) => { const maxW = rect().width - x0 - 30; if (n * step * 0.55 + 18 > maxW) step = (maxW - 18) / (n * 0.55); const pts = []; for (let i = 0; i < n; i++) { const t = i * step / 9; pts.push([x0 + i * step * 0.55 + 9 * Math.cos(t), y0 + 11 * Math.sin(t * 1.3)]); } return pts; };

    // instrument the pointer-move handler
    const moveTimes = [];
    const origMove = input._move.bind(input);
    input._move = (e) => { const t = performance.now(); origMove(e); moveTimes.push(performance.now() - t); };
    const upTimes = [];
    const origUp = input._up.bind(input);
    input._up = (e, c) => { const t = performance.now(); origUp(e, c); if (window.__forceRaster) pageEl.querySelector('canvas.ink').getContext('2d').getImageData(0, 0, 1, 1); upTimes.push(performance.now() - t); };

    /** Draw one stroke. per = input points carried by each pointermove (first as the event, rest as coalesced events). */
    const draw = (pts, per = 4) => {
      const r = rect();
      const abs = pts.map(([x, y]) => [r.left + x, r.top + y]);
      el.dispatchEvent(ev('pointerdown', abs[0][0], abs[0][1]));
      for (let i = 1; i < abs.length; i += per) {
        const chunk = abs.slice(i, i + per);
        const last = chunk[chunk.length - 1];
        const coalesced = chunk.map(([x, y]) => ev('pointermove', x, y));
        el.dispatchEvent(ev('pointermove', last[0], last[1], { coalescedEvents: coalesced }));
      }
      return abs;
    };
    const lift = (abs) => el.dispatchEvent(ev('pointerup', abs[abs.length - 1][0], abs[abs.length - 1][1]));
    /** Share of path points that have no ink within `tol` CSS px on any overlay canvas of the page. */
    const uncovered = (abs0, tol = 2.5) => {
      let abs = abs0;
      const r = rect();
      const cvs = [...pageEl.querySelectorAll('canvas')].filter((c) => !c.classList.contains('pdf') && !c.classList.contains('tip') && c.width > 0);   // (the small pen-tip overlay holds only the newest segment)
      const datas = cvs.map((c) => ({ c, d: c.getContext('2d').getImageData(0, 0, c.width, c.height).data, kx: c.width / r.width, ky: c.height / r.height }));
      let miss = 0;
      abs = abs.slice(0, -2);   // the newest segment lives on the pen-tip overlay until the next point arrives
      for (const [x, y] of abs) {
        let hit = false;
        for (const { c, d, kx, ky } of datas) {
          const cx = Math.round((x - r.left) * kx), cy = Math.round((y - r.top) * ky), rad = Math.ceil(tol * kx);
          for (let dy = -rad; dy <= rad && !hit; dy++) for (let dx = -rad; dx <= rad; dx++) { const px = cx + dx, py = cy + dy; if (px < 0 || py < 0 || px >= c.width || py >= c.height) continue; if (d[(py * c.width + px) * 4 + 3] > 20) { hit = true; break; } }
          if (hit) break;
        }
        if (!hit) miss++;
      }
      return miss / abs.length;
    };
    const out = {};
    viewer.goToPage(0); await sleep(200);
    const inkCanvas = pageEl.querySelector('canvas.ink');

    // ---- A. handler time per pointermove (Note Pen, 4 points per event), page nearly empty
    setMode('note'); await sleep(50);
    for (let s = 0; s < 40; s++) { const abs = draw(scribble(80 + (s % 8) * 70, 120 + Math.floor(s / 8) * 60, 480), 4); lift(abs); if (s % 8 === 7) await frame(); }
    out.moveMs_notePen = stats(moveTimes.splice(0));
    out.upMs_notePen = stats(upTimes.splice(0));

    // ---- B. are parts of a fast stroke missing while it is being drawn? (10 points arrive per event)
    ann.clear(); await frame();
    let abs = draw(scribble(100, 520, 400, 4), 10);
    out.missingWhileDrawing_10perEvent = +uncovered(abs).toFixed(4);
    lift(abs); await frame();
    out.missingAfterPenUp = +uncovered(abs).toFixed(4);
    ann.clear(); await frame();
    abs = draw(scribble(100, 520, 400, 4), 4);
    out.missingWhileDrawing_4perEvent = +uncovered(abs).toFixed(4);
    lift(abs); await frame();

    // ---- F. shape fidelity for sparse input: a circle given by only 14 points
    ann.clear(); await frame();
    const R = 60, cx = 420, cy = 300, K = 14;
    const circ = Array.from({ length: K + 1 }, (_, i) => [cx + R * Math.cos(i / K * 2 * Math.PI), cy + R * Math.sin(i / K * 2 * Math.PI)]);
    abs = draw(circ, 1); lift(abs); await frame(); await frame();
    {
      const r = rect();
      const c = inkCanvas, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, k = c.width / r.width;
      let sum = 0, n = 0, max = 0;
      for (let y = Math.floor((cy - R - 12) * k); y < (cy + R + 12) * k; y++) for (let x = Math.floor((cx - R - 12) * k); x < (cx + R + 12) * k; x++) {
        if (d[(y * c.width + x) * 4 + 3] > 128) { const dev = Math.abs(Math.hypot(x / k - cx, y / k - cy) - R); sum += dev; n++; if (dev > max) max = dev; }
      }
      // the pen line itself is ~2.9 CSS px wide here, so ~0.7 px mean deviation is a perfect circle
      out.sparseCircle_meanDeviationPx = +(sum / n).toFixed(2); out.sparseCircle_maxDeviationPx = +max.toFixed(2);
      out.inkPixelsPerCssPixel = +k.toFixed(2);
    }

    // ---- C/D/E/H. behaviour with many existing annotations on the page
    const many = (N) => { const list = []; for (let i = 0; i < N; i++) { const x0 = 0.08 + (i % 20) * 0.042, y0 = 0.08 + Math.floor(i / 20) % 60 * 0.014; const pts = []; for (let k = 0; k < 40; k++) pts.push({ nx: x0 + k * 0.0009 + 0.004 * Math.cos(k / 3), ny: y0 + 0.004 * Math.sin(k / 2.3) }); list.push({ page: 0, style: { color: '#14284b', width: 0.0035, highlighter: false }, pts }); } return list; };
    out.fullRedrawMs = {};
    for (const N of [200, 1000, 3000]) {
      ann.load(many(N)); await frame(); await frame();
      const ts = [];
      const ictx = inkCanvas.getContext('2d');
      for (let i = 0; i < 10; i++) { const t = performance.now(); input.redrawPage(0); ictx.getImageData(0, 0, 1, 1); ts.push(performance.now() - t); }   // reading a pixel forces the drawing to really happen
      out.fullRedrawMs[N] = stats(ts).mean;
    }
    ann.load(many(1000)); await frame(); await frame();
    moveTimes.length = 0; upTimes.length = 0; window.__forceRaster = true;
    for (let s = 0; s < 20; s++) { abs = draw(scribble(90 + (s % 5) * 110, 640 + Math.floor(s / 5) * 22, 240), 4); lift(abs); }
    await frame();
    out.moveMs_notePen_1000existing = stats(moveTimes.splice(0));
    out.penUpMs_1000existing = stats(upTimes.splice(0)); window.__forceRaster = false;

    // frame pacing: one pointermove (4 points) per animation frame for ~3 s, 1000 strokes already on the page.
    // Two warm-up strokes come first (v1.7 may lower its ink resolution after seeing slow frames; v1.6 has no such step).
    for (let wu = 0; wu < 2; wu++) {
      const pts = scribble(90, 700 + wu * 20, 70 * 4, 2.2); const r = rect(); const a = pts.map(([x, y]) => [r.left + x, r.top + y]);
      el.dispatchEvent(ev('pointerdown', a[0][0], a[0][1]));
      for (let i = 1; i < a.length; i += 4) { await frame(); el.dispatchEvent(ev('pointermove', a[Math.min(a.length - 1, i + 3)][0], a[Math.min(a.length - 1, i + 3)][1])); }
      el.dispatchEvent(ev('pointerup', a[a.length - 1][0], a[a.length - 1][1]));
      await frame(); await frame();
    }
    {
      const pts = scribble(90, 760, 180 * 4, 2.2);
      const r = rect(); const a = pts.map(([x, y]) => [r.left + x, r.top + y]);
      el.dispatchEvent(ev('pointerdown', a[0][0], a[0][1]));
      const deltas = []; let last = performance.now();
      for (let i = 1; i < a.length; i += 4) {
        await frame();
        const now = performance.now(); deltas.push(now - last); last = now;
        const chunk = a.slice(i, i + 4);
        el.dispatchEvent(ev('pointermove', chunk[chunk.length - 1][0], chunk[chunk.length - 1][1], { coalescedEvents: chunk.map(([x, y]) => ev('pointermove', x, y)) }));
      }
      el.dispatchEvent(ev('pointerup', a[a.length - 1][0], a[a.length - 1][1]));
      const s = stats(deltas.slice(3));
      out.frameMs_writing_1000existing = { mean: s.mean, p95: s.p95, max: s.max, over25ms: +(deltas.filter((d) => d > 25).length / deltas.length).toFixed(3) };
      out.inkPixelsPerCssPixel_afterWriting = +(pageEl.querySelector('canvas.ink').width / rect().width).toFixed(2);
    }
    // highlighter (translucent) while 1000 strokes exist
    document.getElementById('np-hl').click();
    moveTimes.length = 0;
    {
      const pts = scribble(90, 820, 400, 2.5); const r = rect(); const a = pts.map(([x, y]) => [r.left + x, r.top + y]);
      el.dispatchEvent(ev('pointerdown', a[0][0], a[0][1]));
      const t0 = performance.now(); let frames = 0;
      for (let i = 1; i < a.length; i += 4) { el.dispatchEvent(ev('pointermove', a[Math.min(a.length - 1, i + 3)][0], a[Math.min(a.length - 1, i + 3)][1])); if (i % 16 === 1) { await frame(); frames++; } }
      out.highlighter_msPerFrame_1000existing = +((performance.now() - t0) / frames).toFixed(2);
      el.dispatchEvent(ev('pointerup', a[a.length - 1][0], a[a.length - 1][1]));
    }
    out.moveMs_highlighter_1000existing = stats(moveTimes.splice(0));
    document.getElementById('np-hl').click();
    // eraser dragged across 1000 strokes
    document.getElementById('np-eraser').click();
    {
      const r = rect(); const t0 = performance.now();
      el.dispatchEvent(ev('pointerdown', r.left + 100, r.top + 150));
      for (let i = 1; i <= 60; i++) { el.dispatchEvent(ev('pointermove', r.left + 100 + i * 9, r.top + 150 + i * 4)); if (i % 6 === 0) await frame(); }
      el.dispatchEvent(ev('pointerup', r.left + 640, r.top + 390));
      await frame();
      out.eraserDrag60moves_totalMs_1000existing = +(performance.now() - t0).toFixed(1);
      out.eraserRemoved = 1000 + 21 - ann.count;
    }
    document.getElementById('np-eraser').click();

    // ---- AI pen: handler time (ink colour / style lookup per move)
    setMode('pen'); await sleep(50);
    moveTimes.length = 0;
    for (let s = 0; s < 6; s++) { abs = draw(scribble(100, 200 + s * 40, 300), 4); lift(abs); input.cancelPending(); }
    out.moveMs_aiPen_1000existing = stats(moveTimes.splice(0));

    // ---- G. memory
    ann.load(many(3000)); await frame(); await frame();
    if (window.gc) window.gc();
    out.heapMB_3000strokes = performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null;
    out.canvasMegapixels = +([...document.querySelectorAll('canvas')].reduce((s, c) => s + c.width * c.height, 0) / 1e6).toFixed(2);
    out.canvases = document.querySelectorAll('canvas').length;
    const ser = JSON.stringify(ann.serialize());
    out.savedBytesPerStroke_40pts = Math.round(ser.length / 3000);
    ann.clear();
    return out;
  });
  const result = { version, profile: 'Galaxy Tab S4 landscape (emulated, Chromium)', cpuThrottle: CPU, errors, ...res };
  console.log(JSON.stringify(result, null, 1));
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
  await browser.close();
})();
