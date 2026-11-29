// Unit tests for Note Pen annotations (add / erase / undo / redo, page-coordinate hit test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Annotations, touches } from '../../public/assets/js/annotations.js';

const line = (x0, y0, x1, y1, n = 10) => Array.from({ length: n + 1 }, (_, i) => ({ nx: x0 + (x1 - x0) * i / n, ny: y0 + (y1 - y0) * i / n }));
const pen = { color: '#c62828', width: 0.0035, highlighter: false };

test('add, undo, redo keep per-page lists', () => {
  const a = new Annotations();
  let changes = 0;
  a.addEventListener('change', () => changes++);
  a.add(0, line(0.1, 0.1, 0.5, 0.1), pen);
  a.add(1, line(0.1, 0.2, 0.5, 0.2), pen);
  assert.equal(a.count, 2);
  assert.equal(a.undo(), true);
  assert.equal(a.forPage(1).length, 0);
  assert.equal(a.redo(), true);
  assert.equal(a.forPage(1).length, 1);
  assert.equal(changes, 4);
});

test('eraser removes only strokes it touches; undo restores them', () => {
  const a = new Annotations();
  a.add(0, line(0.1, 0.1, 0.9, 0.1), pen);
  a.add(0, line(0.1, 0.5, 0.9, 0.5), pen);
  const n = a.erase(0, line(0.5, 0.05, 0.5, 0.15), 1.414);
  assert.equal(n, 1);
  assert.equal(a.count, 1);
  assert.ok(Math.abs(a.forPage(0)[0].pts[0].ny - 0.5) < 1e-9);
  a.undo();
  assert.equal(a.count, 2);
  assert.deepEqual(a.forPage(0).map((s) => s.id), [1, 2]);
});

test('a tap becomes a dot (2 points)', () => {
  const a = new Annotations();
  a.add(0, [{ nx: 0.3, ny: 0.3 }], pen);
  assert.equal(a.forPage(0)[0].pts.length, 2);
});

test('touches() scales y by the page aspect ratio', () => {
  const s = line(0.1, 0.5, 0.9, 0.5);
  assert.equal(touches(s, [{ nx: 0.5, ny: 0.505 }], 1.414, 0.01), true);   // 0.007 page widths away
  assert.equal(touches(s, [{ nx: 0.5, ny: 0.52 }], 1.414, 0.01), false);   // 0.028 away
  assert.equal(touches(s, [{ nx: 0.5, ny: 0.52 }], 0.4, 0.01), true);      // landscape photo: 0.008 away
});
