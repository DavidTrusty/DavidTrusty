// Unit tests: gesture classification and stroke→text mapping with imperfect,
// hand-drawn-like shapes (noise, wobble, gaps, overshoot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyStroke, classifyGroup, selectFromGesture, sliceText } from '../../public/assets/js/gestures.js';
import { buildTextModel } from '../../public/assets/js/textmodel.js';

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const noisy = (pts, n = 2) => pts.map((p) => ({ x: p.x + rnd() * n, y: p.y + rnd() * n }));

function ellipse(cx, cy, rx, ry, startDeg = 200, sweep = 340, wobble = 0.08) {
  const pts = [];
  for (let i = 0; i <= 80; i++) {
    const a = (startDeg + (sweep * i) / 80) * Math.PI / 180;
    const k = 1 + wobble * Math.sin(i / 5);
    pts.push({ x: cx + rx * k * Math.cos(a), y: cy + ry * k * Math.sin(a) });
  }
  return noisy(pts);
}
const line = (x0, y0, x1, y1, n = 40, bow = 0) => noisy(Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n; return { x: x0 + (x1 - x0) * t + bow * Math.sin(Math.PI * t) * (y1 !== y0 ? 1 : 0), y: y0 + (y1 - y0) * t + bow * Math.sin(Math.PI * t) * (y1 === y0 ? 1 : 0) };
}));

// Fake page: 10 lines of Khmer text, 3 runs each; paragraph break after line 4.
const ident = (a, b) => [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
const viewport = { transform: [1, 0, 0, -1, 0, 842], width: 595, height: 842, scale: 1 };
const items = [];
const words = ['ក្រសួងត្រូវ', 'រៀបចំរបាយការណ៍', 'ប្រចាំឆ្នាំ។'];
for (let i = 0; i < 10; i++) {
  const yTop = 100 + i * 26 + (i >= 5 ? 20 : 0);
  const base = yTop + 14;
  let x = 72;
  for (const w of words) {
    const width = w.length * 7;
    items.push({ str: w + `${i}`, transform: [12, 0, 0, 12, x, 842 - base], width, height: 12, hasEOL: false });
    x += width + 4;
  }
}
items.unshift({ str: 'មាត្រា ៥', transform: [12, 0, 0, 12, 72, 842 - 70], width: 60, height: 12 });
const model = buildTextModel({ items }, viewport, ident);

test('text model groups lines and paragraphs', () => {
  assert.equal(model.lines.length, 11);
  assert.ok(model.paras.length >= 3, 'heading + 2 paragraphs');
  assert.equal(model.reliable, true);
});

test('imperfect circle (gap, wobble) is a circle', () => {
  const c = classifyStroke(ellipse(200, 300, 120, 30, 210, 320));
  assert.equal(c.type, 'circle');
});

test('overshooting double loop is a circle', () => {
  const c = classifyStroke(ellipse(200, 300, 120, 30, 0, 420));
  assert.equal(c.type, 'circle');
});

test('slightly slanted, wobbly underline is hline', () => {
  assert.equal(classifyStroke(line(80, 200, 300, 207)).type, 'hline');
  assert.equal(classifyStroke(line(80, 200, 300, 200, 40, 5)).type, 'hline'); // bowed
});

test('vertical line and bracket are vline', () => {
  assert.equal(classifyStroke(line(60, 100, 64, 260)).type, 'vline');
  const bracket = noisy([{x:70,y:100},{x:60,y:102},{x:58,y:180},{x:60,y:260},{x:70,y:262}]);
  assert.equal(classifyStroke(bracket).type, 'vline');
});

test('tap is ignored', () => {
  assert.equal(classifyStroke([{ x: 10, y: 10 }, { x: 12, y: 11 }]).type, 'dot');
  assert.equal(classifyGroup([[{ x: 10, y: 10 }, { x: 11, y: 10 }]]).gesture, 'none');
});

test('two-stroke circle combines', () => {
  const a = ellipse(200, 300, 120, 30, 180, 175, 0.02);
  const b = ellipse(200, 300, 120, 30, 0, 170, 0.02);
  assert.equal(classifyGroup([a, b]).gesture, 'circle');
});

test('circle around line 2 selects exactly line 2', () => {
  const l = model.lines[2];
  const g = classifyGroup([ellipse((l.x0 + l.x1) / 2, l.cy, (l.x1 - l.x0) / 2 + 15, (l.y1 - l.y0) / 2 + 6)]);
  const s = selectFromGesture(model, g, 595, 842);
  assert.equal(s.gesture, 'circle');
  assert.deepEqual(s.lines, [2]);
  assert.match(s.text, /ក្រសួងត្រូវ1.*ប្រចាំឆ្នាំ។1/);
});

test('underline below line 4 selects line 4 (not 5)', () => {
  const l = model.lines[4];
  const g = classifyGroup([line(l.x0, l.y1 + 3, l.x1, l.y1 + 5)]);
  const s = selectFromGesture(model, g, 595, 842);
  assert.equal(s.gesture, 'underline');
  assert.deepEqual(s.lines, [4]);
});

test('partial underline selects only the underlined run', () => {
  const l = model.lines[3];
  const it = l.items[1];
  const g = classifyGroup([line(it.x0 + 2, l.y1 + 2, it.x1 - 2, l.y1 + 3)]);
  const s = selectFromGesture(model, g, 595, 842);
  assert.ok(s.text.includes('រៀបចំរបាយការណ៍'), s.text);
  assert.ok(!s.text.includes('ប្រចាំឆ្នាំ'), s.text);
});

test('vertical line beside second paragraph selects whole paragraph', () => {
  const p = model.paras[model.paras.length - 1];
  const g = classifyGroup([line(60, p.y0 + 10, 62, p.y1 - 20)]);
  const s = selectFromGesture(model, g, 595, 842);
  assert.equal(s.gesture, 'vertical');
  assert.equal(s.lines.length, p.lines.length);
});

test('scanned page (no model) returns a region', () => {
  const g = classifyGroup([line(80, 400, 300, 402)]);
  const s = selectFromGesture(null, g, 595, 842);
  assert.equal(s.text, '');
  assert.ok(s.region.y0 < 400 && s.region.y1 > 400);
});

test('sliceText keeps Khmer clusters intact', () => {
  const s = 'ក្រសួង';
  const out = sliceText(s, 0.1, 0.5);
  assert.ok(!out.startsWith('្') && !/^[ា-៓]/.test(out), out);
});

test('two parallel underlines stay underlines (multi-line underline)', () => {
  const l3 = model.lines[3], l4 = model.lines[4];
  const g = classifyGroup([line(l3.x0, l3.y1 + 3, l3.x1, l3.y1 + 4), line(l4.x0, l4.y1 + 3, l4.x1, l4.y1 + 4)]);
  assert.equal(g.gesture, 'underline');
  const s = selectFromGesture(model, g, 595, 842);
  assert.deepEqual(s.lines, [3, 4]);
});
