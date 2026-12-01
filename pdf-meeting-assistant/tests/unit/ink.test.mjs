// v1.7 ink engine: stroke shaping, palm decisions, erasers. Pure logic, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { StrokeShaper, classifyTouch, PALM_LEVELS, PEN_PRESETS, strokeBox, boxesTouch, hasVariableWidth } from '../../public/assets/js/ink.js';
import { Annotations } from '../../public/assets/js/annotations.js';

const run = (opts, samples) => { const s = new StrokeShaper(opts); const out = []; for (const q of samples) { const p = s.add(q); if (p) out.push(p); } return { s, out }; };
const lineSamples = (n, press = () => 0.5, step = 3, dt = 8) => Array.from({ length: n }, (_, i) => ({ x: 100 + i * step, y: 200, pressure: press(i), t: i * dt }));

test('pressure pen: harder pressure gives a wider line; sensitivity 0 gives an even line', () => {
  const { out } = run({ type: 'pen', pointerType: 'pen', pressure: 1 }, lineSamples(40, (i) => 0.05 + 0.9 * i / 39));
  assert.ok(out[3].w < 0.6 && out[38].w > 1.6, `${out[3].w} → ${out[38].w}`);
  for (let i = 1; i < out.length; i++) assert.ok(Math.abs(out[i].w - out[i - 1].w) < 0.25, 'width changes gradually');
  const flat = run({ type: 'pen', pointerType: 'pen', pressure: 0 }, lineSamples(40, (i) => 0.05 + 0.9 * i / 39)).out;
  assert.ok(flat.every((p) => p.w === 1));
});

test('devices without a pressure sensor (constant 0.5, or a finger): width follows speed, never jumps', () => {
  const slow = run({ type: 'pen', pointerType: 'touch', pressure: 0.8 }, lineSamples(30, () => 0.5, 1, 16)).out;      // 0.06 px/ms
  const fast = run({ type: 'pen', pointerType: 'touch', pressure: 0.8 }, lineSamples(30, () => 0.5, 30, 8)).out;       // 3.75 px/ms
  assert.ok(slow[25].w > 1.1 && fast[25].w < 0.85, `${slow[25].w} vs ${fast[25].w}`);
  assert.equal(run({ type: 'pen', pointerType: 'pen', pressure: 0.8 }, lineSamples(10)).s.realPressure, false, '0.5 everywhere is not real pressure');
});

test('ballpoint, highlighter and AI strokes carry no width; AI strokes are never smoothed', () => {
  const raw = Array.from({ length: 30 }, (_, i) => ({ x: 100 + i * 4, y: 200 + (i % 2) * 6, pressure: 0.9, t: i * 8 }));
  const { out } = run({ type: 'plain', pointerType: 'pen', smoothing: 0 }, raw);
  assert.equal(out.length, 30);
  out.forEach((p, i) => { assert.equal(p.w, undefined); assert.equal(p.x, raw[i].x); assert.equal(p.y, raw[i].y); });
  assert.equal(hasVariableWidth(out.map((p) => ({ nx: p.x, ny: p.y }))), false);
});

test('smoothing: reduces zig-zag, stays close to the pen, and the stroke still ends exactly under the pen', () => {
  const raw = Array.from({ length: 60 }, (_, i) => ({ x: 100 + i * 4, y: 200 + (i % 2 ? 1.5 : -1.5), pressure: 0.5, t: i * 8 }));
  const wob = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.abs(p.y - pts[i].y), 0) / pts.length;
  const a = run({ type: 'ball', smoothing: 0 }, raw), b = run({ type: 'ball', smoothing: 0.25 }, raw);
  assert.ok(wob(b.out) < wob(a.out) * 0.8, `${wob(b.out)} < ${wob(a.out)}`);
  const last = b.out[b.out.length - 1];
  assert.ok(Math.abs(last.x - raw[59].x) < 4, `ink is ${Math.abs(last.x - raw[59].x).toFixed(1)} px behind the pen at most`);
  const fin = b.s.finish();
  assert.ok(fin && fin.x === raw[59].x && fin.y === raw[59].y, 'finish() returns the true pen position');
  assert.equal(a.s.finish(), null, 'no smoothing → nothing to catch up');
});

test('fountain pen: thin along the nib, broad across it; tilt broadens when enabled', () => {
  const dir = (dx, dy) => Array.from({ length: 20 }, (_, i) => ({ x: 100 + i * dx, y: 300 + i * dy, pressure: 0.5, t: i * 8 }));
  const along = run({ type: 'fountain', pointerType: 'mouse', pressure: 0 }, dir(3, -3)).out;     // up-right: along the nib
  const across = run({ type: 'fountain', pointerType: 'mouse', pressure: 0 }, dir(3, 3)).out;     // down-right: across it
  assert.ok(across[15].w > along[15].w * 1.8, `${across[15].w} vs ${along[15].w}`);
  const up = run({ type: 'pen', pointerType: 'pen', pressure: 0, tilt: true }, lineSamples(20).map((q) => ({ ...q, tiltX: 0 }))).out;
  const tilted = run({ type: 'pen', pointerType: 'pen', pressure: 0, tilt: true }, lineSamples(20).map((q) => ({ ...q, tiltX: 55 }))).out;
  assert.ok(tilted[15].w > up[15].w * 1.3);
});

test('a pen that does not move adds no points', () => {
  const { out } = run({ type: 'ball' }, Array.from({ length: 10 }, (_, i) => ({ x: 100 + (i % 2) * 0.1, y: 200, t: i * 8 })));
  assert.equal(out.length, 1);
});

test('palm rejection decisions', () => {
  const L = PALM_LEVELS.normal;
  const base = { setting: 'auto', sincePen: Infinity, penDown: false, level: L, drawMode: true, otherTouches: 0 };
  const c = (t, s) => classifyTouch(t, { ...base, ...s });
  assert.equal(c({ width: 30, height: 30 }, {}), 'draw', 'no stylus around: a finger draws');
  assert.equal(c({ width: 30, height: 30 }, { penDown: true }), 'palm', 'stylus on the glass');
  assert.equal(c({ width: 20, height: 20 }, { sincePen: 300 }), 'palm', 'between two stylus strokes');
  assert.equal(c({ width: 90, height: 60 }, { sincePen: 1500 }), 'palm', 'broad contact while the stylus is in use');
  assert.equal(c({ width: 30, height: 30 }, { sincePen: 1500 }), 'nav', 'a finger may scroll but not draw yet');
  assert.equal(c({ width: 30, height: 30 }, { sincePen: L.navOnlyMs + 1 }), 'draw', 'finger drawing comes back by itself');
  assert.equal(c({ width: 130, height: 110 }, { sincePen: 600000 }), 'palm', 'the side of the hand, any time after a stylus was seen');
  assert.equal(c({ width: 130, height: 110 }, {}), 'draw', 'never seen a stylus: big contacts are just fingers (cheap phones over-report)');
  assert.equal(c({ width: 30, height: 30 }, { setting: 'stylus' }), 'nav');
  assert.equal(c({ width: 30, height: 30 }, { setting: 'finger', sincePen: 1500 }), 'draw');
  assert.equal(c({ width: 30, height: 30 }, { setting: 'finger', sincePen: 100 }), 'palm', 'even in Finger mode, not while the stylus is writing');
  assert.equal(c({ width: 30, height: 30 }, { otherTouches: 1 }), 'nav', 'second finger = pan / pinch');
  assert.equal(c({ width: 0, height: 0 }, { sincePen: 1500 }), 'nav', 'device reports no contact size: timing alone decides');
  assert.equal(c({ width: 30, height: 30 }, { drawMode: false }), 'nav');
  assert.ok(PALM_LEVELS.low.navOnlyMs < L.navOnlyMs && L.navOnlyMs < PALM_LEVELS.high.navOnlyMs);
  assert.ok(PEN_PRESETS.fast.delay < PEN_PRESETS.balanced.delay && PEN_PRESETS.balanced.delay < PEN_PRESETS.precision.delay);
});

const stroke = (y, x0 = 0.1, x1 = 0.9, n = 81) => Array.from({ length: n }, (_, i) => ({ nx: x0 + (x1 - x0) * i / (n - 1), ny: y, w: 1 }));
const style = { color: '#000', width: 0.003, highlighter: false, pen: 'pen' };

test('precise eraser cuts a stroke in two and keeps the per-point widths; one undo restores it', () => {
  const a = new Annotations();
  a.add(0, stroke(0.5), style);
  a.beginBatch();
  a.erasePartial(0, [{ nx: 0.5, ny: 0.495 }, { nx: 0.5, ny: 0.5 }, { nx: 0.5, ny: 0.505 }], 1.414, 0.01);
  a.endBatch();
  const l = a.forPage(0);
  assert.equal(l.length, 2);
  assert.ok(l[0].pts[l[0].pts.length - 1].nx < 0.5 && l[1].pts[0].nx > 0.5);
  assert.ok(l.every((s) => s.pts.every((p) => p.w === 1 && Math.abs(p.nx - 0.5) > 0.008)));
  assert.equal(a.undoStack.length, 2, 'add + one edit');
  a.undo();
  assert.equal(a.forPage(0).length, 1); assert.equal(a.forPage(0)[0].pts.length, 81);
  a.redo();
  assert.equal(a.forPage(0).length, 2);
});

test('a drag of the stroke eraser over several strokes is one undo step', () => {
  const a = new Annotations();
  for (let i = 0; i < 4; i++) a.add(0, stroke(0.2 + i * 0.05), style);
  a.beginBatch();
  for (let i = 0; i < 4; i++) a.erase(0, [{ nx: 0.5, ny: 0.2 + i * 0.05 }], 1.414);
  a.endBatch();
  assert.equal(a.count, 0);
  a.undo(); assert.equal(a.count, 4);
  a.redo(); assert.equal(a.count, 0);
});

test('a palm stroke is retracted without leaving an undo step; the width data survives saving', () => {
  const a = new Annotations();
  a.add(0, stroke(0.3), style, 11);
  a.add(0, stroke(0.4), style, 12);
  assert.equal(a.retract(12), true);
  assert.equal(a.count, 1); assert.equal(a.undoStack.length, 1);
  assert.equal(a.retract(99), false);
  const saved = JSON.parse(JSON.stringify(a.serialize()));
  assert.equal(saved[0].pts[5].w, 1);
  // a stroke saved by v1.3–v1.6: no pen type, no width
  saved.push({ page: 1, style: { color: '#c00', width: 0.0035, highlighter: false, eraser: false }, pts: [{ nx: 0.1, ny: 0.1 }, { nx: 0.2, ny: 0.1 }] });
  const b = new Annotations(); b.load(saved);
  assert.equal(b.count, 2);
  assert.equal(b.forPage(1)[0].pts[0].w, undefined);
  assert.deepEqual(b.serialize()[1].pts[0], { nx: 0.1, ny: 0.1 }, 'old strokes are written back unchanged');
});

test('stroke bounding boxes (used to repaint only the changed part of the cached layer)', () => {
  const a = strokeBox(stroke(0.5, 0.1, 0.3), style), b = strokeBox(stroke(0.5, 0.29, 0.6), style), c = strokeBox(stroke(0.7, 0.1, 0.3), style);
  assert.ok(boxesTouch(a, b)); assert.ok(!boxesTouch(a, c));
  assert.ok(a.x0 < 0.1 && a.x1 > 0.3 && a.y0 < 0.5 && a.y1 > 0.5);
});
