// v1.7 preview: the pen engine inside the single-file preview (file://, no server, SIMULATED AI).
// WebKit iPad Pro 11 + Chromium Galaxy Tab S4. Synthetic pointer events, not a physical stylus.
// Usage: PLAYWRIGHT_BROWSERS_PATH=<webkit dir> node preview/test-preview-v17.cjs
const { webkit, chromium, devices } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.join(__dirname, 'dist', process.env.PREVIEW_NAME || 'meeting-assistant-preview-v1.7.html');
const SHOTS = path.join(__dirname, 'screenshots');
let fails = 0, n = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const errors = [];
  for (const r of [{ tag: 'iPad Pro 11 · WebKit', key: 'ipad', engine: webkit, dev: devices['iPad Pro 11'] }, { tag: 'Galaxy Tab S4 · Chromium', key: 'tablet', engine: chromium, dev: devices['Galaxy Tab S4 landscape'] }]) {
    const browser = await r.engine.launch(r.engine === chromium && process.env.PLAYWRIGHT_BROWSERS_PATH ? { executablePath: '/opt/pw-browsers/chromium' } : {});
    const ctx = await browser.newContext({ ...r.dev });
    await ctx.addInitScript(() => { try { localStorage.setItem('mas.debug', 'true'); } catch (_) {} });
    const page = await ctx.newPage();
    const net = []; page.on('request', (q) => { const u = q.url(); if (!u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('file:')) net.push(u); });
    page.on('pageerror', (e) => errors.push(r.tag + ': ' + e.message));
    const step = async (name, fn) => { n++; try { const i = await fn(); console.log(`PASS  [${r.tag}] ${name}${i ? '  — ' + i : ''}`); } catch (e) { fails++; console.log(`FAIL  [${r.tag}] ${name}  — ${e.message.split('\n').slice(0, 3).join(' / ')}`); } };
    const M = (fn, a) => page.evaluate(fn, a);
    const ptr = (sel, evs) => M(([sel, evs]) => { const el = document.querySelector(sel); for (const [t, pt, id, x, y, p, size] of evs) el.dispatchEvent(new PointerEvent(t, { pointerType: pt, pointerId: id, isPrimary: true, clientX: x, clientY: y, buttons: t === 'pointerup' ? 0 : 1, pressure: t === 'pointerup' ? 0 : (p === undefined ? 0.5 : p), width: size || (pt === 'touch' ? 30 : 1), height: size || (pt === 'touch' ? 30 : 1), bubbles: true, cancelable: true })); }, [sel, evs]);
    const st = (pts, pt = 'pen', id = 3) => [['pointerdown', pt, id, pts[0][0], pts[0][1], pts[0][2]], ...pts.slice(1).map((q) => ['pointermove', pt, id, q[0], q[1], q[2]]), ['pointerup', pt, id, pts[pts.length - 1][0], pts[pts.length - 1][1]]];
    const ellipse = (cx, cy, rx, ry) => Array.from({ length: 61 }, (_, i) => { const a = Math.PI + i / 60 * 1.05 * 2 * Math.PI; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
    const body = (pg, k) => M(async ([pg, k]) => { const v = window.__mas.viewer; const m = await v.getTextModel(pg); const l = m.lines.filter((x) => x.text.length > 45)[k]; v.scrollToRect(pg, { x0: 0, y0: l.y0 / m.hPts - 0.02, x1: 1, y1: l.y1 / m.hPts }, 0.5); await new Promise((q) => setTimeout(q, 250)); const b = v.pages[pg].el.getBoundingClientRect(), s = b.width / m.wPts; return { x0: b.left + l.x0 * s, x1: b.left + l.x1 * s, y0: b.top + l.y0 * s, y1: b.top + l.y1 * s }; }, [pg, k]);

    await page.goto(FILE);
    await step('Preview notice names v1.7.0, the new pen features, and says AI is simulated', async () => {
      const t = await page.textContent('.preview-card');
      assert(/v1\.7\.0/.test(t) && /simulated/i.test(t) && /ការកំណត់ប៊ិច/.test(t), t.slice(0, 80));
      await page.click('.preview-card button');
      await page.waitForSelector('#app:not([hidden])');
    });
    await step('Practice area works before any document is opened: handwriting and a recognised circle, nothing sent', async () => {
      await page.click('#btn-settings'); await page.click('#btn-pen-settings');
      await page.waitForSelector('#practice-canvas');
      await M(() => document.getElementById('practice-page').scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
      const b = await page.locator('#practice-canvas').boundingBox();
      await ptr('#practice-canvas', st(Array.from({ length: 40 }, (_, i) => [b.x + 40 + i * 5, b.y + b.height - 20 + 6 * Math.sin(i / 3), 0.2 + 0.7 * i / 40])));
      const ink = await M(() => { const c = document.getElementById('practice-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) k++; return k; });
      assert(ink > 200, 'ink ' + ink);
      await page.click('[data-seg="ptab"] button[data-v="ai"]');
      await M(() => document.getElementById('practice-page').scrollIntoView({ block: 'center' })); await page.waitForTimeout(300);
      const tr = await M(() => { const p = document.querySelector('#practice-text p').getBoundingClientRect(); return { x: p.left, y: p.top, w: p.width, h: p.height }; });
      await ptr('#practice-canvas', st(ellipse(tr.x + tr.w / 2, tr.y + tr.h / 2, tr.w / 2 + 6, tr.h / 2 + 2)));
      await page.waitForFunction(() => /«/.test(document.getElementById('practice-out').textContent), null, { timeout: 6000 });
      const out = await page.textContent('#practice-out');
      assert(/រង្វង់/.test(out), out);
      await page.screenshot({ path: path.join(SHOTS, `preview17-${r.key}-practice.png`) }).catch(() => {});
      await page.click('.pen-presets button[data-v="precision"]');
      assert(await M(() => window.__mas.input.pen.delay === 950), 'preset applied');
      await page.click('.pen-presets button[data-v="balanced"]');
      await page.click('#pen-settings-close');
      return `${ink} ink pixels; “${out.trim().slice(0, 60)}…”`;
    });
    await step('Sample document: floating toolbar, three pens with pressure, highlighter, both erasers, undo', async () => {
      await page.click('#preview-sample');
      await page.waitForFunction(() => window.__mas.state.doc && window.__mas.viewer.pageCount === 3 && window.__mas.indexer.complete, null, { timeout: 30000 });
      await page.waitForTimeout(400);
      assert(await page.isVisible('#pen-float'), 'floating toolbar');
      await page.click('#pen-float [data-k="note"]');
      const pr = await M(() => { const q = window.__mas.viewer.pages[0].el.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
      const wave = (y) => Array.from({ length: 50 }, (_, i) => [pr.x + pr.w * 0.2 + i * pr.w * 0.008, pr.y + pr.h * y + 6 * Math.sin(i / 4), 0.15 + 0.8 * i / 50]);
      await ptr('#viewer', st(wave(0.30)));
      await page.click('#np-type'); await ptr('#viewer', st(wave(0.33)));
      await page.click('#np-type'); await ptr('#viewer', st(wave(0.36)));
      await page.click('#pen-float [data-k="hl"]'); await ptr('#viewer', st(wave(0.39)));
      const s = await M(() => window.__mas.annotations.forPage(0).map((a) => (a.style.highlighter ? 'hl' : a.style.pen) + ':' + (a.pts[20].w === undefined ? 'even' : 'shaped')));
      assert(s.join(',') === 'pen:shaped,ball:even,fountain:shaped,hl:even', s.join(','));
      await page.screenshot({ path: path.join(SHOTS, `preview17-${r.key}-pens.png`) }).catch(() => {});
      await page.click('#pen-float [data-k="eraser"]');
      const ex = pr.x + pr.w * 0.4;
      await ptr('#viewer', st(Array.from({ length: 12 }, (_, i) => [ex, pr.y + pr.h * (0.28 + i * 0.003)])));
      assert(await M(() => window.__mas.annotations.count) === 3, 'stroke eraser removed one');
      await page.click('#pen-float [data-k="undo"]');
      assert(await M(() => window.__mas.annotations.count) === 4, 'undo');
      await page.click('#np-emode');
      await ptr('#viewer', st([[ex, pr.y + pr.h * 0.33 - 5], [ex, pr.y + pr.h * 0.33], [ex, pr.y + pr.h * 0.33 + 5]]));
      assert(await M(() => window.__mas.annotations.count) >= 5, 'precise eraser split a stroke');
      await page.click('#np-emode');
      return s.join(' · ') + ' · erasers + undo ✓';
    });
    await step('Palm contact while the stylus writes makes no ink and no scrolling', async () => {
      await page.click('#pen-float [data-k="note"]');
      const pr = await M(() => { const q = window.__mas.viewer.pages[0].el.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
      const before = await M(() => ({ n: window.__mas.annotations.count, s: document.getElementById('viewer').scrollTop }));
      const pen = st(Array.from({ length: 30 }, (_, i) => [pr.x + pr.w * 0.2 + i * 5, pr.y + pr.h * 0.45]));
      pen.splice(8, 0, ['pointerdown', 'touch', 21, pr.x + pr.w * 0.7, pr.y + pr.h * 0.6, 0.5, 80], ['pointermove', 'touch', 21, pr.x + pr.w * 0.7, pr.y + pr.h * 0.5, 0.5, 80]);
      pen.push(['pointerup', 'touch', 21, pr.x + pr.w * 0.7, pr.y + pr.h * 0.5]);
      await ptr('#viewer', pen);
      const after = await M(() => ({ n: window.__mas.annotations.count, s: document.getElementById('viewer').scrollTop }));
      assert(after.n === before.n + 1 && Math.abs(after.s - before.s) < 2, JSON.stringify([before, after]));
      return 'only the stylus stroke was added';
    });
    await step('AI Pen: clear circle → simulated answer; a line through the text → “is this the text?” first; nothing leaves the device', async () => {
      await page.click('#pen-float [data-k="pen"]');
      const l = await body(0, 2);
      await ptr('#viewer', st(ellipse((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, (l.x1 - l.x0) / 2 + 8, (l.y1 - l.y0) / 2 + 5)));
      await page.waitForFunction(() => document.querySelectorAll('.card .card-foot:not([hidden])').length >= 1, null, { timeout: 20000 });
      const t = await page.textContent('.card .card-body');
      assert(/SIMULATED/.test(t), 'answer labelled simulated');
      const l2 = await body(1, 1);
      const y = (l2.y0 + l2.y1) / 2;
      await ptr('#viewer', st(Array.from({ length: 25 }, (_, i) => [l2.x0 + 20 + i * (l2.x1 - l2.x0) * 0.02, y])));
      await page.waitForSelector('#sel-confirm:not([hidden])', { timeout: 6000 });
      const cards = await page.locator('.card').count();
      await page.waitForTimeout(900);
      assert(await page.locator('.card').count() === cards, 'no answer before confirming');
      await page.screenshot({ path: path.join(SHOTS, `preview17-${r.key}-confirm.png`) }).catch(() => {});
      await page.click('#sel-confirm [data-k="ok"]');
      await page.waitForFunction((c) => document.querySelectorAll('.card .card-foot:not([hidden])').length >= c + 1, cards, { timeout: 20000 });
      assert(net.length === 0, 'network: ' + net.slice(0, 2).join(','));
      return 'clear mark answered at once (SIMULATED); doubtful mark asked first; 0 network requests';
    });
    await browser.close();
  }
  n++; if (errors.length) { fails++; console.log('FAIL  page errors: ' + errors.slice(0, 3).join(' | ')); } else console.log('PASS  no JavaScript errors');
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})();
