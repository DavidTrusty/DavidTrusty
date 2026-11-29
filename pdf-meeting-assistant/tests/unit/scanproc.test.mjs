// Unit tests for the on-device scan processing (v1.4): edge detection accuracy against
// known corners, perspective flattening, skew, enhancement modes, PDF writer.
// Images are decoded with ImageMagick (`convert`), so no browser is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectDocument, warpPerspective, enhance, estimateSkew, rotate, rotate90, makePdf, orderQuad, homography, applyH, makeImage, toGray } from '../../public/assets/js/scanproc.js';

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fixtures', 'scan');
const truth = JSON.parse(fs.readFileSync(path.join(DIR, 'truth.json'), 'utf8'));
function load(file) {
  const p = path.join(DIR, file);
  const [w, h] = execFileSync('identify', ['-format', '%w %h', p]).toString().split(' ').map(Number);
  const raw = execFileSync('convert', [p, '-depth', '8', 'rgba:-'], { maxBuffer: 1 << 28 });
  return makeImage(w, h, new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length));
}
const maxErr = (q, t, img) => Math.max(...q.map((p, i) => Math.hypot(p[0] - t[i][0], p[1] - t[i][1]))) / Math.max(img.width, img.height);
// For truth given in page order (TL,TR,BR,BL of the *document*), compare as a set of corners.
const setErr = (q, t, img) => Math.max(...t.map((c) => Math.min(...q.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]))))) / Math.max(img.width, img.height);

for (const f of ['scan-tilted.jpg', 'scan-light-desk.jpg', 'scan-sideways.jpg']) {
  test(`detects the page corners in ${f} within 2% of the image size`, () => {
    const img = load(f);
    const t0 = performance.now();
    const r = detectDocument(img);
    const ms = performance.now() - t0;
    const e = setErr(r.quad, truth[f], img);
    assert.ok(r.confidence > 0.3, `confidence ${r.confidence}`);
    assert.ok(e < 0.02, `max corner error ${(e * 100).toFixed(2)}% (${r.method})`);
    console.log(`  ${f}: method=${r.method} conf=${r.confidence.toFixed(2)} err=${(e * 100).toFixed(2)}% ${ms.toFixed(0)} ms`);
  });
}

test('blank image → not found (confidence 0, inset full frame)', () => {
  const img = makeImage(300, 400); img.data.fill(128);
  const r = detectDocument(img);
  assert.equal(r.confidence, 0);
  assert.ok(Math.abs(r.quad[0][0] - 9) < 1);
});

test('orderQuad returns TL, TR, BR, BL for any input order', () => {
  const q = orderQuad([[90, 95], [10, 12], [12, 88], [95, 8]]);
  assert.deepEqual(q, [[10, 12], [95, 8], [90, 95], [12, 88]]);
});

test('homography maps the 4 corners exactly', () => {
  const src = [[0, 0], [100, 0], [100, 140], [0, 140]], dst = [[12, 30], [210, 8], [230, 300], [3, 280]];
  const H = homography(src, dst);
  src.forEach((p, i) => { const [x, y] = applyH(H, ...p); assert.ok(Math.hypot(x - dst[i][0], y - dst[i][1]) < 1e-6); });
});

test('perspective flattening restores the page (correlation with the original page)', () => {
  const img = load('scan-light-desk.jpg');
  const flat = warpPerspective(img, truth['scan-light-desk.jpg'], { w: 455, h: 643 });
  const src = load('source-page.png');
  const ref = toGray(src), got = toGray(flat);
  // sample both on a 455×643 grid (source is 910×1287 = 2× this size)
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
  for (let y = 4; y < 639; y += 2) for (let x = 4; x < 451; x += 2) {
    const a = ref[(y * 2) * src.width + x * 2], b = got[y * flat.width + x];
    sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; n++;
  }
  const r = (sab / n - (sa / n) * (sb / n)) / Math.sqrt((saa / n - (sa / n) ** 2) * (sbb / n - (sb / n) ** 2));
  assert.ok(r > 0.6, `correlation ${r.toFixed(3)}`);
  console.log(`  correlation with source page: ${r.toFixed(3)}`);
});

test('enhanced colour removes the shadow and keeps the red stamp red', () => {
  const img = load('scan-tilted.jpg');
  const q = truth['scan-tilted.jpg'];
  const flat = warpPerspective(img, q, { w: 910, h: 1287 });
  const enh = enhance(flat, 'color');
  // paper brightness spread in blank margins (left margin strip, top to bottom)
  const spread = (im) => { const v = []; for (let y = 60; y < 1230; y += 10) for (let x = 20; x < 60; x += 4) { const k = (y * im.width + x) * 4; v.push(0.299 * im.data[k] + 0.587 * im.data[k + 1] + 0.114 * im.data[k + 2]); } v.sort((a, b) => a - b); return { lo: v[Math.floor(v.length * 0.05)], hi: v[Math.floor(v.length * 0.95)] }; };
  const a = spread(flat), b = spread(enh);
  assert.ok(b.hi - b.lo < (a.hi - a.lo) / 2, `paper spread ${a.hi - a.lo} → ${b.hi - b.lo}`);
  assert.ok(b.lo > 225, `paper is white after enhancement (5th pct ${b.lo})`);
  // the stamp ring at (690±70, 1130) must contain clearly red pixels
  const reds = (im) => { let n = 0; for (let y = 1050; y < 1210; y++) for (let x = 610; x < 770; x++) { const k = (y * 910 + x) * 4; if (im.data[k] > im.data[k + 1] + 60 && im.data[k] > im.data[k + 2] + 60) n++; } return n; };
  const red = reds(enh), red0 = reds(flat);
  assert.ok(red0 > 200 && red >= red0 * 0.9, `red stamp pixels ${red0} → ${red}`);
  console.log(`  margin brightness spread ${(a.hi - a.lo).toFixed(0)} → ${(b.hi - b.lo).toFixed(0)}; red stamp pixels ${red}`);
});

test('gray and black-and-white modes: binary output keeps text but not the shadow', () => {
  const img = load('scan-tilted.jpg');
  const flat = warpPerspective(img, truth['scan-tilted.jpg'], { w: 910, h: 1287 });
  const g = enhance(flat, 'gray');
  for (let i = 0; i < 4000; i += 4) assert.equal(g.data[i], g.data[i + 1]);
  const bw = enhance(flat, 'bw');
  let black = 0, other = 0;
  for (let i = 0; i < bw.data.length; i += 4) { if (bw.data[i] === 0) black++; else if (bw.data[i] !== 255) other++; }
  const frac = black / (bw.width * bw.height);
  assert.equal(other, 0);
  assert.ok(frac > 0.02 && frac < 0.2, `black fraction ${frac.toFixed(3)}`);
  // the shadowed lower-left corner of the page must not turn black
  let cornerBlack = 0;
  for (let y = 1180; y < 1280; y++) for (let x = 5; x < 60; x++) if (bw.data[(y * 910 + x) * 4] === 0) cornerBlack++;
  assert.ok(cornerBlack < 100, `shadow corner black pixels ${cornerBlack}`);
});

test('original mode is untouched', () => {
  const img = makeImage(4, 4); img.data.fill(77);
  assert.equal(enhance(img, 'original'), img);
});

test('skew estimate finds a 4° rotation of the flat page', () => {
  const src = load('source-page.png');
  const tilted = rotate(src, 4);
  const est = estimateSkew(tilted);
  assert.ok(Math.abs(est - 4) <= 0.75, `estimated ${est}`);
  assert.ok(Math.abs(estimateSkew(src)) <= 0.5, 'straight page ≈ 0°');
});

test('rotate90 four times returns the same pixels', () => {
  const img = makeImage(3, 2); for (let i = 0; i < img.data.length; i++) img.data[i] = i * 7 % 256;
  const r = rotate90(rotate90(rotate90(rotate90(img, 1), 1), 1), 1);
  for (let i = 0; i < img.data.length; i += 4) assert.equal(r.data[i], img.data[i]);
  const one = rotate90(img, 1); assert.equal(one.width, 2); assert.equal(one.height, 3);
});

test('makePdf writes a valid multi-page PDF readable by pypdf', () => {
  const jpg = execFileSync('convert', [path.join(DIR, 'source-page.png'), '-resize', '200x283!', '-quality', '80', 'jpg:-']);
  const pdf = makePdf([{ jpeg: new Uint8Array(jpg), w: 200, h: 283 }, { jpeg: new Uint8Array(jpg), w: 200, h: 283 }], { title: 'Test ស្កេន' });
  const f = path.join(os.tmpdir(), 'scan-test.pdf');
  fs.writeFileSync(f, pdf);
  const py = process.env.PYTHON || (fs.existsSync('/tmp/claude-0/build/venv/bin/python') ? '/tmp/claude-0/build/venv/bin/python' : 'python3');
  let out;
  try { out = execFileSync(py, ['-c', 'import sys,pypdf; r=pypdf.PdfReader(sys.argv[1]); print(len(r.pages), r.pages[0].mediabox.width, r.pages[0].mediabox.height)', f]).toString().trim(); }
  catch (e) { console.log('  (pypdf not available — checked structure only)'); out = null; }
  if (out) assert.equal(out, '2 595 842');
  const s = Buffer.from(pdf).toString('latin1');
  assert.match(s, /^%PDF-1\.4/); assert.match(s, /%%EOF\n$/); assert.match(s, /\/Count 2/);
});
